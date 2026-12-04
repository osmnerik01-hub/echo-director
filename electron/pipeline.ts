import type {ForceApproval} from './process-supervisor.js';
import { discoverProjectPlan } from './project-profile.js';
import {prepareTestEnvironment,type TestEnvironment} from './test-environment.js';
import {ValidationBlockedError} from './dotnet-validation.js';
import { LocalExecutor, CommandChildrenError, npmCommand } from './local-executor.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { TestPlan, PlannedCommand, Task, Review, TestResult } from '../src/shared.js';
import { digest, safePath } from './workspace.js';
import { redact, replaceAtomically } from './store.js';
import { WRITE_PROFILE,TEST_PROFILE,SANDBOX_NODE_OPTIONS,nodeExecutable,type RpcClient } from './rpc.js';
export function discoverPlan(directory:string,flexible=false):TestPlan {
 if(flexible)return discoverProjectPlan(directory);
 let pkg:any={};try{pkg=JSON.parse(fs.readFileSync(path.join(directory,'package.json'),'utf8'));}catch{}
 const scripts=pkg.scripts??{};
 const configs=['playwright.production.config.js','playwright.config.js','playwright.config.ts','playwright.config.mjs'].filter(p=>fs.existsSync(path.join(directory,p)));
 const files=['package.json',...configs,...['scripts/browser-policy.mjs']].filter(p=>fs.existsSync(path.join(directory,p)));
 const fingerprint=digest(files.map(file=>file+'\0'+fs.readFileSync(path.join(directory,file),'utf8')).join('\0'));
 const make=(name:PlannedCommand['name'],script:string|undefined,argv:string[],valid:boolean,reason:string):PlannedCommand=>({name,script,argv,valid,reason,fingerprint});
 const test=typeof scripts.test==='string'&&/^node --test(?: [\w./*-]+)+$/.test(scripts.test)&&!scripts.test.includes('..')&&scripts.test.split(/\s+/).slice(2).every((arg:string)=>!arg.startsWith('-')&&/\.test\.(?:js|mjs|cjs|ts)$/.test(arg));
 const testArgs=test?scripts.test.trim().split(/\s+/):[];
 // Expand one-level globs ourselves. No shell, npm lifecycle scripts, command chaining or unknown scripts.
 const expanded:string[]=[];for(const arg of testArgs.slice(1)){if(arg.includes('*')){const dir=path.posix.dirname(arg),pattern=path.posix.basename(arg);if((pattern.match(/\*/g)||[]).length!==1)continue;try{const [start,end]=pattern.split('*');for(const file of fs.readdirSync(safePath(directory,dir)))if(file.startsWith(start)&&file.endsWith(end))expanded.push(dir+'/'+file);}catch{}}else expanded.push(arg);}
 const commands=[make('Node tests',scripts.test,['node',...expanded],Boolean(test&&expanded.length>1),test?'package.json içinden doğrulandı.':'Bilinmeyen/eksik Node test komutu; çalıştırılmayacak.'),make('Production build',scripts.build,['node','node_modules/vite/bin/vite.js','build'],scripts.build==='vite build','Yalnızca tam olarak vite build tanınır.')];
 const script=typeof scripts['test:production']==='string'&&scripts['test:production']==='npm run build && playwright test --config playwright.production.config.js'?'playwright.production.config.js':scripts['test:e2e']==='playwright test'?configs.find(c=>!c.includes('production')):undefined;
 commands.push(make('Chromium tests',script?script.includes('production')?scripts['test:production']:scripts['test:e2e']:undefined,['node','node_modules/@playwright/test/cli.js','test',...(script?['--config',script]:[]),'--project=echo-director-chromium'],Boolean(script),'Chromium yapılandırması onayda gösterilir; izole kopyada, sandbox içinde çalışır.'));
 return {commands,fingerprint};
}
export function latestResults(task:Task):TestResult[]{const latest=new Map<string,TestResult>();for(const result of task.results??[])if(result.attempt===(task.fixAttempts??0))latest.set(result.name,result);return [...latest.values()];}
export function evaluate(task:Task):Review {
 const results=latestResults(task);if(task.directWrite){const commands=task.approvedPlan?.commands??[],checks=[{name:'Geliştirme turu',passed:!task.error,detail:task.error??'Tur tamamlandı.'},...commands.map(c=>({name:c.name,passed:c.valid&&results.some(r=>r.name===c.name&&r.passed),detail:results.find(r=>r.name===c.name)?.detail??c.reason})),{name:'Değişiklikler',passed:Array.isArray(task.changes),detail:task.changes?.length?'Kaynak değişiklikleri kaydedildi.':'Kaynak karşılaştırıldı; bu tur kod değişikliği gerektirmedi.'},{name:'Kabul kriterleri',passed:false,detail:(task.criteria??[]).join(' • ')}];if(!commands.length)checks.splice(1,0,{name:'Otomatik kontrol tanımlanmamış',passed:true,detail:'Bu projede test/build komutu bulunmadı. Başarılı test iddiası yok; Director kaynak kanıtlarını incelemeli.'});return {verdict:checks.slice(0,-1).every(c=>c.passed)?'Needs Review':'Rejected',checks,at:new Date().toISOString()};}const checks=[
  {name:'Codex değişiklik aşaması',passed:!task.error,detail:task.error??'Codex turu tamamlandı.'},
  {name:'Node testleri',passed:results.some(r=>r.name==='Node tests'&&r.passed&&r.attempt===(task.fixAttempts??0)),detail:'Son düzeltme turunun test sonucu.'},
  {name:'Production build',passed:results.some(r=>r.name==='Production build'&&r.passed&&r.attempt===(task.fixAttempts??0)),detail:'Son düzeltme turunun build sonucu.'},
  {name:'Chromium testleri',passed:results.some(r=>r.name==='Chromium tests'&&r.passed&&r.attempt===(task.fixAttempts??0)),detail:'Atlanan/başarısız kontrol başarı sayılmaz.'},
  {name:'Dosya kapsamı',passed:!(task.changes??[]).some(c=>c.unexpected),detail:'İzin verilen kapsam dışındaki dosyalar uygulanamaz.'},
  {name:'Değişiklik üretildi',passed:(task.changes?.length??0)>0,detail:'Boş değişiklik otomatik kabul edilmez.'},
  {name:'Kabul kriterleri',passed:false,detail:(task.criteria??[]).join(' • ')||'Kriterlerin anlamsal doğrulaması için kullanıcı incelemesi gerekli.'}
 ];
 return {verdict:checks.slice(0,-1).every(c=>c.passed)?'Needs Review':'Rejected',checks,at:new Date().toISOString()};
}
export class Pipeline {
 processId:string|null=null;
 get hasActive(){return this.local.hasActive;}
 private cancelled=false;private local:LocalExecutor;
 constructor(private rpc:RpcClient|undefined,private log:(kind:string,text:string)=>void,private beforeChecks:()=>Promise<void>=async()=>{},approveForce?:ForceApproval){this.local=new LocalExecutor(approveForce);}
 async run(task:Task,cwd:string):Promise<TestResult[]> {
  const current=discoverPlan(cwd,Boolean(task.directWrite));if(task.directWrite){task.approvedPlan=current;task.planHash=current.fingerprint;}if(!task.approvedPlan||current.fingerprint!==task.approvedPlan.fingerprint)throw Error('Test yapılandırması değişti; yeni komut onayı gerekli.');
  if(this.cancelled)throw Error('Testler kullanıcı tarafından durduruldu.');
  await this.beforeChecks();
  const results:TestResult[]=[];
  for(const item of task.approvedPlan.commands){
   if(this.cancelled)throw Error('Testler kullanıcı tarafından durduruldu.');
   const at=new Date().toISOString();if(!item.valid){results.push({name:item.name,passed:false,status:'skipped',detail:item.reason,at,attempt:task.fixAttempts??0});continue;}
   if(Date.now()>=(task.deadline??0))throw Error('Maksimum çalışma süresi doldu.');
   this.processId=`test-${task.id}-${task.fixAttempts??0}-${results.length}`;
   const command=task.directWrite&&item.runtime==='npm'?await npmCommand(item.argv.slice(1)):task.directWrite&&item.runtime==='native'?[...item.argv]:[await nodeExecutable(),...item.argv.slice(1)];
   if(task.directWrite){
    this.processId='local-'+this.processId;
    if(command.includes('--project=echo-director-chromium'))command.splice(command.indexOf('--project=echo-director-chromium'),1);
    this.log('test',`${item.name}: ${command.join(' ')}`);const started=Date.now();
    let testEnvironment:TestEnvironment|undefined;
    try{const directory=item.cwd?safePath(cwd,item.cwd):cwd;testEnvironment=await prepareTestEnvironment(directory,task.runPath,command,text=>this.log('test',text));if(this.cancelled)throw Error('Testler kullanıcı tarafından durduruldu.');const result=await this.local.run(command,directory,Math.min(300000,(task.deadline??Date.now())-Date.now()),text=>this.log('test',text),testEnvironment.env);results.push({name:item.name,passed:result.exitCode===0,status:result.exitCode===0?'passed':'failed',exitCode:result.exitCode,detail:redact((result.stdout??'')+(result.stderr??''))||`Çıkış kodu: ${result.exitCode}. Canlı çıktı günlükte.`,at,durationMs:Date.now()-started,command:item.argv,attempt:task.fixAttempts??0});}
    catch(error){if(error instanceof CommandChildrenError){results.push({name:item.name,passed:false,status:'failed',exitCode:error.result.exitCode,detail:redact(error.result.stdout+error.result.stderr)+'\n'+error.message,at,command:item.argv,attempt:task.fixAttempts??0});throw new ValidationBlockedError(error.message,results);}if(error instanceof ValidationBlockedError){results.push({name:item.name,passed:false,status:'skipped',detail:error.message,at,command:item.argv,attempt:task.fixAttempts??0});throw new ValidationBlockedError(error.message,results);}if(this.local.hasActive)throw new ValidationBlockedError(String(error),results);results.push({name:item.name,passed:false,status:'failed',detail:redact(String(error)),at,attempt:task.fixAttempts??0});}finally{try{await testEnvironment?.close();}catch(error){results.push({name:item.name,passed:false,status:'failed',detail:'Test ortamı temizlenemedi: '+redact(String(error)),at,attempt:task.fixAttempts??0});}this.processId=null;}
    continue;
   }
   const viteConfig='echo-director.vite.config.mjs';
   if(item.name==='Production build'||item.name==='Chromium tests'){
    const configs=['vite.config.ts','vite.config.js','vite.config.mjs','vite.config.mts','vite.config.cjs','vite.config.cts'];
    const hasPostcss=fs.readdirSync(cwd).some(file=>/^(postcss\.config\.|\.postcssrc)/.test(file))||Boolean(JSON.parse(fs.readFileSync(path.join(cwd,'package.json'),'utf8')).postcss);
    const css=hasPostcss?'':',css:{postcss:{}}';
    const original=configs.find(file=>fs.existsSync(path.join(cwd,file)));
    fs.writeFileSync(safePath(cwd,viteConfig),original?`import {mergeConfig} from 'vite'; import base from './${original}'; export default async env=>mergeConfig(typeof base==='function'?await base(env):await base,{resolve:{preserveSymlinks:true}${css}});`:`export default {resolve:{preserveSymlinks:true}${css}};`);
    if(item.name==='Production build')command.push('--config',viteConfig,'--configLoader','native');
   }
   // Electron's executable is not Node by default; official command sandbox receives an explicit Node-mode env.
   if(item.name==='Chromium tests'){
    const browserCache=safePath(cwd,'echo-director-browsers');
    const installed=process.env.PLAYWRIGHT_BROWSERS_PATH&&process.env.PLAYWRIGHT_BROWSERS_PATH!=='0'?process.env.PLAYWRIGHT_BROWSERS_PATH:path.join(process.env.LOCALAPPDATA??path.join(os.homedir(),'.cache'),'ms-playwright');
    if(fs.existsSync(path.join(cwd,'node_modules/@playwright/test/cli.js'))&&fs.existsSync(installed)){fs.mkdirSync(browserCache,{recursive:true});for(const entry of fs.readdirSync(installed))if(/^(chromium(?:_headless_shell)?|ffmpeg|winldd)-[0-9]+$/.test(entry)&&!fs.existsSync(path.join(browserCache,entry)))fs.cpSync(path.join(installed,entry),path.join(browserCache,entry),{recursive:true});}
    const config=item.argv[item.argv.indexOf('--config')+1];
    const wrapper='echo-director.chromium.config.mjs';
    const tsconfig='echo-director.tsconfig.json';
    if(!fs.existsSync(path.join(cwd,'tsconfig.json'))&&!fs.existsSync(path.join(cwd,'jsconfig.json'))){fs.writeFileSync(safePath(cwd,tsconfig),'{}');command.push('--tsconfig',tsconfig);}
    const text=fs.readFileSync(safePath(cwd,config),'utf8'),port=text.match(/baseURL:\s*["']http:\/\/127\.0\.0\.1:(\d+)["']/)?.[1];
    if(!port){results.push({name:item.name,passed:false,status:'skipped',detail:'Yerel Chromium baseURL doğrulanamadı.',at,attempt:task.fixAttempts??0});continue;}
    const pkg=JSON.parse(fs.readFileSync(path.join(cwd,'package.json'),'utf8')),preview=config.includes('production');
    if(pkg.scripts?.[preview?'preview':'dev']!==`vite ${preview?'preview ':''}--host 127.0.0.1`){results.push({name:item.name,passed:false,status:'skipped',detail:'Bilinmeyen webServer komutu çalıştırılmadı.',at,attempt:task.fixAttempts??0});continue;}
    const destination=safePath(cwd,wrapper),temporary=destination+`.${Date.now()}.tmp`;
    fs.writeFileSync(temporary,`import base from './${config}';\nexport default {...base, webServer:{command:'node node_modules/vite/bin/vite.js ${preview?'preview ':''}--config ${viteConfig} --configLoader native --host 127.0.0.1 --port ${port} --strictPort',url:'http://127.0.0.1:${port}',reuseExistingServer:false}, projects:[{name:'echo-director-chromium',use:{...base.use,browserName:'chromium'}}]};\n`,{flag:'wx'});replaceAtomically(temporary,destination);
    command[command.indexOf('--config')+1]=wrapper;
   }
   const started=Date.now();this.log('test',`${item.name}: ${item.argv.join(' ')}`);
   try{if(!this.rpc)throw Error('İzole komut için Codex bağlantısı gerekli.');const result=await this.rpc.request('command/exec',{command,cwd,processId:this.processId,streamStdoutStderr:true,timeoutMs:Math.min(300000,(task.deadline??Date.now())-Date.now()),permissionProfile:item.name==='Chromium tests'?TEST_PROFILE:WRITE_PROFILE,env:{PLAYWRIGHT_BROWSERS_PATH:path.join(cwd,'echo-director-browsers'),NODE_OPTIONS:SANDBOX_NODE_OPTIONS,OPENAI_API_KEY:null,CODEX_API_KEY:null,CI:'1',TEMP:cwd,TMP:cwd,NODE_USE_ENV_PROXY:'1'}});results.push({name:item.name,passed:result.exitCode===0,status:result.exitCode===0?'passed':'failed',exitCode:result.exitCode,detail:redact((result.stdout??'')+(result.stderr??''))||`Çıkış kodu: ${result.exitCode}. Canlı çıktı görev günlüğünde.`,at,durationMs:Date.now()-started,command:item.argv,attempt:task.fixAttempts??0});}
   catch(error){results.push({name:item.name,passed:false,status:'failed',detail:redact(String(error)),at,durationMs:Date.now()-started,attempt:task.fixAttempts??0});}
   finally{this.processId=null;}
  }return results;
 }
 async stop(){this.cancelled=true;await this.local.stop();if(this.processId&&!this.processId.startsWith('local-'))try{await this.rpc?.request('command/exec/terminate',{processId:this.processId});}catch{this.rpc?.close();}}
}




