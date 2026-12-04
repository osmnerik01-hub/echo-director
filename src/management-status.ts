import {freeDevelopmentModels} from './development-quota';
import type {GatewayQuotaView,Snapshot} from './shared';

/**
 * PAKET 9 — akıllı yönetim panelinin salt-okunur durum türevi.
 *
 * Bu modül hiçbir şey çağırmaz, tahmin üretmez ve sabit kota tablosu kullanmaz.
 * Yalnızca snapshot içindeki gerçek Gateway, görev, kapsam, onarım ve yayın
 * kayıtlarını panelleştirir. Kayıt yoksa değer '—' veya 'Bilinmiyor' kalır.
 */
const dash='—';
const unknown='Bilinmiyor';
const text=(value?:string|null)=>value&&value.trim()?value:dash;
const number=(value?:number|null)=>value===null||value===undefined?unknown:String(value);
const at=(value?:string)=>value?new Date(value).toLocaleString('tr-TR'):dash;

export interface ManagementTaskCounts {
 queued:number;processing:number;waitingForQuota:number;completed:number;
 failed:number;retryPending:number;cancelled:number;total:number;
}
export function managementTaskCounts(data:Snapshot):ManagementTaskCounts{
 const jobs=data.state.scheduler?.jobs??[];
 const count=(status:string)=>jobs.filter(job=>job.status===status).length;
 return {
  queued:count('Queued'),processing:count('Processing'),waitingForQuota:count('Waiting for Quota'),
  completed:count('Completed'),failed:count('Failed'),retryPending:count('Retry Pending'),
  cancelled:count('Cancelled'),total:jobs.length
 };
}

export interface ManagementQuotaLine {label:string;value:string;known:boolean}
export function managementQuotaLines(quota:GatewayQuotaView):ManagementQuotaLine[]{
 const line=(label:string,value:number|null|undefined):ManagementQuotaLine=>({label,value:number(value),known:value!==null&&value!==undefined});
 return [
  line('RPM',quota.rpm),line('TPM',quota.tpm),line('RPD',quota.rpd),line('TPD',quota.tpd),
  line('Eşzamanlı',quota.concurrent),line('Bağlam',quota.contextWindow),
  line('Girdi',quota.inputTokens),line('Çıktı',quota.outputTokens)
 ];
}

const gatewayLabels:Record<string,string>={
 connected:'Bağlı',disconnected:'Bağlantı kesildi',connecting:'Bağlanıyor',error:'Hata',disabled:'Devre dışı'
};
export interface ManagementModelStatus {
 id:string;name:string;fullName:string;provider:string;availability:string;freeTier:boolean;selected:boolean;
 quota:ManagementQuotaLine[];quotaSource:string;
}
export interface ManagementGatewayStatus {
 label:string;detail:string;models:ManagementModelStatus[];quotaNote:string|null;connected:boolean;repairModel?:string;
}
export function managementGateway(data:Snapshot):ManagementGatewayStatus{
 const gateway=data.gateway;
 if(!gateway)return {label:'Yapılandırılmadı',detail:'Gateway kaydı yok.',models:[],quotaNote:null,connected:false,repairModel:data.healing?.repairModel};
 const selectedId=data.state.settings.openCodeModel??gateway.modelId;
 const models=(gateway.models??[]).map(model=>{
  const quota=managementQuotaLines(model.quota);
  return {
   id:model.id,
   name:text(model.name),
   fullName:text(model.upstream||model.id),
   provider:text(model.provider),
   availability:model.inferenceApproved?'Kullanılabilir':'Çıkarım için onaylı değil',
   freeTier:(freeDevelopmentModels as readonly string[]).includes(model.id),
   selected:Boolean(selectedId)&&selectedId===model.id,
   quota:selectedId===model.id?quota:[],
   quotaSource:selectedId===model.id?`${model.quota.source} · ${model.quota.reservationSource}`:''
  };
 });
 return {
  label:gatewayLabels[gateway.status]??gateway.status,
  detail:text(gateway.error??gateway.client),
  models,
  quotaNote:gateway.quotaNote?.trim()||null,
  connected:gateway.status==='connected',
  repairModel:data.healing?.repairModel
 };
}

export interface ManagementRoadmap {
 available:boolean;total:number;placed:number;missing:number;completed:number;verified:number;advisory:boolean;
}
export function managementRoadmap(data:Snapshot):ManagementRoadmap{
 const run=data.state.automatic?.projectPath===data.project.path?data.state.automatic:undefined;
 const coverage=run?.coverage,audit=run?.completionAudit;
 const total=coverage?.requirements.length??audit?.items.length??data.state.orchestration?.requirements.count??0;
 const placed=coverage?.requirements.filter(item=>item.stageIds.length>0).length??0;
 const verified=audit?.verifiedRequirementIds.length??0;
 const applied=audit?.appliedUnverifiedRequirementIds.length??0;
 const stageCount=coverage?.stages.length??0;
 const advisory=Boolean(coverage&&stageCount>1&&coverage.requirements.length>0&&
  coverage.requirements.every(item=>item.stageIds.length===stageCount));
 return {
  available:Boolean(coverage||audit),total,placed,
  missing:coverage?.missingRequirementIds.length??0,
  completed:verified+applied,verified,advisory
 };
}

export interface ManagementDevelopment {
 activePackage:string;activeTask:string;model:string;context:string;contextSource:string;
 gatewayQuota:string;lastTest:string;lastRepair:string;gitCommit:string;gitPush:string;
}
export function managementDevelopment(data:Snapshot):ManagementDevelopment{
 const run=data.state.automatic?.projectPath===data.project.path?data.state.automatic:undefined;
 const memory=data.state.orchestration;
 const activeTaskId=data.state.workflow?.taskId??data.activeTaskId??undefined;
 const task=data.state.tasks.find(item=>item.id===activeTaskId);
 const jobs=data.state.scheduler?.jobs??[];
 const activeJob=jobs.find(job=>job.status==='Processing')??jobs.find(job=>job.status==='Waiting for Quota');
 const capacity=run?.intelligent?.capacity;
 const results=task?.results??[];
 const attempt=results.length?Math.max(...results.map(result=>result.attempt??0)):0;
 const latest=results.filter(result=>(result.attempt??0)===attempt);
 const gateway=data.gateway;
 const gatewayView=managementGateway(data);
 const selectedModel=gatewayView.models.find(model=>model.selected);
 const knownQuota=selectedModel?.quota.filter(line=>line.known).length??0;
 const gatewayQuota=!gateway||gateway.status!=='connected'?'Gateway bağlı değil':
  !selectedModel?'Model seçilmedi':
  knownQuota>0?`${knownQuota} alan Gateway’den okundu`:'Kota bilinmiyor';
 return {
  activePackage:memory?`Paket ${memory.currentPackage}`:dash,
  activeTask:text(run?.stages[run.current]?.title??task?.title),
  model:text(run?.stages[run.current]?.routing?.route.selectedModelId??data.state.settings.openCodeModel??task?.model),
  context:capacity?.source==='gateway'&&(capacity.contextWindow??capacity.maxOutput)?
   `${number(capacity.contextWindow)} bağlam / ${number(capacity.maxOutput)} çıkış (Gateway kapasitesi)`:
   activeJob?`${activeJob.inputTokens+activeJob.outputTokens} token (görev kaydı)`:dash,
  contextSource:capacity?capacity.source==='gateway'?'Gateway kapasitesi':'Gateway kapasitesi bilinmiyor':dash,
  gatewayQuota,
  lastTest:latest.length?`${latest.filter(result=>result.passed).length}/${latest.length} başarılı · ${at(latest.at(-1)?.at)}`:dash,
  lastRepair:text(data.healing?.progress?.summary??data.healing?.status?.summary),
  gitCommit:data.releaseGate?.commit?`${data.releaseGate.commit.hash.slice(0,8)} · ${data.releaseGate.commit.branch??dash}`:dash,
  gitPush:data.releaseGate?.push?`${data.releaseGate.push.branch} → ${data.releaseGate.push.remote}`:dash
 };
}

const repairPhases:Record<string,string>={
 analyzing:'Analiz ediliyor',validating:'Doğrulanıyor',activating:'Etkinleştiriliyor',
 completed:'Tamamlandı',failed:'Başarısız',cancelled:'İptal edildi',
 'waiting-credits':'Kredi bekleniyor',unknown:unknown
};
export interface ManagementRepair {
 available:boolean;error:string;source:string;analysis:string;files:string[];
 checks:Array<{name:string;status:string;detail:string}>;rollback:string;
}
export function managementRepair(data:Snapshot):ManagementRepair{
 const healing=data.healing,progress=healing?.progress,incident=healing?.incidents?.[0];
 const rollback=healing?.rollbackAvailable===undefined?unknown:healing.rollbackAvailable?'Kullanılabilir':'Kayıt yok';
 if(!healing)return {available:false,error:dash,source:dash,analysis:dash,files:[],checks:[],rollback:unknown};
 return {
  available:Boolean(progress||incident||healing.status),
  error:text(progress?.summary??incident?.message??healing.status?.summary),
  source:text(incident?.source??progress?.stage),
  analysis:progress?`${repairPhases[progress.phase]??progress.phase} · ${text(data.healing?.repairModel)}`:dash,
  files:progress?.files??[],
  checks:(progress?.checks??[]).map(check=>({name:check.name,status:check.status,detail:text(check.detail)})),
  rollback
 };
}

export interface ManagementE2E {
 available:boolean;acceptable:boolean;passed:number;total:number;generatedAt:string;
 flow:string;coverage:string;providerCalls:string;repair:string;realApp:string;git:string;
 failures:string[];flowFailures:string[];
}
/** PAKET 10 — yalnızca yazılmış uçtan uca rapor kaydını okur; tahmin üretmez. */
export function managementE2E(data:Snapshot):ManagementE2E{
 const report=data.e2e;
 if(!report)return {
  available:false,acceptable:false,passed:0,total:0,generatedAt:dash,
  flow:dash,coverage:dash,providerCalls:dash,repair:dash,realApp:dash,git:dash,
  failures:[],flowFailures:[]
 };
 const metrics=report.metrics,percent=(value:number)=>`${Math.round(value*100)}%`;
 return {
  available:true,acceptable:report.acceptable,
  passed:report.scenarios.filter(scenario=>scenario.ok).length,total:report.scenarios.length,
  generatedAt:at(report.generatedAt),
  flow:report.flow?`${report.flow.filter(step=>step.ok).length}/${report.flow.length} adım`:dash,
  coverage:`${percent(metrics.requirementCoverageRatio)} kapsama · ${metrics.lostRequirements} kayıp gereksinim`,
  providerCalls:`${metrics.providerModelCalls} gerçek çağrı · ${metrics.unnecessaryModelCalls} gereksiz · ${metrics.failedProviderModelCalls} başarısız`,
  repair:`${percent(metrics.repairSuccessRatio)} (kasıtlı başarısız onarım senaryosu dahil)`,
  realApp:percent(metrics.realAppTestRatio),
  git:metrics.gitPublishOk?'Commit ve push kaydı doğrulandı':'Commit veya push kaydı eksik',
  failures:report.scenarios.filter(scenario=>!scenario.ok).map(scenario=>scenario.label),
  flowFailures:report.flow?.filter(step=>!step.ok).map(step=>`${step.id}) ${step.label}`)??[]
 };
}

export function managementStatus(data:Snapshot){
 return {
  gateway:managementGateway(data),
  tasks:managementTaskCounts(data),
  roadmap:managementRoadmap(data),
  development:managementDevelopment(data),
  repair:managementRepair(data),
  e2e:managementE2E(data)
 };
}
