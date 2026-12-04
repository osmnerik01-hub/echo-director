import {afterEach,describe,expect,it} from 'vitest';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {
 base64url,buildAuthorizeUrl,ChatGptAuth,ChatGptAuthError,createNonce,createPkcePair,createState,
 DYNAMIC_CLIENT_ID,PLAN_SCOPES,planEnvironment,RESOURCE,scrubSecrets,verifyIdToken,
 type AuthStorage,type PersistedAuth,type Jwk
} from '../electron/chatgpt-auth';

const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const otherKeys=generateKeyPairSync('rsa',{modulusLength:2048});
const publicJwk:Jwk={...(keys.publicKey.export({format:'jwk'}) as Record<string,unknown>),kid:'kid-1',alg:'RS256',use:'sig'};
const NOW=1_700_000_000_000;
const ISSUER='https://auth.openai.com';

function jwt(claims:Record<string,unknown>,options:{key?:typeof keys.privateKey;kid?:string;alg?:string}={}){
 const header=base64url(JSON.stringify({alg:options.alg??'RS256',kid:options.kid??'kid-1',typ:'JWT'}));
 const payload=base64url(JSON.stringify(claims));
 const signature=sign('RSA-SHA256',Buffer.from(header+'.'+payload),options.key??keys.privateKey);
 return `${header}.${payload}.${base64url(signature)}`;
}

function claims(overrides:Record<string,unknown>={}){
 return {sub:'subject-1',email:'user@example.com',iss:ISSUER,aud:'oaiapp_test_client',exp:Math.floor((NOW+3600_000)/1000),iat:Math.floor(NOW/1000),nonce:'nonce-1',...overrides};
}

function errorCode(run:()=>unknown){
 try{run();return'';}catch(error){return error instanceof ChatGptAuthError?error.code:String(error);}
}

function json(body:unknown,status=200){
 return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
}

class MemoryStorage implements AuthStorage{
 saved?:PersistedAuth;
 load(){return this.saved?structuredClone(this.saved):undefined;}
 save(state:PersistedAuth){this.saved=structuredClone(state);}
}

interface HarnessOptions{expiresIn?:number;scope?:string;signInTimeoutMs?:number;now?:number}

function harness(options:HarnessOptions={}){
 const storage=new MemoryStorage();
 const opens:string[]=[];const waiters:((url:string)=>void)[]=[];
 const tokenBodies:URLSearchParams[]=[];const modelAuths:(string|undefined)[]=[];const revocations:URLSearchParams[]=[];
 const issued:any[]=[];
 const clock={now:options.now??NOW};
 let lastNonce='';
 const h:{
  auth:ChatGptAuth;storage:MemoryStorage;opens:string[];tokenBodies:URLSearchParams[];
  modelAuths:(string|undefined)[];revocations:URLSearchParams[];issued:any[];clock:{now:number};
  nextOpen:()=>Promise<string>;lastNonce:()=>string;
  tokenHandler:(body:URLSearchParams)=>unknown;
  modelsHandler:(token:string|undefined)=>{models:any[]};
 } = {
  auth:null as unknown as ChatGptAuth,storage,opens,tokenBodies,modelAuths,revocations,issued,clock,
  nextOpen:()=>{
   const existing=opens.shift();if(existing)return Promise.resolve(existing);
   return new Promise<string>(resolve=>waiters.push(resolve));
  },
  lastNonce:()=>lastNonce,
  tokenHandler:body=>{
   if(body.get('grant_type')==='refresh_token')return {access_token:'access-refreshed-'+Math.random(),token_type:'Bearer',expires_in:1800};
   const clientId=body.get('client_id')??'';
   const payload={
    access_token:'access-'+clientId+'-'+Math.random(),
    refresh_token:'refresh-'+Math.random(),
    token_type:'Bearer',
    expires_in:options.expiresIn??3600,
    scope:options.scope??PLAN_SCOPES.join(' '),
    id_token:jwt(claims({aud:clientId,nonce:lastNonce}))
   };
   issued.push(payload);
   return payload;
  },
  modelsHandler:()=>({
   models:[
    {slug:'gpt-5.1',display_name:'GPT-5.1'},
    {slug:'secret-hidden',display_name:'Gizli',visibility:'hidden'}
   ]
  })
 };
 h.auth=new ChatGptAuth({
  storage,
  now:()=>clock.now,
  signInTimeoutMs:options.signInTimeoutMs??5000,
  openExternal:async url=>{
   try{lastNonce=new URL(url).searchParams.get('nonce')??'';}catch{/* ignore */}
   const wake=waiters.shift();if(wake)wake(url);else opens.push(url);
  },
  fetchImpl:(async(input,init)=>{
   const url=String(input);
   if(url.includes('.well-known/openid-configuration'))return json({
    issuer:ISSUER,
    authorization_endpoint:'https://auth.openai.com/api/accounts/authorize',
    token_endpoint:'https://auth.openai.com/api/accounts/oauth/token',
    jwks_uri:'https://auth.openai.com/.well-known/jwks.json',
    revocation_endpoint:'https://auth.openai.com/api/accounts/oauth/revoke'
   });
   if(url.includes('jwks'))return json({keys:[publicJwk]});
   if(url.includes('/oauth/token')){
    const body=new URLSearchParams(String(init?.body??''));
    tokenBodies.push(body);
    const result=h.tokenHandler(body);
    return result instanceof Response?result:json(result);
   }
   if(url.endsWith('/models')){
    const token=String((init?.headers as Record<string,string>|undefined)?.Authorization??'').replace(/^Bearer\s+/i,'');
    modelAuths.push(token);
    return json(h.modelsHandler(token));
   }
   if(url.includes('/revoke')){
    const body=new URLSearchParams(String(init?.body??''));
    revocations.push(body);
    return json({});
   }
   throw Error('Beklenmeyen test adresi: '+url);
  }) as typeof fetch
 });
 // Capture the nonce from the authorize URL so the fake id_token can match it.
 return h;
}

async function signIn(h:ReturnType<typeof harness>,options:{accountKey?:string;clientId?:string;omitClientId?:boolean}={}){
 const promise=h.auth.signIn(options.accountKey);
 const url=new URL(await h.nextOpen());
 const state=url.searchParams.get('state')??'';
 const clientId=options.clientId??'oaiapp_'+Math.random().toString(36).slice(2,12)+'abcdefghij';
 const query=new URLSearchParams({state,code:'authorization-code'});
 if(!options.omitClientId)query.set('client_id',clientId);
 const detail=await h.auth.completeCallback(query);
 const status=await promise;
 return {url,state,clientId,detail,status};
}

const created:ChatGptAuth[]=[];
afterEach(()=>{for(const auth of created.splice(0))auth.dispose();});

describe('OAuth isteği ve PKCE',()=>{
 it('PKCE S256 çifti üretir ve yetkilendirme adresine resmî parametreleri koyar',()=>{
  const pkce=createPkcePair();
  expect(pkce.method).toBe('S256');
  expect(pkce.challenge).toBe(base64url(createHash('sha256').update(pkce.verifier).digest()));
  expect(pkce.challenge).not.toBe(pkce.verifier);
  const state=createState(),nonce=createNonce();
  expect(state).not.toBe(nonce);
  expect(state.length).toBeGreaterThan(20);

  const fresh=new URL(buildAuthorizeUrl({clientId:DYNAMIC_CLIENT_ID,hostId:'urn:uuid:host-1',redirectUri:'http://127.0.0.1:5555/auth/callback',state,nonce,verifierChallenge:pkce.challenge,isNewRegistration:true,agentName:'ECHO DIRECTOR'}));
  expect(fresh.origin+ fresh.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
  expect(fresh.searchParams.get('client_id')).toBe(DYNAMIC_CLIENT_ID);
  expect(fresh.searchParams.get('response_type')).toBe('code');
  expect(fresh.searchParams.get('code_challenge_method')).toBe('S256');
  expect(fresh.searchParams.get('code_challenge')).toBe(pkce.challenge);
  expect(fresh.searchParams.get('scope')).toBe(PLAN_SCOPES.join(' '));
  expect(fresh.searchParams.get('resource')).toBe(RESOURCE);
  expect(fresh.searchParams.get('ext_agent_host_id')).toBe('urn:uuid:host-1');
  expect(fresh.searchParams.get('agent_name_hint')).toBe('ECHO DIRECTOR');
  expect(fresh.searchParams.get('state')).toBe(state);
  expect(fresh.searchParams.get('nonce')).toBe(nonce);

  const returning=new URL(buildAuthorizeUrl({clientId:'oaiapp_saved',hostId:'urn:uuid:host-1',redirectUri:'http://127.0.0.1:5555/auth/callback',state,nonce,verifierChallenge:pkce.challenge,isNewRegistration:false,idTokenHint:'hint-token',loginHint:'user@example.com'}));
  expect(returning.searchParams.get('client_id')).toBe('oaiapp_saved');
  expect(returning.searchParams.get('id_token_hint')).toBe('hint-token');
  expect(returning.searchParams.get('login_hint')).toBe('user@example.com');
  expect(returning.searchParams.get('agent_name_hint')).toBeNull();
 });
});

describe('OIDC id_token doğrulaması',()=>{
 const verify=(idToken:string,nonce:string|undefined='nonce-1')=>()=>verifyIdToken({idToken,jwks:{keys:[publicJwk]},issuer:ISSUER,clientId:'oaiapp_test_client',nonce,now:NOW});

 it('imzayı, düzenleyiciyi, kitleyi, süreyi ve nonce değerini doğrular',()=>{
  expect(verify(jwt(claims()))().sub).toBe('subject-1');
 });

 it('hatalı imzayı reddeder',()=>{
  const idToken=jwt(claims(),{key:otherKeys.privateKey});
  expect(errorCode(verify(idToken))).toBe('jwt-invalid');
 });

 it('yanlış düzenleyici, kitle ve nonce değerini reddeder',()=>{
  expect(errorCode(verify(jwt(claims({iss:'https://evil.example'}))))).toBe('issuer-mismatch');
  expect(errorCode(verify(jwt(claims({aud:'oaiapp_other'}))))).toBe('audience-mismatch');
  expect(errorCode(verify(jwt(claims({nonce:'different'}))))).toBe('nonce-mismatch');
 });

 it('süresi dolmuş ve eksik özne taşıyan tokenı reddeder',()=>{
  expect(errorCode(verify(jwt(claims({exp:Math.floor((NOW-3600_000)/1000)}))))).toBe('token-expired');
  expect(errorCode(verify(jwt(claims({sub:undefined}))))).toBe('jwt-invalid');
  expect(errorCode(verify('not-a-jwt'))).toBe('jwt-invalid');
 });

 it('desteklenmeyen algoritmayı imza denemeden reddeder',()=>{
  const idToken=jwt(claims(),{alg:'HS256'});
  expect(errorCode(verify(idToken))).toBe('jwt-invalid');
 });
});

describe('ChatGptAuth giriş ve kimlik yönetimi',()=>{
 it('yeni kayıtta oaiapp istemci kimliğini ve host kimliğini kalıcı saklar',async()=>{
  const h=harness();created.push(h.auth);
  const result=await signIn(h);
  expect(result.detail).toContain('bağlandı');
  expect(result.status.connected).toBe(true);
  expect(result.status.planEnabled).toBe(true);
  expect(result.status.account?.email).toBe('user@example.com');
  expect(result.url.searchParams.get('client_id')).toBe(DYNAMIC_CLIENT_ID);
  expect(result.clientId.startsWith('oaiapp_')).toBe(true);

  const exchange=h.tokenBodies[0];
  expect(exchange.get('grant_type')).toBe('authorization_code');
  expect(exchange.get('code_verifier')).toBeTruthy();
  expect(exchange.get('resource')).toBe(RESOURCE);
  expect(exchange.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);

  const saved=h.storage.saved!;
  const account=Object.values(saved.accounts)[0];
  expect(saved.hostId).toMatch(/^urn:uuid:/);
  expect(account.clientId).toBe(result.clientId);
  expect(account.clientId).not.toBe(DYNAMIC_CLIENT_ID);
  expect(account.hostId).toBe(saved.hostId);
  expect(account.label).toBe('user@example.com');

  const other=new ChatGptAuth({storage:h.storage,now:()=>NOW,fetchImpl:(async()=>{throw Error('ağ gerekmiyor');}) as typeof fetch});
  created.push(other);
  expect(other.hostId).toBe(saved.hostId);
 });

 it('durum çıktısı ve hata metinleri token içermez',async()=>{
  const h=harness();created.push(h.auth);
  await signIn(h);
  const issued=h.issued.at(-1)!;
  const text=JSON.stringify(h.auth.status());
  for(const secret of [issued.access_token,issued.refresh_token,issued.id_token])expect(text).not.toContain(secret);
  expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]+\./);
  expect(text).not.toContain('Bearer access');

  const scrubbed=scrubSecrets(`Authorization: Bearer ${issued.access_token} access_token=${issued.access_token} id_token=${issued.id_token}`);
  expect(scrubbed).not.toContain(issued.access_token);
  expect(scrubbed).toContain('[GİZLİ');
 });

 it('kullanıcı izni reddedildiğinde hesap oluşturmaz',async()=>{
  const h=harness();created.push(h.auth);
  const promise=h.auth.signIn();
  const url=new URL(await h.nextOpen());
  const state=url.searchParams.get('state')??'';
  await expect(h.auth.completeCallback(new URLSearchParams({state,error:'access_denied',error_description:'Kullanıcı reddetti'}))).rejects.toMatchObject({code:'access-denied'});
  await expect(promise).rejects.toMatchObject({code:'access-denied'});
  expect(h.auth.status().connected).toBe(false);
  expect(h.auth.status().code).toBe('access-denied');
  expect(h.storage.saved?.accounts).toEqual({});
 });

 it('state uyuşmazlığını ve yeni kayıtta eksik istemci kimliğini reddeder',async()=>{
  const h=harness({signInTimeoutMs:60});created.push(h.auth);
  const promise=h.auth.signIn();
  const url=new URL(await h.nextOpen());
  await expect(h.auth.completeCallback(new URLSearchParams({state:'wrong',code:'code'}))).rejects.toMatchObject({code:'state-mismatch'});
  const state=url.searchParams.get('state')??'';
  await expect(h.auth.completeCallback(new URLSearchParams({state,code:'code'}))).rejects.toMatchObject({code:'missing-client-id'});
  await expect(promise).rejects.toMatchObject({code:'timeout'});
  expect(h.storage.saved?.accounts).toEqual({});
 });

 it('yeniden girişte kayıtlı istemci kimliğini kullanır ve farklı kimliği kabul etmez',async()=>{
  const h=harness();created.push(h.auth);
  const first=await signIn(h);
  const accountKey=Object.keys(h.storage.saved!.accounts)[0];
  expect(accountKey).toBeTruthy();
  expect(h.storage.saved!.accounts[accountKey]).toBeTruthy();

  const promise=h.auth.signIn(accountKey);
  const url=new URL(await h.nextOpen());
  expect(url.searchParams.get('client_id')).toBe(first.clientId);
  expect(url.searchParams.get('id_token_hint')).toBeTruthy();
  expect(url.searchParams.get('login_hint')).toBe('user@example.com');
  const state=url.searchParams.get('state')??'';
  await expect(h.auth.completeCallback(new URLSearchParams({state,code:'code-2',client_id:'oaiapp_different_client'}))).rejects.toMatchObject({code:'client-id-mismatch'});
  await expect(promise).rejects.toMatchObject({code:'client-id-mismatch'});
  expect(h.storage.saved!.accounts[accountKey].clientId).toBe(first.clientId);
  expect(h.auth.status().code).toBe('client-id-mismatch');
 });

 it('dinamik istemci kimliği kayıtlı istemci olarak kullanılmaz',async()=>{
  const h=harness();created.push(h.auth);
  const first=await signIn(h);
  const accountKey=Object.keys(h.storage.saved!.accounts)[0];
  h.storage.saved!.accounts[accountKey].clientId=DYNAMIC_CLIENT_ID;
  const broken=new ChatGptAuth({storage:h.storage,now:()=>NOW,openExternal:async()=>{},fetchImpl:(async()=>json({})) as typeof fetch});
  created.push(broken);
  await expect(broken.signIn(accountKey)).rejects.toMatchObject({code:'missing-client-id'});
  expect(first.clientId.startsWith('oaiapp_')).toBe(true);
 });
});

describe('token yenileme ve oturum kapatma',()=>{
 it('yenilemede yeni id_token yoksa doğrulanmış kimliği korur',async()=>{
  const h=harness({expiresIn:3600});created.push(h.auth);
  await signIn(h);
  const before=h.storage.saved!.accounts[Object.keys(h.storage.saved!.accounts)[0]];
  const refreshed=await h.auth.refresh(true);
  expect(refreshed.accessToken).toMatch(/^access-refreshed-/);
  expect(refreshed.idToken).toBe(before.idToken);
  expect(refreshed.email).toBe(before.email);
  expect(refreshed.clientId).toBe(before.clientId);
  expect(refreshed.refreshToken).toBe(before.refreshToken);
  expect(h.tokenBodies.at(-1)?.get('grant_type')).toBe('refresh_token');
  expect(h.tokenBodies.at(-1)?.get('refresh_token')).toBe(before.refreshToken);
  expect(h.auth.status().connected).toBe(true);
 });

 it('geçersiz yenileme tokenında oturumu kapatır, kimlik eşlemesini korur',async()=>{
  const h=harness();created.push(h.auth);
  await signIn(h);
  const accountKey=Object.keys(h.storage.saved!.accounts)[0];
  h.tokenHandler=()=>json({error:{code:'invalid_grant',message:'refresh token kullanılamaz'}},400);
  await expect(h.auth.refresh(true)).rejects.toMatchObject({code:'invalid-refresh'});
  expect(h.auth.status().state).toBe('expired');
  expect(h.auth.status().connected).toBe(false);
  const stored=h.storage.saved!.accounts[accountKey];
  expect(stored.signedOut).toBe(true);
  expect(stored.accessToken).toBe('');
  expect(stored.refreshToken).toBe('');
  expect(stored.idToken).toBe('');
  expect(stored.clientId.startsWith('oaiapp_')).toBe(true);
  const statusText=JSON.stringify(h.auth.status());
  expect(statusText).not.toMatch(/eyJ[A-Za-z0-9_-]+\./);
 });

 it('çıkışta yerel tokenları siler ve uzak iptali dener',async()=>{
  const h=harness();created.push(h.auth);
  await signIn(h);
  const accountKey=Object.keys(h.storage.saved!.accounts)[0];
  const status=await h.auth.signOut();
  expect(status.connected).toBe(false);
  expect(status.accounts.find(account=>account.key===accountKey)?.signedOut).toBe(true);
  expect(h.revocations).toHaveLength(1);
  expect(h.revocations[0].get('token_type_hint')).toBe('refresh_token');
  const stored=h.storage.saved!.accounts[accountKey];
  expect(stored.accessToken).toBe('');
  expect(stored.refreshToken).toBe('');
  expect(stored.idToken).toBe('');
  expect(stored.clientId.startsWith('oaiapp_')).toBe(true);
 });

 it('model listesini süzer, seçimi doğrular ve listeyi yetki kanıtı saymaz',async()=>{
  const h=harness();created.push(h.auth);
  const signed=await signIn(h);
  const access=h.issued.at(-1)!.access_token;
  const models=await h.auth.reloadModels();
  expect(models).toEqual([{id:'gpt-5.1',name:'GPT-5.1'}]);
  expect(h.modelAuths.at(-1)).toBe(access);
  expect(h.auth.status().selectedModel).toBe('gpt-5.1');
  expect(h.auth.setSelectedModel('gpt-5.1').selectedModel).toBe('gpt-5.1');
  expect(errorCode(()=>h.auth.setSelectedModel('not-listed'))).toBe('oauth');
  expect(signed.status.models).toEqual([]);
 });
});

describe('süreç ortamı',()=>{
 it('app-server ortamında yalnızca yeni ACCESS_TOKEN bırakır',()=>{
  const base={OPENAI_API_KEY:'old-openai',CODEX_HOME:'C:/codex-home',CODEX_TOKEN:'old-codex',ELECTRON_RUN_AS_NODE:'1',PATH:'C:/bin',ACCESS_TOKEN:'old-token'};
  const env=planEnvironment(base,'new-token');
  expect(env.ACCESS_TOKEN).toBe('new-token');
  expect(env.OPENAI_API_KEY).toBeUndefined();
  expect(env.CODEX_TOKEN).toBeUndefined();
  expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
  expect(env.CODEX_HOME).toBe('C:/codex-home');
  expect(env.PATH).toBe('C:/bin');
  expect(base.ACCESS_TOKEN).toBe('old-token');
 });
});
