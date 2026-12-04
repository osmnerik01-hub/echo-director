/**
 * Resmî OpenAI "Sign in with ChatGPT" (SIWC) istemcisi.
 *
 * Bu modül Electron'a bağımlı değildir: tarayıcı açma, dosya saklama ve ağ
 * erişimi enjekte edilir. Böylece OAuth/PKCE/JWT davranışı gerçek hesap
 * kullanılmadan test edilebilir. Tokenlar hiçbir zaman renderer'a, günlüklere
 * veya JSON durum dosyasına yazılmaz.
 *
 * Akış: OAuth 2.0 Authorization Code + PKCE, loopback callback, OIDC id_token
 * doğrulaması, dinamik istemci kaydı ve sessiz token yenileme.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createHash, createPublicKey, randomBytes, randomUUID, verify as verifySignature} from 'node:crypto';
import type {ChatGptAccount,ChatGptModel,ChatGptStatus} from '../src/shared.js';

export const AUTH_ISSUER='https://auth.openai.com';
export const AUTHORIZE_ENDPOINT='https://auth.openai.com/api/accounts/authorize';
export const TOKEN_ENDPOINT='https://auth.openai.com/api/accounts/oauth/token';
export const RESOURCE='https://api.openai.com/v1';
export const MODELS_ENDPOINT='https://api.openai.com/v1/models';
export const DYNAMIC_CLIENT_ID='dynamic_agent_client';
export const AGENT_NAME='ECHO DIRECTOR';
export const PLAN_SCOPES=['openid','profile','email','offline_access','resource.invoke','chatgpt.tokens.use.direct'] as const;
const DIRECT_SCOPE='chatgpt.tokens.use.direct';
const CALLBACK_PATH='/auth/callback';
const ACCESS_SKEW_MS=60_000;

export type AuthErrorCode=
 |'not-signed-in'|'state-mismatch'|'nonce-mismatch'|'issuer-mismatch'|'audience-mismatch'
 |'token-expired'|'missing-client-id'|'client-id-mismatch'|'access-denied'|'plan-not-enabled'
 |'invalid-refresh'|'network'|'discovery'|'oauth'|'timeout'|'storage'|'jwt-invalid'|'journal';

export class ChatGptAuthError extends Error{
 readonly code:AuthErrorCode;
 readonly status?:number;
 readonly requestId?:string;
 constructor(code:AuthErrorCode,message:string,options:{status?:number;requestId?:string;cause?:unknown}={}){
  super(message,{cause:options.cause});
  this.name='ChatGptAuthError';
  this.code=code;
  this.status=options.status;
  this.requestId=options.requestId;
 }
}

/** Token benzeri metinleri hata mesajlarından temizler. */
export function scrubSecrets(value:unknown):string{
 let text=value instanceof Error?value.message:typeof value==='string'?value:JSON.stringify(value);
 text=String(text??'');
 return text
  .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi,'Bearer [GİZLİ]')
  .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[GİZLİ TOKEN]')
  .replace(/((?:access_token|refresh_token|id_token|code_verifier|client_secret|authorization)["']?\s*[:=]\s*["']?)[^\s"',}&]+/gi,'$1[GİZLİ]');
}

export function base64url(input:Buffer|string):string{
 return Buffer.from(input).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

export function createPkcePair(){
 const verifier=base64url(randomBytes(48));
 const challenge=base64url(createHash('sha256').update(verifier).digest());
 return {verifier,challenge,method:'S256' as const};
}

export function createState(){return base64url(randomBytes(32));}
export function createNonce(){return base64url(randomBytes(32));}

export interface IdTokenClaims{sub:string;email?:string;iss:string;aud:string|string[];exp:number;iat?:number;nbf?:number;nonce?:string;[key:string]:unknown}

export function decodeJwtPart<T>(part:string):T{
 try{return JSON.parse(Buffer.from(part,'base64url').toString('utf8')) as T;}
 catch(error){throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı okunamadı.',{cause:error});}
}

export type Jwk=Record<string,unknown>&{kid?:string;kty?:string;alg?:string;n?:string;e?:string;crv?:string;x?:string;y?:string};

export interface VerifyIdTokenOptions{
 idToken:string;
 jwks:{keys:Jwk[]};
 issuer?:string;
 clientId:string;
 nonce?:string;
 now?:number;
 /** Testlerde imza doğrulamasını atlamak için kullanılmaz; yalnızca açıkça istenirse. */
 skipSignature?:boolean;
}

/** OIDC id_token imzasını JWKS ile doğrular; issuer/audience/exp/nonce kontrollerini yapar. */
export function verifyIdToken(options:VerifyIdTokenOptions):IdTokenClaims{
 const {idToken,jwks,clientId,nonce}=options;
 const issuer=(options.issuer??AUTH_ISSUER).replace(/\/$/,'');
 const now=options.now??Date.now();
 const parts=idToken.split('.');
 if(parts.length!==3)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı üç bölümden oluşmalı.');
 const header=decodeJwtPart<{alg?:string;kid?:string;typ?:string}>(parts[0]);
 const alg=String(header.alg??'');
 if(!['RS256','RS384','RS512','ES256','ES384'].includes(alg))throw new ChatGptAuthError('jwt-invalid','Desteklenmeyen imza algoritması.');
 if(!options.skipSignature){
  const key=String(header.kid??'');
  const candidates=jwks.keys.filter(candidate=>!key||candidate.kid===key);
  if(!candidates.length)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı için imza anahtarı bulunamadı.');
  const signed=Buffer.from(parts[0]+'.'+parts[1]);
  const signature=Buffer.from(parts[2],'base64url');
  const verified=candidates.some(jwk=>{
   try{
    const publicKey=createPublicKey({key:jwk as any,format:'jwk'});
    const algorithm=alg.startsWith('RS')?`RSA-SHA${alg.slice(2)}`:'sha256';
    return verifySignature(algorithm,signed,alg.startsWith('ES')?{key:publicKey,dsaEncoding:'ieee-p1363'}:publicKey,signature);
   }catch{return false;}
  });
  if(!verified)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı imzası doğrulanamadı.');
 }
 const claims=decodeJwtPart<IdTokenClaims>(parts[1]);
 if(typeof claims.sub!=='string'||!claims.sub)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı özne bilgisi eksik.');
 if(String(claims.iss??'').replace(/\/$/,'')!==issuer)throw new ChatGptAuthError('issuer-mismatch','Kimlik tokenı düzenleyicisi beklenen adres değil.');
 const audience=Array.isArray(claims.aud)?claims.aud:[claims.aud];
 if(!audience.map(String).includes(clientId))throw new ChatGptAuthError('audience-mismatch','Kimlik tokenı bu istemci için düzenlenmemiş.');
 const expires=Number(claims.exp??0)*1000;
 if(!Number.isFinite(expires)||expires<=now-ACCESS_SKEW_MS)throw new ChatGptAuthError('token-expired','Kimlik tokenının süresi dolmuş.');
 if(claims.nbf!==undefined&&Number(claims.nbf)*1000>now+ACCESS_SKEW_MS)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı henüz geçerli değil.');
 if(nonce!==undefined&&claims.nonce!==nonce)throw new ChatGptAuthError('nonce-mismatch','Kimlik tokenı nonce değeri eşleşmiyor.');
 return claims;
}

export function hasDirectPlanScope(scopes:string[]){return scopes.map(scope=>scope.trim()).includes(DIRECT_SCOPE);}

export function parseScope(value:string|undefined|null):string[]{
 return String(value??'').split(/\s+/).map(scope=>scope.trim()).filter(Boolean);
}

export interface ChatGptCredentials{
 accountKey:string;
 label:string;
 email?:string;
 issuer:string;
 subject:string;
 clientId:string;
 hostId:string;
 idToken:string;
 accessToken:string;
 refreshToken:string;
 tokenType:string;
 expiresIn:number;
 scopes:string[];
 savedAt:string;
 earliestRefreshAt?:number;
 signedOut?:boolean;
}
export interface PersistedAuth{version:1;hostId:string;activeKey?:string;accounts:Record<string,ChatGptCredentials>}
export interface AuthStorage{load():PersistedAuth|undefined;save(state:PersistedAuth):void;}
export interface AuthCodec{available:boolean;encode(text:string):Buffer;decode(data:Buffer):string;}

/**
 * Dosya tabanlı kimlik deposu. Kodlayıcı Electron safeStorage (Windows DPAPI)
 * olmalıdır. Şifreleme kullanılamıyorsa `available=false` döner ve ana süreç
 * yalnızca bellekte çalışmayı seçer.
 */
export function createFileAuthStore(directory:string,codec:AuthCodec):AuthStorage{
 const file=path.join(directory,'credentials.bin');
 const hostFile=path.join(directory,'host.json');
 return {
  load(){
   try{
    let raw:PersistedAuth|undefined;
    if(fs.existsSync(file)&&codec.available)raw=JSON.parse(codec.decode(fs.readFileSync(file))) as PersistedAuth;
    if(raw&&raw.version!==1)return undefined;
    if(raw&&fs.existsSync(hostFile)){
     try{const host=JSON.parse(fs.readFileSync(hostFile,'utf8')) as {hostId?:string};if(host.hostId)raw.hostId=host.hostId;}catch{/* host identity falls back to stored record */}
    }
    if(raw?.hostId)fs.writeFileSync(hostFile,JSON.stringify({hostId:raw.hostId}),{mode:0o600});
    return raw;
   }catch{return undefined;}
  },
  save(state){
   if(!codec.available)return;
   fs.mkdirSync(directory,{recursive:true});
   const payload=codec.encode(JSON.stringify(state));
   const tmp=file+'.tmp';
   fs.writeFileSync(tmp,payload,{mode:0o600});
   fs.renameSync(tmp,file);
   fs.writeFileSync(hostFile,JSON.stringify({hostId:state.hostId}),{mode:0o600});
  }
 };
}

export function accountKeyFor(issuer:string,subject:string,clientId:string){
 return base64url(createHash('sha256').update(`${issuer}\n${subject}\n${clientId}`).digest()).slice(0,24);
}

export function accountLabel(email:string|undefined,subject:string){
 const clean=String(email??'').trim();
 return clean||`ChatGPT hesabı ${subject.slice(0,8)}`;
}

export interface AuthorizeParams{
 clientId:string;
 hostId:string;
 redirectUri:string;
 state:string;
 nonce:string;
 verifierChallenge:string;
 isNewRegistration:boolean;
 agentName?:string;
 idTokenHint?:string;
 loginHint?:string;
 promptConsent?:boolean;
 resource?:string;
 scopes?:readonly string[];
}
export function buildAuthorizeUrl(params:AuthorizeParams,endpoint=AUTHORIZE_ENDPOINT){
 const url=new URL(endpoint);
 const query=url.searchParams;
 query.set('client_id',params.clientId);
 query.set('response_type','code');
 query.set('redirect_uri',params.redirectUri);
 query.set('scope',(params.scopes??PLAN_SCOPES).join(' '));
 query.set('resource',params.resource??RESOURCE);
 query.set('state',params.state);
 query.set('nonce',params.nonce);
 query.set('code_challenge_method','S256');
 query.set('code_challenge',params.verifierChallenge);
 query.set('ext_agent_host_id',params.hostId);
 if(params.isNewRegistration){query.set('agent_name_hint',params.agentName??AGENT_NAME);}
 else{
  if(params.idTokenHint)query.set('id_token_hint',params.idTokenHint);
  if(params.loginHint)query.set('login_hint',params.loginHint);
 }
 if(params.promptConsent)query.set('prompt','consent');
 return url.toString();
}

interface PendingAuthorization{
 state:string;
 nonce:string;
 verifier:string;
 redirectUri:string;
 clientId:string;
 isNew:boolean;
 accountKey?:string;
 resolve:(status:ChatGptStatus)=>void;
 reject:(error:Error)=>void;
 timer:NodeJS.Timeout;
}
interface DiscoveryDocument{issuer?:string;authorization_endpoint?:string;token_endpoint?:string;revocation_endpoint?:string;jwks_uri?:string;userinfo_endpoint?:string}

export interface ChatGptAuthOptions{
 storage?:AuthStorage;
 openExternal?:(url:string)=>Promise<void>;
 fetchImpl?:typeof fetch;
 now?:()=>number;
 issuer?:string;
 authorizeEndpoint?:string;
 tokenEndpoint?:string;
 discoveryUrl?:string;
 modelsEndpoint?:string;
 agentName?:string;
 callbackPort?:number;
 signInTimeoutMs?:number;
 onStatusChange?:(status:ChatGptStatus)=>void;
}

/**
 * ChatGPT Plan oturum yöneticisi. Tokenlar yalnızca bu sınıfın içinde tutulur;
 * `status()` çıktısı token içermez.
 */
export class ChatGptAuth{
 private storage?:AuthStorage;
 private openExternal:(url:string)=>Promise<void>;
 private fetchImpl:typeof fetch;
 private now:()=>number;
 private issuer:string;
 private authorizeEndpoint:string;
 private tokenEndpoint:string;
 private discoveryUrl:string;
 private modelsEndpoint:string;
 private agentName:string;
 private callbackPort:number;
 private signInTimeoutMs:number;
 private onStatusChange?:(status:ChatGptStatus)=>void;

 private state:PersistedAuth;
 private pending?:PendingAuthorization;
 private server?:http.Server;
 private serverPort=0;
 private refreshing?:Promise<ChatGptCredentials>;
 private discovery?:DiscoveryDocument;
 private models:ChatGptModel[]=[];
 private selectedModel='';
 private phase:'unavailable'|'signed-out'|'authorizing'|'connected'|'expired'|'error'='signed-out';
 private message='ChatGPT Plan hesabı bağlı değil.';
 private errorCode?:string;

 constructor(options:ChatGptAuthOptions={}){
  this.storage=options.storage;
  this.openExternal=options.openExternal??(async()=>{throw new ChatGptAuthError('oauth','Tarayıcı açma işlevi yapılandırılmadı.');});
  this.fetchImpl=options.fetchImpl??fetch;
  this.now=options.now??Date.now;
  this.issuer=(options.issuer??AUTH_ISSUER).replace(/\/$/,'');
  this.authorizeEndpoint=options.authorizeEndpoint??AUTHORIZE_ENDPOINT;
  this.tokenEndpoint=options.tokenEndpoint??TOKEN_ENDPOINT;
  this.discoveryUrl=options.discoveryUrl??`${this.issuer}/.well-known/openid-configuration`;
  this.modelsEndpoint=options.modelsEndpoint??MODELS_ENDPOINT;
  this.agentName=options.agentName??AGENT_NAME;
  this.callbackPort=options.callbackPort??0;
  this.signInTimeoutMs=options.signInTimeoutMs??5*60_000;
  this.onStatusChange=options.onStatusChange;
  const loaded=this.storage?.load();
  this.state={version:1,hostId:loaded?.hostId??`urn:uuid:${randomUUID()}`,activeKey:loaded?.activeKey,accounts:loaded?.accounts??{}};
  if(!this.state.hostId.startsWith('urn:uuid:'))this.state.hostId=`urn:uuid:${this.state.hostId}`;
  this.selectedModel=this.activeCredentials()?.clientId?'' : '';
  if(this.activeCredentials())this.phase='connected';
  this.persistState();
 }

 get hostId(){return this.state.hostId;}
 get activeKey(){return this.state.activeKey;}

 private persistState(){try{this.storage?.save(this.state);}catch{/* disk protection is best-effort; memory state remains valid */}}

 private activeCredentials():ChatGptCredentials|undefined{
  const key=this.state.activeKey;
  if(!key)return undefined;
  const account=this.state.accounts[key];
  return account&&!account.signedOut?account:undefined;
 }

 private emit(){this.onStatusChange?.(this.status());}

 /** Renderer'a güvenli, token içermeyen durum. */
 status():ChatGptStatus{
  const active=this.activeCredentials();
  const accounts:ChatGptAccount[]=Object.values(this.state.accounts).map(account=>({
   key:account.accountKey,
   label:account.label,
   email:account.email,
   active:account.accountKey===this.state.activeKey,
   planEnabled:hasDirectPlanScope(account.scopes),
   signedOut:Boolean(account.signedOut)
  }));
  let state=this.phase;
  let message=this.message;
  if(active){
   const expires=Date.parse(active.savedAt)+Math.max(0,active.expiresIn)*1000;
   if(expires-ACCESS_SKEW_MS<=this.now()){state='expired';message='ChatGPT Plan oturumunun süresi doldu. Yenileniyor veya yeniden giriş gerekiyor.';}
   else if(hasDirectPlanScope(active.scopes)){state='connected';message='ChatGPT Plan hesabı bağlı. Sohbet bu hesabın planı üzerinden çalışır.';}
   else{state='connected';message='ChatGPT hesabı bağlı ancak ChatGPT Plan kullanım izni verilmedi.';}
  }
  return {
   state,
   connected:Boolean(active),
   planEnabled:Boolean(active&&hasDirectPlanScope(active.scopes)),
   message:scrubSecrets(message),
   account:active?{key:active.accountKey,label:active.label,email:active.email}:undefined,
   accounts,
   models:this.models,
   selectedModel:this.selectedModel||undefined,
   expiresAt:active?Date.parse(active.savedAt)+Math.max(0,active.expiresIn)*1000:undefined,
   code:this.errorCode
  };
 }

 private setPhase(phase:ChatGptStatus['state'],message:string,code?:string){
  this.phase=phase;
  this.message=message;
  this.errorCode=code;
  this.emit();
 }

 private async loadDiscovery():Promise<DiscoveryDocument>{
  if(this.discovery)return this.discovery;
  try{
   const response=await this.fetchImpl(this.discoveryUrl,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10_000)});
   if(!response.ok)throw Error(`HTTP ${response.status}`);
   this.discovery=await response.json() as DiscoveryDocument;
  }catch{
   // Bilinen üretim uçlarıyla devam et; ağ hatası kimlik bilgilerini silmez.
   this.discovery={issuer:this.issuer,authorization_endpoint:this.authorizeEndpoint,token_endpoint:this.tokenEndpoint};
  }
  return this.discovery;
 }

 private async jwks(uri?:string){
  const target=uri??(await this.loadDiscovery()).jwks_uri??`${this.issuer}/.well-known/jwks.json`;
  const response=await this.fetchImpl(target,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12_000)});
  if(!response.ok)throw new ChatGptAuthError('discovery',`Kimlik anahtarları alınamadı (HTTP ${response.status}).`,{status:response.status});
  const value=await response.json() as {keys?:Jwk[]};
  if(!Array.isArray(value.keys)||!value.keys.length)throw new ChatGptAuthError('discovery','Kimlik anahtarı listesi boş.');
  return {keys:value.keys};
 }

 private async ensureServer(){
  if(this.server)return;
  await new Promise<void>((resolve,reject)=>{
   const server=http.createServer((request,response)=>void this.handleRequest(request,response));
   server.on('error',error=>{this.server=undefined;reject(new ChatGptAuthError('oauth','Yerel giriş dinleyicisi açılamadı: '+scrubSecrets(error),{cause:error}));});
   server.listen(this.callbackPort,'127.0.0.1',()=>{
    const address=server.address();
    if(!address||typeof address==='string'){server.close();reject(new ChatGptAuthError('oauth','Yerel giriş adresi alınamadı.'));return;}
    this.server=server;this.serverPort=address.port;resolve();
   });
  });
 }

 private async handleRequest(request:http.IncomingMessage,response:http.ServerResponse){
  const host=request.headers.host??`127.0.0.1:${this.serverPort}`;
  const url=new URL(request.url??'/',`http://${host}`);
  if(url.pathname!==CALLBACK_PATH){
   response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});response.end('Bulunamadı.');
   return;
  }
  const html=(title:string,detail:string,ok:boolean)=>`<!doctype html><html lang="tr"><meta charset="utf-8"><title>${title}</title><body style="font-family:Segoe UI,sans-serif;background:#0b1220;color:#e8eefc;padding:40px"><h1>${title}</h1><p>${detail}</p><p style="color:#8fa3c8">${ok?'Bu pencereyi kapatıp ECHO DIRECTOR uygulamasına dönebilirsiniz.':'Sorunu düzeltmek için uygulamadan yeniden deneyin.'}</p></body></html>`;
  try{
   const result=await this.completeCallback(url.searchParams);
   response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   response.end(html('ChatGPT bağlantısı tamamlandı',`${result}`,true));
  }catch(error){
   const detail=scrubSecrets(error);
   response.writeHead(400,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   response.end(html('ChatGPT bağlantısı tamamlanamadı',detail,false));
  }
 }

 /**
   * Tarayıcı callback'ini işler. Testlerde doğrudan çağrılabilir.
   * Durum parametresi, hata ve istemci kimliği değişikliği doğrulanır.
   */
 async completeCallback(params:URLSearchParams):Promise<string>{
  const pending=this.pending;
  if(!pending)throw new ChatGptAuthError('state-mismatch','Bekleyen bir ChatGPT giriş isteği yok.');
  const state=params.get('state')??'';
  if(state!==pending.state)throw new ChatGptAuthError('state-mismatch','Güvenlik durumu (state) eşleşmiyor. Giriş reddedildi.');
  const oauthError=params.get('error');
  if(oauthError){
   this.pending=undefined;clearTimeout(pending.timer);
   const code=oauthError==='access_denied'?'access-denied':'oauth';
   const error=new ChatGptAuthError(code,oauthError==='access_denied'?'Kullanıcı ChatGPT Plan iznini vermedi.':'ChatGPT yetkilendirmesi reddedildi: '+scrubSecrets(params.get('error_description')??oauthError));
   pending.reject(error);this.setPhase('signed-out',error.message,error.code);this.closeServerSoon();throw error;
  }
  const code=params.get('code');
  if(!code){const error=new ChatGptAuthError('oauth','Yetkilendirme kodu dönmedi.');this.pending=undefined;clearTimeout(pending.timer);pending.reject(error);throw error;}
  const callbackClient=params.get('client_id')??undefined;
  if(pending.isNew){
   if(!callbackClient)throw new ChatGptAuthError('missing-client-id','Yeni kayıt callback’i verilmiş istemci kimliğini içermiyor.');
  }else if(callbackClient&&callbackClient!==pending.clientId){
   const error=new ChatGptAuthError('client-id-mismatch','Callback farklı bir istemci kimliği döndürdü. Kayıt değiştirilmedi.');
   this.pending=undefined;clearTimeout(pending.timer);pending.reject(error);this.setPhase('error',error.message,error.code);throw error;
  }
  const clientId=pending.isNew?callbackClient!:pending.clientId;
  const tokens=await this.exchangeCode(code,clientId!,pending.verifier,pending.redirectUri);
  const claims=await this.validateTokens(tokens,{clientId,nonce:pending.nonce});
  this.pending=undefined;clearTimeout(pending.timer);
  const account=this.storeCredentials(tokens,claims,clientId,pending.isNew);
  this.setActive(account);
  pending.resolve(this.status());
  this.closeServerSoon();
  return `${account.label} hesabı bağlandı.${hasDirectPlanScope(account.scopes)?' ChatGPT Plan kullanım izni doğrulandı.':' ChatGPT Plan kullanım izni verilmedi.'}`;
 }

 private closeServerSoon(){
  // Callback yanıtının gönderilmesini bekle, sonra dinleyiciyi kapat.
  setTimeout(()=>{try{this.server?.close();}catch{}this.server=undefined;this.serverPort=0;},50);
 }

 private async exchangeCode(code:string,clientId:string,verifier:string,redirectUri:string){
  const body=new URLSearchParams({
   grant_type:'authorization_code',
   client_id:clientId,
   code,
   code_verifier:verifier,
   redirect_uri:redirectUri,
   resource:RESOURCE
  });
  const response=await this.fetchImpl(this.tokenEndpoint,{
   method:'POST',
   headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
   body,
   signal:AbortSignal.timeout(30_000)
  });
  return this.readTokenResponse(response,'Yetkilendirme kodu değiştirilemedi.');
 }

 private async readTokenResponse(response:Response,context:string):Promise<Record<string,any>>{
  const text=await response.text();
  let payload:any={};
  try{payload=text?JSON.parse(text):{};}catch{/* non-JSON error body */}
  if(!response.ok){
   const code=String(payload?.error?.code??payload?.error??payload?.code??`http_${response.status}`);
   const message=String(payload?.error_description??payload?.error?.message??payload?.detail??payload?.message??text.slice(0,300));
   throw new ChatGptAuthError(mapTokenErrorCode(code),`${context} (${response.status}): ${scrubSecrets(message)}`,{status:response.status,requestId:response.headers.get('x-request-id')??undefined});
  }
  if(!payload?.access_token)throw new ChatGptAuthError('oauth',`${context}: erişim tokenı dönmedi.`);
  return payload;
 }

 private async validateTokens(payload:Record<string,any>,expected:{clientId:string;nonce?:string}){
  const idToken=String(payload.id_token??'');
  if(!idToken)throw new ChatGptAuthError('jwt-invalid','Kimlik tokenı dönmedi.');
  const discovery=await this.loadDiscovery();
  const jwks=await this.jwks(discovery.jwks_uri);
  return verifyIdToken({
   idToken,
   jwks,
   issuer:discovery.issuer??this.issuer,
   clientId:expected.clientId,
   nonce:expected.nonce,
   now:this.now()
  });
 }

 private storeCredentials(payload:Record<string,any>,claims:IdTokenClaims,clientId:string,isNew:boolean){
  const scopes=parseScope(payload.scope);
  const issuer=String(claims.iss??this.issuer).replace(/\/$/,'');
  const subject=String(claims.sub);
  const accountKey=accountKeyFor(issuer,subject,clientId);
  const existing=this.state.accounts[accountKey];
  const email=typeof claims.email==='string'&&claims.email.trim()?claims.email.trim():existing?.email;
  const credentials:ChatGptCredentials={
   accountKey,
   label:accountLabel(email,subject),
   email,
   issuer,
   subject,
   clientId,
   hostId:this.state.hostId,
   idToken:String(payload.id_token),
   accessToken:String(payload.access_token),
   refreshToken:String(payload.refresh_token??'')||existing?.refreshToken||'',
   tokenType:String(payload.token_type??'Bearer'),
   expiresIn:Number(payload.expires_in??3600)||3600,
   scopes:scopes.length?scopes:existing?.scopes??[],
   savedAt:new Date(this.now()).toISOString(),
   earliestRefreshAt:payload.earliest_refresh_at?Date.parse(String(payload.earliest_refresh_at))||undefined:undefined,
   signedOut:false
  };
  if(isNew&&!credentials.clientId.startsWith('oaiapp_'))this.setPhase('connected','İstemci kimliği kaydedildi.',undefined);
  this.state.accounts[accountKey]=credentials;
  if(!this.selectedModel)this.selectedModel='';
  return credentials;
 }

 private setActive(credentials:ChatGptCredentials){
  this.state.activeKey=credentials.accountKey;
  this.persistState();
  this.phase='connected';
  this.message=hasDirectPlanScope(credentials.scopes)
   ?'ChatGPT Plan hesabı bağlı. Sohbet bu hesabın planı üzerinden çalışır.'
   :'ChatGPT hesabı bağlı ancak ChatGPT Plan kullanım izni verilmedi.';
  this.errorCode=hasDirectPlanScope(credentials.scopes)?undefined:'plan-not-enabled';
  this.emit();
 }

 /** Yeni hesap ekler veya mevcut kayıtla yeniden giriş yapar. */
 async signIn(accountKey?:string):Promise<ChatGptStatus>{
  if(this.phase==='authorizing')throw new ChatGptAuthError('oauth','Zaten bir ChatGPT giriş işlemi sürüyor.');
  const account=accountKey?this.state.accounts[accountKey]:undefined;
  if(accountKey&&!account)throw new ChatGptAuthError('not-signed-in','Seçili ChatGPT hesabı bulunamadı.');
  await this.ensureServer();
  const redirectUri=`http://127.0.0.1:${this.serverPort}${CALLBACK_PATH}`;
  const pkce=createPkcePair();
  const state=createState();
  const nonce=createNonce();
  const isNew=!account;
  const clientId=isNew?DYNAMIC_CLIENT_ID:account!.clientId;
  if(!isNew&&!clientId.startsWith('oaiapp_'))throw new ChatGptAuthError('missing-client-id','Kayıtlı istemci kimliği geçersiz; yeniden kayıt gerekiyor.');
  const authorizeUrl=buildAuthorizeUrl({
   clientId,
   hostId:this.state.hostId,
   redirectUri,
   state,
   nonce,
   verifierChallenge:pkce.challenge,
   isNewRegistration:isNew,
   agentName:this.agentName,
   idTokenHint:isNew?undefined:account!.idToken,
   loginHint:isNew?undefined:account!.email
  },this.authorizeEndpoint);
  this.setPhase('authorizing','ChatGPT girişi tarayıcıda onay bekliyor.');
  const promise=new Promise<ChatGptStatus>((resolve,reject)=>{
   const timer=setTimeout(()=>{
    if(this.pending?.state!==state)return;
    this.pending=undefined;
    const error=new ChatGptAuthError('timeout','ChatGPT girişi zaman aşımına uğradı. Yeniden deneyin.');
    reject(error);this.setPhase('signed-out',error.message,error.code);this.closeServerSoon();
   },this.signInTimeoutMs);
   this.pending={state,nonce,verifier:pkce.verifier,redirectUri,clientId,isNew,accountKey,resolve,reject,timer};
  });
  try{
   await this.openExternal(authorizeUrl);
  }catch(error){
   const pending=this.pending;
   if(pending?.state===state){this.pending=undefined;clearTimeout(pending.timer);}
   this.setPhase('error','Tarayıcı açılamadı: '+scrubSecrets(error),'oauth');
   this.closeServerSoon();
   throw new ChatGptAuthError('oauth','ChatGPT giriş sayfası açılamadı.',{cause:error});
  }
  return promise;
 }

 /** Erişim tokenını döndürür; süresi dolmak üzereyse seri şekilde yeniler. */
 async accessToken():Promise<string>{
  let credentials=this.activeCredentials();
  if(!credentials)throw new ChatGptAuthError('not-signed-in','Önce ChatGPT Plan hesabını bağlayın.');
  const expires=Date.parse(credentials.savedAt)+Math.max(0,credentials.expiresIn)*1000;
  if(expires-ACCESS_SKEW_MS<=this.now()){
   credentials=await this.refresh(true);
  }
  return credentials.accessToken;
 }

 /** Refresh token ile erişim tokenını yeniler. Eşzamanlı çağrılar tek isteğe birleşir. */
 async refresh(force=false):Promise<ChatGptCredentials>{
  if(this.refreshing)return this.refreshing;
  const current=this.activeCredentials();
  if(!current)throw new ChatGptAuthError('not-signed-in','Önce ChatGPT Plan hesabını bağlayın.');
  if(!force){
   const expires=Date.parse(current.savedAt)+Math.max(0,current.expiresIn)*1000;
   if(expires-ACCESS_SKEW_MS>this.now())return current;
  }
  if(!current.refreshToken){this.setPhase('expired','ChatGPT oturumu yenilenemiyor; yeniden giriş gerekli.','invalid-refresh');throw new ChatGptAuthError('invalid-refresh','Yenileme tokenı yok.');}
  this.refreshing=(async()=>{
   try{
    const body=new URLSearchParams({
     grant_type:'refresh_token',
     client_id:current.clientId,
     refresh_token:current.refreshToken,
     resource:RESOURCE
    });
    const response=await this.fetchImpl(this.tokenEndpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body,signal:AbortSignal.timeout(30_000)});
    const payload=await this.readTokenResponse(response,'ChatGPT oturumu yenilenemedi.');
    const idToken=String(payload.id_token??current.idToken);
    let claims:IdTokenClaims|undefined;
    try{claims=await this.validateTokens({...payload,id_token:idToken},{clientId:current.clientId});}
    catch(error){
     // Yenileme yanıtı yeni bir id_token içermeyebilir; bu durumda mevcut doğrulanmış kimliği koru.
     if(payload.id_token)throw error;
    }
    const updated:ChatGptCredentials={
     ...current,
     idToken:payload.id_token?String(payload.id_token):current.idToken,
     accessToken:String(payload.access_token),
     refreshToken:String(payload.refresh_token??current.refreshToken),
     tokenType:String(payload.token_type??current.tokenType),
     expiresIn:Number(payload.expires_in??3600)||3600,
     scopes:parseScope(payload.scope).length?parseScope(payload.scope):current.scopes,
     savedAt:new Date(this.now()).toISOString(),
     earliestRefreshAt:payload.earliest_refresh_at?Date.parse(String(payload.earliest_refresh_at))||undefined:undefined,
     subject:claims?.sub??current.subject,
     email:(claims&&typeof claims.email==='string'&&claims.email)||current.email
    };
    this.state.accounts[updated.accountKey]=updated;
    this.state.activeKey=updated.accountKey;
    this.persistState();
    this.phase='connected';
    this.message=hasDirectPlanScope(updated.scopes)?'ChatGPT Plan hesabı bağlı.':'ChatGPT hesabı bağlı ancak ChatGPT Plan kullanım izni verilmedi.';
    this.errorCode=hasDirectPlanScope(updated.scopes)?undefined:'plan-not-enabled';
    this.emit();
    return updated;
   }catch(error){
    const code=error instanceof ChatGptAuthError?error.code:'network';
    if(['invalid-refresh','not-signed-in'].includes(code)){
     this.invalidate(current.accountKey);
     this.setPhase('expired','ChatGPT oturumunun süresi doldu. Yeniden giriş yapın.','invalid-refresh');
    }else{
     this.setPhase(this.activeCredentials()?'connected':'signed-out','ChatGPT oturumu yenilenemedi: '+scrubSecrets(error),code);
    }
    throw error;
   }finally{this.refreshing=undefined;}
  })();
  return this.refreshing;
 }

 private invalidate(accountKey:string){
  const account=this.state.accounts[accountKey];
  if(!account)return;
  // Kimlik eşlemesini ve istemci kimliğini koru; yalnızca kullanılamaz tokenları temizle.
  account.accessToken='';
  account.refreshToken='';
  account.idToken='';
  account.signedOut=true;
  account.savedAt=new Date(this.now()).toISOString();
  account.expiresIn=0;
  this.persistState();
 }

 /** Seçili hesabı değiştirir. Kayıt varsa kimlik bilgileri korunur. */
 switchAccount(accountKey:string){
  const account=this.state.accounts[accountKey];
  if(!account)throw new ChatGptAuthError('not-signed-in','ChatGPT hesabı bulunamadı.');
  if(account.signedOut||!account.accessToken){this.state.activeKey=accountKey;this.phase='signed-out';this.message='Bu hesap için yeniden giriş gerekiyor.';this.persistState();this.emit();return this.status();}
  this.state.activeKey=accountKey;
  this.persistState();
  this.setActive(account);
  return this.status();
 }

 /** Yerel kayıtları temizler ve mümkünse uzak oturumu iptal eder. */
 async signOut(accountKey=this.state.activeKey):Promise<ChatGptStatus>{
  const account=accountKey?this.state.accounts[accountKey]:undefined;
  let revokeConfirmed=true;
  if(account?.refreshToken){
   try{
    const discovery=await this.loadDiscovery();
    const endpoint=discovery.revocation_endpoint;
    if(endpoint){
     const body=new URLSearchParams({token:account.refreshToken,token_type_hint:'refresh_token',client_id:account.clientId});
     const response=await this.fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(8_000)});
     revokeConfirmed=response.ok;
    }else revokeConfirmed=false;
   }catch{revokeConfirmed=false;}
  }
  if(account){
   account.accessToken='';account.refreshToken='';account.idToken='';
   account.signedOut=true;account.expiresIn=0;account.savedAt=new Date(this.now()).toISOString();
  }
  this.state.activeKey=undefined;
  this.models=[];this.selectedModel='';
  this.persistState();
  this.phase='signed-out';
  this.message=revokeConfirmed?'ChatGPT oturumu kapatıldı.':'Yerel ChatGPT oturumu kapatıldı; uzak iptal doğrulanamadı. ChatGPT ayarlarından bağlantıyı kaldırabilirsiniz.';
  this.errorCode=undefined;
  this.emit();
  return this.status();
 }

 /** Hesabın kullanabileceği modelleri getirir. Liste görünürlüğü yetki kanıtı değildir. */
 async reloadModels():Promise<ChatGptModel[]>{
  const credentials=this.activeCredentials();
  if(!credentials)throw new ChatGptAuthError('not-signed-in','Önce ChatGPT Plan hesabını bağlayın.');
  const request=async(token:string)=>{
   const response=await this.fetchImpl(this.modelsEndpoint,{headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},signal:AbortSignal.timeout(20_000)});
   if(response.status===401)throw new ChatGptAuthError('token-expired','Model listesi için oturum yenilenmeli.',{status:401});
   if(!response.ok)throw new ChatGptAuthError('network',`Model listesi alınamadı (HTTP ${response.status}).`,{status:response.status});
   const payload=await response.json() as {models?:any[];data?:any[]};
   const list=Array.isArray(payload.models)?payload.models:Array.isArray(payload.data)?payload.data:[];
   return list
    .filter(model=>!model?.visibility||model.visibility==='list')
    .map(model=>({id:String(model.slug??model.id??''),name:String(model.display_name??model.name??model.id??'')}))
    .filter(model=>model.id);
  };
  let models:ChatGptModel[];
  try{models=await request(await this.accessToken());}
  catch(error){
   if(error instanceof ChatGptAuthError&&error.status===401){models=await request(await this.accessToken());}
   else throw error;
  }
  this.models=models;
  if(!this.selectedModel||!models.some(model=>model.id===this.selectedModel))this.selectedModel=models[0]?.id??'';
  this.emit();
  return models;
 }

 setSelectedModel(id:string){
  if(id&&!this.models.some(model=>model.id===id))throw new ChatGptAuthError('oauth','Seçilen model listede yok. Model listesini yenileyin.');
  this.selectedModel=id;
  this.emit();
  return this.status();
 }

 get currentModel(){return this.selectedModel;}

 dispose(){
  try{this.server?.close();}catch{}
  this.server=undefined;
  this.serverPort=0;
  if(this.pending){clearTimeout(this.pending.timer);this.pending=undefined;}
 }
}

function mapTokenErrorCode(code:string):AuthErrorCode{
 const normalized=code.toLowerCase();
 if(normalized.includes('access_denied'))return 'access-denied';
 if(['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused'].some(value=>normalized.includes(value)))return 'invalid-refresh';
 if(normalized.includes('invalid_client'))return 'oauth';
 return 'oauth';
}

/** Hata kodunu kullanıcıya gösterilecek Türkçe mesaja çevirir. */
export function describeAuthError(error:unknown):string{
 if(error instanceof ChatGptAuthError)return error.message;
 return scrubSecrets(error);
}

/** Ortam değişkenlerinde token bırakmadan app-server süreci için temiz kopya. */
export function planEnvironment(base:NodeJS.ProcessEnv,accessToken:string):NodeJS.ProcessEnv{
 const env:NodeJS.ProcessEnv={...base};
 for(const key of Object.keys(env))if(key.startsWith('OPENAI_')||(key.startsWith('CODEX_')&&key!=='CODEX_HOME'))delete env[key];
 delete env.ELECTRON_RUN_AS_NODE;
 env.ACCESS_TOKEN=accessToken;
 return env;
}
