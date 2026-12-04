import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';

export type GatewayStatus='disabled'|'disconnected'|'connecting'|'connected'|'error';

export interface GatewayConfig {
  enabled:boolean;
  baseUrl:string;
  token:string;
  accountId?:string;
  modelId?:string;
  timeoutMs?:number;
}
export interface GatewayPlannerCapacity {
  source:'gateway'|'unknown';
  modelId?:string;
  contextWindow:number|null;
  maxOutput:number|null;
}

export interface GatewayCapabilityView {
  contextWindow:number|null;
  maxOutput:number|null;
  toolCalling:boolean|null;
  vision:boolean|null;
  reasoning:boolean|null;
  streaming:boolean|null;
  batch:boolean|null;
  coding:null;
  longText:null;
  jsonReliability:'unverified';
}

export interface GatewayQuotaView {
  rpm:number|null;
  tpm:number|null;
  rpd:number|null;
  tpd:number|null;
  concurrent:number|null;
  rpmRemaining?:number|null;
  tpmRemaining?:number|null;
  rpdRemaining?:number|null;
  tpdRemaining?:number|null;
  concurrentInUse?:number|null;
  reservationId?:string|null;
  inputTokens:number|null;
  outputTokens:number|null;
  contextWindow:number|null;
  inputReservation:number|null;
  outputReservation:number|null;
  quotaWaitMs:number|null;
  observedAt?:string;
  source:'model-capabilities'|'opencode-profile'|'unknown';
  reservationSource:'gateway-headers'|'unknown';
}
export interface GatewayProfileView {
  modelId:string;
  accountId:string;
  target:string;
  compatibility:string|null;
  context:number;
  output:number;
}
export interface GatewayOpenCodeRemovalView {
  removed:string[];
  files:Array<{file:string;removed:string[];remaining:string[]}>;
}

export interface GatewayModelView {
  id:string;
  name:string;
  provider:string;
  upstream:string;
  protocol:string|null;
  compatibility:string|null;
  inferenceApproved:boolean;
  capabilities:GatewayCapabilityView;
  quota:GatewayQuotaView;
}

export interface GatewayIncident {
  code:string;
  status:number;
  message:string;
  retryAt:number|null;
  constraints:unknown[];
  requestId:string;
  gatewayRequestId?:string;
  at:string;
}
export interface GatewayView {
  enabled:boolean;
  status:GatewayStatus;
  baseUrl?:string;
  client?:string;
  accountId?:string;
  modelId?:string;
  models:GatewayModelView[];
  checkedAt?:string;
  requestId?:string;
  gatewayRequestId?:string;
  error?:string;
  lastIncident?:GatewayIncident;
  quotaNote:string;
}

export class GatewayError extends Error {
  readonly code:string;
  readonly status:number;
  readonly retryAt:number|null;
  readonly constraints:unknown[];
  readonly requestId:string;
  readonly gatewayRequestId?:string;
  constructor(message:string,options:{code:string;status:number;retryAt?:number|null;constraints?:unknown[];requestId:string;gatewayRequestId?:string}){
    super(gatewayErrorMessage(message,options.retryAt));
    this.name='GatewayError';
    this.code=options.code;
    this.status=options.status;
    this.retryAt=options.retryAt??null;
    this.constraints=options.constraints??[];
    this.requestId=options.requestId;
    this.gatewayRequestId=options.gatewayRequestId;
  }
}

const modelSchema=z.object({
  id:z.string().min(1),
  owned_by:z.string().optional(),
  echo:z.object({
    upstream_model:z.string().optional(),
    protocol:z.string().optional(),
    compatibility:z.string().optional(),
    adapter_compatibility:z.string().optional(),
    inference_approved:z.boolean().optional(),
    capabilities:z.object({
      contextWindow:z.number().int().positive().nullable().optional(),
      maxOutput:z.number().int().positive().nullable().optional(),
      toolCalling:z.boolean().nullable().optional(),
      vision:z.boolean().nullable().optional(),
      reasoning:z.boolean().nullable().optional(),
      streaming:z.boolean().nullable().optional(),
      batch:z.boolean().nullable().optional()
    }).passthrough().optional()
  }).passthrough().optional()
}).passthrough();

const clientSchema=z.object({client:z.enum(['director','admin'])}).passthrough();

const gatewayErrors:Record<string,string>={
 UNAUTHORIZED:'Gateway anahtarı geçersiz veya Director yetkisi yok.',
 HOST_FORBIDDEN:'Gateway adresi bu makinede kabul edilmedi.',
 ORIGIN_FORBIDDEN:'Gateway isteğinin kaynağı kabul edilmedi.',
 NON_CANONICAL_API_PATH:'Gateway istek adresi geçersiz.',
 QUOTA_EXCEEDED:'Gateway kotası doldu; yeniden deneme zamanı Gateway tarafından bildirildi.',
 QUOTA_REQUEST_TOO_LARGE:'İstek Gateway kotasının izin verdiği sınırdan büyük.',
 GATEWAY_UNAVAILABLE:'Gateway’e ulaşılamadı.',
 GATEWAY_TIMEOUT:'Gateway zaman aşımına uğradı.'
};
function gatewayErrorMessage(code:string,retryAt?:number|null):string {
 const message=gatewayErrors[code]??code;
 if(!retryAt)return message;
 try{return message+' · '+new Date(retryAt).toLocaleTimeString('tr-TR');}catch{return message;}
}

export function normalizeGatewayBaseUrl(value:string):string {
  const url=new URL(value.trim());
  if(!['http:','https:'].includes(url.protocol))throw Error('Gateway adresi http veya https olmalı.');
  if(!['127.0.0.1','localhost','[::1]','::1'].includes(url.hostname))throw Error('Gateway yalnızca yerel adreslerde kullanılabilir.');
  if(url.username||url.password||url.search||url.hash)throw Error('Gateway adresinde kullanıcı bilgisi, sorgu veya fragment kullanılamaz.');
  const path=url.pathname.replace(/\/+$/,'');
  if(path&&path!=='/v1')throw Error('Gateway adresi kök adres veya /v1 olmalı.');
  return url.origin+'/';
}

export type GatewayTransport=(url:string,init:RequestInit)=>Promise<Response>;

interface GatewayCallResult<T> {
  data:T;
  requestId:string;
  gatewayRequestId?:string;
  headers:Headers;
  status:number;
}

function quotaFromCapabilities(capabilities:GatewayCapabilityView):GatewayQuotaView {
  const known=capabilities.contextWindow!==null||capabilities.maxOutput!==null;
  return {
    rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,
    rpmRemaining:null,tpmRemaining:null,rpdRemaining:null,tpdRemaining:null,concurrentInUse:null,reservationId:null,
    inputTokens:capabilities.contextWindow,
    outputTokens:capabilities.maxOutput,
    contextWindow:capabilities.contextWindow,
    inputReservation:null,outputReservation:null,quotaWaitMs:null,
    source:known?'model-capabilities':'unknown',
    reservationSource:'unknown'
  };
}

export class GatewayManager {
  private view:GatewayView={enabled:false,status:'disabled',models:[],quotaNote:'RPM/TPM/RPD/TPD/eşzamanlı yalnızca Gateway gerçek yanıt başlıklarında bildirilirse okunur; bildirilmeyen alanlar null kalır ve tahmin edilmez. Bağlam/çıktı katalog veya OpenCode profilinden, anlık ayırma ve rezervasyon kimliği Gateway yanıt başlıklarından okunur.'};
  private readonly inflight=new Map<string,Promise<unknown>>();

  constructor(
    private readonly getConfig:()=>GatewayConfig|undefined,
    private readonly transport:GatewayTransport=(url,init)=>fetch(url,init)
  ){}

  snapshot():GatewayView {
    return {...this.view,models:this.view.models.map(model=>({...model,capabilities:{...model.capabilities},quota:{...model.quota}})),...(this.view.lastIncident?{lastIncident:{...this.view.lastIncident,constraints:this.view.lastIncident.constraints.slice()}}:{})};
  }

  setDisconnected(message='Echo Manipulator bağlantısı kesildi.'):void {
    this.view={...this.view,status:this.view.enabled?'error':'disabled',error:message,checkedAt:new Date().toISOString()};
  }

  async refresh():Promise<GatewayView> {
    const config=this.getConfig();
    if(!config?.enabled||!config.token){
      this.view={enabled:false,status:'disabled',models:[],client:undefined,baseUrl:undefined,accountId:undefined,error:undefined,requestId:undefined,gatewayRequestId:undefined,quotaNote:this.view.quotaNote};
      return this.snapshot();
    }
    let baseUrl:string;
    try{baseUrl=normalizeGatewayBaseUrl(config.baseUrl);}
    catch(error){this.view={...this.view,enabled:true,status:'error',error:(error as Error).message,checkedAt:new Date().toISOString()};return this.snapshot();}
    const requestId=randomUUID();
    this.view={...this.view,enabled:true,status:'connecting',baseUrl,accountId:config.accountId,requestId,error:undefined};
    try{
      const client=await this.request(baseUrl,'/v1/client',{method:'GET'},config,requestId);
      const identity=clientSchema.parse(client.data);
      const listed=await this.request(baseUrl,'/v1/models',{method:'GET'},config,requestId);
      const schema=z.object({data:z.array(modelSchema)});
      const parsed=schema.parse(listed.data);
      const models=parsed.data.map(model=>{
        const capabilities=model.echo?.capabilities??{};
        const view:GatewayCapabilityView={
          contextWindow:capabilities.contextWindow??null,
          maxOutput:capabilities.maxOutput??null,
          toolCalling:capabilities.toolCalling??null,
          vision:capabilities.vision??null,
          reasoning:capabilities.reasoning??null,
          streaming:capabilities.streaming??null,
          batch:capabilities.batch??null,
          coding:null,
          longText:null,
          jsonReliability:'unverified'
        };
        return {
          id:model.id,
          name:model.owned_by||model.echo?.upstream_model||model.id,
          provider:model.owned_by||'',
          upstream:model.echo?.upstream_model||model.id,
          protocol:model.echo?.protocol??null,
          compatibility:model.echo?.adapter_compatibility??model.echo?.compatibility??null,
          inferenceApproved:model.echo?.inference_approved===true,
          capabilities:view,
          quota:quotaFromCapabilities(view)
        } satisfies GatewayModelView;
      });
      this.view={enabled:true,status:'connected',baseUrl,client:identity.client,accountId:config.accountId,modelId:config.modelId,models,checkedAt:new Date().toISOString(),requestId,gatewayRequestId:listed.gatewayRequestId??client.gatewayRequestId,error:undefined,lastIncident:undefined,quotaNote:this.view.quotaNote};
    }catch(error){
      const failure=error instanceof GatewayError?error:undefined;
      this.view={...this.view,status:'error',error:failure?.message??(error as Error).message,checkedAt:new Date().toISOString(),gatewayRequestId:failure?.gatewayRequestId,requestId:failure?.requestId??requestId};
    }
    return this.snapshot();
  }

  async models():Promise<GatewayModelView[]> {
    if(this.view.status!=='connected')await this.refresh();
    if(this.view.status!=='connected')throw Error(this.view.error??'Echo Manipulator bağlantısı hazır değil.');
    return this.snapshot().models;
  }

  /** Akıllı parçalama için yalnızca gerçek Gateway kapasitesini döndürür. */
  async plannerCapacity():Promise<GatewayPlannerCapacity> {
   const config=this.getConfig();
   const unknown:GatewayPlannerCapacity={source:'unknown',contextWindow:null,maxOutput:null};
   if(!config?.enabled||!config.modelId)return unknown;
   if(this.view.status!=='connected'){
    try{await this.models();}
    catch{return unknown;}
   }
   if(this.view.status!=='connected')return unknown;
   const model=this.view.models.find(item=>item.id===config.modelId);
   if(!model)return unknown;
   let contextWindow=model.quota.contextWindow??model.capabilities.contextWindow;
   let maxOutput=model.quota.outputTokens??model.capabilities.maxOutput;
   if(config.accountId&&model.quota.source!=='opencode-profile'){
    try{const profile=await this.profile(config.modelId);contextWindow=profile.context;maxOutput=profile.output;}
    catch{/* Profil okunamazsa gerçek katalog kapasitesi korunur. */}
   }
   if(!contextWindow||!maxOutput||contextWindow<=0||maxOutput<=0)return unknown;
   return {source:'gateway',modelId:config.modelId,contextWindow,maxOutput};
  }

  async profile(modelId:string):Promise<GatewayProfileView> {
   const config=this.connectedConfig();
   if(!config.accountId)throw Error('OpenCode profili için Gateway hesap UUID’si gerekli.');
   if(!/^[0-9a-f-]{36}$/i.test(modelId))throw Error('Geçersiz Gateway model kimliği.');
   const result=await this.request(config.baseUrl!,'/v1/opencode/profile?modelId='+encodeURIComponent(modelId)+'&accountId='+encodeURIComponent(config.accountId),{method:'GET'},config,randomUUID());
   const limitSchema=z.object({context:z.number().int().positive(),output:z.number().int().positive()}).passthrough();
   const modelSchema=z.object({limit:limitSchema}).passthrough();
   const schema=z.object({
    target:z.string().min(1),
    compatibility:z.string().nullable().optional(),
    config:z.object({providers:z.object({echo:z.object({models:z.record(z.string(),modelSchema)}).passthrough()}).passthrough()}).passthrough()
   }).passthrough();
   const parsed=schema.parse(result.data);
   const limit=parsed.config.providers.echo.models[modelId]?.limit;
   if(!limit)throw Error('Gateway profilinde bu modelin sınırı bulunamadı.');
   this.applyProfile(modelId,limit.context,limit.output);
   return {modelId,accountId:config.accountId,target:parsed.target,compatibility:parsed.compatibility??null,context:limit.context,output:limit.output};
  }

  /** Echo Manipulator’un OpenCode genel ayarına yazdığı sağlayıcı tanımlarını kaldırır. */
  async removeOpenCodeProviders():Promise<GatewayOpenCodeRemovalView> {
   const config=this.connectedConfig();
   const result=await this.request<unknown>(config.baseUrl,'/v1/opencode/disconnect',{method:'POST',body:'{}'},config,randomUUID());
   const schema=z.object({
    removed:z.array(z.string()),
    files:z.array(z.object({file:z.string(),removed:z.array(z.string()),remaining:z.array(z.string())}))
   });
   return schema.parse(result.data);
  }

  async chat(body:{model:string;messages:unknown[];[key:string]:unknown}):Promise<{data:unknown;requestId:string;gatewayRequestId?:string}> {
    const config=this.connectedConfig();
    const payload={...body};
    const key=this.dedupeKey('chat',payload);
    const pending=this.inflight.get(key) as Promise<{data:unknown;requestId:string;gatewayRequestId?:string}>|undefined;
    if(pending)return pending;
    const task=this.request(config.baseUrl!,'/v1/chat/completions',{method:'POST',body:JSON.stringify(payload)},config,randomUUID())
      .then(result=>{
       this.applyReservationHeaders(String(body.model),result.headers);
       return {data:result.data,requestId:result.requestId,gatewayRequestId:result.gatewayRequestId};
      });
    this.inflight.set(key,task);
    void task.then(()=>this.inflight.delete(key),()=>this.inflight.delete(key));
    return task;
  }

  async submitJob(body:{idempotencyKey:string;model:string;messages:unknown[];[key:string]:unknown}):Promise<{data:unknown;requestId:string;gatewayRequestId?:string;reused:boolean}> {
    const config=this.connectedConfig();
    const payload={...body,...(config.accountId?{accountId:config.accountId}:{})};
    const key=this.dedupeKey('job:'+body.idempotencyKey,payload);
    const pending=this.inflight.get(key) as Promise<{data:unknown;requestId:string;gatewayRequestId?:string;reused:boolean}>|undefined;
    if(pending)return pending;
    const task=this.request(config.baseUrl!,'/v1/jobs',{method:'POST',body:JSON.stringify(payload)},config,randomUUID())
      .then(result=>({data:result.data,requestId:result.requestId,gatewayRequestId:result.gatewayRequestId,reused:result.status===200}));
    this.inflight.set(key,task);
    void task.then(()=>this.inflight.delete(key),()=>this.inflight.delete(key));
    return task;
  }

  async job(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway iş kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/jobs/'+encodeURIComponent(id),{method:'GET'},config,randomUUID());
    return result.data;
  }

  async jobResult(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway iş kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/jobs/'+encodeURIComponent(id)+'/result',{method:'GET'},config,randomUUID());
    return result.data;
  }

  async cancelJob(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway iş kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/jobs/'+encodeURIComponent(id)+'/cancel',{method:'POST',body:'{}'},config,randomUUID());
    return result.data;
  }

  /** Bağımsız analiz istekleri için Echo Manipulator batch API'si. */
  async submitBatch(body:{mode:'managed'|'native';independent:true;idempotencyKey:string;accountId?:string;items:Array<{customId:string;protocol?:string;request:Record<string,unknown>}>}):Promise<{data:unknown;requestId:string;gatewayRequestId?:string;reused:boolean}> {
    const config=this.connectedConfig();
    const payload={...body,...(config.accountId&&!body.accountId?{accountId:config.accountId}:{})};
    const key=this.dedupeKey('batch:'+body.idempotencyKey,payload);
    const pending=this.inflight.get(key) as Promise<{data:unknown;requestId:string;gatewayRequestId?:string;reused:boolean}>|undefined;
    if(pending)return pending;
    const task=this.request(config.baseUrl!,'/v1/batches',{method:'POST',body:JSON.stringify(payload)},config,randomUUID())
      .then(result=>({data:result.data,requestId:result.requestId,gatewayRequestId:result.gatewayRequestId,reused:result.status===200}));
    this.inflight.set(key,task);
    void task.then(()=>this.inflight.delete(key),()=>this.inflight.delete(key));
    return task;
  }

  async batch(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway batch kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/batches/'+encodeURIComponent(id),{method:'GET'},config,randomUUID());
    const value=result.data as {batch?:unknown};
    return value?.batch??value;
  }

  async batchResults(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway batch kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/batches/'+encodeURIComponent(id)+'/results',{method:'GET'},config,randomUUID());
    return result.data;
  }

  async cancelBatch(id:string):Promise<unknown> {
    const config=this.connectedConfig();
    if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Geçersiz Gateway batch kimliği.');
    const result=await this.request(config.baseUrl!,'/v1/batches/'+encodeURIComponent(id)+'/cancel',{method:'POST',body:'{}'},config,randomUUID());
    const value=result.data as {batch?:unknown};
    return value?.batch??value;
  }

  private connectedConfig():GatewayConfig&{baseUrl:string} {
    const config=this.getConfig();
    if(!config?.enabled||!config.token)throw Error('Echo Manipulator bağlantısı kapalı.');
    if(this.view.status!=='connected')throw Error(this.view.error??'Echo Manipulator bağlantısı hazır değil.');
    const baseUrl=normalizeGatewayBaseUrl(config.baseUrl);
    if(this.view.baseUrl&&this.view.baseUrl!==baseUrl)throw Error('Gateway adresi değişti; bağlantıyı yenileyin.');
    return {...config,baseUrl};
  }

  private dedupeKey(prefix:string,payload:unknown):string {
    return prefix+':'+createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private updateModelQuota(modelId:string,update:(quota:GatewayQuotaView)=>GatewayQuotaView):void {
    const index=this.view.models.findIndex(model=>model.id===modelId);
    if(index<0)return;
    const models=this.view.models.slice();
    models[index]={...models[index]!,quota:update(models[index]!.quota)};
    this.view={...this.view,models};
  }

  private applyProfile(modelId:string,context:number,output:number):void {
    this.updateModelQuota(modelId,quota=>({...quota,inputTokens:context,outputTokens:output,contextWindow:context,source:'opencode-profile'}));
  }

  private headerNumber(headers:Headers,name:string):number|null {
    const raw=headers.get(name);
    if(raw===null)return null;
    const value=Number(raw);
    return Number.isFinite(value)&&value>=0?value:null;
  }

  private applyReservationHeaders(modelId:string,headers:Headers):void {
    const input=this.headerNumber(headers,'x-echo-input-reservation');
    const output=this.headerNumber(headers,'x-echo-output-reservation');
    const wait=this.headerNumber(headers,'x-echo-quota-wait-ms');
    const limits={
      rpm:this.headerNumber(headers,'x-echo-rpm-limit'),tpm:this.headerNumber(headers,'x-echo-tpm-limit'),
      rpd:this.headerNumber(headers,'x-echo-rpd-limit'),tpd:this.headerNumber(headers,'x-echo-tpd-limit'),
      concurrent:this.headerNumber(headers,'x-echo-concurrent-limit')
    };
    const remaining={
      rpm:this.headerNumber(headers,'x-echo-rpm-remaining'),tpm:this.headerNumber(headers,'x-echo-tpm-remaining'),
      rpd:this.headerNumber(headers,'x-echo-rpd-remaining'),tpd:this.headerNumber(headers,'x-echo-tpd-remaining'),
      concurrent:this.headerNumber(headers,'x-echo-concurrent-in-use')
    };
    const reservationId=headers.get('x-echo-reservation-id')??null;
    if(input===null&&output===null&&wait===null&&!Object.values(limits).some(value=>value!==null)&&!Object.values(remaining).some(value=>value!==null)&&!reservationId)return;
    this.updateModelQuota(modelId,quota=>({...quota,
      inputReservation:input??quota.inputReservation,
      outputReservation:output??quota.outputReservation,
      quotaWaitMs:wait??quota.quotaWaitMs,
      rpm:limits.rpm??quota.rpm,tpm:limits.tpm??quota.tpm,rpd:limits.rpd??quota.rpd,tpd:limits.tpd??quota.tpd,concurrent:limits.concurrent??quota.concurrent,
      rpmRemaining:remaining.rpm??quota.rpmRemaining,tpmRemaining:remaining.tpm??quota.tpmRemaining,rpdRemaining:remaining.rpd??quota.rpdRemaining,tpdRemaining:remaining.tpd??quota.tpdRemaining,concurrentInUse:remaining.concurrent??quota.concurrentInUse,
      reservationId:reservationId??quota.reservationId,
      reservationSource:'gateway-headers',
      observedAt:new Date().toISOString()
    }));
  }

  private async request<T>(baseUrl:string,endpoint:string,init:{method:string;body?:string},config:GatewayConfig,requestId:string):Promise<GatewayCallResult<T>> {
    const timeout=Math.min(Math.max(config.timeoutMs??180_000,1000),600_000);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const url=new URL(endpoint,baseUrl).href;
      const headers:Record<string,string>={
        Authorization:'Bearer '+config.token,
        'Content-Type':'application/json',
        'X-Request-ID':requestId,
        'X-Echo-Session-ID':'echo-director',
        'X-Echo-Client':'director'
      };
      if(config.accountId)headers['X-Echo-Account-ID']=config.accountId;
      const response=await this.transport(url,{...init,headers,signal:controller.signal});
      const text=await response.text();
      let data:unknown=undefined;
      if(text){try{data=JSON.parse(text);}catch{data=text;}}
      const body=(data&&typeof data==='object'?data as {error?:Record<string,unknown>}:{}).error??{};
      const gatewayRequestId=response.headers?.get?.('x-request-id')??(typeof body.request_id==='string'?body.request_id:undefined);
      if(!response.ok){
        const code=typeof body.code==='string'?body.code:typeof body.message==='string'?body.message:'GATEWAY_REQUEST_FAILED';
        const retryAfter=response.headers.get('retry-after');
        const retryAfterSeconds=retryAfter===null?NaN:Number(retryAfter);
        const retryAt=typeof body.retry_at==='number'?body.retry_at:
          Number.isFinite(retryAfterSeconds)&&retryAfterSeconds>=0?Date.now()+retryAfterSeconds*1000:null;
        const constraints=Array.isArray(body.constraints)?body.constraints:[];
        const failure=new GatewayError(code,{code,status:response.status,retryAt,constraints,requestId,gatewayRequestId});
        this.recordIncident(failure);
        throw failure;
      }
      return {data:data as T,requestId,gatewayRequestId,headers:response.headers,status:response.status};
    }catch(error){
      if(error instanceof GatewayError)throw error;
      const timeout=(error as Error)?.name==='AbortError';
      const code=timeout?'GATEWAY_TIMEOUT':'GATEWAY_UNAVAILABLE';
      const failure=new GatewayError(code,{code,status:0,requestId});
      this.recordIncident(failure);
      throw failure;
    }finally{clearTimeout(timer);}
  }

  private recordIncident(error:GatewayError):void {
    this.view={...this.view,lastIncident:{
      code:error.code,status:error.status,message:error.message,retryAt:error.retryAt,
      constraints:error.constraints,requestId:error.requestId,gatewayRequestId:error.gatewayRequestId,at:new Date().toISOString()
    }};
  }
}
