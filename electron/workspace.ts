import nodeFs from 'node:fs';
import {createRequire} from 'node:module';
// Electron virtualizes .asar paths. Inventory must read actual disk bytes.
const fs:typeof nodeFs=process.versions.electron?createRequire(import.meta.url)('original-fs'):nodeFs;
import path from 'node:path';
import { createHash } from 'node:crypto';
import {execFileSync} from 'node:child_process';
import type { Change, Task } from '../src/shared.js';
import { checkpoint } from './git.js';
import { redact, replaceAtomically } from './store.js';
const generated = new Set(['.git','.codex','.agents','.aws','.ssh','node_modules','.venv','venv','__pycache__','.pytest_cache','.mypy_cache','.ruff_cache','target','bin','obj','.vs','.idea','vendor','.gradle','.next','.nuxt','.cache','node-compile-cache','playwright-transform-cache','.video-cache','Library','Temp','Logs','dist','dist-electron','release','artifacts','.runtime','build','coverage','test-results','playwright-report','.echo-director','.self-heal','repair-source','.local','echo-director.chromium.config.mjs','echo-director.vite.config.mjs','echo-director.tsconfig.json','echo-director-browsers']);
export const isGeneratedProjectEntry=(name:string)=>generated.has(name)||/^chrome_chrome_BITS_\d+_\d+$/i.test(name);
const sensitive = /^(\.env(?!\.example$)(?:\..*)?|\.npmrc|\.netrc|credentials.*|auth\.json|.*\.(?:pem|key|pfx))$/i;
function ignoredProjectOutputs(root:string):string[]{
 // Respect the selected project's existing ignore rules without creating a repo
 // or excluding tracked source files that happen to match an ignore pattern.
 try{
  const env={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'};
  for(const key of Object.keys(env))if(key.startsWith('GIT_')&&!['GIT_OPTIONAL_LOCKS','GIT_TERMINAL_PROMPT'].includes(key))delete (env as Record<string,string|undefined>)[key];
  const run=(args:string[])=>execFileSync('git',['-c','core.fsmonitor=false',...args],{cwd:root,env,windowsHide:true,timeout:10000,maxBuffer:8*1024*1024,encoding:'utf8',stdio:['ignore','pipe','ignore']});
  if(path.resolve(run(['rev-parse','--show-toplevel']).trim()).toLowerCase()!==path.resolve(root).toLowerCase())return [];
  return run(['ls-files','--others','--ignored','--exclude-standard','--directory','-z']).split('\0').filter(Boolean);
 }catch{return [];}
}
export const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
export function inside(root:string, candidate:string) { const relative=path.relative(path.resolve(root),path.resolve(candidate));return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative); }
export function safePath(root:string, relative:string) {
 if(!relative||path.isAbsolute(relative)||relative.includes('\\')||relative.includes(':')||relative.split('/').some(p=>p==='..'||p==='.'||!p||/[. ]$/.test(p)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)))throw Error('Güvensiz dosya yolu: '+relative);
 const target=path.resolve(root,relative);if(!inside(root,target))throw Error('Kapsam dışı dosya yolu.');
 let current=path.resolve(root);if(fs.lstatSync(current).isSymbolicLink())throw Error('Proje kökü bağlantı olamaz.');
 for(const part of relative.split('/')){current=path.join(current,part);if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw Error('Sembolik bağlantı/junction engellendi.');}
 return target;
}
// Full-access development uses file lists as planning hints, never permissions.
export function normalizeDevelopmentFiles(files:string[]){const paths=[...new Set(files.map(file=>file.trim().replaceAll('\\','/')).filter(Boolean))].slice(0,30);return paths.length?paths:['.'];}
export function normalizeScope(scope:string[]) {
 if(scope.length<1||scope.length>30)throw Error('Yazma görevi için 1–30 kapsam girdisi gerekli.');
 return [...new Set(scope.map(s=>{s=s.trim();const rel=s.endsWith('/')?s.slice(0,-1):s;if(!rel||path.isAbsolute(rel)||/[\\:*?\x00-\x1f]/.test(rel)||rel.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Geçersiz dosya yolu: '+s);return s;}))];
}
// AI plans may annotate a file with a symbol. Validate the path independently;
// never interpret an arbitrary colon suffix as permission to broaden the scope.
export function normalizeDirectorScope(scope:string[],fullAccess=false) {
 const files=scope.map(entry=>{
  const match=entry.trim().match(/^([^:\\]+\.[A-Za-z0-9_-]+):\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?:\(\))?$/);
  return match?match[1]:entry;
 });return fullAccess?normalizeDevelopmentFiles(files):normalizeScope(files);
}
export function inScope(file:string,scope:string[]) {return scope.some(s=>s.endsWith('/')?file.startsWith(s):file===s);}
// Hash large assets in bounded chunks; real media remains part of the baseline and diff.
export function fileDigest(file:string){const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(1024*1024),fd=fs.openSync(file,'r');try{let bytes;while((bytes=fs.readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,bytes));return hash.digest('hex');}finally{fs.closeSync(fd);}}
function previewBytes(file:string){const fd=fs.openSync(file,'r');try{const buffer=Buffer.alloc(16000),bytes=fs.readSync(fd,buffer,0,buffer.length,0);return buffer.subarray(0,bytes);}finally{fs.closeSync(fd);}}
export function inventory(root:string, includeSensitive=false, select?:(relative:string,entry:nodeFs.Dirent)=>boolean) {
 const files:Record<string,string>={},ignored=ignoredProjectOutputs(root);
 const walk=(dir:string,prefix='')=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(isGeneratedProjectEntry(entry.name))continue;const relative=prefix+entry.name;if(select&&!select(relative,entry))continue;if(ignored.some(rule=>rule.endsWith('/')?relative===rule.slice(0,-1)||relative.startsWith(rule):relative===rule)&&!(includeSensitive&&entry.isFile()&&sensitive.test(entry.name)))continue;if(entry.isSymbolicLink())throw Error('Sembolik bağlantı engellendi: '+relative);const target=safePath(root,relative);if(entry.isDirectory())walk(target,relative+'/');else if(entry.isFile()){if(sensitive.test(entry.name)&&!includeSensitive)continue;files[relative]=fileDigest(target);}}};walk(root);return files;
}
function copyInventory(source:string,target:string,files:Record<string,string>){fs.mkdirSync(target,{recursive:true});for(const relative of Object.keys(files)){const to=safePath(target,relative);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(safePath(source,relative),to,fs.constants.COPYFILE_EXCL);}}
export function copyDependencies(source:string,target:string) {
 const from=path.join(source,'node_modules');if(!fs.existsSync(from))return false;
 // A real copy prevents test tools from writing through a symlink into the user's dependency tree.
 fs.cpSync(from,path.join(target,'node_modules'),{recursive:true,dereference:false,filter:(entry)=>{if(fs.lstatSync(entry).isSymbolicLink())throw Error('Bağımlılıklarda junction/symlink var. Otomatik test için güvenli kopya gerekli.');return true;}});return true;
}
export function validateManagedRun(task:Task,runsRoot:string){
 if(!task.runPath||!task.projectPath)throw Error('Çalışma kopyası tanımlı değil.');
 const run=path.resolve(task.runPath),root=path.resolve(runsRoot);
 if(path.dirname(run)!==root||!/^[a-f0-9-]{36}$/i.test(path.basename(run))||fs.realpathSync(run).toLowerCase()!==run.toLowerCase())throw Error('Çalışma kopyası uygulamanın yönetilen alanı dışında.');
 safePath(run,'workspace');safePath(run,'baseline');
 const manifest=JSON.parse(fs.readFileSync(safePath(run,'manifest.json'),'utf8'));
 if(path.resolve(manifest.source).toLowerCase()!==fs.realpathSync(task.projectPath).toLowerCase())throw Error('Kontrol noktası başka bir projeye ait.');
}
export async function prepareWorkspace(source:string,runsRoot:string,id:string) {
 const run=path.join(runsRoot,id);if(fs.existsSync(run))throw Error('Çalışma kopyası zaten var; korunuyor.');
 const real=fs.realpathSync(source);if(fs.lstatSync(source).isSymbolicLink()||!fs.statSync(real).isDirectory()||inside(real,runsRoot)||inside(runsRoot,real)||real===path.parse(real).root)throw Error('Güvensiz proje/çalışma dizini ilişkisi.');
 const files=inventory(real);fs.mkdirSync(run,{recursive:true});const base=path.join(run,'baseline'),work=path.join(run,'workspace');copyInventory(real,base,files);copyInventory(real,work,files);
 if(JSON.stringify(files)!==JSON.stringify(inventory(real)))throw Error('Proje kopyalanırken değişti. Yeni onayla yeniden deneyin.');
 fs.writeFileSync(path.join(run,'manifest.json'),JSON.stringify({source:real,files},null,2));
 const commit=await checkpoint(base);await checkpoint(work);copyDependencies(real,work);
 return {run,work,checkpoint:commit};
}
export async function prepareDirectWorkspace(source:string,runsRoot:string,id:string){
 const run=path.join(runsRoot,id),files=inventory(source,true);fs.mkdirSync(run,{recursive:true});
 copyInventory(source,path.join(run,'baseline'),files);
 fs.writeFileSync(path.join(run,'manifest.json'),JSON.stringify({source:fs.realpathSync(source),files},null,2));
 return {run,checkpoint:'Direct write baseline'};
}
export const taskDirectory=(task:Task)=>task.directWrite?task.projectPath!:path.join(task.runPath!,'workspace');
export function changesFor(task:Task):Change[] {
 if(!task.runPath) return [];
 const manifest=JSON.parse(fs.readFileSync(path.join(task.runPath,'manifest.json'),'utf8')) as {source:string;files:Record<string,string>};
 const work=taskDirectory(task),after=inventory(work,true),changes:Change[]=[];
 for(const file of [...new Set([...Object.keys(manifest.files),...Object.keys(after)])].sort()){
  if(file.split('/').some(isGeneratedProjectEntry))continue;
  const before=manifest.files[file],next=after[file];if(before===next)continue;
  const kind=!before?'added':!next?'deleted':'modified';
  let preview='';for(const [label,dir,exists] of [['ÖNCE','baseline',before],['SONRA','workspace',next]] as const){if(!exists)continue;if(file.split('/').some(s=>sensitive.test(s))){preview+='[Yerel ortam/kimlik dosyası içeriği günlük önizlemesine eklenmedi]\n';continue;}const content=previewBytes(safePath(dir==='workspace'&&task.directWrite?work:path.join(task.runPath,dir),file));preview+=`${label}\n${content.includes(0)?'[İkili dosya]':redact(content.toString('utf8')).slice(0,12000)}\n`;}
  changes.push({path:file,kind,before,after:next,unexpected:(!task.directWrite&&!inScope(file,task.scope??[]))||(!task.directWrite&&file.split('/').some(s=>sensitive.test(s))),preview});
 }return changes;
}
export function validateApply(task:Task) {
 if(task.mode!=='WRITE WITH APPROVAL'||!task.runPath||!task.projectPath||task.applied||task.phase!=='Review')throw Error('Görev değişiklik uygulamaya hazır değil.');
 if(task.review?.verdict!=='Needs Review'&&task.review?.verdict!=='Accepted')throw Error('Başarısız veya değerlendirilmemiş görev uygulanamaz.');
 const changes=changesFor(task);if(!changes.length||changes.some(c=>c.unexpected))throw Error('Kapsam dışı veya boş değişiklikler uygulanamaz.');
 if(digest(JSON.stringify(changes))!==digest(JSON.stringify(task.changes)))throw Error('İnceleme sonrası çalışma kopyası değişti; rapor yenilenmeli.');
 for(const change of changes){const to=safePath(task.projectPath,change.path);const actual=fs.existsSync(to)?fileDigest(to):undefined;if(actual!==change.before)throw Error('Kullanıcı değişikliği korundu; dosya çakışması: '+change.path);}
 return changes;
}
export function applyApproved(task:Task,approvedHash:string,destructiveApproved:boolean) {
 const changes=validateApply(task);if(digest(JSON.stringify(changes))!==approvedHash)throw Error('Onaylanan değişiklik özeti değişti.');
 if((changes.some(c=>c.kind==='deleted')||changes.length>10)&&!destructiveApproved)throw Error('Silme/geniş değişiklik için ayrı onay gerekli.');
 // Preflight every destination before touching any original. Keep baseline and application journal for recovery.
 const journal=path.join(task.runPath!,'apply-journal.json');fs.writeFileSync(journal,JSON.stringify({at:new Date().toISOString(),changes,completed:[]},null,2));
 const completed:string[]=[];
 for(const change of changes){
  const to=safePath(task.projectPath!,change.path);const actual=fs.existsSync(to)?fileDigest(to):undefined;if(actual!==change.before)throw Error('Uygulama sırasında kullanıcı değişikliği algılandı: '+change.path);
  if(change.kind==='deleted')fs.unlinkSync(to);
  else {fs.mkdirSync(path.dirname(to),{recursive:true});const from=safePath(path.join(task.runPath!,'workspace'),change.path);if(fileDigest(from)!==change.after)throw Error('Kaynak içerik değişti.');const temporary=to+`.echo-director-${task.id}.tmp`;fs.copyFileSync(from,temporary,fs.constants.COPYFILE_EXCL);replaceAtomically(temporary,to);}
  completed.push(change.path);fs.writeFileSync(journal,JSON.stringify({at:new Date().toISOString(),changes,completed},null,2));
 }task.applied=true;task.phase='Applied';return changes;
}
