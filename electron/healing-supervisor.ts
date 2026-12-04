import {finishHealingProgress} from './healing-progress.js';
import {ImprovementMemory} from './improvement-memory.js';
import path from 'node:path';import {spawn,execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readHealingJson,writeHealingJson,processAlive,type HealingConfig,type HealingHeartbeat,type SupervisorStatus} from './healing-io.js';
import {prepareRepair,repairCommand,activateRepair,rollbackRepair,isRepairWaitError,type RepairRequest,type RepairResult} from './healing-repair.js';
export interface HealingLedger {handled:string[];repairs:number[];fingerprints:Record<string,number>;restarts:number[]}
export function repairAllowed(ledger:HealingLedger,fingerprint:string,now=Date.now()){return ledger.repairs.filter(at=>now-at<3600000).length<2&&(!ledger.fingerprints[fingerprint]||now-ledger.fingerprints[fingerprint]>=30*60000);}
export function heartbeatAction(heartbeat:HealingHeartbeat|null,config:HealingConfig,now=Date.now(),alive=heartbeat?processAlive(heartbeat.pid):false){if(!config.enabled||!heartbeat||heartbeat.nonce!==config.nonce||heartbeat.intentionalStop)return 'stop';if(!alive)return 'restart';if(now-heartbeat.at>60000)return 'hung';return 'watch';}
export function activationOutcome(beat:HealingHeartbeat,version:string,started:number,now=Date.now(),alive=processAlive(beat.pid)){
 if(beat.version===version&&beat.rendererReady&&alive&&now-beat.at<10000&&now-started>15000)return 'healthy';
 return now-started>60000?'rollback':'wait';
}
export async function supervise(root:string){
 const home=path.join(root,'.self-heal'),configFile=path.join(home,'config.json'),beatFile=path.join(home,'heartbeat.json');
 let config=readHealingJson<HealingConfig|null>(configFile,null);if(!config?.enabled)return;
 const existing=readHealingJson<SupervisorStatus|null>(path.join(home,'supervisor-status.json'),null);if(existing?.pid&&existing.pid!==process.pid&&processAlive(existing.pid))return;
 let ledger=readHealingJson<HealingLedger>(path.join(home,'ledger.json'),{handled:[],repairs:[],fingerprints:{},restarts:[]});
 const activationFile=path.join(home,'activation.json');
 let repairing=false,pending=readHealingJson<{pending?:boolean;result?:RepairResult}>(activationFile,{}).result,activationAt=Date.now(),launchAt=0;
 let active:{id:string;abort:AbortController}|undefined;
 const workControl=()=>readHealingJson<{paused?:boolean;cancelId?:string}>(path.join(home,'work-control.json'),{});
 if(!readHealingJson<{pending?:boolean}>(activationFile,{}).pending)pending=undefined;
 const save=()=>writeHealingJson(path.join(home,'ledger.json'),ledger);
 const status=(phase:SupervisorStatus['phase'],summary:string,requestId?:string)=>writeHealingJson(path.join(home,'supervisor-status.json'),{phase,summary,at:new Date().toISOString(),pid:process.pid,repairs:ledger.repairs.length,requestId});
 const launch=(resume:boolean)=>{launchAt=Date.now();const child=spawn(config!.executable,[...config!.args,'--self-heal-recovered',...(resume?['--self-heal-resume']:[])],{detached:true,stdio:'ignore',windowsHide:false,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined}});child.on('error',e=>status('attention','Director yeniden açılamadı: '+e.message));child.unref();};
 const terminate=async(pid:number)=>{if(pid===process.pid||pid<1)return;if(process.platform==='win32')await new Promise<void>(resolve=>execFile('taskkill',['/PID',String(pid),'/T','/F'],{windowsHide:true},()=>resolve()));else{try{process.kill(pid,'SIGKILL');}catch{}}};
 status('watching','Kendini iyileştir modu izliyor.');
 const timer=setInterval(()=>{void tick().catch(error=>status('attention',String(error)));},3000);
 async function tick(){
  config=readHealingJson<HealingConfig|null>(configFile,null);if(!config?.enabled){active?.abort.abort(Error('DIRECTOR_WORK_CANCELLED'));clearInterval(timer);return;}
  const beat=readHealingJson<HealingHeartbeat|null>(beatFile,null);if(!beat||beat.nonce!==config.nonce)return;
  const stopped=readHealingJson<{at?:number}>(path.join(home,`stop-${config.nonce}-${beat.pid}.json`),{});
  if(beat.intentionalStop||(stopped.at??0)>=beat.at){clearInterval(timer);writeHealingJson(path.join(home,'control.json'),{});return;}
  if(pending){
   if(beat.version!==pending.version&&beat.busy&&Date.now()-beat.at<15000&&processAlive(beat.pid)){activationAt=Date.now();return;}
   const outcome=activationOutcome(beat,pending.version,activationAt);
   if(outcome==='healthy'){finishHealingProgress(root,'completed','Yeni Director sürümü sağlıklı açıldı. Profilin gerçek projede çalıştırılması ayrı doğrulanır.');if(pending.capabilityKey)new ImprovementMemory(root).activated(pending.capabilityKey);writeHealingJson(activationFile,{pending:false,result:pending});status('watching','Onarılmış sürüm açıldı ve arayüz hazır. Önceki sürüm geri dönüş için saklanıyor.');pending=undefined;return;}
   if(outcome==='rollback'){finishHealingProgress(root,'failed','Yeni sürüm sağlıklı açılamadı; önceki çalışan sürüme dönüldü.');rollbackRepair(root,pending.previous);writeHealingJson(activationFile,{pending:false,rolledBack:true,result:pending});writeHealingJson(path.join(home,'control.json'),{});if(processAlive(beat.pid))await terminate(beat.pid);pending=undefined;status('attention','Yeni sürüm sağlıklı açılamadı; önceki çalışan sürüme dönüldü.');launch(false);}return;
  }
  const control=readHealingJson<{restart?:boolean;resume?:boolean;rollback?:RepairResult}|null>(path.join(home,'control.json'),null);
  if(control?.restart){
   if(!processAlive(beat.pid)){
    if(control.rollback){
     pending=control.rollback;activationAt=Date.now();
     writeHealingJson(activationFile,{pending:true,result:pending});
     activateRepair(root,pending);
     status('activating','Önceki kayıtlı Director sürümü açılıyor.');
    }
    writeHealingJson(path.join(home,'control.json'),{});launch(Boolean(control.resume));
   }
   return;
  }
  const action=heartbeatAction(beat,config);
  if((action==='restart'||action==='hung')&&!repairing&&Date.now()-launchAt>60000){
   ledger.restarts=ledger.restarts.filter(at=>Date.now()-at<10*60000);
   if(ledger.restarts.length>=2){status('attention','Tekrarlanan çökme algılandı; yeniden başlatma döngüsü durduruldu.');
    const request:RepairRequest={id:'crash-'+config.nonce,at:new Date().toISOString(),fingerprint:'repeated-crash',source:'main-crash',message:'Director tekrar tekrar çöküyor. '+readHealingJson<{message?:string}>(path.join(home,'last-error.json'),{}).message,resume:beat.automaticRunning};writeHealingJson(path.join(home,'request.json'),request);
   }else{ledger.restarts.push(Date.now());save();if(action==='hung')await terminate(beat.pid);status('watching','Çökme veya yanıt vermeyen ana süreç kurtarılıyor; ilerleme kaydı korunuyor.');launch(beat.automaticRunning);return;}
  }
  const request=readHealingJson<RepairRequest|null>(path.join(home,'request.json'),null);
  const work=workControl();
  if(active&&active.id===work.cancelId)active.abort.abort(Error('DIRECTOR_WORK_CANCELLED'));
  if(request&&request.id===work.cancelId&&!ledger.handled.includes(request.id)){
   ledger.handled.push(request.id);save();status('attention','Director çalışması durduruldu.',request.id);return;
  }
  if(work.paused)return;
  if(repairing||!request||ledger.handled.includes(request.id)||!config.aiEnabled||beat.busy&&processAlive(beat.pid))return;
  if(!repairAllowed(ledger,request.fingerprint)){ledger.handled.push(request.id);save();status('attention','Onarım sıklığı sınırına ulaşıldı; bu istek beklemeye alındı.',request.id);return;}
  repairing=true;ledger.handled=ledger.handled.slice(-100).concat(request.id);ledger.repairs.push(Date.now());ledger.fingerprints[request.fingerprint]=Date.now();save();
  const abort=new AbortController();
  active={id:request.id,abort};
  try{
   const result=await prepareRepair(config,request,message=>status(message.includes('test')||message.includes('doğrulama')?'validating':'repairing',message,request.id),repairCommand(undefined,abort.signal),{signal:abort.signal});
   status('activating','Doğrulanmış güncelleme hazır. Açık işlem tamamlanınca Director yeniden başlatılacak.');
   for(;;){
    if(workControl().cancelId===request.id)throw Error('DIRECTOR_WORK_CANCELLED');
    const current=readHealingJson<HealingHeartbeat|null>(beatFile,null);
    if(!readHealingJson<HealingConfig|null>(configFile,null)?.enabled||current?.intentionalStop||!current?.busy||Date.now()-current.at>=15000||!processAlive(current.pid))break;
    await new Promise(resolve=>setTimeout(resolve,1000));
   }
   if(!readHealingJson<HealingConfig|null>(configFile,null)?.enabled||readHealingJson<HealingHeartbeat|null>(beatFile,null)?.intentionalStop){status('attention','Mod veya uygulama kapatıldı; hazır onarım etkinleştirilmedi.');return;}
   request.resume=request.resume&&readHealingJson<{resume?:boolean}>(path.join(home,'intent.json'),{resume:true}).resume!==false;
   pending=result;activationAt=Date.now();writeHealingJson(activationFile,{pending:true,result});activateRepair(root,result);status('activating','Doğrulanmış onarım etkinleştiriliyor. Director otomatik yeniden açılacak.');
   const latest=readHealingJson<HealingHeartbeat|null>(beatFile,null);
   if(latest&&processAlive(latest.pid)){writeHealingJson(path.join(home,'control.json'),{id:request.id,restart:true,resume:request.resume});
    // The main process checkpoints and exits. Launch is handled here, never by two owners.
    const wait=setInterval(()=>{if(!processAlive(latest.pid)){clearInterval(wait);writeHealingJson(path.join(home,'control.json'),{});launch(request.resume);}},500);setTimeout(()=>clearInterval(wait),45000);
   }else launch(request.resume);
  }catch(error){const message=String(error);if(message.includes('DIRECTOR_WORK_CANCELLED')){
   finishHealingProgress(root,'cancelled','Director çalışması kullanıcı tarafından durduruldu.');status('attention','Director çalışması durduruldu.',request.id);
  }else{const waiting=isRepairWaitError(message);if(waiting){ledger.repairs.pop();delete ledger.fingerprints[request.fingerprint];save();}status(waiting?'waiting-credits':'attention',message,request.id);}}
  finally{repairing=false;active=undefined;}
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const root=process.argv[2];if(root&&path.isAbsolute(root))void supervise(root);}
