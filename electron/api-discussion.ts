import {z} from 'zod';
import {setTimeout as delay} from 'node:timers/promises';
import {analysisProviders,analysisProviderIds,type AnalysisProviderId} from '../src/analysis-providers.js';

export const apiDiscussionConfig = z.object({
 endpoint: z.string().trim().url().max(500),
 model: z.string().trim().min(1).max(160),
 key: z.string().trim().max(4096).regex(/^[\x21-\x7E]*$/)
}).strict().refine(({endpoint}) => {
 if(!URL.canParse(endpoint))return false;
 const url = new URL(endpoint);
 return !url.username && !url.password && !url.search && !url.hash &&
  (url.protocol === 'https:' || url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname));
}, 'HTTPS veya yerel HTTP adresi kullanın. Adrese anahtar ya da sorgu parametresi eklemeyin.');

export type ApiDiscussionConfig = z.infer<typeof apiDiscussionConfig>;
export const analysisProviderId = z.enum(analysisProviderIds);
const savedProfile = z.object({endpoint:z.string(),model:z.string(),encryptedKey:z.string().optional()});
export type SavedAnalysisProfile = z.infer<typeof savedProfile>;

export function readAnalysisProfiles(value:unknown):{active?:AnalysisProviderId;profiles:Partial<Record<AnalysisProviderId,SavedAnalysisProfile>>} {
 // Kaldırılan Google Gemini profili kayıtlıysa diğer sağlayıcılar korunur.
 const source=value&&typeof value==='object'?value as {active?:unknown;profiles?:Record<string,unknown>}:undefined;
 const migrated=source?{...source,profiles:source.profiles&&typeof source.profiles==='object'?{...source.profiles}:source.profiles}:value;
 if(migrated&&typeof migrated==='object'&&'profiles' in migrated){
  const profiles=(migrated as {profiles?:Record<string,unknown>}).profiles;
  if(profiles){delete profiles.gemini;if((migrated as {active?:unknown}).active==='gemini'){const keys=Object.keys(profiles);(migrated as {active?:unknown}).active=keys.includes('openrouter')?'openrouter':keys[0];}}
 }
 const current=z.object({active:analysisProviderId,profiles:z.partialRecord(analysisProviderId,savedProfile)}).safeParse(migrated);
 if(current.success){
  const meta=current.data.profiles.meta;
  if(meta?.endpoint==='https://api.meta.ai/v1/chat/completions')meta.endpoint=analysisProviders.meta.endpoint;
  return current.data;
 }
 const legacy=savedProfile.safeParse(value);
 return legacy.success?{active:'custom',profiles:{custom:legacy.data}}:{profiles:{}};
}

const generationPath=/\/(?:chat\/completions|responses)\/?$/;
const responsesPath=/\/responses\/?$/;
class InterruptedApiResponse extends Error {}
class UnavailableApiResponse extends Error {
 constructor(status:number,readonly retryAfterMs:number|undefined){
  super(`Analiz sağlayıcısı geçici olarak yanıt veremiyor (HTTP ${status}).`);
 }
}

function retryAfterMs(value:string|null){
 if(!value)return;
 const ms=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now();
 return Number.isFinite(ms)?Math.max(0,ms):undefined;
}

async function readApiJson(response:Response){
 const body=await response.text().catch(error=>{
  throw new InterruptedApiResponse('Analiz API yanıtı okunurken bağlantı kapandı.',{cause:error});
 });
 const clean=body.trim();
 if(!clean)throw Error('Analiz API boş yanıt döndürdü. Sağlayıcının adresini ve kullanılabilirliğini kontrol edin.');
 try{return JSON.parse(clean) as unknown;}
 catch{
  const type=response.headers.get('content-type')??'';
  if(type.includes('text/html')||clean.startsWith('<'))throw Error('Analiz API yerine bir web sayfası döndü. Sağlayıcının API adresini kullanın.');
  if(type.includes('text/event-stream')||/^(?:data:|event:)/.test(clean))throw Error('Sağlayıcı tek JSON yanıtı yerine bir akış gönderdi. Akışsız istekleri destekleyen API adresini kontrol edin.');
  throw Error('Sağlayıcının yanıtı geçerli JSON değil. API adresini veya sağlayıcının durumunu kontrol edin.');
 }
}

export async function listApiModels(config:ApiDiscussionConfig) {
 const url=new URL(config.endpoint);
 if(!generationPath.test(url.pathname))throw Error('Model listesini almak için adres /chat/completions veya /responses ile bitmeli.');
 url.pathname=url.pathname.replace(generationPath,'/models');
 const response=await fetch(url,{
  redirect:'error',signal:AbortSignal.timeout(15000),
  headers:config.key?{Authorization:'Bearer '+config.key}:{}
 }).catch(()=>{throw Error('Sağlayıcının model listesine ulaşılamadı.');});
 if(!response.ok){
  await response.body?.cancel().catch(()=>{});
  throw Error('Model listesi alınamadı (HTTP '+response.status+'). Model kimliğini elle girebilirsiniz.');
 }
 const result=z.object({data:z.array(z.object({id:z.string().min(1).max(160)}))}).safeParse(await readApiJson(response));
 if(!result.success)throw Error('Sağlayıcı uyumlu model listesi döndürmedi. Model kimliğini elle girebilirsiniz.');
 return [...new Set(result.data.data.map(model=>model.id).filter(id=>!config.key||!id.includes(config.key)))].sort().slice(0,1000);
}

const chatReply=z.object({choices:z.array(z.object({message:z.object({content:z.string()})})).min(1)});
const responsesReply=z.object({status:z.literal('completed').optional(),output:z.array(z.unknown())});
const messageItem=z.object({type:z.literal('message'),role:z.literal('assistant'),content:z.array(z.unknown())});
const textItem=z.object({type:z.literal('output_text'),text:z.string()});

function answerText(payload:unknown,responses:boolean){
 if(!responses)return chatReply.safeParse(payload).data?.choices[0].message.content;
 const result=responsesReply.safeParse(payload);
 if(!result.success)return;
 return result.data.output.flatMap(item=>{
  const message=messageItem.safeParse(item);
  if(!message.success)return [];
  return message.data.content.flatMap(content=>textItem.safeParse(content).data?.text??[]);
 }).join('\n');
}

export async function askApi(config:ApiDiscussionConfig, prompt:string, signal:AbortSignal) {
 const responses=responsesPath.test(new URL(config.endpoint).pathname);
 const body=responses
  ? {input:[{role:'user',content:[{type:'input_text',text:prompt}]}]}
  : {messages:[{role:'user',content:prompt}]};
 const payload=JSON.stringify({model:config.model,...body,stream:false});
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  const timeout=AbortSignal.timeout(attempt===0?120_000:240_000);
  try{
   const response=await fetch(config.endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.any([signal,timeout]),
    headers:{'Content-Type':'application/json',Accept:'application/json',...(config.key?{Authorization:'Bearer '+config.key}:{})},
    body:payload
   }).catch(error=>{
    const code=(error as {cause?:{code?:string}})?.cause?.code;
    const message='Analiz API bağlantısı tamamlanamadı. Adresi ve ağı kontrol edin.';
    if(['ECONNRESET','EPIPE','ETIMEDOUT','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT'].includes(code??'')){
     throw new InterruptedApiResponse(message,{cause:error});
    }
    throw Error(message,{cause:error});
   });
   if(!response.ok){
    await response.body?.cancel().catch(()=>{});
    if([502,503,504].includes(response.status))throw new UnavailableApiResponse(response.status,retryAfterMs(response.headers.get('Retry-After')));
    const message='Analiz API isteği başarısız (HTTP '+response.status+'). Model, anahtar ve kullanım hakkını kontrol edin.';
    throw Error(message);
   }
   const answer=answerText(await readApiJson(response),responses)?.trim();
   if(!answer||answer.length>64000)throw Error('Analiz API kullanılabilir bir metin yanıtı döndürmedi.');
   return config.key?answer.replaceAll(config.key,'[REDACTED]'):answer;
  }catch(error){
   signal.throwIfAborted();
   if(error instanceof UnavailableApiResponse){
    const wait=error.retryAfterMs??3000*2**attempt;
    if(attempt>=3||wait>30000){
     const advice=wait>30000?` Sağlayıcı ${Math.ceil(wait/1000)} saniye beklemeyi istiyor.`:' Yeniden denemeler tamamlandı.';
     throw Error(error.message+advice+' Biraz sonra aynı analizi yeniden başlatın.',{cause:error});
    }
    await delay(wait,undefined,{signal});
    continue;
   }
   if(!timeout.aborted&&!(error instanceof InterruptedApiResponse))throw error;
   if(attempt>0){
    const detail=timeout.aborted?'Sağlayıcı zamanında yanıt vermedi.':(error as Error).message;
    throw Error('Otomatik yeniden deneme de tamamlanamadı. '+detail,{cause:error});
   }
   await delay(1200,undefined,{signal});
  }
 }
}
