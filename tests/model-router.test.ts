import {describe,expect,it} from 'vitest';
import {
 classifyFailure,
 inferTaskKind,
 rerouteAfterFailure,
 routeModel,
 type RoutingRequest
} from '../electron/model-router';
import type {GatewayCapabilityView,GatewayModelView,GatewayQuotaView} from '../electron/gateway-manager';

function capabilities(overrides:Partial<GatewayCapabilityView>={}):GatewayCapabilityView {
 return {contextWindow:32768,maxOutput:8192,toolCalling:true,vision:false,reasoning:true,streaming:true,batch:false,coding:null,longText:null,jsonReliability:'unverified',...overrides};
}
function quota(overrides:Partial<GatewayQuotaView>={}):GatewayQuotaView {
 return {rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,inputTokens:32768,outputTokens:8192,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities',reservationSource:'unknown',...overrides};
}
function model(id:string,overrides:Partial<GatewayModelView>={}):GatewayModelView {
 return {id,name:id,provider:'echo',upstream:id,protocol:null,compatibility:null,inferenceApproved:true,capabilities:capabilities(),quota:quota(),...overrides};
}

const request=(value:Partial<RoutingRequest>={}):RoutingRequest=>({goal:'Küçük bir kaynak değişikliği yap.',...value});
const candidatesOf=(route:ReturnType<typeof routeModel>)=>[route.selected,...route.alternatives].filter((item):item is NonNullable<typeof item>=>Boolean(item));

describe('model-router · PAKET 4',()=>{
 it('görev türünü model kimliğine bakmadan çıkarır',()=>{
  expect(inferTaskKind('Stack trace incelendi, başarısız test var.')).toBe('error-repair');
  expect(inferTaskKind('Yol haritası denetimi yap.')).toBe('roadmap-audit');
  expect(inferTaskKind('Test sonuçlarını analiz et.')).toBe('test-analysis');
  expect(inferTaskKind('Yeni bir mimari kur, migrasyon gerekli.')).toBe('architecture');
  expect(inferTaskKind('Kısa metin düzeltmesi.')).toBe('simple-text');
 });

 it('basit metinde uygun küçük modeli, büyük kapasiteyi gereksiz yere seçmez',()=>{
  const models=[model('big',{capabilities:capabilities({contextWindow:1048576,maxOutput:65536}),quota:quota({contextWindow:1048576,outputTokens:65536,inputTokens:1048576})}),model('small',{capabilities:capabilities({contextWindow:32768,maxOutput:8192})})];
  const route=routeModel(request({kind:'simple-text'}),models);
  expect(route.acceptable).toBe(true);
  expect(route.selected?.modelId).toBe('small');
  expect(route.source).toBe('gateway-catalog');
 });

 it('kod görevinde araç çağrısı desteklemeyen modeli hariç tutar',()=>{
  const models=[model('no-tools',{capabilities:capabilities({toolCalling:false})}),model('with-tools',{capabilities:capabilities({toolCalling:true})})];
  const route=routeModel(request({kind:'small-code'}),models);
  expect(route.selected?.modelId).toBe('with-tools');
  expect(route.alternatives.some(item=>item.modelId==='no-tools'&&item.capabilityGaps.length>0)).toBe(true);
 });

 it('uzun talimatta yalnızca gerçek kapasitesi yeten modeli seçer',()=>{
  const models=[model('small'),model('long',{capabilities:capabilities({contextWindow:200000,maxOutput:16000}),quota:quota({contextWindow:200000,outputTokens:16000,inputTokens:200000,source:'opencode-profile'})})];
  const route=routeModel(request({kind:'long-instruction',estimatedInputTokens:120000}),models);
  expect(route.selected?.modelId).toBe('long');
  expect(route.source).toBe('gateway-profile');
  expect(route.alternatives[0]?.capabilityGaps.join(' ')).toContain('bağlam penceresi');
 });

 it('onaylanmamış modeli seçmez ve bilinmeyen yeteneği uydurma redd olarak saymaz',()=>{
  const models=[model('unapproved',{inferenceApproved:false}),model('unknown-caps',{capabilities:capabilities({toolCalling:null,reasoning:null})})];
  const route=routeModel(request({kind:'small-code'}),models);
  expect(route.selected?.modelId).toBe('unknown-caps');
  const rejected=candidatesOf(route).find(item=>item.modelId==='unapproved');
  expect(rejected?.capabilityGaps.join(' ')).toContain('onaylanmamış');
 });

 it('Gateway başlıklarından gelen bekletme ve ayırma verisiyle sıralama yapar',()=>{
  const busy=model('busy',{quota:quota({quotaWaitMs:300000,inputReservation:2000,reservationSource:'gateway-headers'})});
  const free=model('free');
  const route=routeModel(request({kind:'simple-text'}),[busy,free]);
  expect(route.selected?.modelId).toBe('free');
  expect(route.alternatives.find(item=>item.modelId==='busy')?.quotaWarnings.join(' ')).toContain('Gateway bekletme');
 });

 it('hata onarımında Big Pickle tercihini yalnızca yetenekli adaylar arasında uygular',()=>{
  const big=model('opencode/big-pickle',{name:'Big Pickle',capabilities:capabilities({contextWindow:200000,toolCalling:true,reasoning:true}),quota:quota({contextWindow:200000,inputTokens:200000,source:'opencode-profile'})});
  const other=model('other',{capabilities:capabilities({contextWindow:200000,toolCalling:true,reasoning:true}),quota:quota({contextWindow:200000,inputTokens:200000,source:'opencode-profile'})});
  const selected=routeModel(request({kind:'error-repair',estimatedInputTokens:50000}),[other,big]).selected;
  expect(selected?.modelId).toBe('opencode/big-pickle');
  expect(selected?.strengths.join(' ')).toContain('kullanıcı tercihi');
  const unapproved=routeModel(request({kind:'error-repair',estimatedInputTokens:50000}),[other,{...big,inferenceApproved:false}]).selected;
  expect(unapproved?.modelId).toBe('other');
 });

 it('katalog boşsa seçim yapmaz ve uydurma model üretmez',()=>{
  const route=routeModel(request(),[]);
  expect(route.selected).toBeNull();
  expect(route.acceptable).toBe(false);
  expect(route.source).toBe('unknown');
 });

 it('yedi hata sınıfını gerçek kanıtla ayırır',()=>{
  const daily=classifyFailure({code:'QUOTA_EXCEEDED',status:429,retryAt:Date.now()+24*3600_000,constraints:['rpd']});
  const minute=classifyFailure({code:'QUOTA_EXCEEDED',status:429,retryAt:Date.now()+30000,constraints:['rpm']});
  const token=classifyFailure({code:'CONTEXT_LENGTH_EXCEEDED',status:400});
  const access=classifyFailure({code:'MODEL_NOT_FOUND',status:403});
  const gateway=classifyFailure({code:'GATEWAY_TIMEOUT',status:0});
  const output=classifyFailure(new Error('Invalid JSON output'));
  const task=classifyFailure(new Error('test failed'),{taskFailed:true});
  const unknown=classifyFailure(new Error('bir şeyler oldu'));
  expect([daily.kind,minute.kind,token.kind,access.kind,gateway.kind,output.kind,task.kind,unknown.kind]).toEqual([
   'daily-quota','minute-quota','token-limit','model-access','gateway-connection','wrong-output','task-failure','unknown'
  ]);
  expect(unknown.handledBy).toBe('block');
 });

 it('başarısız modeli dışlayıp bağlamı koruyarak alternatife geçer',()=>{
  const models=[model('failed'),model('alternative')];
  const original=request({goal:'Hatalı kod uzun bir talimatla onarılacak.',kind:'error-repair'});
  const route=routeModel(original,[models[0]]);
  const rerouted=rerouteAfterFailure(original,models,route,classifyFailure({code:'MODEL_NOT_FOUND',status:403}));
  expect(rerouted.action).toBe('switch');
  expect(rerouted.route.selected?.modelId).toBe('alternative');
  expect(rerouted.excludedModelIds).toEqual(['failed']);
  expect(rerouted.route.request).toEqual(route.request);
 });

 it('bağlantı hatasında model değiştirmez, bozuk çıktıda onarım ister',()=>{
  const models=[model('first'),model('second')];
  const original=request({kind:'architecture'});
  const route=routeModel(original,models);
  const connection=rerouteAfterFailure(original,models,route,classifyFailure({code:'GATEWAY_UNAVAILABLE',status:0}));
  const wrong=rerouteAfterFailure(original,models,route,classifyFailure(new Error('Invalid JSON output')));
  expect(connection.action).toBe('wait');
  expect(connection.route.selected?.modelId).toBe('first');
  expect(wrong.action).toBe('repair');
  expect(wrong.route.selected?.modelId).toBe('first');
 });

 it('kota kanıtı varsa token-limit tahmini kotanın önüne geçmez',()=>{
  const failure=classifyFailure({code:'QUOTA_EXCEEDED',status:429,message:'token limit',retryAt:Date.now()+30000,constraints:['rpm']});
  expect(failure.kind).toBe('minute-quota');
  expect(failure.handledBy).toBe('switch');
 });

 it('502/PROVIDER_UNAVAILABLE terminal sağlayıcı hatası olarak sınıflanır',()=>{
  const failure=classifyFailure({status:502,message:'PROVIDER_UNAVAILABLE',code:'gateway_error'});
  expect(failure.kind).toBe('provider-unavailable');
  expect(failure.handledBy).toBe('block');
  expect(failure.retryAt).toBeNull();
 });

 it('sağlayıcı kullanılamazken model değiştirmez veya beklemez',()=>{
  const models=[model('first'),model('second')];
  const original=request({kind:'small-code'});
  const route=routeModel(original,models);
  const rerouted=rerouteAfterFailure(original,models,route,classifyFailure({status:502,message:'PROVIDER_UNAVAILABLE'}));
  expect(rerouted.action).toBe('block');
  expect(rerouted.route.selected?.modelId).toBe('first');
  expect(rerouted.excludedModelIds).toEqual(['first']);
 });

 it('tipik geçersiz çıktı hatasını onarım sınıfında tutar',()=>{
  const failure=classifyFailure(Object.assign(new Error('OpenCode geçersiz çıktı döndürdü.'),{name:'OpenCodeInvalidOutputError'}));
  expect(failure.kind).toBe('wrong-output');
  expect(failure.handledBy).toBe('repair');
 });

 it('alternatif yoksa aynı isteği tekrar göndermez',()=>{
  const models=[model('only')];
  const original=request({kind:'small-code'});
  const route=routeModel(original,models);
  const rerouted=rerouteAfterFailure(original,models,route,classifyFailure({code:'QUOTA_EXCEEDED',status:429,retryAt:Date.now()+30000,constraints:['rpm']}));
  expect(rerouted.action).toBe('wait');
  expect(rerouted.route.selected).toBeNull();
  expect(rerouted.excludedModelIds).toEqual(['only']);
 });
});
