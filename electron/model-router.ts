import {estimateTokens} from './intelligent-task-planner.js';
import {isProviderUnavailableError,providerUnavailableMessage} from '../src/development-quota.js';
import type {GatewayModelView} from './gateway-manager.js';
import type {ModelRouteView} from '../src/shared.js';

/**
 * PAKET 4 — Yerel, deterministik model yönlendirme.
 *
 * Kural tabanlı sabit model eşleştirmesi yoktur. Görev türü yalnızca
 * yetenek gereksinimlerini belirler; hangi modelin seçileceği Gateway'in
 * gerçek kataloğu, profili ve yanıt başlıklarından gelen verilerle hesaplanır.
 * Bu modül model çağrısı yapmaz ve kota tahmini üretmez.
 */

export type TaskKind='simple-text'|'small-code'|'architecture'|'long-instruction'|'error-repair'|'roadmap-audit'|'test-analysis'|'general';

export interface RoutingRequest {
 goal:string;
 kind?:TaskKind;
 estimatedInputTokens?:number;
 estimatedOutputTokens?:number;
 needsToolCalling?:boolean;
 needsVision?:boolean;
 needsReasoning?:boolean;
 attachmentCount?:number;
}

export interface RouteCandidate {
 modelId:string;
 score:number;
 capabilityGaps:string[];
 quotaWarnings:string[];
 strengths:string[];
}

export interface ModelRoute {
 kind:TaskKind;
 request:{inputTokens:number;outputTokens:number;needsToolCalling:boolean;needsVision:boolean;needsReasoning:boolean};
 source:'gateway-catalog'|'gateway-profile'|'unknown';
 selected:RouteCandidate|null;
 alternatives:RouteCandidate[];
 acceptable:boolean;
 warnings:string[];
}

export type FailureKind='daily-quota'|'minute-quota'|'token-limit'|'model-access'|'provider-unavailable'|'gateway-connection'|'wrong-output'|'task-failure'|'unknown';

export interface FailureClassification {
 kind:FailureKind;
 evidence:string;
 retryAt:number|null;
 handledBy:'switch'|'wait'|'repair'|'block';
}

export interface RerouteResult {
 route:ModelRoute;
 action:'switch'|'wait'|'repair'|'block';
 reason:string;
 excludedModelIds:string[];
}

interface RequirementProfile {
 inputFloor:number;
 output:number;
 toolCalling:boolean;
 vision:boolean;
 reasoning:boolean;
 preferLargeContext:boolean;
 preferSmallFootprint:boolean;
 /** Kullanıcı hedefindeki tercih; yalnızca yetenekleri karşılayan adaylar arasında üstünlük sağlar. */
 preferredName?:string;
}

const profiles:Record<TaskKind,RequirementProfile>={
 'simple-text':{inputFloor:2000,output:1500,toolCalling:false,vision:false,reasoning:false,preferLargeContext:false,preferSmallFootprint:true},
 'test-analysis':{inputFloor:4000,output:2000,toolCalling:false,vision:false,reasoning:false,preferLargeContext:false,preferSmallFootprint:true},
 'small-code':{inputFloor:8000,output:3000,toolCalling:true,vision:false,reasoning:false,preferLargeContext:false,preferSmallFootprint:false},
 'error-repair':{inputFloor:12000,output:4000,toolCalling:true,vision:false,reasoning:true,preferLargeContext:false,preferSmallFootprint:false,preferredName:'big pickle'},
 'roadmap-audit':{inputFloor:16000,output:4000,toolCalling:false,vision:false,reasoning:true,preferLargeContext:true,preferSmallFootprint:false},
 'architecture':{inputFloor:32000,output:6000,toolCalling:true,vision:false,reasoning:true,preferLargeContext:true,preferSmallFootprint:false},
 'long-instruction':{inputFloor:64000,output:6000,toolCalling:false,vision:false,reasoning:false,preferLargeContext:true,preferSmallFootprint:false},
 general:{inputFloor:4000,output:2500,toolCalling:false,vision:false,reasoning:false,preferLargeContext:false,preferSmallFootprint:false}
};

const fold=(value:string)=>value.toLocaleLowerCase('tr-TR').replace(/\s+/g,' ').trim();

/** Görev türünü metinden çıkarır; model kimliğine bakmaz. */
export function inferTaskKind(text:string):TaskKind {
 const value=fold(text);
 const has=(...words:string[])=>words.some(word=>value.includes(word));
 if(has('hata onar','hatayı onar','fix the bug','repair the','stack trace','exception','test failure','başarısız test'))return 'error-repair';
 if(has('yol haritası denet','roadmap audit','gereksinim denet','requirement audit','kapsam denet'))return 'roadmap-audit';
 if(has('test sonu','test result','pytest','vitest','jest','ci log'))return 'test-analysis';
 if(has('mimari','architecture','migration','migrasyon','refactor','yeniden tasarım sistemi'))return 'architecture';
 if(has('uzun talimat','long instruction','bütün gereksinimler','all requirements','kod bloğu','code block'))return 'long-instruction';
 if(has('görsel','screenshot','ekran görüntüsü','image','resim'))return 'general';
 if(has('kod','source','fonksiyon','function','dosya','file','api','test yaz','unit test'))return 'small-code';
 if(value.length<400)return 'simple-text';
 return 'general';
}

function parseTokens(text:string):{input:number;output:number} {
 const input=/(?:yaklaşık\s*)?(\d[\d\s.,]*)\s*(?:token|tokens)/i.exec(text)?.[1];
 const output=/çıktı\s*(?:sınırı|limiti)?\s*[:=]?\s*(\d[\d\s.,]*)/i.exec(text)?.[1];
 const clean=(value:string|undefined)=>value?Math.max(1,Number(value.replace(/[^\d]/g,''))||1):undefined;
 return {input:clean(input)??estimateTokens(text),output:clean(output)??1500};
}

function buildRequest(request:RoutingRequest):ModelRoute['request'] {
 const parsed=parseTokens(request.goal);
 const kind=request.kind??inferTaskKind(request.goal);
 const profile=profiles[kind];
 const attachments=Math.max(0,request.attachmentCount??0)*2000;
 return {
  inputTokens:Math.max(1,request.estimatedInputTokens??Math.max(parsed.input+attachments,profile.inputFloor)),
  outputTokens:Math.max(1,request.estimatedOutputTokens??Math.max(profile.output,parsed.output)),
  needsToolCalling:request.needsToolCalling??profile.toolCalling,
  needsVision:request.needsVision??profile.vision,
  needsReasoning:request.needsReasoning??profile.reasoning
 };
}

function evaluate(model:GatewayModelView,request:ModelRoute['request'],kind:TaskKind):RouteCandidate {
 const profile=profiles[kind];
 const capabilities=model.capabilities,quota=model.quota;
 const capabilityGaps:string[]=[],quotaWarnings:string[]=[],strengths:string[]=[];
 if(!model.inferenceApproved)capabilityGaps.push('model çıkarım için onaylanmamış');
 if(capabilities.contextWindow!==null&&capabilities.contextWindow<request.inputTokens)capabilityGaps.push('bağlam penceresi isteğe yetersiz');
 if(capabilities.maxOutput!==null&&capabilities.maxOutput<request.outputTokens)capabilityGaps.push('çıktı sınırı isteğe yetersiz');
 if(request.needsToolCalling&&capabilities.toolCalling===false)capabilityGaps.push('araç çağrısı desteklenmiyor');
 if(request.needsVision&&capabilities.vision===false)capabilityGaps.push('görsel girdi desteklenmiyor');
 if(request.needsReasoning&&capabilities.reasoning===false)capabilityGaps.push('mantıksal akıl yürütme doğrulanmadı');
 if(request.needsToolCalling&&capabilities.toolCalling===true)strengths.push('araç çağrısı doğrulandı');
 if(request.needsReasoning&&capabilities.reasoning===true)strengths.push('akıl yürütme doğrulandı');
 if(request.needsVision&&capabilities.vision===true)strengths.push('görsel girdi doğrulandı');
 const reserved=quota.inputReservation??0,reservedOutput=quota.outputReservation??0;
 if(quota.inputReservation!==null&&capabilities.contextWindow!==null&&quota.inputReservation+request.inputTokens>capabilities.contextWindow)quotaWarnings.push('girdi ayırması bağlam penceresini aşıyor');
 if(quota.outputReservation!==null&&quota.outputReservation+request.outputTokens>(capabilities.maxOutput??Number.MAX_SAFE_INTEGER))quotaWarnings.push('çıktı ayırması çıktı sınırını aşıyor');
 if((quota.quotaWaitMs??0)>0)quotaWarnings.push('Gateway bekletme bildirdi: '+quota.quotaWaitMs+' ms');
 if(quota.source==='opencode-profile')strengths.push('gerçek OpenCode profil sınırı kullanıldı');
 else if(quota.source==='model-capabilities')strengths.push('gerçek Gateway katalog sınırı kullanıldı');
 else quotaWarnings.push('kapasite verisi Gateway tarafından doğrulanmadı');
 let score=100-capabilityGaps.length*100-quotaWarnings.length*10+strengths.length*4-reserved/20000-reservedOutput/20000;
 const preference=profile.preferredName?.toLocaleLowerCase('tr-TR');
 if(preference&&capabilityGaps.length===0&&fold(model.name+' '+model.id).includes(preference)){
  // Kullanıcı hedefindeki model tercihi yalnızca eşit yetenekli adaylar arasında üstünlük sağlar; yeteneği eksik model bu puanla seçilemez.
  score+=25;
  strengths.push('kullanıcı tercihi: '+profile.preferredName);
 }
 const context=capabilities.contextWindow;
 if(context!==null){
  const ratio=context/Math.max(1,request.inputTokens);
  if(profile.preferLargeContext)score+=Math.min(20,ratio*2);
  else if(profile.preferSmallFootprint)score-=Math.min(40,context/100000);
 }
 score-=Math.min(10,(quota.quotaWaitMs??0)/60000);
 return {modelId:model.id,score:Math.round(score*100)/100,capabilityGaps,quotaWarnings,strengths};
}

/** Gateway kataloğundan göreve uygun modeli deterministik olarak seçer. */
export function routeModel(request:RoutingRequest,models:GatewayModelView[],excludeModelIds:string[]=[]):ModelRoute {
 const normalized=buildRequest(request),kind=request.kind??inferTaskKind(request.goal);
 const excluded=new Set(excludeModelIds);
 const candidates=models.filter(model=>!excluded.has(model.id)).map(model=>evaluate(model,normalized,kind))
  .sort((a,b)=>b.score-a.score||a.modelId.localeCompare(b.modelId));
 const warnings:string[]=[];
 if(models.length===0)warnings.push('Gateway kataloğunda model yok; seçim yapılamadı.');
 if(excluded.size)warnings.push('Daha önce başarısız olan modeller dışlandı: '+[...excluded].join(', '));
 const usable=candidates.filter(candidate=>candidate.capabilityGaps.length===0);
 if(usable.length===0&&candidates.length)warnings.push('Katalogdaki hiçbir model bütün yetenek gereksinimlerini karşılamıyor; seçim yapılmadı.');
 const chosen=usable[0]??null;
 const source=chosen&&models.find(model=>model.id===chosen.modelId)?.quota.source==='opencode-profile'?'gateway-profile':models.length?'gateway-catalog':'unknown';
 return {kind,request:normalized,source,selected:chosen,alternatives:(chosen?candidates.filter(candidate=>candidate.modelId!==chosen.modelId):candidates).slice(0,10),acceptable:Boolean(chosen),warnings};
}

function errorMessage(error:unknown):string {
 if(error instanceof Error)return error.message;
 return typeof error==='string'?error:JSON.stringify(error??'');
}

function failureObject(error:unknown):Record<string,unknown> {
 if(!error||typeof error!=='object')return {};
 const value=error as Record<string,unknown>;
 return {...value,...(value.constraints&&typeof value.constraints==='object'?{constraints:value.constraints}:{})};
}

function retryAtOf(error:unknown):number|null {
 const value=failureObject(error);
 if(typeof value.retryAt==='number'&&Number.isFinite(value.retryAt))return value.retryAt;
 if(typeof value.retry_at==='number'&&Number.isFinite(value.retry_at))return value.retry_at;
 return null;
}

/** Gerçek hata kodları/durumlarıyla yedi hata sınıfını ayırır; veri yoksa unknown. */
export function classifyFailure(error:unknown,signals:{outputInvalid?:boolean;taskFailed?:boolean}={}):FailureClassification {
 const raw=errorMessage(error)+(error instanceof Error&&error.name?(' '+error.name):'');
 const text=fold(raw);
 const value=failureObject(error);
 const code=fold(typeof value.code==='string'?value.code:'');
 const status=typeof value.status==='number'?value.status:null;
 const retryAt=retryAtOf(error);
 const constraints=JSON.stringify(value.constraints??[]).toLocaleLowerCase('tr-TR');
 const quotas='quota_exceeded|quota_failure|resource_exhausted|rate_limit|rate limit|too_many_requests|too many requests|input tokens per minute|要求|kota|429|rpm|rpd|tpm|tpd';
 if(signals.outputInvalid||error instanceof Error&&error.name==='OpenCodeInvalidOutputError'||/invalid json|invalid.*output|parse.*(json|schema)|truncated|beklenmeyen çıktı|geçersiz çıktı|schema.*fail/i.test(raw+' '+text)){
  return {kind:'wrong-output',evidence:'Çıktı ayrıştırma/doğrulama hatası.',retryAt:null,handledBy:'repair'};
 }
 // 502/PROVIDER_UNAVAILABLE bir bağlantı sorunu değil, aynı isteğin
 // yeniden gönderilmemesi gereken terminal sağlayıcı durumudur.
 if(status===502||isProviderUnavailableError(error)||/gateway_error|provider_unavailable|tekrarlanan sağlayıcı denemeleri/i.test(text)){
  return {kind:'provider-unavailable',evidence:providerUnavailableMessage,retryAt:null,handledBy:'block'};
 }
 if(signals.taskFailed&&!/quota|limit|token|gateway|429|403/.test(text)){
  return {kind:'task-failure',evidence:'Görev çalışması gerçek test/kontrol hatasıyla sonuçlandı.',retryAt:null,handledBy:'repair'};
 }
 if(/gateway_unavailable|gateway_timeout|abort|econnreset|enotfound|network|fetch failed|zaman aşımı/.test(code+' '+text)||status===0){
  return {kind:'gateway-connection',evidence:'Gateway bağlantısı veya zaman aşımı hatası.',retryAt,handledBy:'wait'};
 }
 if(/unauthorized|forbidden|access_denied|model_not_found|not_approved|permission/.test(code+' '+text)||status===403||status===401){
  return {kind:'model-access',evidence:'Model erişimi veya yetkilendirme hatası.',retryAt:null,handledBy:'switch'};
 }
 const quotaSignal=code+' '+text+' '+constraints;
 if(!new RegExp(quotas).test(code+' '+text)&&(/context_length|max_tokens|token_limit|too_large|413|quota_request_too_large|token sınırı/.test(code+' '+text)||/token.*exceeded/.test(code+' '+text)&&!/rate limit|rate_limit|rpm|per minute|dakika|minute/.test(quotaSignal))){
  return {kind:'token-limit',evidence:'İstek/çıktı token sınırı hatası.',retryAt,handledBy:'repair'};
 }
 if(new RegExp(quotas).test(code+' '+text)){
  if(/daily|günlük|rpd|tpd|next day|yarın/.test(code+' '+text+' '+constraints))return {kind:'daily-quota',evidence:'Gateway günlük kota bildirimi.',retryAt,handledBy:'switch'};
  if(/minute|dakikalık|rpm|per.minute|retry-after/.test(code+' '+text+' '+constraints))return {kind:'minute-quota',evidence:'Gateway dakikalık kota bildirimi.',retryAt,handledBy:'switch'};
  if(retryAt&&retryAt-Date.now()>=6*3600_000)return {kind:'daily-quota',evidence:'Gateway yeniden deneme zamanı en az altı saat sonra.',retryAt,handledBy:'switch'};
  if(retryAt)return {kind:'minute-quota',evidence:'Gateway kısa yeniden deneme zamanı bildirdi.',retryAt,handledBy:'switch'};
  return {kind:'unknown',evidence:'Kota hatası var ancak pencere (günlük/dakikalık) Gateway tarafından bildirilmedi.',retryAt:null,handledBy:'block'};
 }
 return {kind:'unknown',evidence:'Hata sınıfı için gerçek kanıt yok; tahmin yapılmadı.',retryAt,handledBy:'block'};
}

/**
 * Hata türüne göre aynı isteği tekrar göndermeden yönlendirme kararı üretir.
 * Görev metni ve bağlamı değiştirilmez; yalnızca aday modeller filtrelenir.
 */
export function rerouteAfterFailure(request:RoutingRequest,models:GatewayModelView[],previous:ModelRoute,failure:FailureClassification):RerouteResult {
 const excluded=new Set(previous.selected?[previous.selected.modelId]:[]);
 if(failure.kind==='provider-unavailable')return {route:previous,action:'block',reason:failure.evidence+' Aynı istek otomatik olarak yeniden gönderilmez.',excludedModelIds:[...excluded]};
 if(failure.kind==='gateway-connection')return {route:previous,action:'wait',reason:'Gateway bağlantısı düzelmeden model değiştirmek işe yaramaz: '+failure.evidence,excludedModelIds:[...excluded]};
 if(failure.kind==='wrong-output'||failure.kind==='task-failure'||failure.kind==='unknown'||failure.kind==='token-limit'&&failure.handledBy==='repair'){
  return {route:previous,action:failure.handledBy==='block'?'block':'repair',reason:failure.evidence,excludedModelIds:[...excluded]};
 }
 const route=routeModel(request,models,[...excluded]);
 if(!route.selected){
  return {route,action:failure.retryAt?'wait':'block',reason:failure.retryAt?'Uygun alternatif model yok; Gateway yeniden deneme zamanı beklenir.':'Uygun alternatif model yok; aynı istek tekrar gönderilmedi.',excludedModelIds:[...excluded]};
 }
 return {route,action:'switch',reason:failure.evidence+' Görev bağlamı korunarak '+route.selected.modelId+' seçildi.',excludedModelIds:[...excluded]};
}

export function routeView(route:ModelRoute):ModelRouteView {
 return {kind:route.kind,source:route.source,selectedModelId:route.selected?.modelId??null,acceptable:route.acceptable,warnings:route.warnings};
}
