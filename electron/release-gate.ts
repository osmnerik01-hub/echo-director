import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { commitSelected, inspectUserRepository, pushCurrentBranch } from './repository-hub.js';
import { assertPublicContent, privatePublicationPath, sanitizePublication } from './publication-privacy.js';
import { buildPrivacyContext } from './privacy-context.js';
import { redact } from './store.js';

/**
 * PAKET 8 — zorunlu gerçek uygulama testi ve Git yayın kapısı.
 *
 * Bu modül bir test motoru veya model çağırıcısı değildir. Yerel, izole ve
 * allowlist komutları çalıştırır; her adımın gerçek çıkışını kaydeder. Commit
 * yalnızca başarılı ve kaynak parmak izi değişmemiş doğrulamadan sonra, push
 * yalnızca o doğrulamaya ait commit hâlâ HEAD iken yapılır. Force push yoktur.
 */

export type ReleaseStepId='typecheck'|'unit'|'integration'|'build'|'electron'|'user-flow'|'visual'|'git-review';
export type ReleaseGateStatus='idle'|'running'|'verified'|'committed'|'pushed'|'failed';

export interface ReleaseStepResult {id:ReleaseStepId;label:string;command?:string;ok:boolean;detail:string;durationMs:number;at:string}
export interface ReleaseVerification {
  packageId:string;
  package:string;
  root:string;
  head:string;
  branch?:string;
  remote?:string;
  sourceDigest:string;
  candidates:string[];
  excluded:{path:string;reason:string}[];
  steps:ReleaseStepResult[];
  token:string;
  reviewedAt:string;
  reportPath?:string;
}
export interface ReleaseCommitRecord {message:string;files:string[];hash:string;branch?:string;token:string;at:string}
export interface ReleasePushRecord {branch:string;remote:string;at:string;token:string}
export interface ReleaseGateState {
  status:ReleaseGateStatus;
  updatedAt:string;
  progress?:ReleaseStepId;
  verification?:ReleaseVerification;
  commit?:ReleaseCommitRecord;
  push?:ReleasePushRecord;
  error?:string;
}
export interface ReleaseCommandResult {stdout:string;stderr:string;code:number}
export type ReleaseCommandRunner=(command:string,args:string[],cwd:string)=>Promise<ReleaseCommandResult>;

export interface ReleaseGateOptions {
  runner?:ReleaseCommandRunner;
  now?:()=>string;
  stateFile?:string;
  reportDir?:string;
  onChange?:()=>void;
}

const exec=promisify(execFile);
const steps:Array<{id:ReleaseStepId;label:string;run:(gate:ReleaseGate)=>Promise<{command?:string;detail?:string;ok:boolean}>}>=[
 {id:'typecheck',label:'TypeScript kontrolü',run:g=>g.command('npx',['tsc','--noEmit'])},
 {id:'unit',label:'Unit testler',run:g=>g.command('npm',['run','test:unit'])},
 {id:'integration',label:'Integration testler',run:g=>g.command('npm',['run','test:integration'])},
 {id:'build',label:'Production build',run:g=>g.command('npm',['run','build'])},
 {id:'electron',label:'Electron uygulamasının açılması ve ekran doğrulaması',run:g=>g.command('node',['scripts/smoke-dashboard.mjs'])},
 {id:'user-flow',label:'Gerçek kullanıcı akışı',run:g=>g.command('node',['scripts/smoke-runner.mjs'])},
 {id:'visual',label:'Görsel ve işlev doğrulaması',run:g=>g.command('node',['scripts/smoke-preview-layout.mjs'])},
 {id:'git-review',label:'Git diff ve gizlilik incelemesi',run:g=>g.reviewGit()}
];

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const clean=(value:unknown,limit=1200)=>{
 const detail=value&&typeof value==='object'&&('stderr' in value||'message' in value)?String(((value as any).stderr||(value as any).message)??value):String(value??'');
 return redact(detail.replace(/\s+/g,' ').trim()).slice(0,limit);
};
const tail=(value:unknown)=>clean(value,4000);
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
const idle=(now:string):ReleaseGateState=>({status:'idle',updatedAt:now});

function quote(value:string){
 const needs=/[\s&|<>^"']/.test(value);
 return needs?`"${value.replaceAll('"','""')}"`:value;
}

export async function defaultReleaseRunner(command:string,args:string[],cwd:string):Promise<ReleaseCommandResult>{
 const allowed=new Set(['npm','npx','node']);
 if(!allowed.has(command)||args.some(arg=>arg.includes('\0')))throw Error('Yalnızca izin verilen yerel doğrulama komutları çalıştırılabilir.');
 const binary=command==='node'?(process.platform==='win32'?'node.exe':'node'):process.platform==='win32'?command+'.cmd':command;
 try{
  if(process.platform==='win32'){
   const line=[binary,...args].map(quote).join(' ');
   const result=await exec(process.env.ComSpec??'cmd.exe',['/d','/s','/c',line],{cwd,windowsHide:true,timeout:15*60*1000,maxBuffer:16*1024*1024,env:{...process.env}});
   return {stdout:String(result.stdout??''),stderr:String(result.stderr??''),code:0};
  }
  const result=await exec(binary,args,{cwd,windowsHide:true,timeout:15*60*1000,maxBuffer:16*1024*1024,env:{...process.env}});
  return {stdout:String(result.stdout??''),stderr:String(result.stderr??''),code:0};
 }catch(error){
  const failure=error as any;
  return {stdout:String(failure.stdout??''),stderr:String(failure.stderr??failure.message??error),code:Number(failure.code??1)||1};
 }
}

export class ReleaseGate {
 private state:ReleaseGateState;
 private readonly runner:ReleaseCommandRunner;
 private readonly now:()=>string;
 constructor(private readonly root:string,private readonly options:ReleaseGateOptions={}){
  this.runner=options.runner??defaultReleaseRunner;
  this.now=options.now??(()=>new Date().toISOString());
  this.state=this.load();
 }
 private load():ReleaseGateState{
  try{
   if(!this.options.stateFile||!fs.existsSync(this.options.stateFile))return idle(this.now());
   const parsed=JSON.parse(fs.readFileSync(this.options.stateFile,'utf8')) as ReleaseGateState;
   return parsed?.verification?.root===path.resolve(this.root)&&['verified','committed','pushed','failed'].includes(parsed.status)?parsed:idle(this.now());
  }catch{return idle(this.now());}
 }
 private persist(){
  this.state.updatedAt=this.now();
  if(this.options.stateFile){
   fs.mkdirSync(path.dirname(this.options.stateFile),{recursive:true});
   fs.writeFileSync(this.options.stateFile,JSON.stringify(this.state,null,2),{mode:0o600});
  }
  this.options.onChange?.();
 }
 snapshot():ReleaseGateState{return clone(this.state);}
 async command(command:string,args:string[]){
  const result=await this.runner(command,args,this.root);
  const output=tail(result.stderr||result.stdout);
  return {command:[command,...args].join(' '),detail:output||'Çıktı yok.',ok:result.code===0};
 }
 private async sourceFiles(){
  const {stdout}=await git(this.root,['ls-files','-z','--cached','--others','--exclude-standard']);
  return stdout.split('\0').filter(Boolean).filter(file=>!privatePublicationPath(file));
 }
 async sourceDigest(){
  const files=await this.sourceFiles(),digest=createHash('sha256');
  for(const file of files.sort()){
   const absolute=path.join(this.root,file);
   digest.update(file+'\0');
   try{
    const stat=fs.statSync(absolute);
    digest.update(String(stat.isFile()?stat.size:'dir')+'\0');
    if(stat.isFile()&&stat.size<=8*1024*1024)digest.update(fs.readFileSync(absolute));
   }catch{digest.update('missing\0');}
  }
  return digest.digest('hex');
 }
 async reviewGit(){
  await git(this.root,['-c','core.whitespace=cr-at-eol','diff','--check']);
  const info=await inspectUserRepository(this.root);
  if(info.conflicted)throw Error('Çözülmemiş Git çakışmaları var.');
  const files=[...new Set(info.files.map(file=>file.path))].filter(file=>!privatePublicationPath(file)).sort();
  const context=buildPrivacyContext({projectRoot:this.root});
  const candidates:string[]=[],excluded:Array<{path:string;reason:string}>=[];
  for(const file of info.files){
   if(privatePublicationPath(file.path)){excluded.push({path:file.path,reason:'kişisel/çalışma verisi'});continue;}
   if(!files.includes(file.path))continue;
   const absolute=path.join(this.root,file.path);
   if(!fs.existsSync(absolute)){candidates.push(file.path);continue;}
   const stat=fs.statSync(absolute);
   if(!stat.isFile()||stat.size>8*1024*1024){excluded.push({path:file.path,reason:'ikili veya çok büyük dosya'});continue;}
   const content=fs.readFileSync(absolute);
   if(content.includes(0)){excluded.push({path:file.path,reason:'ikili dosya'});continue;}
   const text=content.toString('utf8');
   if(/^(<{7}|={7}|>{7})/m.test(text))throw Error('Çözülmemiş birleştirme çakışması: '+file.path);
   if(sanitizePublication(file.path,text,context).text!==text){excluded.push({path:file.path,reason:'kişisel bilgi veya anahtar belirtisi'});continue;}
   candidates.push(file.path);
  }
  (this.state as ReleaseGateState & {review?:{candidates:string[];excluded:Array<{path:string;reason:string}>}}).review={candidates,excluded};
  return {ok:true,detail:`${candidates.length} onaylı dosya, ${excluded.length} dışlanan öğe; diff --check temiz.`,command:'git diff --check'};
 }
 private report(state:ReleaseGateState,pkg:string){
  if(!this.options.reportDir)return undefined;
  fs.mkdirSync(this.options.reportDir,{recursive:true});
  const file=path.join(this.options.reportDir,clean(pkg,80).replace(/[^\p{L}\p{N}._-]+/gu,'-')+'.json');
  const payload={...clone(state),generatedAt:this.now(),root:this.root,note:'Yerel doğrulama; gerçek model çağrısı yok.'};
  fs.writeFileSync(file,clean(JSON.stringify(payload),200000));
  return file;
 }
 async verify(input:{packageId:string;package:string}){
  const packageId=String(input.packageId??'').trim(),pkg=String(input.package??'').trim();
  if(!packageId||packageId.length>120||!pkg||pkg.length>2000)throw Error('Paket kimliği ve commit mesajı gerekir.');
  const info=await inspectUserRepository(this.root);
  if(!info.exactRoot||info.conflicted)throw Error('Doğrulama yalnızca temiz, bağımsız bir Git deposunda yapılır.');
  const results:ReleaseStepResult[]=[];
  this.state={status:'running',updatedAt:this.now(),verification:{packageId,package:pkg,root:path.resolve(this.root),head:info.head??'',branch:info.branch,remote:info.remote,sourceDigest:'',candidates:[],excluded:[],steps:results,token:'',reviewedAt:this.now()}};
  this.persist();
  const verification=this.state.verification!;
  try{
   for(const step of steps){
    this.state.progress=step.id;this.persist();
    const at=this.now(),began=Date.now();
    let result:{command?:string;detail?:string;ok:boolean};
    try{result=await step.run(this);}catch(error){result={ok:false,detail:clean(error)};}
    const entry:ReleaseStepResult={id:step.id,label:step.label,ok:result.ok,detail:clean(result.detail),command:result.command,durationMs:Date.now()-began,at};
    results.push(entry);this.persist();
    if(!result.ok)throw Error(step.label+' başarısız: '+entry.detail);
   }
   const review=(this.state as ReleaseGateState & {review?:{candidates:string[];excluded:Array<{path:string;reason:string}>}}).review;
   verification.candidates=review?.candidates??[];
   verification.excluded=review?.excluded??[];
   verification.sourceDigest=await this.sourceDigest();
   verification.head=info.head??'';
   verification.branch=info.branch;
   verification.remote=info.remote;
   verification.reviewedAt=this.now();
   verification.token=hash([verification.root,packageId,pkg,verification.head,verification.sourceDigest,results.map(item=>item.id+':'+item.ok).join('|')].join('\0')).slice(0,32);
   verification.reportPath=this.report(this.state,pkg);
   delete (this.state as ReleaseGateState & {review?:unknown}).review;
   this.state.status='verified';this.state.progress=undefined;this.state.error=undefined;
  }catch(error){
   this.state.status='failed';this.state.progress=undefined;this.state.error=clean(error);
   this.state.verification=verification;
  }
  this.state.updatedAt=this.now();
  this.persist();
  return this.snapshot();
 }
 private assertVerified(){
  const verification=this.state.verification;
  if(this.state.status!=='verified'||!verification?.token||verification.steps.some(step=>!step.ok))throw Error('Önce zorunlu test zinciri başarıyla tamamlanmalı.');
  return verification;
 }
 async commit(input:{message:string;files:string[]}){
  const verification=this.assertVerified(),message=String(input.message??'').trim(),files=[...new Set(input.files??[])];
  if(!message||message.length>2000||!files.length||files.length>500)throw Error('Commit mesajı ve en az bir dosya seçin.');
  const info=await inspectUserRepository(this.root);
  if(info.head!==verification.head||await this.sourceDigest()!==verification.sourceDigest)throw Error('Doğrulamadan sonra kaynak değişti; test zinciri yeniden çalıştırılmalı.');
  if(path.resolve(this.root)!==path.resolve(verification.root))throw Error('Doğrulama başka bir depoya ait.');
  const context=buildPrivacyContext({projectRoot:this.root});
  if(sanitizePublication('message.txt',message,context).text!==message)throw Error('Commit mesajında kişisel bilgi veya anahtar belirtisi var.');
  for(const file of files){
   if(privatePublicationPath(file)||!verification.candidates.includes(file))throw Error('Bu dosya doğrulanmış commit kapsamında değil: '+file);
   const absolute=path.join(this.root,file);
   if(fs.existsSync(absolute))assertPublicContent(file,fs.readFileSync(absolute),context);
  }
  await git(this.root,['-c','core.whitespace=cr-at-eol','diff','--check','--',...files]);
  let hashValue:string;
  try{hashValue=await commitSelected(this.root,message,files,undefined,context);}catch(error){this.state.error=clean(error);this.persist();throw error;}
  const after=await inspectUserRepository(this.root);
  this.state.commit={message,files,hash:hashValue,branch:after.branch,token:hash([verification.token,hashValue,files.join('|')].join('\0')).slice(0,32),at:this.now()};
  this.state.status='committed';this.state.error=undefined;this.persist();
  return this.snapshot();
 }
 async push(){
  const commit=this.state.commit;
  if(this.state.status!=='committed'||!commit?.token)throw Error('Önce doğrulanmış bir commit oluşturun.');
  const info=await inspectUserRepository(this.root);
  if(!info.exactRoot||!info.head||!info.branch||!info.remote)throw Error('Push için commit, dal ve origin uzak deposu gerekir.');
  if(info.head!==commit.hash||info.behind){this.state.error='Commit doğrulandıktan sonra depo değişti; uzak depoyu inceleyip yeniden doğrulayın.';this.persist();throw Error(this.state.error);}
  try{await pushCurrentBranch(this.root,buildPrivacyContext({projectRoot:this.root}));}catch(error){this.state.error=clean(error);this.persist();throw error;}
  this.state.push={branch:info.branch,remote:info.remote,token:hash([commit.token,info.head,info.branch,info.remote].join('\0')).slice(0,32),at:this.now()};
  this.state.status='pushed';this.state.error=undefined;this.persist();
  return this.snapshot();
 }
 async fail(error:unknown){
  this.state.status='failed';this.state.error=clean(error);this.state.progress=undefined;this.persist();
  return this.snapshot();
 }
}
