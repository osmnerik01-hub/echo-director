import {ImprovementMemory,type capabilityEvidence} from './improvement-memory.js';
import {availablePort,allocatePort,endpointPort,probe} from './port-gateway.js';
export const defaultWebStartupMs=180_000;
export {availablePort} from './port-gateway.js';
import {ProcessSupervisor,type ForceApproval,type ProcessAdapter,type OwnedProcess} from './process-supervisor.js';
import {safePath} from './workspace.js';
import {setTimeout as delay} from 'node:timers/promises';
import {RuntimeIncidents} from './runtime-incidents.js';
import {approveManagedProcesses} from './project-stop-approval.js';
import fs from 'node:fs';import path from 'node:path';import {spawn,execFile,type ChildProcess} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath} from 'node:url';import {randomUUID} from 'node:crypto';
import {nodeExecutable,safeEnvironment} from './rpc.js';import {npmCommand} from './local-executor.js';import {redact} from './store.js';import {assertLocalUrl,discoverLaunchProfiles,customLaunch,launchProfileSchema} from './launch-profiles.js';import {readHealingJson,writeHealingJson} from './healing-io.js';
import type {LaunchProfile,CustomLaunch,ProjectRunState,RunServiceState,RunLog} from '../src/shared.js';
const exec=promisify(execFile);
export async function resolveLaunchCommand(argv:string[],cwd=process.cwd()):Promise<{command:string[];verbatim?:boolean}>{
 const program=argv[0],args=argv.slice(1);
 if(/\.ps1$/i.test(program))return resolveLaunchCommand([process.platform==='win32'?'powershell.exe':'pwsh','-NoProfile','-NonInteractive',...(process.platform==='win32'?['-ExecutionPolicy','Bypass']:[]),'-File',path.resolve(cwd,program),...args],cwd);
 if(program==='node')return {command:[await nodeExecutable(),...args]};if(program==='npm')return {command:await npmCommand(args)};
 let executable=program;if(!path.isAbsolute(program)&&/[\\/]/.test(program)&&fs.existsSync(path.resolve(cwd,program)))executable=path.resolve(cwd,program);else if(!path.isAbsolute(program)){try{const reply=await exec(process.platform==='win32'?'where.exe':'which',[program],{windowsHide:true,timeout:5000,cwd});executable=reply.stdout.trim().split(/\r?\n/)[0]||program;}catch{throw Error('Çalıştırma aracı bulunamadı: '+program+'. Ortamı kurun veya özel komutta tam program yolunu belirtin.');}}
 if(process.platform==='win32'&&/\.(cmd|bat)$/i.test(executable)){if(/["%!\r\n\x00]/.test(executable)||args.some(arg=>/["%!\r\n\x00]/.test(arg)))throw Error('Batch komutunda tırnak / ortam genişletmesi yerine doğrudan program veya CLI dosyası kullanın.');const line='"'+[executable,...args].map(arg=>'"'+arg+'"').join(' ')+'"';return {command:[process.env.ComSpec??'C:\\Windows\\System32\\cmd.exe','/d','/s','/c',line],verbatim:true};}
 return {command:[executable,...args]};
}
export class ProjectRunner {
 private state:ProjectRunState={projectPath:'',status:'idle',debug:false,services:[],logs:[],message:'Bir çalıştırma profili seçin.'};private children=new Map<string,ChildProcess>();private timer:NodeJS.Timeout|undefined;private notifying:NodeJS.Timeout|undefined;private checking=false;private stopping:Promise<void>|undefined;private lastProfile:LaunchProfile|undefined;private writes:Promise<void>=Promise.resolve();private writeQueue='';private writeTimer:NodeJS.Timeout|undefined;private buffer=new Map<string,string>();
 private readyServices=new Set<string>();
 private projectSwitching=false;
 private supervisor:ProcessSupervisor;private incidents=new RuntimeIncidents();private registrations:Promise<unknown>[]=[];private recovery:Promise<void>;private registryStamp='';private recovering=false;private recoveryError:Error|undefined;
 constructor(private root:string,private changed:(state:ProjectRunState)=>void,private options:{approveForce?:ForceApproval;adapter?:ProcessAdapter;onCapabilityGap?:(evidence:ReturnType<typeof capabilityEvidence>)=>void;startupTimeoutMs?:number;graceMs?:number}={}){
  this.supervisor=new ProcessSupervisor(options.adapter,options.approveForce,options.graceMs);
  const saved=readHealingJson<{projectPath:string;records:OwnedProcess[]}>(this.registryFile(),{projectPath:'',records:[]});
  this.recovering=saved.records.length>0;
  this.recovery=(this.recovering?this.supervisor.recover(saved.records):Promise.resolve()).then(()=>{
   if(this.supervisor.records.length){const records=this.supervisor.records;this.state.id=records[0].session;this.state.profileName='Önceki oturumun kalan süreçleri';this.state.services=[...new Set(records.map(p=>p.service))].map(id=>{const p=records.find(p=>p.service===id)!;return {id,name:id,pid:p.pid,status:'running',command:redact(p.commandLine),cwd:p.cwd,identity:{birth:p.birth,executable:p.executable},ready:false,detail:'Önceki oturumdan kalan süreç kimliği doğrulandı.'};});this.state.projectPath=saved.projectPath;this.state.status='failed';this.state.message='Önceki oturumdan kalan süreçler kimlikleriyle doğrulandı. Yeni çalıştırma/derleme öncesi Durdur düğmesini kullanın.';}
  }).catch(error=>{this.recoveryError=Error('Önceki oturumun süreçleri doğrulanamadı: '+String(error));this.state.status='failed';this.state.message='Önceki süreç kaydı doğrulanamadı: '+String(error);}).finally(()=>{this.recovering=false;this.emit();});
 }
 private registryFile(){return path.join(this.root,'.echo-director/run-logs/active-processes.json');}
 private persistProcesses(){const value={projectPath:this.state.projectPath,records:this.supervisor.records},stamp=JSON.stringify(value);if(stamp!==this.registryStamp){writeHealingJson(this.registryFile(),value);this.registryStamp=stamp;}}

 async switchProject(directory:string){
  await this.recovery;if(this.projectSwitching)throw Error('Proje geçişi zaten sürüyor.');
  const target=fs.realpathSync(directory);if(!fs.statSync(target).isDirectory())throw Error('Proje klasörü bulunamadı.');if(target.toLowerCase()===this.state.projectPath.toLowerCase())return;
  this.projectSwitching=true;
  try{await this.stop();this.lastProfile=undefined;this.buffer.clear();this.registrations=[];this.incidents=new RuntimeIncidents();this.state={projectPath:target,status:'idle',debug:false,services:[],logs:[],message:'Yeni proje için bir çalıştırma profili seçin.'};this.persistProcesses();this.emit();}
  finally{this.projectSwitching=false;}
 }
 async prepareForBuild(project:string,approveForce?:ForceApproval){await this.recovery;if(this.recoveryError)throw this.recoveryError;if(path.resolve(project).toLowerCase()!==path.resolve(this.state.projectPath).toLowerCase())return;if(this.hasActive){this.log('Director','system','Derleme öncesi yönetilen uygulama durduruluyor; DLL kilitleri süreç kapanışıyla serbest bırakılacak.');await this.stop(approveForce);}}
 async requirePreview(){
  const state=this.snapshot();if(state.status!=='running'||!state.previewReady||!state.url)throw Error('Önizleme henüz doğrulanmadı. Süreç sahipliği, sağlık kontrolü ve sayfa yanıtı bekleniyor.');
  const url=assertLocalUrl(state.url),service=[...state.services].reverse().find(service=>service.url&&assertLocalUrl(service.url)===url);
  if(!service)throw Error('Önizleme servisi bulunamadı.');
  const isCurrent=()=>!this.projectSwitching&&this.state.id===state.id&&!['stopping','stopped','failed'].includes(this.state.status)&&this.state.services.some(s=>s.id===service.id&&s.status==='running'&&s.url&&assertLocalUrl(s.url)===url);
  const health=service.healthUrl??url;
  const [pageCode,healthCode]=await Promise.all([probe(url),health===url?Promise.resolve(undefined):probe(health)]);
  if(!isCurrent())throw Error('Önizleme oturumu değişti.');
  const owned=await this.supervisor.ownsPort(service.id,endpointPort(url),new URL(url).hostname);
  if(!isCurrent())throw Error('Önizleme oturumu değişti.');
  if(!owned)throw Error('Önizleme portunun süreç sahipliği değişti. Bağlantı açılmadı.');
  const accepted=(code?:number)=>code!==undefined&&(code<400||code===401||code===403);
  if(!accepted(pageCode)||health!==url&&!accepted(healthCode))throw Error('Önizleme sayfası şu anda yanıt vermiyor; uygulama günlüklerini kontrol edin.');
  return url;
 }

 snapshot():ProjectRunState{return {...this.state,services:this.state.services.map(service=>({...service})),logs:this.state.logs.slice(-160),incidents:this.incidents.snapshot()};}
 get hasActive(){return this.recovering||this.children.size>0||this.supervisor.records.length>0||this.state.status==='starting';}
 get ownedProcesses(){return this.supervisor.records;}
 private configFile(){return path.join(this.root,'.echo-director/data/launch-profiles.json');}
 profiles(directory:string){const custom=readHealingJson<Record<string,unknown[]>>(this.configFile(),{})[path.resolve(directory).toLowerCase()]??[];const profiles=[...custom.map(profile=>launchProfileSchema.parse(profile)),...discoverLaunchProfiles(directory)];if(directory&&fs.existsSync(directory)){const evidence=new ImprovementMemory(this.root).observe(directory,profiles);if(!profiles.length)this.options.onCapabilityGap?.(evidence);}return profiles;}
 saveProfile(directory:string,input:CustomLaunch){const file=this.configFile(),all=readHealingJson<Record<string,LaunchProfile[]>>(file,{}),key=path.resolve(directory).toLowerCase(),profile=customLaunch(input);all[key]=[profile,...(all[key]??[]).filter(item=>item.id!==profile.id)].slice(0,20);writeHealingJson(file,all);return this.profiles(directory);}
 deleteProfile(directory:string,id:string){const file=this.configFile(),all=readHealingJson<Record<string,LaunchProfile[]>>(file,{}),key=path.resolve(directory).toLowerCase();all[key]=(all[key]??[]).filter(profile=>profile.id!==id);writeHealingJson(file,all);return this.profiles(directory);}
 private emit(){if(this.notifying)return;this.notifying=setTimeout(()=>{this.notifying=undefined;this.changed(this.snapshot());},150);}
 private log(service:string,kind:RunLog['kind'],message:string){for(const text of message.replace(/\x1b\[[0-9;]*[a-zA-Z]/g,'').split(/\r?\n/).filter(Boolean)){const log:RunLog={at:new Date().toISOString(),service,kind,text:redact(text).slice(0,6000)};this.state.logs.push(log);this.writeQueue+=JSON.stringify(log)+'\n';}if(this.state.logs.length>1000)this.state.logs.splice(0,this.state.logs.length-1000);if(!this.writeTimer)this.writeTimer=setTimeout(()=>{this.writeTimer=undefined;this.flushLog();},400);this.emit();}
 private flushLog(){const text=this.writeQueue,file=this.state.logFile;this.writeQueue='';if(text&&file)this.writes=this.writes.then(()=>fs.promises.appendFile(file,text)).catch(error=>{this.state.message='Günlük dosyası yazılamadı: '+redact(String(error));this.emit();});return this.writes;}
 browserLog(message:string){this.log('Önizleme','browser',message);if(/(?:\berror\b|hydration|hydrated|mismatch|failed|uncaught|yüklenemedi)/i.test(message))this.incidents.report({kind:'browser',service:'Önizleme',detail:redact(message).slice(0,2000),action:'Aynı sayfada yeniden doğrulama ve hedefli kod incelemesi gerekli.'});}
 async start(directory:string,id:string,debug=false,taskId?:string){await this.recovery;if(this.projectSwitching)throw Error('Proje geçişi sürüyor; tamamlanınca uygulamayı başlatın.');if(this.recoveryError)throw this.recoveryError;if(this.hasActive)throw Error('Önce çalışan oturumu durdurun veya yeniden başlatın.');const profile=this.profiles(directory).find(profile=>profile.id===id);if(!profile)throw Error('Çalıştırma profili değişti; profilleri yenileyin.');this.flushLog();const session=randomUUID(),folder=path.join(this.root,'.echo-director/run-logs');fs.mkdirSync(folder,{recursive:true});this.buffer.clear();this.readyServices.clear();this.incidents=new RuntimeIncidents();this.registrations=[];this.state={id:session,projectPath:fs.realpathSync(directory),profileId:id,profileName:profile.name,kind:profile.kind,status:'starting',debug,startedAt:new Date().toISOString(),services:[],logs:[],logFile:path.join(folder,session+'.jsonl'),message:'Çalıştırma ortamı hazırlanıyor.'};fs.writeFileSync(this.state.logFile!,'');this.lastProfile=profile;this.emit();void this.boot(session,profile,taskId).catch(async error=>{if(this.state.id!==session)return;this.state.status='failed';this.state.message=redact(String(error));this.log('Director','system',String(error));this.incidents.report({kind:(error as NodeJS.ErrnoException).code==='EADDRINUSE'?'port':'startup',service:'Director',code:(error as NodeJS.ErrnoException).code,detail:redact(String(error))});try{await this.killChildren(approveManagedProcesses);}catch(stopError){this.log('Director','system',String(stopError));}});}
 private async boot(session:string,profile:LaunchProfile,taskId?:string){const project=this.state.projectPath,node=await nodeExecutable(),urls=new Map<string,string>(),ports=new Map<string,number>();for(const service of profile.services){let port=service.port??(service.url&&!service.url.includes('{port}')?Number(new URL(service.url).port)||(service.url.startsWith('https:')?443:80):undefined);port=await allocatePort(port,ports.values());ports.set(service.id,port);if(service.url)urls.set(service.id,service.url.replaceAll('{port}',String(port)));}const replace=(value:string,port:number,debugPort?:number)=>value.replaceAll('{project}',project).replaceAll('{node}',node).replaceAll('{staticServer}',fileURLToPath(new URL('./static-preview.js',import.meta.url))).replaceAll('{port}',String(port)).replaceAll('{debugPort}',String(debugPort??'')).replace(/\{url:([^}]+)\}/g,(_all,id)=>{const url=urls.get(id);if(!url)throw Error('Bağımlı servis adresi bulunamadı: '+id);return url;});
  for(const service of profile.services){if(session!==this.state.id||this.state.status==='stopping'||this.state.status==='stopped')return;const cwd=path.resolve(project,service.cwd),port=ports.get(service.id)!,debugPort=this.state.debug&&service.debug?await availablePort():undefined;let argv=service.argv.map(arg=>replace(arg,port,debugPort));if(this.state.debug&&service.debugArgv)argv=service.debugArgv.map(arg=>replace(arg,port,debugPort));else if(this.state.debug&&service.debug==='python'){const packageFile=path.join(path.dirname(argv[0]),'../Lib/site-packages/debugpy/__init__.py');if(fs.existsSync(packageFile))argv=[argv[0],'-m','debugpy','--listen','127.0.0.1:'+debugPort,...argv.slice(1)];else this.log(service.name,'system','debugpy bulunamadı; uygulama normal çalışacak. Python kesme noktaları için seçili Python ortamına debugpy kurabilirsiniz.');}
   if(!fs.existsSync(cwd)||!fs.statSync(cwd).isDirectory())throw Error('Çalıştırma klasörü bulunamadı: '+cwd);const resolved=await resolveLaunchCommand(argv,cwd);if(session!==this.state.id||['stopping','stopped'].includes(this.state.status))return;const url=urls.get(service.id),healthUrl=service.healthUrl?replace(service.healthUrl,port):undefined;if(url)assertLocalUrl(url);if(healthUrl)assertLocalUrl(healthUrl);const view:RunServiceState={id:service.id,name:service.name,status:'starting',command:redact(argv.join(' ')),cwd,ready:false,previewReady:false,startedAt:new Date().toISOString(),url,healthUrl,debugPort:this.state.debug&&service.debugArgv?debugPort:argv.includes('debugpy')?debugPort:undefined,detail:service.kind==='web'?'HTTP yanıtı bekleniyor.':'Süreç başlatılıyor.'};this.state.services.push(view);
   const env=safeEnvironment();delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;Object.assign(env,Object.fromEntries(Object.entries(service.env??{}).map(([key,value])=>[key,replace(value,port,debugPort)])));
   const detached=process.platform==='win32'&&!/^powershell(?:\.exe)?$/i.test(path.basename(resolved.command[0]));
   const launchedAt=Date.now(),child=spawn(resolved.command[0],resolved.command.slice(1),{cwd,env,detached,windowsHide:service.kind!=='desktop',windowsVerbatimArguments:resolved.verbatim,stdio:['ignore','pipe','pipe']});this.children.set(service.id,child);this.log(service.name,'system','Başlatılıyor: '+view.command+' · '+cwd);
   const output=(kind:'stdout'|'stderr',chunk:Buffer|string)=>{if(session!==this.state.id)return;const key=service.id+kind,text=(this.buffer.get(key)??'')+chunk.toString().replace(/\r(?!\n)/g,'\n'),lines=text.split(/\r?\n/);this.buffer.set(key,lines.pop()?.slice(-12000)??'');for(const line of lines){this.log(service.name,kind,line);if(service.urlFromOutput||/Now listening on:/i.test(line)){const found=line.match(/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?[^\s\x1b]*/)?.[0];if(found)try{view.observedUrl=assertLocalUrl(found);if(new URL(view.observedUrl).port===new URL(view.url!).port){view.url=view.observedUrl;urls.set(service.id,view.url);}else this.incidents.report({kind:'port',service:service.id,code:'WRONG_PORT',detail:'Başlangıç çıktısı '+view.observedUrl+' bildiriyor; beklenen adres '+view.url+'.',action:'Profil, gateway ve bağımlı servis adresleri tek port yapılandırmasını kullanmalı.'});}catch{}}}};
   child.stdout?.setEncoding('utf8');child.stderr?.setEncoding('utf8');child.stdout?.on('data',chunk=>output('stdout',chunk));child.stderr?.on('data',chunk=>output('stderr',chunk));child.once('spawn',()=>{view.pid=child.pid;if(child.pid){const registration=this.supervisor.register(child.pid,{session,service:service.id,cwd,taskId},{executable:resolved.command[0],after:launchedAt,before:Date.now(),consoleGroup:detached,active:()=>child.exitCode===null&&child.signalCode===null}).then(identity=>{view.identity={birth:identity.birth,executable:identity.executable};this.persistProcesses();}).catch(error=>{if(child.exitCode===null){view.detail=String(error);view.status='failed';this.state.status='failed';this.state.message=view.detail;this.incidents.report({kind:'startup',service:service.id,code:'IDENTITY',detail:view.detail});}});this.registrations.push(registration);}view.status='running';view.detail=service.kind==='web'?'Süreç başladı; HTTP yanıtı bekleniyor.':service.kind==='desktop'?'Süreç çalışıyor; uygulama kendi penceresini yönetir.':'Süreç çalışıyor; çıktılar konsolda.';view.ready=service.kind!=='web';this.emit();});child.once('error',error=>{if(this.state.id!==session)return;this.children.delete(service.id);view.status='failed';view.detail=redact(error.message);this.state.status='failed';this.state.message=service.name+' başlatılamadı.';this.log(service.name,'stderr',error.message);});child.once('exit',(code,signal)=>{if(this.state.id!==session)return;this.children.delete(service.id);view.exitCode=code;view.ready=false;view.previewReady=false;this.state.previewReady=false;void this.supervisor.refresh().catch(error=>this.log('Director','system',String(error)));const stopped=['stopping','stopped'].includes(this.state.status);view.status=stopped||code===0?'exited':'failed';view.detail=stopped?'Durduruldu.':`Süreç kapandı (${code??signal}).`;for(const kind of ['stdout','stderr'] as const){const key=service.id+kind,tail=this.buffer.get(key);if(tail)this.log(service.name,kind,tail);this.buffer.delete(key);}this.log(service.name,'system',view.detail);if(!stopped){if(code!==0||service.kind==='web'){this.incidents.report({kind:'exit',service:service.id,code:code??String(signal),detail:view.detail,action:'Çıkış kaydı ve ilgili başlangıç/derleme çıktısı incelenmeli.'});this.state.status='failed';this.state.message=service.name+' kapandı; konsol çıktısını inceleyin.';}else if(!this.children.size){this.state.status='stopped';this.state.endedAt=new Date().toISOString();this.state.message='Çalıştırma komutu tamamlandı.';}}this.emit();});
  }
  this.state.url=[...profile.services].reverse().map(service=>urls.get(service.id)).find(Boolean);this.state.message='Süreçler başladı; web servislerinin yanıtı kontrol ediliyor.';if(this.timer)clearInterval(this.timer);this.timer=setInterval(()=>{void this.health(session).catch(error=>this.healthFailure(error));},1000);void this.health(session).catch(error=>this.healthFailure(error));this.emit();
 }
 private healthFailure(error:unknown){this.state.status='failed';this.state.previewReady=false;this.state.message='Süreç/bağlantı doğrulanamadı: '+redact(String(error));this.incidents.report({kind:'startup',service:'Director',code:'DIAGNOSTIC',detail:this.state.message});this.emit();}
 private async health(session:string){
  if(this.checking||this.state.id!==session||['stopped','stopping','failed'].includes(this.state.status))return;
  this.checking=true;
  try{
   await Promise.all(this.registrations);const inventory=await this.supervisor.refresh();this.persistProcesses();
   this.state.processes=this.supervisor.records.filter(item=>item.session===session).map(item=>({pid:item.pid,parentPid:item.parentPid,name:path.basename(item.executable),service:item.service,ports:[...new Set(inventory.listeners.filter(port=>port.pid===item.pid).map(port=>port.port))]}));
   await Promise.all(this.state.services.filter(service=>service.status==='running'&&service.url).map(async service=>{
    const owned=this.supervisor.ownsPortIn(service.id,endpointPort(service.url!),inventory,new URL(service.url!).hostname);
    const health=service.healthUrl??service.url!;
    const healthOwned=health===service.url?owned:this.supervisor.ownsPortIn(service.id,endpointPort(health),inventory,new URL(health).hostname);
    const [code,page]=await Promise.all([healthOwned?probe(health):undefined,owned?probe(service.url!):undefined]);
    if(this.state.id!==session||['stopped','stopping','failed'].includes(this.state.status))return;
    const accepted=(status?:number)=>status!==undefined&&(status<400||status===401||status===403);
    service.httpStatus=code;service.previewStatus=page;service.ready=accepted(code);if(service.ready)this.readyServices.add(service.id);service.previewReady=service.ready&&accepted(page);
    service.detail=!owned?'Beklenen portta bu oturuma ait dinleyici doğrulanmadı.':`HTTP ${code??'yanıt yok'}${service.healthUrl?' · sağlık kontrolü':''} · sayfa ${page??'yanıt yok'}`;
    if(code!==undefined&&!accepted(code))this.incidents.report({kind:'http',service:service.id,code,detail:service.detail});
    if(service.ready)this.incidents.resolve('http',service.id);
    if(!service.ready&&!this.readyServices.has(service.id)&&Date.now()-Date.parse(service.startedAt!)>(this.lastProfile?.services.find(item=>item.id===service.id)?.startupTimeoutMs??this.options.startupTimeoutMs??defaultWebStartupMs)){
     this.state.status='failed';this.state.message=service.name+' başlangıç süresi doldu. '+service.detail;
     this.incidents.report({kind:'startup',service:service.id,code:'TIMEOUT',detail:this.state.message,action:'Süreç ve port kanıtı kaydedildi. Komut/port yapılandırmasını inceleyin; otomatik tekrar yapılmadı.'});
    }
   }));
   if(this.state.id!==session||['stopped','stopping','failed'].includes(this.state.status))return;
   const target=[...this.state.services].reverse().find(service=>service.url);
   this.state.url=target?.url;this.state.previewReady=Boolean(target?.previewReady);
   if(this.state.services.length&&this.state.services.every(service=>service.ready)){
    this.state.status='running';new ImprovementMemory(this.root).verified(this.state.projectPath,this.state.profileId!);this.state.message=this.state.previewReady||!target?'Uygulama çalışıyor. Süreçler ve bağlantılar doğrulandı.':'Sağlık kontrolü başarılı; önizleme sayfası henüz geçerli yanıt vermiyor.';
   }else{this.state.status='starting';this.state.message='Süreç sahipliği ve servislerin hazır yanıtı bekleniyor.';}
   this.emit();
  }finally{this.checking=false;this.emit();}
 }
 private async requestGracefulShutdown(){
  for(const service of this.lastProfile?.services??[]){
   if(!service.shutdownFile)continue;
   const child=this.children.get(service.id);
   const owned=this.supervisor.records.find(item=>item.pid===child?.pid&&item.session===this.state.id);
   if(!child||!owned)continue;
   try{
    const file=safePath(this.state.projectPath,service.shutdownFile);
    const ownerFile=safePath(this.state.projectPath,path.posix.join(path.posix.dirname(service.shutdownFile),'owner.json'));
    const owner=readHealingJson<{pid?:number;started?:string}>(ownerFile,{});
    if(owner.pid!==owned.pid||owner.started!==owned.birth||fs.existsSync(file))continue;
    writeHealingJson(file,{action:'shutdown',services:[]});
    this.log(service.name,'system','Başlatıcıdan kontrollü kapanış istendi.');
    const deadline=Date.now()+35000;
    while(child.exitCode===null&&child.signalCode===null&&Date.now()<deadline)await delay(150);
   }catch(error){this.log(service.name,'system','Kontrollü kapanış isteği verilemedi: '+redact(String(error)));}
  }
 }
 private async killChildren(approveForce?:ForceApproval){await Promise.all(this.registrations);const unknown=[...this.children.values()].filter(child=>child.pid&&child.exitCode===null&&child.signalCode===null&&!this.supervisor.records.some(p=>p.pid===child.pid));if(unknown.length)throw Error('Canlı sürecin kimliği doğrulanamadı; kapanmış sayılmadı ve yeni derleme başlatılmadı. PID: '+unknown.map(p=>p.pid).join(', '));await this.recovery;if(this.recoveryError)throw this.recoveryError;if(!this.children.size&&!this.supervisor.records.length)return;try{await this.requestGracefulShutdown();await this.supervisor.stop(approveForce);}finally{this.persistProcesses();}this.children.clear();}
 async stop(approveForce?:ForceApproval){if(this.stopping)return this.stopping;this.stopping=(async()=>{if(this.timer)clearInterval(this.timer);this.state.status='stopping';this.emit();try{await this.killChildren(approveForce);}catch(error){this.state.status='failed';this.state.previewReady=false;this.state.message=redact(String(error));this.incidents.report({kind:'shutdown',service:'Director',detail:this.state.message});this.emit();throw error;}this.state.previewReady=false;this.state.status='stopped';this.state.processes=[];this.state.endedAt=new Date().toISOString();this.state.services=this.state.services.map(service=>({...service,status:service.status==='failed'?'failed':'exited',ready:false,detail:'Durduruldu.'}));this.state.message='Bu oturumun başlattığı süreçler durduruldu.';this.log('Director','system',this.state.message);if(this.writeTimer)clearTimeout(this.writeTimer);this.writeTimer=undefined;await this.flushLog();this.emit();})().finally(()=>{this.stopping=undefined;});return this.stopping;}
 async restart(){const profile=this.lastProfile,project=this.state.projectPath,debug=this.state.debug;if(!profile)throw Error('Yeniden başlatılacak oturum yok.');await this.stop();await this.start(project,profile.id,debug);}
}
