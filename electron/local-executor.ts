import {randomUUID} from 'node:crypto';
import {ProcessSupervisor,WindowsProcessAdapter,type ForceApproval,type OwnedProcess} from './process-supervisor.js';
import {approveValidationProcesses} from './project-stop-approval.js';
import {isDotnetValidation,validationEnvironment,projectDotnetApplications,ValidationBlockedError} from './dotnet-validation.js';
import { spawn,type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { nodeExecutable,safeEnvironment } from './rpc.js';
export interface LocalCommandResult {exitCode:number;stdout:string;stderr:string}
export class CommandChildrenError extends Error {
 constructor(public readonly result:LocalCommandResult,public readonly processes:OwnedProcess[]){super('Komut çıkış kodu '+result.exitCode+'; kapanışı doğrulanmamış alt süreçler: '+processes.map(p=>p.pid+' ('+path.basename(p.executable)+')').join(', ')+'. Gerçek komut çıktısı korundu.');this.name='CommandChildrenError';}
}
export class LocalExecutor {
 private child:ChildProcess|null=null;
 private supervisor:ProcessSupervisor;
 private registration:Promise<void>=Promise.resolve();
 private monitoring:NodeJS.Timeout|undefined;
 private stopping:Promise<void>|undefined;
 constructor(approveForce:ForceApproval=approveValidationProcesses){this.supervisor=new ProcessSupervisor(undefined,approveForce);}
 get hasActive(){return Boolean(this.child)||this.supervisor.records.length>0;}
 async run(command:string[],cwd:string,timeoutMs:number,output:(text:string)=>void,environment:Record<string,string>={}){
  if(this.hasActive)throw Error('Önceki test süreci kapanmadı. Yeni komut başlatılmadı.');
  if(process.platform==='win32'&&isDotnetValidation(command)&&command[1]!=='restore'&&!command.includes('--no-build')){
   const applications=projectDotnetApplications(cwd,(await new WindowsProcessAdapter().inventory()).processes);
   if(applications.length)throw new ValidationBlockedError('Derleme başlatılmadı: projeye ait çalışan uygulamalar DLL dosyalarını kilitleyebilir. PID: '+applications.map(p=>p.pid).join(', ')+'. Director dışında başlatılmış oturumu kendi başlatıcısından durdurun; ardından yalnız kontrolleri yeniden çalıştırın. Kaynak kodunu tekrar geliştirmek gerekmiyor.');
  }
  const env={...safeEnvironment(),...environment,...validationEnvironment(command)};delete env.NODE_OPTIONS;delete env.OPENAI_API_KEY;delete env.CODEX_API_KEY;env.CI='1';
  return await new Promise<{exitCode:number;stdout:string;stderr:string}>((resolve,reject)=>{
   let stdout='',stderr='',timedOut=false;
   const launchedAt=Date.now(),child=spawn(command[0],command.slice(1),{cwd,env,detached:process.platform==='win32',windowsHide:true,stdio:['ignore','pipe','pipe']});this.child=child;
   child.once('spawn',()=>{
    this.registration=this.supervisor.register(child.pid!,{session:randomUUID(),service:'validation',cwd},{executable:command[0],after:launchedAt,before:Date.now(),active:()=>child.exitCode===null&&child.signalCode===null}).then(()=>{}).catch(error=>{if(child.exitCode===null)throw error;});
    void this.registration.catch(error=>{output('Süreç kimliği doğrulanamadı: '+String(error));});
    this.monitoring=setInterval(()=>{void this.supervisor.refresh().catch(error=>output('Süreç tanılama hatası: '+String(error)));},2000);
   });
   const timer=setTimeout(()=>{timedOut=true;void this.stop().catch(reject);},Math.max(1,timeoutMs));
   child.stdout!.setEncoding('utf8');child.stderr!.setEncoding('utf8');
   child.stdout!.on('data',(text:string)=>{stdout=(stdout+text).slice(-64000);output(text);});child.stderr!.on('data',(text:string)=>{stderr=(stderr+text).slice(-64000);output(text);});
   child.once('error',error=>{clearTimeout(timer);clearInterval(this.monitoring);if(this.child===child)this.child=null;reject(error);});
   child.once('close',code=>{clearTimeout(timer);clearInterval(this.monitoring);if(this.child===child)this.child=null;void (async()=>{const result={exitCode:timedOut?124:code??130,stdout,stderr};try{await this.registration;await this.supervisor.refresh();if(this.supervisor.records.length){const until=Date.now()+1500;while(this.supervisor.records.length&&Date.now()<until){await new Promise(r=>setTimeout(r,150));await this.supervisor.refresh();}if(this.supervisor.records.length)throw new CommandChildrenError(result,this.supervisor.records);}resolve(result);}catch(error){reject(error);}})();});
  });
 }
 async stop(){
  if(this.stopping)return this.stopping;
  if(!this.hasActive)return;
  this.stopping=(async()=>{await this.registration;await this.supervisor.stop();clearInterval(this.monitoring);})().finally(()=>{this.stopping=undefined;});
  return this.stopping;
 }
}

export async function npmCommand(args:string[]){
 const node=await nodeExecutable();const candidates=[path.join(path.dirname(node),'node_modules/npm/bin/npm-cli.js'),path.join(process.env.APPDATA??'','npm/node_modules/npm/bin/npm-cli.js')];
 const cli=candidates.find(file=>fs.existsSync(file));if(!cli)throw Error('npm çalışma zamanı bulunamadı. Node.js/npm kurulumunu kontrol edin.');return [node,cli,...args];
}
