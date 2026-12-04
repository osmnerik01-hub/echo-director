import {directorRollbackTarget} from './healing-rollback.js';
import {readHealingProgress} from './healing-progress.js';
import {ImprovementMemory} from './improvement-memory.js';
import path from 'node:path';import {randomUUID} from 'node:crypto';import {spawn} from 'node:child_process';
import {nodeExecutable} from './rpc.js';import {redact} from './store.js';
import {healingKind,healingFingerprint,type HealingIncident} from './healing-policy.js';
import {readHealingJson,writeHealingJson,processAlive,type HealingConfig,type HealingHeartbeat,type SupervisorStatus} from './healing-io.js';
import type {RepairRequest} from './healing-repair.js';
import {defaultDevelopmentModel} from '../src/development-quota.js';
export interface RepairReadinessSnapshot {gatewayEnabled:boolean;gatewayReady:boolean;reason?:string}
export interface HealingHooks {busy:()=>boolean;automatic:()=>boolean;activity:()=>number;error:()=>string;model:()=>{model:string;effort:string};rendererReady:()=>boolean;checkQuota?:()=>Promise<boolean>;repairReadiness?:()=>Promise<RepairReadinessSnapshot>;recover:(kind:string,resume:boolean)=>Promise<void>;checkpoint:()=>Promise<void>;restart:()=>void;changed:()=>void}
export class SelfHealing {
 private ioError='';
 private timer:NodeJS.Timeout|undefined;private enabled=false;private intentionalStop=false;private handling=false;private lastCreditCheck=0;private lastReadinessCheck=0;private lastSupervisorStart=0;private lastObserved='';private nonce='';private resume=false;private incidents:HealingIncident[]=[];
 constructor(private root:string,private worker:string,private version:string,private args:string[],private hooks:HealingHooks){this.incidents=readHealingJson(this.file('incidents.json'),[]);}
 private file(name:string){return path.join(this.root,'.self-heal',name);}
 private workControl(){return readHealingJson<{paused?:boolean;cancelId?:string}>(this.file('work-control.json'),{});}
 setWorkPaused(paused:boolean){
  if(paused&&readHealingJson<{pending?:boolean}>(this.file('activation.json'),{}).pending)throw Error('Director yeni sürüme geçiyor. Açılış tamamlanınca tekrar deneyin.');
  const prior=this.workControl(),request=this.repairSlot().request;
  writeHealingJson(this.file('work-control.json'),{paused,cancelId:paused?request?.id??prior.cancelId:prior.cancelId});
  this.hooks.changed();
 }
 submit(kind:'feature'|'repair',description:string){
  if(!this.enabled)throw Error('Önce Kendini geliştir veya Kendini iyileştir modunu açın.');
  this.report(kind==='feature'?'director-feature':'director-report',description);
 }
 private repairSlot(){
  const request=readHealingJson<RepairRequest|null>(this.file('request.json'),null);
  const status=readHealingJson<SupervisorStatus|null>(this.file('supervisor-status.json'),null);
  const handled=Boolean(request&&readHealingJson<{handled?:string[]}>(this.file('ledger.json'),{}).handled?.includes(request.id));
  const active=Boolean(status?.pid&&processAlive(status.pid)&&['repairing','validating','activating'].includes(status.phase));
  return {request,status,handled,occupied:active||Boolean(request&&!handled&&status?.phase!=='waiting-credits')};
 }
 private writeRequest(incident:HealingIncident,id=incident.id){
  const capability=incident.kind==='capability',feature=incident.kind==='feature';
  const request:RepairRequest={id,incidentId:incident.id,at:incident.at,fingerprint:incident.fingerprint,purpose:capability?'capability':feature?'feature':'repair',
   capabilityKey:capability?incident.message.match(/Capability key: ([a-f0-9]+)/)?.[1]:undefined,
   message:incident.detail?incident.message+'\nYerel kurtarma: '+incident.detail:incident.message,source:incident.source,
   resume:!capability&&!feature&&incident.source!=='director-report'&&this.resume};
  writeHealingJson(this.file('request.json'),request);
 }
 snapshot(){const request=readHealingJson<RepairRequest|null>(this.file('request.json'),null),config=readHealingJson<HealingConfig|null>(this.file('config.json'),null);return {enabled:this.enabled,repairModel:config?.repairModel,rollbackAvailable:Boolean(directorRollbackTarget(this.root)),request:request?{id:request.id,purpose:request.purpose,message:request.message.slice(0,600)}:undefined,workPaused:Boolean(this.workControl().paused),progress:readHealingProgress(this.root),improvement:new ImprovementMemory(this.root).snapshot(),status:this.ioError?{phase:'attention' as const,summary:this.ioError,at:new Date().toISOString()}:readHealingJson<SupervisorStatus|null>(this.file('supervisor-status.json'),null),incidents:this.incidents.slice(-20).reverse()};}
 async setEnabled(enabled:boolean){this.enabled=enabled;this.intentionalStop=false;
  const previous=readHealingJson<HealingConfig|null>(this.file('config.json'),null);this.nonce=previous?.nonce??randomUUID();
  if(!enabled){writeHealingJson(this.file('config.json'),{...previous,enabled:false});clearInterval(this.timer);this.timer=undefined;this.hooks.changed();return;}
  this.resume=readHealingJson<{resume?:boolean}>(this.file('intent.json'),{}).resume===true||this.hooks.automatic();
  try{const readiness=await this.repairReadiness();const config:HealingConfig={enabled:true,aiEnabled:true,nonce:this.nonce,root:this.root,node:await nodeExecutable(),cli:'opencode',executable:process.execPath,args:this.args,...this.hooks.model(),repairModel:defaultDevelopmentModel,gatewayEnabled:readiness.gatewayEnabled,gatewayReady:readiness.gatewayReady};writeHealingJson(this.file('config.json'),config);this.heartbeat();
   this.ensureSupervisor(config);
   if(!this.timer)this.timer=setInterval(()=>{void this.tick().catch(error=>this.report('healing-monitor',String(error),false));},3000);
  }catch(error){this.report('supervisor',String(error),false);}this.hooks.changed();
 }
 private async repairReadiness():Promise<RepairReadinessSnapshot>{if(!this.hooks.repairReadiness)return {gatewayEnabled:false,gatewayReady:true};try{const value=await this.hooks.repairReadiness();return {gatewayEnabled:Boolean(value.gatewayEnabled),gatewayReady:value.gatewayReady!==false,reason:value.reason};}catch(error){return {gatewayEnabled:true,gatewayReady:false,reason:String(error)};}}
 private async refreshReadiness(config:HealingConfig){if(!this.hooks.repairReadiness||Date.now()-this.lastReadinessCheck<30000)return config;this.lastReadinessCheck=Date.now();const readiness=await this.repairReadiness();if(config.gatewayEnabled===readiness.gatewayEnabled&&config.gatewayReady===readiness.gatewayReady)return config;const next={...config,gatewayEnabled:readiness.gatewayEnabled,gatewayReady:readiness.gatewayReady};writeHealingJson(this.file('config.json'),next);return next;}
 private ensureSupervisor(config:HealingConfig){const status=readHealingJson<SupervisorStatus|null>(this.file('supervisor-status.json'),null);if((!status?.pid||!processAlive(status.pid))&&Date.now()-this.lastSupervisorStart>30000){this.lastSupervisorStart=Date.now();const child=spawn(config.node,[this.worker,this.root],{detached:true,stdio:'ignore',windowsHide:true});child.on('error',e=>this.report('supervisor',e.message,false));child.unref();}}
 private heartbeat(){const beat:HealingHeartbeat={nonce:this.nonce,pid:process.pid,at:Date.now(),intentionalStop:this.intentionalStop,busy:this.hooks.busy()||this.handling,rendererReady:this.hooks.rendererReady(),automaticRunning:this.resume||this.hooks.automatic(),version:this.version};writeHealingJson(this.file('heartbeat.json'),beat,{transient:true});}
 private save(){this.incidents=this.incidents.slice(-100);try{writeHealingJson(this.file('incidents.json'),this.incidents);this.ioError='';}catch(error){this.ioError='İyileştirme günlüğü yazılamadı: '+redact(String(error));}this.hooks.changed();}
 report(source:string,error:unknown,repair=true){if(!this.enabled)return;const message=redact(String(error)).slice(0,16000),kind=healingKind(message,source),fingerprint=healingFingerprint(kind,message);const old=this.incidents.find(i=>i.fingerprint===fingerprint&&Date.now()-Date.parse(i.at)<30*60000);if(old){if(old.status==='resolved'){old.status='queued';this.save();}return;}
  const incident:HealingIncident={id:randomUUID(),at:new Date().toISOString(),source,message,kind,fingerprint,status:kind==='credits'?'waiting-credits':repair?'queued':'attention',attempts:0};this.incidents.push(incident);try{writeHealingJson(this.file('last-error.json'),{message,source});}catch{/* Keep the incident in memory even when its diagnostic file is locked. */}this.save();
 }
 private async tick(){if(!this.enabled||this.intentionalStop)return;this.heartbeat();
  let config=readHealingJson<HealingConfig|null>(this.file('config.json'),null);if(config){config=await this.refreshReadiness(config);this.ensureSupervisor(config);const selected=this.hooks.model();if(config.model!==selected.model||config.effort!==selected.effort)writeHealingJson(this.file('config.json'),{...config,...selected});}
  const control=readHealingJson<{restart?:boolean;resume?:boolean}>(this.file('control.json'),{});if(control.restart){if(this.hooks.busy())return;this.resume=Boolean(control.resume);await this.hooks.checkpoint();this.heartbeat();this.hooks.restart();return;}
  const error=this.hooks.error();if(error&&error!==this.lastObserved){this.lastObserved=error;const kind=healingKind(error);if(['inspection','verification','connection','visual','credits','expired-resume','build','test','startup','app-test','unexpected-change','incomplete'].includes(kind)||kind==='runtime'&&/^(?:Error|TypeError|ReferenceError|SyntaxError):/.test(error))this.report('workflow',error);}
  if(this.hooks.automatic()&&Date.now()-this.hooks.activity()>10*60000)this.report('watchdog','Otomatik geliştirmede 10 dakikadır ilerleme olayı alınamadı.');
  if(this.hooks.automatic()){this.resume=true;writeHealingJson(this.file('intent.json'),{resume:true});}
  if(this.handling)return;
  const slot=this.repairSlot();
  const progress=slot.request&&slot.handled&&!slot.occupied?readHealingProgress(this.root):undefined;
  const submitted=this.incidents.find(i=>i.id===(slot.request?.incidentId??slot.request?.id)&&i.status==='repair-requested');
  if(submitted&&progress&&progress.id===slot.request?.id&&['completed','failed','cancelled'].includes(progress.phase)){
   submitted.status=progress.phase==='completed'?'resolved':'attention';
   submitted.detail=progress.summary;this.save();
  }
  else if(submitted&&!slot.occupied&&slot.status?.requestId===slot.request?.id&&slot.status?.phase==='attention'){
   submitted.status='attention';submitted.detail=slot.status.summary;this.save();
  }
  if(this.workControl().paused){this.hooks.changed();return;}
  const incident=slot.occupied||slot.status?.phase==='waiting-credits'?undefined:this.incidents.find(i=>i.status==='queued');
  if(incident&&['capability','feature'].includes(incident.kind)&&this.hooks.automatic())return;
  if(incident&&this.hooks.busy()&&!['stalled','renderer'].includes(incident.kind))return;
  if(incident){this.handling=true;this.resume=this.resume||this.hooks.automatic();incident.status='recovering';incident.attempts++;this.save();
   try{if(incident.kind==='stalled'||incident.attempts>1&&!(incident.kind==='verification'&&/inceleme sırasında kaynaklar değişti; güncel kontrol gerekli/i.test(incident.detail??''))){await this.hooks.checkpoint();throw Error('Yerel kurtarma yetersiz kaldı; kaynak onarımı gerekiyor.');}
    if(['inspection','verification','renderer','connection','visual','expired-resume'].includes(incident.kind)){await this.hooks.recover(incident.kind,this.resume);incident.status='resolved';incident.detail='Yerel kurtarma uygulandı. Gerçek kontroller yeniden değerlendirilecek.';}
    else{
     this.writeRequest(incident);
     incident.status='repair-requested';
    }
   }catch(error){if(healingKind(String(error))==='credits'){incident.status='waiting-credits';incident.attempts=Math.max(0,incident.attempts-1);incident.detail='Kurtarma için kullanım hakkı bekleniyor; yeni onarım çağrısı başlatılmadı.';}else if(incident.kind==='verification'&&/inceleme sırasında kaynaklar değişti; güncel kontrol gerekli/i.test(String(error))){await this.hooks.checkpoint();incident.status=incident.attempts<2?'queued':'attention';incident.detail=redact(String(error));}else{await this.hooks.checkpoint();incident.status='repair-requested';incident.detail=redact(String(error));this.writeRequest(incident);}
   }finally{this.handling=false;this.save();this.heartbeat();}return;}
  const repairCredits=this.snapshot().status?.phase==='waiting-credits';
  if(Date.now()-this.lastCreditCheck>=60000&&!this.hooks.busy()&&(repairCredits||this.incidents.some(i=>i.status==='waiting-credits'))){this.lastCreditCheck=Date.now();try{
   if(repairCredits){if(await this.hooks.checkQuota?.()){const request=readHealingJson<RepairRequest|null>(this.file('request.json'),null);if(request)writeHealingJson(this.file('request.json'),{...request,id:randomUUID(),at:new Date().toISOString(),resume:request.resume&&this.resume});}}
   else{const pending=this.incidents.find(i=>i.status==='waiting-credits');if(pending){if(this.hooks.checkQuota&&!await this.hooks.checkQuota())return;if(pending.kind!=='credits'){pending.status='queued';pending.detail='Kullanım hakkı doğrulandı; özgün kurtarma sıraya alındı.';}else{await this.hooks.recover('credits',this.resume);pending.status='resolved';pending.detail='Kullanım hakkı doğrulandı; bekleyen kurtarma tamamlandı.';}this.save();}}
  }catch{/* No model call: wait for refreshed quota metadata. */}}
  this.hooks.changed();
 }
 async retry(id?:string){
  if(this.workControl().paused)throw Error('Önce Director çalışma kuyruğunu devam ettirin.');
  const slot=this.repairSlot();
  if(this.handling||slot.occupied||this.hooks.busy())throw Error('Önce devam eden çalışmanın tamamlanmasını bekleyin.');
  const incident=this.incidents.slice().reverse().find(i=>(!id||i.id===id)&&['attention','repair-requested','waiting-credits'].includes(i.status));
  if(!incident)return;
  if(slot.status?.phase==='waiting-credits'&&!await this.hooks.checkQuota?.())throw Error('Big Pickle veya Gateway erişimi henüz hazır değil.');
  this.writeRequest(incident,randomUUID());incident.status='repair-requested';this.save();
 }
 stop(intentional=true){this.intentionalStop=intentional;clearInterval(this.timer);if(this.enabled){try{this.heartbeat();}catch{}if(intentional)try{writeHealingJson(this.file(`stop-${this.nonce}-${process.pid}.json`),{at:Date.now()});}catch{}}}
 userPaused(){this.resume=false;writeHealingJson(this.file('intent.json'),{resume:false});this.lastObserved=this.hooks.error();for(const i of this.incidents)if(!['director-feature','director-report','capability-gap'].includes(i.source)&&['queued','waiting-credits'].includes(i.status))i.status='attention';this.save();}
 fatal(error:unknown,source='main-fatal'){this.report(source,error);this.stop(false);}
}
