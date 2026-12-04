import {describe,expect,it} from 'vitest';
import {allRemovalTargets,connectOpenCodeProvider,disconnectOpenCodeProvider,echoRemovalTargets,providerCatalog,providerFailure} from '../electron/opencode-providers';

const liveSecret=['sk','live','secret','123456'].join('-');

const catalog={
 data:[
  {
   id:'google',name:'Google',
   methods:[{type:'key',names:['API key']}],
   connections:[{type:'credential',id:'cred_google',label:'Google',method:'key'}],
   // Katalog nesnesi ek alanlar taşıyabilir; bunlar görünüme taşınmamalı.
   value:{key:'sk-catalog-secret'}
  },
  {
   id:'opencode',name:'OpenCode Console',
   methods:[{type:'oauth'}],
   connections:[{type:'credential',id:'cred_oc',label:'Personal',method:'oauth'}]
  },
  {
   id:'acme',name:'Acme',
   methods:[{type:'key',names:['API key']},{type:'env',names:['ACME_KEY']}],
   connections:[]
  },
  {
   id:'oauthonly',name:'OAuth Only',
   methods:[{type:'oauth'}],
   connections:[]
  }
 ]
};

describe('OpenCode sağlayıcı kataloğu',()=>{
 it('anahtar kabul eden ve bağlı sağlayıcıları listeler, yalnız OAuth sağlayıcısını gizler',()=>{
  const views=providerCatalog(catalog);
  expect(views.map(view=>view.id)).toEqual(['acme','google','opencode']);
  expect(views.find(view=>view.id==='google')).toEqual({
   id:'google',name:'Google',
   methods:[{type:'key',names:['API key'],id:undefined}],
   connections:[{id:'cred_google',label:'Google',method:'key'}]
  });
 });

 it('katalogdaki ek alanları ve olası anahtar değerlerini döndürmez',()=>{
  const views=providerCatalog(catalog);
  const serialized=JSON.stringify(views);
  expect(serialized).not.toContain('sk-catalog-secret');
  expect(serialized).not.toContain('"value"');
 });

 it('anahtar sağlayıcısı olmayanları bağlı olsa bile API anahtarı formunda göstermez',()=>{
  const views=providerCatalog(catalog);
  const oauth=views.find(view=>view.id==='opencode');
  expect(oauth?.methods.some(method=>method.type==='key')).toBe(false);
 });
});

describe('OpenCode bağlantı kaldırma hedefleri',()=>{
 it('Echo Manipulator adını taşıyan bağlantıları kaynak olarak işaretler',()=>{
  const views=providerCatalog({data:[{id:'echo-bridge',name:'Echo Manipulator',methods:[{type:'key'}],connections:[{type:'credential',id:'cred_echo',label:'Gateway',method:'key'}]}]});
  expect(views[0]?.connections[0]?.origin).toBe('echo-manipulator');
 });

 it('Gateway model adlarından gelen sağlayıcıları Echo kaynaklı sayar',()=>{
  const views=providerCatalog(catalog,['Google Gemini (OpenAI uyumlu)']);
  expect(views.find(view=>view.id==='google')?.connections[0]?.origin).toBeUndefined();
  expect(views.find(view=>view.id==='opencode')?.connections[0]?.origin).toBeUndefined();
  const named=providerCatalog(catalog,['Google']);
  expect(named.find(view=>view.id==='google')?.connections[0]?.origin).toBe('echo-manipulator');
 });

 it('yalnızca işaretli bağlantıları Echo kaldırma listesine alır, tüm liste tüm bağlantıları içerir',()=>{
  const views=providerCatalog(catalog,['Google']);
  expect(echoRemovalTargets(views)).toEqual([{provider:'google',credential:'cred_google',label:'Google · Google'}]);
  expect(allRemovalTargets(views)).toEqual([
   {provider:'google',credential:'cred_google',label:'Google · Google'},
   {provider:'opencode',credential:'cred_oc',label:'OpenCode Console · Personal'}
  ]);
 });
});

describe('OpenCode sağlayıcı anahtarı güvenliği',()=>{
 it('hata metninden sağlayıcı anahtarını ve bilinen kimlik kalıplarını temizler',()=>{
  const text=`Request failed Authorization: Bearer ${liveSecret} key=super-secret-key`;
  const sanitized=providerFailure(text,'super-secret-key');
  expect(sanitized).not.toContain('super-secret-key');
  expect(sanitized).not.toContain(liveSecret);
  expect(sanitized).toContain('[REDACTED]');
 });

 it('geçersiz sağlayıcı kimliğini CLI çağırmadan reddeder',async()=>{
  await expect(connectOpenCodeProvider('bad id','secret-key',undefined,process.cwd())).rejects.toThrow('Geçersiz OpenCode sağlayıcı kimliği');
  await expect(disconnectOpenCodeProvider('bad id','cred_123',process.cwd())).rejects.toThrow('Geçersiz OpenCode sağlayıcı kimliği');
  await expect(disconnectOpenCodeProvider('google','bad id',process.cwd())).rejects.toThrow('Geçersiz OpenCode kimlik bilgisi');
 });

 it('boş veya aşırı uzun anahtarı iletmez',async()=>{
  await expect(connectOpenCodeProvider('google','   ',undefined,process.cwd())).rejects.toThrow('API anahtarı boş veya çok uzun');
  await expect(connectOpenCodeProvider('google','x'.repeat(10001),undefined,process.cwd())).rejects.toThrow('API anahtarı boş veya çok uzun');
 });
});
