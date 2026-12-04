import {describe,expect,it} from 'vitest';
import {GatewayError,GatewayManager,normalizeGatewayBaseUrl,type GatewayConfig,type GatewayTransport} from '../electron/gateway-manager.js';

const ACCOUNT='a536529a-565b-4577-b950-619128292bb7';
const TOKEN='secret-director-key';

function headers(init:RequestInit):Record<string,string>{
 return init.headers as Record<string,string>;
}
function json(data:unknown,status=200,extra:Record<string,string>={}){
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','x-request-id':'gw-'+status,...extra}});
}
const modelsBody={
 data:[
  {id:'11111111-1111-4111-8111-111111111111',owned_by:'Google Gemini (OpenAI uyumlu)',echo:{
   upstream_model:'models/gemini-2.5-flash',protocol:'openai-compatible',compatibility:'unverified',inference_approved:true,
   capabilities:{contextWindow:1048576,maxOutput:65536,toolCalling:true,vision:true,reasoning:true,streaming:true,batch:false}
  }},
  {id:'22222222-2222-4222-8222-222222222222',owned_by:'DeepSeek',echo:{
   upstream_model:'deepseek-chat',adapter_compatibility:'unverified',inference_approved:false,
   capabilities:{contextWindow:null,maxOutput:null,toolCalling:null,vision:null,reasoning:null,streaming:null,batch:null}
  }}
 ]
};
const profileBody={
 target:'opencode-v2',
 compatibility:'unverified',
 config:{providers:{echo:{models:{'11111111-1111-4111-8111-111111111111':{
  name:'models/gemini-2.5-flash',limit:{context:131072,output:32768}
 }}}}}
};

function healthyConfig(overrides:Partial<GatewayConfig>={}):GatewayConfig{
 return {enabled:true,baseUrl:'http://127.0.0.1:4310/',token:TOKEN,...overrides};
}
function transportFor(calls:{url:string;init:RequestInit}[],overrides:{client?:Response;models?:Response;chat?:()=>Response|Promise<Response>;jobs?:()=>Response|Promise<Response>;profile?:()=>Response|Promise<Response>;disconnect?:()=>Response|Promise<Response>}={}):GatewayTransport{
 return async(url,init)=>{
  calls.push({url,init});
  if(url.endsWith('/v1/client'))return overrides.client??json({client:'director'});
  if(url.endsWith('/v1/models'))return overrides.models??json(modelsBody);
  if(url.endsWith('/v1/opencode/disconnect'))return overrides.disconnect?await overrides.disconnect():json({removed:[],files:[]});
  if(url.startsWith('http://127.0.0.1:4310/v1/opencode/profile'))return overrides.profile?await overrides.profile():json(profileBody);
  if(url.endsWith('/v1/chat/completions'))return overrides.chat?await overrides.chat():json({id:'chatcmpl-1'});
  if(url.endsWith('/v1/jobs'))return overrides.jobs?await overrides.jobs():json({id:'33333333-3333-4333-8333-333333333333'},202);
  throw Error('Beklenmeyen istek: '+url);
 };
}

describe('GatewayManager · v0.7 Paket 1',()=>{
 it('yerel olmayan veya_path’li Gateway adreslerini reddeder',()=>{
  expect(normalizeGatewayBaseUrl('http://localhost:4310/v1/')).toBe('http://localhost:4310/');
  expect(normalizeGatewayBaseUrl('http://127.0.0.1:4310')).toBe('http://127.0.0.1:4310/');
  expect(()=>normalizeGatewayBaseUrl('https://gateway.example.com')).toThrow(/yerel/);
  expect(()=>normalizeGatewayBaseUrl('http://user:pass@127.0.0.1:4310')).toThrow(/kullanıcı/);
  expect(()=>normalizeGatewayBaseUrl('http://127.0.0.1:4310/api')).toThrow(/kök adres/);
 });

 it('devre dışıyken ağa dokunmaz ve gizli anahtarı dışarı vermez',async()=>{
  const transport:GatewayTransport=()=>{throw Error('Ağ çağrısı yapılmamalı.');};
  const manager=new GatewayManager(()=>healthyConfig({enabled:false}),transport);
  const view=await manager.refresh();
  expect(view.status).toBe('disabled');
  expect(view.models).toEqual([]);
  expect(JSON.stringify(view)).not.toContain(TOKEN);
 });

 it('gerçek /v1/client ve /v1/models sözleşmesinden bağlantı, model listesi ve yetenekler okur',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls));
  const view=await manager.refresh();
  expect(view.status).toBe('connected');
  expect(view.client).toBe('director');
  expect(view.models).toHaveLength(2);
  const model=view.models[0]!;
  expect(model.id).toBe('11111111-1111-4111-8111-111111111111');
  expect(model.upstream).toBe('models/gemini-2.5-flash');
  expect(model.capabilities.contextWindow).toBe(1048576);
  expect(model.capabilities.maxOutput).toBe(65536);
  expect(model.capabilities.toolCalling).toBe(true);
  expect(model.capabilities.vision).toBe(true);
  expect(model.capabilities.jsonReliability).toBe('unverified');
  expect(model.quota.inputTokens).toBe(1048576);
  expect(model.quota.outputTokens).toBe(65536);
  expect(model.quota.rpm).toBeNull();
  expect(model.quota.tpm).toBeNull();
  expect(model.quota.rpd).toBeNull();
  expect(model.quota.tpd).toBeNull();
  expect(model.quota.concurrent).toBeNull();
  expect(view.models[1]!.quota.source).toBe('unknown');
  expect(calls.map(call=>call.url)).toEqual(['http://127.0.0.1:4310/v1/client','http://127.0.0.1:4310/v1/models']);
  const requestIds=calls.map(call=>headers(call.init)['X-Request-ID']);
  expect(new Set(requestIds).size).toBe(1);
  expect(headers(calls[0]!.init)).toMatchObject({Authorization:'Bearer '+TOKEN,'X-Echo-Client':'director','X-Echo-Session-ID':'echo-director'});
  expect(headers(calls[0]!.init)['X-Request-ID']).toMatch(/^[0-9a-f-]{36}$/i);
  expect(view.gatewayRequestId).toBe('gw-200');
  expect(JSON.stringify(view)).not.toContain(TOKEN);
 });

 it('Director erişimli /v1/opencode/profile sınırlarını model kotasına uygular',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig({accountId:ACCOUNT}),transportFor(calls));
  await manager.refresh();
  const profile=await manager.profile('11111111-1111-4111-8111-111111111111');
  expect(profile).toMatchObject({modelId:'11111111-1111-4111-8111-111111111111',accountId:ACCOUNT,target:'opencode-v2',context:131072,output:32768});
  const profileCall=calls.at(-1)!;
  expect(profileCall.url).toContain('modelId=11111111-1111-4111-8111-111111111111');
  expect(profileCall.url).toContain('accountId='+ACCOUNT);
  expect(manager.snapshot().models[0]!.quota).toMatchObject({inputTokens:131072,outputTokens:32768,contextWindow:131072,source:'opencode-profile'});
 });

 it('Echo Manipulator genel ayarındaki sağlayıcı tanımlarını kaldırır',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{disconnect:()=>json({removed:['manipulator-google'],files:[{file:'PRIVATE_LOCAL_PATH\\.config\\opencode\\opencode.json',removed:['manipulator-google'],remaining:['google']}]})}));
  await manager.refresh();
  const result=await manager.removeOpenCodeProviders();
  const call=calls.at(-1)!;
  expect(call.url).toBe('http://127.0.0.1:4310/v1/opencode/disconnect');
  expect(call.init.method).toBe('POST');
  expect(headers(call.init)).toMatchObject({Authorization:'Bearer '+TOKEN,'X-Echo-Client':'director'});
  expect(result.removed).toEqual(['manipulator-google']);
  expect(result.files[0]!.remaining).toEqual(['google']);
 });

 it('profil okumak için hesap UUID’si gerekliyse açık hata verir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls));
  await manager.refresh();
  await expect(manager.profile('11111111-1111-4111-8111-111111111111')).rejects.toThrow(/hesap UUID/);
  expect(calls.some(call=>call.url.includes('/v1/opencode/profile'))).toBe(false);
 });

  it('Gateway gerçek kota başlıklarını okur; bildirilmeyen sınırları tahmin etmez',async()=>{
   const calls:{url:string;init:RequestInit}[]=[];
   const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{chat:()=>json({id:'chatcmpl-quota'},200,{
    'x-echo-rpm-limit':'60','x-echo-rpm-remaining':'12','x-echo-tpd-limit':'1000','x-echo-concurrent-limit':'2','x-echo-concurrent-in-use':'1','x-echo-reservation-id':'res-42'
   })}));
   await manager.refresh();
   await manager.chat({model:'11111111-1111-4111-8111-111111111111',messages:[]});
   const quota=manager.snapshot().models[0]!.quota;
   expect(quota).toMatchObject({rpm:60,rpmRemaining:12,tpd:1000,concurrent:2,concurrentInUse:1,reservationId:'res-42',reservationSource:'gateway-headers'});
   expect(quota.tpm).toBeNull();
   expect(quota.rpd).toBeNull();
   expect(quota.tpdRemaining).toBeNull();
  });
 it('Gateway yanıt başlıklarındaki gerçek ayırma ve bekleme verilerini kaydeder',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{chat:()=>json({id:'chatcmpl-2'},200,{
   'x-echo-input-reservation':'1024','x-echo-output-reservation':'2048','x-echo-quota-wait-ms':'75'
  })}));
  await manager.refresh();
  await manager.chat({model:'11111111-1111-4111-8111-111111111111',messages:[]});
  const quota=manager.snapshot().models[0]!.quota;
  expect(quota).toMatchObject({inputReservation:1024,outputReservation:2048,quotaWaitMs:75,reservationSource:'gateway-headers'});
  expect(quota.observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(quota.inputTokens).toBe(1048576);
  expect(JSON.stringify(quota)).not.toContain(TOKEN);
 });

 it('yetkilendirme hatasını açık mesaj ve olay kaydıyla gösterir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const unauthorized=json({error:{message:'UNAUTHORIZED',type:'gateway_error',code:'UNAUTHORIZED',request_id:'gw-401-body'}},401);
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{client:unauthorized}));
  const view=await manager.refresh();
  expect(view.status).toBe('error');
  expect(view.error).toMatch(/anahtarı geçersiz/);
  expect(view.lastIncident).toMatchObject({code:'UNAUTHORIZED',status:401,gatewayRequestId:'gw-401'});
  expect(view.models).toEqual([]);
  expect(JSON.stringify(view)).not.toContain(TOKEN);
 });

 it('aynı sohbet isteğini eşzamanlı olarak yalnızca bir kez Gateway’e gönderir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  let resolveChat:(response:Response)=>void=()=>{};
  const pending=new Promise<Response>(resolve=>{resolveChat=resolve;});
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{chat:()=>pending}));
  await manager.refresh();
  const body={model:'11111111-1111-4111-8111-111111111111',messages:[{role:'user',content:'aynı istek'}]};
  const first=manager.chat(body);
  const second=manager.chat({...body});
  expect(calls.filter(call=>call.url.endsWith('/v1/chat/completions'))).toHaveLength(1);
  resolveChat(json({id:'chatcmpl-1'},200,{'x-request-id':'gw-chat'}));
  const [a,b]=await Promise.all([first,second]);
  expect(a).toEqual(b);
  expect(a.data).toEqual({id:'chatcmpl-1'});
  expect(a.gatewayRequestId).toBe('gw-chat');
 });

 it('/v1/jobs idempotency anahtarını korur ve yeniden kullanımı bildirir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  let jobCalls=0;
  const manager=new GatewayManager(()=>healthyConfig({accountId:ACCOUNT}),transportFor(calls,{jobs:()=>{
   jobCalls+=1;
   return json({id:'33333333-3333-4333-8333-333333333333',state:jobCalls===1?'queued':'completed'},jobCalls===1?202:200);
  }}));
  await manager.refresh();
  const body={idempotencyKey:'gorev-anahtari-1',model:'11111111-1111-4111-8111-111111111111',messages:[]};
  const first=await manager.submitJob(body);
  const second=await manager.submitJob({...body});
  expect(first.reused).toBe(false);
  expect(second.reused).toBe(true);
  const jobCallsList=calls.filter(call=>call.url.endsWith('/v1/jobs'));
  expect(jobCallsList).toHaveLength(2);
  const payloads=jobCallsList.map(call=>JSON.parse(String(call.init.body)) as Record<string,unknown>);
  expect(payloads[0]!.idempotencyKey).toBe('gorev-anahtari-1');
  expect(payloads[0]!.accountId).toBe(ACCOUNT);
  expect(headers(jobCallsList[0]!.init)['X-Echo-Account-ID']).toBe(ACCOUNT);
 });

 it('Gateway 429 kota yanıtındaki gerçek retry_at ve kısıtları kaybeder',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const retryAt=Date.now()+60000;
  const constraints=[{metric:'requests',limit:15,windowMs:60000}];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls,{chat:()=>json({error:{message:'QUOTA_EXCEEDED',code:'QUOTA_EXCEEDED',retry_at:retryAt,constraints}},429,{'x-request-id':'gw-429'})}));
  await manager.refresh();
  await expect(manager.chat({model:'11111111-1111-4111-8111-111111111111',messages:[]})).rejects.toMatchObject({code:'QUOTA_EXCEEDED',status:429,retryAt,constraints});
  const incident=manager.snapshot().lastIncident;
  expect(incident).toMatchObject({code:'QUOTA_EXCEEDED',status:429,retryAt,gatewayRequestId:'gw-429'});
  expect(incident!.constraints).toEqual(constraints);
  expect(incident!.message).toMatch(/kotası doldu/);
  expect(JSON.stringify(manager.snapshot())).not.toContain(TOKEN);
 });

 it('uzun süren istekte zaman aşımını Gateway hatası olarak bildirir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const transport:GatewayTransport=async(url,init)=>{
   calls.push({url,init});
   if(url.endsWith('/v1/client'))return new Promise<Response>((_resolve,reject)=>{
    (init.signal as AbortSignal).addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})));
   });
   return json(modelsBody);
  };
  const manager=new GatewayManager(()=>healthyConfig({timeoutMs:1000}),transport);
  const view=await manager.refresh();
  expect(view.status).toBe('error');
  expect(view.error).toMatch(/zaman aşımı/);
  expect(view.lastIncident).toMatchObject({code:'GATEWAY_TIMEOUT',status:0});
  expect(calls).toHaveLength(1);
 });

 it('bağlantı kesildiğinde son bilinen modelleri korur ve yeni isteği engeller',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig(),transportFor(calls));
  await manager.refresh();
  const before=manager.snapshot();
  manager.setDisconnected('Ağ bağlantısı kesildi.');
  const after=manager.snapshot();
  expect(after.status).toBe('error');
  expect(after.error).toBe('Ağ bağlantısı kesildi.');
  expect(after.models).toEqual(before.models);
  await expect(manager.chat({model:'11111111-1111-4111-8111-111111111111',messages:[]})).rejects.toThrow(/bağlantı/);
  expect(calls.filter(call=>call.url.endsWith('/v1/chat/completions'))).toHaveLength(0);
  const changed=manager.snapshot();
  changed.models[0]!.name='değiştirildi';
  expect(manager.snapshot().models[0]!.name).toBe(before.models[0]!.name);
 });

 it('GatewayError gizli anahtarı taşımaz',()=>{
  const error=new GatewayError('UNAUTHORIZED',{code:'UNAUTHORIZED',status:401,requestId:'req-1'});
  expect(error).toBeInstanceOf(Error);
  expect(error.message).toMatch(/anahtarı geçersiz/);
  expect(JSON.stringify(error)).not.toContain(TOKEN);
 });

 it('akıllı parçalama kapasitesi yalnızca seçili gerçek Gateway modelinden gelir',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig({modelId:'11111111-1111-4111-8111-111111111111'}),transportFor(calls));
  await expect(manager.plannerCapacity()).resolves.toEqual({source:'gateway',modelId:'11111111-1111-4111-8111-111111111111',contextWindow:1048576,maxOutput:65536});
  expect(calls.filter(call=>call.url.endsWith('/v1/opencode/profile'))).toHaveLength(0);
 });

 it('profil okunabiliyorsa gerçek profil sınırları katalog yerine kullanılır',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig({accountId:ACCOUNT,modelId:'11111111-1111-4111-8111-111111111111'}),transportFor(calls));
  await expect(manager.plannerCapacity()).resolves.toEqual({source:'gateway',modelId:'11111111-1111-4111-8111-111111111111',contextWindow:131072,maxOutput:32768});
  expect(calls.filter(call=>call.url.includes('/v1/opencode/profile'))).toHaveLength(1);
 });

 it('model seçilmezse veya kapasite yoksa bilinmeyen döndürür, uydurma sınır üretmez',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const noModel=new GatewayManager(()=>healthyConfig(),transportFor(calls));
  await expect(noModel.plannerCapacity()).resolves.toEqual({source:'unknown',contextWindow:null,maxOutput:null});
  const noCapacity=new GatewayManager(()=>healthyConfig({modelId:'22222222-2222-4222-8222-222222222222'}),transportFor(calls));
  await expect(noCapacity.plannerCapacity()).resolves.toEqual({source:'unknown',contextWindow:null,maxOutput:null});
  expect(calls.filter(call=>call.url.includes('/v1/opencode/profile'))).toHaveLength(0);
 });

 it('bağlantı henüz yenilenmediyse yalnızca Gateway meta verisini okur',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const manager=new GatewayManager(()=>healthyConfig({modelId:'11111111-1111-4111-8111-111111111111'}),transportFor(calls));
  expect(manager.snapshot().status).toBe('disabled');
  await expect(manager.plannerCapacity()).resolves.toMatchObject({source:'gateway',contextWindow:1048576,maxOutput:65536});
  expect(calls.map(call=>call.url)).toEqual(['http://127.0.0.1:4310/v1/client','http://127.0.0.1:4310/v1/models']);
 });
});
