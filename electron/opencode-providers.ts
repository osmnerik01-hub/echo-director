import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {z} from 'zod';
import {openCodeExecutable} from './opencode.js';
import {safeEnvironment} from './rpc.js';
import {redact} from './store.js';
import type {OpenCodeProviderRemovalView,OpenCodeProviderView} from '../src/shared.js';

const run=promisify(execFile);
const providerSchema=z.object({
 id:z.string(),name:z.string(),
 methods:z.array(z.object({type:z.string(),names:z.array(z.string()).optional(),id:z.string().optional()}).passthrough()).default([]),
 connections:z.array(z.object({type:z.string(),id:z.string(),label:z.string(),method:z.string()}).passthrough()).default([])
}).passthrough();
const listSchema=z.object({data:z.array(providerSchema)}).passthrough();

const providerID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const echoMarker=/echo[\s_-]*manipulator/i;

/** OpenCode kataloğundaki bir bağlantının Echo Manipulator kaynaklı olup olmadığını belirler. */
export function isEchoProviderOrigin(provider:{id:string;name:string},connection:{id:string;label:string},echoNames:string[]=[]){
 const fields=[provider.id,provider.name,connection.id,connection.label].join(' ');
 if(echoMarker.test(fields))return true;
 const lowered=fields.toLocaleLowerCase('tr-TR');
 return echoNames.some(name=>name.trim().length>=4&&lowered.includes(name.trim().toLocaleLowerCase('tr-TR')));
}

/** Echo Manipulator kaynaklı bağlantıları güvenli katalog görünümünden seçer. */
export function echoRemovalTargets(providers:OpenCodeProviderView[]){
 return providers.flatMap(provider=>provider.connections.filter(connection=>connection.origin==='echo-manipulator').map(connection=>({provider:provider.id,credential:connection.id,label:provider.name+' · '+connection.label})));
}

/** Katalogdaki tüm bağlı kimlik bilgilerini seçer. */
export function allRemovalTargets(providers:OpenCodeProviderView[]){
 return providers.flatMap(provider=>provider.connections.map(connection=>({provider:provider.id,credential:connection.id,label:provider.name+' · '+connection.label})));
}

/**
 * OpenCode entegrasyon kataloğunu güvenli görünüme çevirir. Yalnız API anahtarı
 * kabul eden veya zaten bağlı sağlayıcılar listelenir; anahtar değeri okunmaz.
 */
export function providerCatalog(raw:unknown,echoNames:string[]=[]):OpenCodeProviderView[]{
 const parsed=listSchema.parse(raw).data;
 return parsed
  .filter(provider=>provider.methods.some(method=>method.type==='key')||provider.connections.length>0)
  .map(provider=>({
   id:provider.id,name:provider.name,
   methods:provider.methods.map(method=>({type:method.type,names:method.names,id:method.id})),
   connections:provider.connections.map(connection=>({id:connection.id,label:connection.label,method:connection.method,...(isEchoProviderOrigin(provider,connection,echoNames)?{origin:'echo-manipulator' as const}:{})}))
  }))
  .sort((a,b)=>a.name.localeCompare(b.name,'tr'));
}

/** Sağlayıcı hatasını iletmeden önce anahtarı ve bilinen kimlik kalıplarını temizler. */
export function providerFailure(text:string,secret?:string){
 const redacted=redact(String(text));
 return (secret?redacted.split(secret).join('[REDACTED]'):redacted).slice(-1200);
}

async function cli(args:string[],cwd:string){
 try{
  return await run(openCodeExecutable(),args,{cwd,windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,env:safeEnvironment()});
 }catch(error){
  const detail=error as {stderr?:string;stdout?:string;message?:string};
  const text=redact(String(detail.stderr||detail.stdout||detail.message||error)).slice(-1200);
  throw Error('OpenCode sağlayıcı işlemi tamamlanamadı. '+text);
 }
}

/**
 * OpenCode'nin entegrasyon kataloğu. Yalnızca sağlayıcı kimliği, adı, yöntemleri
 * ve bağlı kimlik bilgisinin kimliği/etiketi döner. API anahtarı asla okunmaz.
 */
export async function openCodeProviders(cwd:string,echoNames:string[]=[]):Promise<OpenCodeProviderView[]>{
 const {stdout}=await cli(['api','integration.list'],cwd);
 return providerCatalog(JSON.parse(stdout),echoNames);
}

/** API anahtarını yalnız OpenCode'ye iletir; Echo Director dosya/günlük/state yazmaz. */
export async function connectOpenCodeProvider(provider:string,key:string,label:string|undefined,cwd:string){
 if(!providerID.test(provider))throw Error('Geçersiz OpenCode sağlayıcı kimliği.');
 const secret=key.trim();if(secret.length<1||secret.length>10000)throw Error('API anahtarı boş veya çok uzun.');
 const cleanLabel=label?.trim().slice(0,80)||undefined;
 const body:Record<string,string>={key:secret};if(cleanLabel)body.label=cleanLabel;
 try{
  await cli(['api','integration.connect.key','--param','integrationID='+provider,'--data',JSON.stringify(body)],cwd);
 }catch(error){
  // Sağlayıcı hata metni anahtarı yansıtabilir; iletmeden önce kesin olarak temizle.
  throw Error(providerFailure(String(error),secret));
 }
}

/** Bağlı bir sağlayıcı kimlik bilgisini kaldırır. Anahtar değeri okunmaz. */
export async function disconnectOpenCodeProvider(provider:string,credential:string,cwd:string){
 if(!providerID.test(provider))throw Error('Geçersiz OpenCode sağlayıcı kimliği.');
 if(!providerID.test(credential))throw Error('Geçersiz OpenCode kimlik bilgisi.');
 await cli(['auth','logout',provider,credential],cwd);
}

/** Hedef listesindeki bağlantıları tek tek kaldırır; anahtar değerleri okunmaz. */
async function removeTargets(targets:ReturnType<typeof allRemovalTargets>,cwd:string):Promise<OpenCodeProviderRemovalView>{
 let removed=0,failed=0;const providers:string[]=[];
 for(const target of targets){
  try{await disconnectOpenCodeProvider(target.provider,target.credential,cwd);removed++;providers.push(target.label);}
  catch{failed++;}
 }
 return {removed,failed,providers};
}

/** Echo Manipulator kaynaklı bağlantıları OpenCode'dan kaldırır. */
export async function removeEchoManipulatorProviders(cwd:string,echoNames:string[]=[]):Promise<OpenCodeProviderRemovalView>{
 return removeTargets(echoRemovalTargets(await openCodeProviders(cwd,echoNames)),cwd);
}

/** OpenCode'daki mevcut bağlı sağlayıcıların tamamını kaldırır. */
export async function removeAllOpenCodeProviders(cwd:string):Promise<OpenCodeProviderRemovalView>{
 return removeTargets(allRemovalTargets(await openCodeProviders(cwd)),cwd);
}
