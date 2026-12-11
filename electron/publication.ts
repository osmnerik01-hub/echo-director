import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import {digest,safePath,inside} from './workspace.js';import {userGit} from './repository-hub.js';import {privateParts,generatedParts,privatePublicationPath,sanitizePublication} from './publication-privacy.js';import {buildPrivacyContext,type PrivacyContext} from './privacy-context.js';
import type {PublicationPreview} from '../src/shared.js';
const code=/\.(js|mjs|cjs|ts|tsx|jsx|cts|mts|py|rs|go|cs|fs|vb|java|kt|swift|rb|php|html?|css|scss|sass|less|vue|svelte|json|ya?ml|toml|xml|md|txt|cmake|sh|ps1|bat|cmd|svg|csproj|fsproj|sln)$/i;
const rootFiles=/^(package(-lock)?\.json|tsconfig.*\.json|pyproject\.toml|requirements.*\.txt|Cargo\.(toml|lock)|go\.(mod|sum)|composer\.(json|lock)|pubspec\.(yaml|lock)|Gemfile(\.lock)?|Package\.swift|README.*|LICENSE.*|Dockerfile|Caddyfile|Makefile|CMakeLists\.txt|compose\.ya?ml|\.gitignore|\.dockerignore|\.env\.example|firebase\.json|database\.rules\.json|index\.html|.*\.md|.*\.(cmd|bat|ps1|sh)|bootstrap.*\.(cjs|mjs|cts|mts)|.*\.(cts|mts)|.*\.config\.(js|mjs|cjs|ts)|.*\.(csproj|fsproj|sln))$/i;
// Kaynak Git deposu yoksa yapılan yürüyüşte derinlemesine girilmemesi gereken ağır klasörler.
const walkSkip=/^(target|runtime|runtime-stage-.*|\.next|\.turbo|\.gradle|\.m2|vendor|obj|Pods|DerivedData|\.expo|\.angular|\.nuxt|\.svelte-kit|\.parcel-cache|temp|tmp)$/i;
const maxFiles=3000,maxBytes=64*1024*1024;
const cleanRelative=(value:string)=>value.replaceAll('\\','/');
const hiddenWorkPart=(relative:string)=>cleanRelative(relative).split('/').slice(0,-1).some(part=>part.startsWith('.')&&part!=='.github');

function pruneStages(storage:string){
  try{
    const keep=10;
    const complete=fs.readdirSync(storage,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>({name:entry.name,manifest:fs.existsSync(path.join(storage,entry.name,'manifest.json')),mtime:fs.statSync(path.join(storage,entry.name)).mtimeMs}));
    for(const stage of complete.filter(stage=>!stage.manifest))fs.rmSync(path.join(storage,stage.name),{recursive:true,force:true});
    const old=complete.filter(stage=>stage.manifest).sort((a,b)=>b.mtime-a.mtime).slice(keep);
    for(const stage of old)fs.rmSync(path.join(storage,stage.name),{recursive:true,force:true});
  }catch{}
}

export async function preparePublication(source:string,repository:string,privateRoot:string,privacy?:PrivacyContext):Promise<PublicationPreview>{
  const real=fs.realpathSync(source),repo=fs.realpathSync(repository),storage=path.resolve(privateRoot);if(inside(repo,storage)||repo===storage||inside(real,repo)||real===repo)throw Error('Özel kaynak, yayın deposu ve geçici inceleme alanı ayrı olmalı.');
  const context=privacy??buildPrivacyContext({projectRoot:real,privateRoot:storage});
  const id=randomUUID(),stage=path.join(storage,id);pruneStages(storage);fs.mkdirSync(stage,{recursive:true});
  try{
    const tracked=new Set((await userGit(repo,['ls-files','-z'])).stdout.split('\0').filter(Boolean));
    const files:PublicationPreview['files']=[],excluded:PublicationPreview['excluded']=[];let total=0,unchanged=0;const findings=new Map<string,{category:string;occurrences:number;files:Set<string>}>();
    const exclude=(relative:string,reason:string)=>excluded.push({path:relative,reason});
    const consider=(relative:string)=>{
      const name=path.basename(relative),rootFile=!cleanRelative(relative).includes('/');
      if(privatePublicationPath(relative)||hiddenWorkPart(relative)){exclude(relative,'Kişisel, çalışma veya gizli klasör.');return;}
      if(!((!rootFile&&code.test(name))||(rootFile&&rootFiles.test(name)))){exclude(relative,'Yayın kaynak listesinde olmayan dosya türü.');return;}
      const from=safePath(real,relative);
      let stat:fs.Stats;try{stat=fs.lstatSync(from);}catch{return;}
      if(stat.isSymbolicLink()){exclude(relative,'Bağlantı izlenmedi.');return;}
      if(!stat.isFile())return;
      if(stat.size>2*1024*1024){exclude(relative,'Büyük dosya; ayrı inceleme gerekir.');return;}
      total+=stat.size;if(total>maxBytes||files.length>=maxFiles)throw Error(`Yayın incelemesi sınırı aşıldı (${files.length} dosya). Üretilmiş/ignored dosyalar taranıyor olabilir; .gitignore ve yayın deposunun izleme listesini kontrol edin.`);
      const raw=fs.readFileSync(from);if(raw.includes(0)){exclude(relative,'İkili içerik.');return;}
      const clean=sanitizePublication(relative,raw.toString('utf8'),context),destination=safePath(repo,relative),before=fs.existsSync(destination)?digest(fs.readFileSync(destination)):undefined,after=digest(clean.text);if(before===after){unchanged++;return;}
      for(const finding of clean.findings){const item=findings.get(finding.category)??{category:finding.category,occurrences:0,files:new Set<string>()};item.occurrences+=finding.occurrences;item.files.add(relative);findings.set(finding.category,item);}
      const output=safePath(stage,'files/'+relative);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,clean.text);files.push({path:relative,sourceHash:digest(raw),before,after,redactions:clean.redactions,preview:clean.text});
    };
    const sourceCandidates=async()=>{
      try{
        const top=(await userGit(real,['rev-parse','--show-toplevel'])).stdout.trim();
        if(!top||fs.realpathSync(top).toLowerCase()!==fs.realpathSync(real).toLowerCase())return null;
        return (await userGit(real,['ls-files','-z','--cached','--others','--exclude-standard'])).stdout.split('\0').filter(Boolean);
      }catch{return null;}
    };
    const sourceList=await sourceCandidates();
    if(sourceList){
      // Kaynak bir Git deposunun köküyse yayının kapsamı izlenen + ignore
      // edilmeyen dosyalardır. Bu, ilk yayında olduğu gibi yayın deposunda
      // yalnızca bir README commit'i olsa bile tüm kaynağın görülmesini sağlar.
      // Yayın deposunda önceden izlenen dosyalar da (varsa) güncellenir.
      const candidates=new Set(sourceList);
      for(const relative of tracked)if(fs.existsSync(safePath(real,relative)))candidates.add(relative);
      for(const relative of [...candidates].sort())consider(relative);
    }else if(tracked.size){
      // Kaynak kendi Git kökü değilse yalnızca yayın deposunda izlenen dosyalar.
      for(const relative of [...tracked].sort())consider(relative);
    }else{
      // Git deposu olmayan kaynaklarda tüm diski taramamak için ağır ve özel
      // klasörler yürüyüş sırasında erken atlanır.
        const walk=(directory:string,prefix='')=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const relative=prefix+entry.name;if(entry.isSymbolicLink()){exclude(relative,'Bağlantı izlenmedi.');continue;}if(entry.isDirectory()){if(privateParts.test(entry.name)||generatedParts.test(entry.name)||walkSkip.test(entry.name)||entry.name.startsWith('.')&&entry.name!=='.github'){exclude(relative+'/','Özel/çalışma/üretilmiş klasör.');continue;}walk(path.join(directory,entry.name),relative+'/');continue;}if(!entry.isFile())continue;consider(relative);}};
        walk(real);
    }
    const preview:PublicationPreview={id,source:real,repository:repo,stage,head:(await userGit(repo,['rev-parse','--verify','HEAD']).catch(()=>({stdout:''}))).stdout.trim(),files,excluded,findings:[...findings.values()].map(item=>({category:item.category,occurrences:item.occurrences,files:[...item.files].sort()})).sort((a,b)=>b.occurrences-a.occurrences||a.category.localeCompare(b.category)),unchanged,approved:false,createdAt:new Date().toISOString()};fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(preview,null,2));return preview;
  }catch(error){fs.rmSync(stage,{recursive:true,force:true});throw error;}
}
const appliedLedger=(stage:string)=>path.join(path.dirname(path.resolve(stage)),'applied.json');
type AppliedLedger=Record<string,Record<string,string>>;
function readAppliedLedger(stage:string):AppliedLedger{
  try{const data=JSON.parse(fs.readFileSync(appliedLedger(stage),'utf8'));return data&&typeof data==='object'&&!Array.isArray(data)?data:{};}catch{return {};}
}
function writeAppliedLedger(stage:string,ledger:AppliedLedger){try{fs.mkdirSync(path.dirname(appliedLedger(stage)),{recursive:true});fs.writeFileSync(appliedLedger(stage),JSON.stringify(ledger,null,2));}catch{}}
export async function applyPublication(preview:PublicationPreview,selected:string[]){
  if(!selected.length)throw Error('En az bir arındırılmış dosya seçin.');const files=selected.map(file=>{const match=preview.files.find(item=>item.path===file);if(!match)throw Error('İncelenmeyen dosya: '+file);return match;});
  const head=(await userGit(preview.repository,['rev-parse','--verify','HEAD']).catch(()=>({stdout:''}))).stdout.trim();if(head!==preview.head)throw Error('Yayın deposunun geçmişi değişti; önizlemeyi yeniden oluşturun.');
  const dirty=new Set((await userGit(preview.repository,['status','--porcelain=v1','-z','--untracked-files=all'])).stdout.split('\0').filter(Boolean).map(line=>line.slice(3)));
  // A previous apply may have left its sanitized output uncommitted in the
  // repository. The ledger remembers exactly which content this tool wrote,
  // so that content can be replaced while independently edited user work is
  // still preserved and refused.
  const ledger=readAppliedLedger(preview.stage),repoKey=path.resolve(preview.repository).toLowerCase(),applied=ledger[repoKey]&&typeof ledger[repoKey]==='object'?ledger[repoKey]:{};
  const pending:{file:PublicationPreview['files'][number];to:string}[]=[];
  for(const file of files){
    const from=safePath(preview.source,file.path),to=safePath(preview.repository,file.path),clean=safePath(preview.stage,'files/'+file.path);
    if(digest(fs.readFileSync(from))!==file.sourceHash||digest(fs.readFileSync(clean))!==file.after)throw Error('Kaynak veya arındırılmış kopya değişti: '+file.path);
    const actual=fs.existsSync(to)?digest(fs.readFileSync(to)):undefined;
    if(actual===file.after){applied[file.path]=file.after;continue;}
    if(actual!==file.before)throw Error('Yayın deposundaki dosya önizlemeden sonra değişti; değişiklik korundu: '+file.path);
    if(dirty.has(file.path)&&applied[file.path]!==actual)throw Error('Yayın deposunda commit edilmemiş değişiklik korundu; önce commit edin veya geri alın: '+file.path);
    pending.push({file,to});
  }
  for(const {file,to} of pending){if(fs.existsSync(to)){const backup=safePath(preview.stage,'before-repository/'+file.path);fs.mkdirSync(path.dirname(backup),{recursive:true});fs.copyFileSync(to,backup,fs.constants.COPYFILE_EXCL);}fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(safePath(preview.stage,'files/'+file.path),to);applied[file.path]=file.after;}
  ledger[repoKey]=applied;writeAppliedLedger(preview.stage,ledger);
  preview.approved=true;fs.writeFileSync(path.join(preview.stage,'manifest.json'),JSON.stringify(preview,null,2));
}
