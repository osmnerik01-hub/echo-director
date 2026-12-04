import {randomUUID} from 'node:crypto';
import {classifyFailure} from './model-router.js';
import type {DevelopmentJob,DevelopmentJobStatus,DevelopmentQuotaReservation,GatewayQuotaView,SchedulerState,State} from '../src/shared.js';

/**
 * PAKET 5 — kalıcı geliştirme kuyruğu ve Gateway kota rezervasyonu.
 *
 * Kota sınırları yalnızca Gateway'in gerçek yanıt başlıklarından okunur.
 * Gateway bir sınır bildirmediyse alan null kalır; statik kota tablosu veya
 * tahmini sınır üretilmez. Bu modül model çağrısı yapmaz.
 */

export const developmentPriorities={
 criticalRepair:100,
 activeStage:80,
 verification:60,
 roadmapAudit:40,
 background:20
} as const;

type LimitKey='rpm'|'tpm'|'rpd'|'tpd'|'concurrent';
const limitKeys:LimitKey[]=['rpm','tpm','rpd','tpd','concurrent'];
const minute=60_000;
const day=24*60*60_000;
const retryableStatuses:DevelopmentJobStatus[]=['Queued','Retry Pending','Waiting for Quota'];

export interface EnqueueInput {
 projectPath:string;
 goal:string;
 kind:string;
 priority?:number;
 modelId?:string|null;
 taskId?:string;
 inputTokens?:number;
 outputTokens?:number;
 availableAt?:number;
}
export interface AdmissionDecision {
 allowed:boolean;
 jobId:string;
 reason:string;
 waitUntil:number|null;
 warnings:string[];
 reservation?:DevelopmentQuotaReservation;
}
export interface SchedulerHost {state:State;save():void}

interface RetryHeaderSource {get?(name:string):string|null}

function retryTarget(error:unknown,now:number):number|null {
 if(!error||typeof error!=='object')return null;
 const value=error as Record<string,unknown>;
 for(const key of ['retryAt','retry_at','resetAt','reset_at'])if(typeof value[key]==='number'&&Number.isFinite(value[key]))return Math.max(now,value[key]);
 if(typeof value.retryAfterMs==='number'&&Number.isFinite(value.retryAfterMs)&&value.retryAfterMs>=0)return now+value.retryAfterMs;
 const headerSource=(value.headers??value.responseHeaders) as RetryHeaderSource|undefined;
 const retryAfter=headerSource?.get?.('retry-after');
 if(retryAfter){
  const seconds=Number(retryAfter);
  if(Number.isFinite(seconds)&&seconds>=0)return now+seconds*1000;
  const date=Date.parse(retryAfter);
  if(Number.isFinite(date))return Math.max(now,date);
 }
 return null;
}

function failureWait(error:unknown,now:number):number {
 const retry=retryTarget(error,now);
 if(retry!==null)return retry;
 const kind=classifyFailure(error).kind;
 if(kind==='daily-quota')return now+day;
 if(kind==='minute-quota'||kind==='gateway-connection')return now+minute;
 return now+minute;
}

/** Yaşlanma: bekleyen düşük öncelikli iş sürekli geriye atılmaz. */
export function effectivePriority(job:DevelopmentJob,now=Date.now()):number {
 const created=Date.parse(job.createdAt);
 const waitedMinutes=Number.isFinite(created)?Math.max(0,Math.floor((now-created)/minute)):0;
 return job.priority+Math.min(60,waitedMinutes*2);
}

export function inferDevelopmentPriority(kind:string,text=''):number {
 const value=(kind+' '+text).toLocaleLowerCase('tr-TR');
 if(/critical|hata onar|fix|repair|stack trace|başarısız test|error-repair/.test(value))return developmentPriorities.criticalRepair;
 if(/verify|doğrula|test sonu|review|inceleme|test-analysis/.test(value))return developmentPriorities.verification;
 if(/roadmap|yol haritası|denet|audit/.test(value))return developmentPriorities.roadmapAudit;
 if(/background|arka plan|analiz|simple-text/.test(value))return developmentPriorities.background;
 return developmentPriorities.activeStage;
}

function windowFor(key:LimitKey):number {return key==='rpm'||key==='tpm'||key==='concurrent'?minute:day;}
function tokenLimit(key:LimitKey):boolean {return key==='tpm'||key==='tpd';}

export class DevelopmentScheduler {
 constructor(private readonly host:SchedulerHost,private readonly gatewayQuota?: (modelId:string|null)=>Promise<GatewayQuotaView|undefined>){}
 private get state():SchedulerState {
  this.host.state.scheduler??={jobs:[],updatedAt:new Date().toISOString()};
  return this.host.state.scheduler;
 }
 private persist(){this.state.updatedAt=new Date().toISOString();this.host.save();}
 snapshot():SchedulerState {return JSON.parse(JSON.stringify(this.state)) as SchedulerState;}
 find(jobId:string){return this.state.jobs.find(job=>job.id===jobId);}

 /** Yeniden açılışta yarım kalan Processing işleri Retry Pending'e döner ve yerel rezervasyonu serbest bırakır. */
 recover(now=Date.now()){
  let changed=false;
  for(const job of this.state.jobs){
   if(job.status==='Processing'){
    this.release(job,now);
    job.status='Retry Pending';job.availableAt=now;
    job.waitReason='Uygulama yeniden açıldı; yarım kalan iş yeniden deneme için hazır.';
    job.updatedAt=new Date(now).toISOString();changed=true;
   }else if(job.status==='Waiting for Quota'&&job.availableAt<=now){
    job.status='Queued';job.waitReason=undefined;job.updatedAt=new Date(now).toISOString();changed=true;
   }
  }
  if(changed)this.persist();
 }

 enqueue(input:EnqueueInput,now=Date.now()):DevelopmentJob {
  const job:DevelopmentJob={
   id:randomUUID(),projectPath:input.projectPath,goal:input.goal,kind:input.kind,
   priority:input.priority??inferDevelopmentPriority(input.kind,input.goal),
   modelId:input.modelId??null,status:'Queued',createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString(),
   availableAt:input.availableAt??now,attempts:0,maxAttempts:3,
   inputTokens:Math.max(1,Math.floor(input.inputTokens??1)),outputTokens:Math.max(1,Math.floor(input.outputTokens??1)),
   taskId:input.taskId
  };
  this.state.jobs.push(job);
  if(this.state.jobs.length>500)this.state.jobs.splice(0,this.state.jobs.length-500);
  this.persist();
  return {...job};
 }

 /** Zamanı gelmiş en yüksek etkin öncelikli işi döndürür. */
 next(now=Date.now()):DevelopmentJob|undefined {
  const candidate=this.state.jobs
   .filter(job=>retryableStatuses.includes(job.status)&&job.availableAt<=now)
   .sort((a,b)=>effectivePriority(b,now)-effectivePriority(a,now)||a.createdAt.localeCompare(b.createdAt))[0];
  return candidate?{...candidate}:undefined;
 }

 /** Aynı model için açık kota beklemesi varsa yeni isteği de aynı pencerede tutar. */
 private modelWaitUntil(modelId:string|null,now:number):number|null {
  if(!modelId)return null;
  let latest:number|null=null;
  for(const job of this.state.jobs){
   if(job.modelId!==modelId||job.availableAt<=now)continue;
   if(job.status==='Waiting for Quota'||job.status==='Retry Pending'&&(job.failureKind==='daily-quota'||job.failureKind==='minute-quota')){
    if(latest===null||job.availableAt>latest)latest=job.availableAt;
   }
  }
  return latest;
 }

 /** Yerel olarak tutulan canlı rezervasyonların sayısını/token toplamını döndürür. */
 private usage(key:LimitKey,now:number):number {
  return this.state.jobs.reduce((total,job)=>{
   if(job.status!=='Processing'||!job.reservation||job.reservation.releasedAt)return total;
   const acquired=Date.parse(job.reservation.acquiredAt);
   if(!Number.isFinite(acquired)||now-acquired<0||now-acquired>=windowFor(key))return total;
   return total+(tokenLimit(key)?job.inputTokens+job.outputTokens:1);
  },0);
 }

 private evaluate(quota:GatewayQuotaView|undefined,job:DevelopmentJob,now:number):AdmissionDecision {
  const warnings:string[]=[];
  const wait=quota?.quotaWaitMs??0;
  if(wait>0)warnings.push('Gateway bekletme bildirdi: '+wait+' ms');
  const limits:{[key in LimitKey]:number|null}={
   rpm:quota?.rpm??null,tpm:quota?.tpm??null,rpd:quota?.rpd??null,tpd:quota?.tpd??null,concurrent:quota?.concurrent??null
  };
  const remaining:{[key in LimitKey]:number|null}={
   rpm:quota?.rpmRemaining??null,tpm:quota?.tpmRemaining??null,rpd:quota?.rpdRemaining??null,tpd:quota?.tpdRemaining??null,
   concurrent:null
  };
  const concurrentInUse=quota?.concurrentInUse??null;
  const reservationId=quota?.reservationId??null;
  const hasRealData=limitKeys.some(key=>limits[key]!==null)||limitKeys.some(key=>remaining[key]!==null)||concurrentInUse!==null||Boolean(reservationId)||wait>0;
  const modelWait=this.modelWaitUntil(job.modelId,now);

  const reservationFor=(source:'gateway'|'unknown',atomic:boolean):DevelopmentQuotaReservation=>({
   rpm:limits.rpm,tpm:limits.tpm,rpd:limits.rpd,tpd:limits.tpd,concurrent:limits.concurrent,
   inputTokens:job.inputTokens,outputTokens:job.outputTokens,source,atomic,
   ...(atomic&&reservationId?{gatewayRequestId:reservationId}:{}),
   acquiredAt:new Date(now).toISOString()
  });

  // Gateway atomik rezervasyon kimliği verdiyse yerel sayaç tahmini yerine gerçek onay esas alınır.
  if(reservationId&&wait===0){
   return {allowed:true,jobId:job.id,reason:'Gateway rezervasyon kimliğiyle atomik kabul edildi.',waitUntil:null,warnings,reservation:reservationFor('gateway',true)};
  }
  if(!hasRealData&&modelWait===null){
   warnings.push('Gateway kota sınırı bildirmedi; rezervasyon yapılmadı ve sınır tahmin edilmedi.');
   return {allowed:true,jobId:job.id,reason:'Gateway kota verisi yok; iş bilinmeyen sınırla kabul edildi.',waitUntil:null,warnings,reservation:reservationFor('unknown',false)};
  }

  const blockers:string[]=[];
  let waitUntil:number|null=wait>0?now+wait:null;
  if(modelWait!==null){blockers.push('aynı model için açık kota beklemesi');waitUntil=Math.max(waitUntil??modelWait,modelWait);}
  const tokenNeed=job.inputTokens+job.outputTokens;
  for(const key of limitKeys){
   const limit=limits[key],left=remaining[key],used=this.usage(key,now);
   const need=tokenLimit(key)?tokenNeed:1;
   const window=windowFor(key);
   if(left===0){blockers.push(key+' kalan kotası yok');waitUntil??=now+window;continue;}
   if(left!==null&&left<need){blockers.push(key+' kalan kotası istek için yetersiz');waitUntil??=now+window;continue;}
   if(limit!==null&&used+need>limit){blockers.push(key+' rezervasyonu sınırı aşıyor');waitUntil??=now+window;}
  }
  if(concurrentInUse!==null){
   const concurrentLimit=limits.concurrent;
   if(concurrentInUse<0||(concurrentLimit!==null&&concurrentInUse>=concurrentLimit)||(concurrentLimit!==null&&concurrentInUse+this.usage('concurrent',now)+1>concurrentLimit)){
    blockers.push('Gateway eşzamanlılık sınırı dolu');
    waitUntil??=now+minute;
   }
  }
  if(blockers.length)return {allowed:false,jobId:job.id,reason:blockers.join('; '),waitUntil,warnings};
  return {allowed:true,jobId:job.id,reason:'Gateway kota başlıklarıyla yerel olarak rezerve edildi.',waitUntil:null,warnings,reservation:reservationFor('gateway',false)};
 }

 async admit(jobId:string,now=Date.now()):Promise<AdmissionDecision> {
  const job=this.find(jobId);
  if(!job)return {allowed:false,jobId,reason:'İş kuyrukta bulunamadı.',waitUntil:null,warnings:[]};
  if(!retryableStatuses.includes(job.status))return {allowed:false,jobId,reason:'İş bu durumda kabul edilemez: '+job.status,waitUntil:null,warnings:[]};
  if(job.availableAt>now){
   job.status='Waiting for Quota';job.updatedAt=new Date(now).toISOString();this.persist();
   return {allowed:false,jobId,reason:'İşin beklenen zamanı henüz gelmedi.',waitUntil:job.availableAt,warnings:[]};
  }
  let quota:GatewayQuotaView|undefined;
  try{quota=await this.gatewayQuota?.(job.modelId);}catch{quota=undefined;}
  const decision=this.evaluate(quota,job,now);
  job.updatedAt=new Date(now).toISOString();
  if(!decision.allowed){
   job.status='Waiting for Quota';job.waitReason=decision.reason;job.availableAt=decision.waitUntil??now+minute;
  }else{
   job.status='Processing';job.waitReason=undefined;job.availableAt=now;job.attempts++;job.reservation=decision.reservation;
  }
  this.persist();
  return decision;
 }

 private release(job:DevelopmentJob,now:Date|number){
  if(job.reservation&&!job.reservation.releasedAt)job.reservation.releasedAt=new Date(now).toISOString();
 }
 complete(jobId:string,now=Date.now()){
  const job=this.find(jobId);if(!job)return;
  job.status='Completed';this.release(job,now);job.updatedAt=new Date(now).toISOString();job.finishedAt=job.updatedAt;job.waitReason=undefined;this.persist();
 }
 fail(jobId:string,error:unknown,now=Date.now()){
  const job=this.find(jobId);if(!job)return;
  this.release(job,now);job.error=String(error).slice(0,2000);
  const classification=classifyFailure(error);
  job.failureKind=classification.kind;
  job.updatedAt=new Date(now).toISOString();
  const retryable=classification.kind==='daily-quota'||classification.kind==='minute-quota'||classification.kind==='gateway-connection';
  if(retryable&&job.attempts<job.maxAttempts){
   job.status='Retry Pending';job.availableAt=failureWait(error,now);job.waitReason=job.error;
  }else{
   job.status='Failed';job.finishedAt=job.updatedAt;
  }
  this.persist();
 }
 cancel(jobId:string,now=Date.now()){
  const job=this.find(jobId);if(!job)return;
  job.status='Cancelled';this.release(job,now);job.updatedAt=new Date(now).toISOString();job.finishedAt=job.updatedAt;this.persist();
 }
 tick(now=Date.now()):boolean {
  let changed=false;
  for(const job of this.state.jobs){
   if(retryableStatuses.includes(job.status)&&job.status!=='Queued'&&job.availableAt<=now){
    job.status='Queued';job.waitReason=undefined;job.updatedAt=new Date(now).toISOString();changed=true;
   }
  }
  if(changed)this.persist();
  return changed;
 }
}
