import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store,initialState} from '../electron/store';
import {memoryKey,seedMemory} from '../electron/memory';
import type {State} from '../src/shared';

const roots:string[]=[];
function setup(){const root=path.resolve('.echo-director','store-migration-tests',randomUUID());fs.mkdirSync(root,{recursive:true});roots.push(root);return root;}
function legacyState():any{
 const state:any=initialState();
 state.chat=[{id:'legacy-message',projectPath:'D:/old-project',role:'assistant',origin:'codex',text:'Eski yanıt',at:'2025-01-01T00:00:00.000Z'}];
 state.tasks=[];
 state.memories={};
 delete state.chatSessions;
 state.settings.chatProvider='codex';
 return state;
}
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

describe('v0.5 durum geçişi',()=>{
 it('kaynak alanı olmayan eski sohbetleri okur ve yeni alanları varsayılanla ekler',()=>{
  const root=setup();
  const state=legacyState();
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state,null,2));
  const store=new Store(root);
  expect(store.state.chat).toHaveLength(1);
  expect(store.state.chat![0]).toMatchObject({id:'legacy-message',origin:'codex',text:'Eski yanıt'});
  expect(store.state.chat![0].source).toBeUndefined();
  expect(store.state.chat![0].status).toBeUndefined();
  expect(store.state.chatSessions).toEqual({});
  expect(store.state.settings.chatProvider).toBe('codex');
  const written=JSON.parse(fs.readFileSync(path.join(root,'state.json'),'utf8'));
  expect(written.chatSessions).toBeUndefined();
  expect(written.chat).toBeUndefined();
  expect(new Store(root).state.chat?.[0].text).toBe('Eski yanıt');
 });

 it('üçüncü sağlayıcıyı, sohbet kaydını ve oturum kaydını kalıcı saklar',()=>{
  const root=setup();
  const store=new Store(root);
  const key=memoryKey('D:/proje');
  store.state.settings.chatProvider='chatgpt-plan';
  store.state.chat=[
   {id:'user-1',projectPath:'D:/proje',role:'user',text:'soru',at:'2026-01-01T00:00:00.000Z',source:'chatgpt-plan',status:'completed'},
   {id:'assistant-1',projectPath:'D:/proje',role:'assistant',text:'yanıt',at:'2026-01-01T00:00:01.000Z',source:'chatgpt-plan',status:'completed',model:'gpt-5.1',refs:[{path:'src/app.ts',line:12}]}
  ];
  store.state.chatSessions={[key]:{threadId:'thread-123',model:'gpt-5.1',updatedAt:'2026-01-01T00:00:02.000Z'}};
  store.save();
  const reloaded=new Store(root);
  expect(reloaded.state.settings.chatProvider).toBe('chatgpt-plan');
  expect(reloaded.state.chat?.[0]).toMatchObject({source:'chatgpt-plan',status:'completed'});
  expect(reloaded.state.chat?.[1]).toMatchObject({model:'gpt-5.1',refs:[{path:'src/app.ts',line:12}]});
  expect(reloaded.state.chatSessions?.[key]).toEqual({threadId:'thread-123',model:'gpt-5.1',updatedAt:'2026-01-01T00:00:02.000Z'});
 });

 it('onaylı kaynak aktarımı klasörünü yeniden açılışta korur',()=>{
  const root=setup();
  const store=new Store(root);
  store.state.settings.healingSourceRoot='D:/Director/kaynak';
  store.save();
  expect(new Store(root).state.settings.healingSourceRoot).toBe('D:/Director/kaynak');
 });

 it('eski sohbet alanlarını ve görev verisini geçişte korur',()=>{
  const root=setup();
  const state=legacyState();
  state.settings.maxAutoFixes=2;
  state.settings.maxMinutes=17;
  state.creditBlocked=false;
  state.chat.push({id:'development-idea',projectPath:'D:/old-project',role:'user',text:'fikir',at:'2025-01-02T00:00:00.000Z',development:true});
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state,null,2));
  const store=new Store(root);
  expect(store.state.settings.maxAutoFixes).toBe(2);
  expect(store.state.settings.maxMinutes).toBe(17);
  expect(store.state.chat?.find(item=>item.id==='development-idea')?.development).toBe(true);
  expect(store.state.chat?.[0].origin).toBe('codex');
 });

 it('eksik sağlayıcı alanını güvenli varsayılanla tamamlar',()=>{
  const root=setup();
  const state=legacyState();
  delete state.settings.chatProvider;
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state));
  const store=new Store(root);
  expect(store.state.settings.chatProvider).toBe('chatgpt');
  expect(store.state.settings.readOnly).toBe(true);
  expect(store.state.settings.mode).toBe('READ ONLY');
 });

 it('bozuk ana dosyayı yedekten kurtarır ve bozuk dosyayı silmez',()=>{
  const root=setup();
  const state=legacyState();
  fs.writeFileSync(path.join(root,'state.json.bak'),JSON.stringify(state));
  fs.writeFileSync(path.join(root,'state.json'),'{bozuk json');
  const store=new Store(root);
  expect(store.state.chat?.[0].id).toBe('legacy-message');
  expect(fs.existsSync(path.join(root,'state.json'))).toBe(true);
  expect(fs.existsSync(path.join(root,'state.json.bak'))).toBe(true);
  expect(new Store(root).state.chat?.[0].id).toBe('legacy-message');
  // The damaged file was replaced only after the backup was successfully parsed.
  expect(()=>JSON.parse(fs.readFileSync(path.join(root,'state.json'),'utf8'))).not.toThrow();
 });

 it('iki dosya da bozuksa hata verir ve dosyaları olduğu gibi korur',()=>{
  const root=setup();
  const main='{bozuk ana';
  const backup='{bozuk yedek';
  fs.writeFileSync(path.join(root,'state.json'),main);
  fs.writeFileSync(path.join(root,'state.json.bak'),backup);
  expect(()=>new Store(root)).toThrow(/Durum dosyası ve yedek okunamadı/);
  expect(fs.readFileSync(path.join(root,'state.json'),'utf8')).toBe(main);
  expect(fs.readFileSync(path.join(root,'state.json.bak'),'utf8')).toBe(backup);
 });

 it('şema dışı sağlayıcı değerini kabul etmez',()=>{
  const root=setup();
  const state=legacyState();
  state.settings.chatProvider='unknown-provider';
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state));
  expect(()=>new Store(root)).toThrow(/Durum dosyası ve yedek okunamadı/);
 });

 it('oturum kaydının bozuk biçimini sessizce kabul etmez',()=>{
  const root=setup();
  const state=legacyState();
  state.chatSessions={broken:{threadId:123}};
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state));
  expect(()=>new Store(root)).toThrow(/Durum dosyası ve yedek okunamadı/);
 });

 it('State tipiyle uyumlu yeni alanları taşır',()=>{
  const root=setup();
  const store=new Store(root);
  const state:State=store.state;
  expect(state.settings.chatProvider).toBe('chatgpt');
  expect(state.chatSessions).toEqual({});
  expect(Array.isArray(state.chat)).toBe(true);
 });

 it('OpenCode proje sohbetini kalıcı saklar',()=>{
  const root=setup(),key=memoryKey('D:/proje');
  const store=new Store(root);
  store.state.openCodeSessions={[key]:{id:'ses_a1',projectPath:'D:/proje',model:'google/gemini-3.1-flash-lite',title:'İkinci oyuncu',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:10:00.000Z',turns:4}};
  store.save();
  const reloaded=new Store(root);
  expect(reloaded.state.openCodeSessions?.[key]).toEqual({id:'ses_a1',projectPath:'D:/proje',model:'google/gemini-3.1-flash-lite',title:'İkinci oyuncu',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:10:00.000Z',turns:4});
  expect(reloaded.state.openCodeSessions?.[key]).not.toHaveProperty('key');
 });

 it('bozuk OpenCode sohbet kaydını sessizce kabul etmez',()=>{
  const root=setup();
  const state=legacyState();
  state.openCodeSessions={broken:{id:123}};
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state));
  expect(()=>new Store(root)).toThrow(/Durum dosyası ve yedek okunamadı/);
 });

 it('temizlenen sohbeti yedekten geri getirmez ve diğer projenin sohbetini korur',()=>{
  const root=setup(),legacy=legacyState(),key=memoryKey('D:/old-project');
  legacy.memories[key]=seedMemory('D:/old-project');
  legacy.chat.push({...legacy.chat[0],id:'other',projectPath:'D:/other-project'});
  fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(legacy));
  const store=new Store(root);
  store.state.chat=store.state.chat?.filter(message=>message.id==='other');
  store.save();
  fs.writeFileSync(path.join(root,'state.json.bak'),JSON.stringify(legacy));
  fs.writeFileSync(path.join(root,'state.json'),'{bozuk json');
  const reloaded=new Store(root);
  expect(reloaded.state.chat?.map(message=>message.id)).toEqual(['other']);
  expect(reloaded.state.memories?.[key]?.projectPath).toBe('D:/old-project');
 });

 it('boş proje yolu taşıyan eski hafıza kaydı başlatmayı engellemez ve korunur',()=>{
  const root=setup();
  new Store(root);
  const key='f'.repeat(64);
  const memory={...seedMemory(''),projectPath:''};
  const directory=path.join(root,'projects',key);
  fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,'project.json');
  fs.writeFileSync(file,JSON.stringify({chat:[],memory:memory as any},null,2));
  const store=new Store(root);
  expect(store.state.memories?.[key]?.projectPath).toBe('');
  const written=JSON.parse(fs.readFileSync(file,'utf8'));
  expect(written.chat).toEqual([]);
  expect(written.memory.projectPath).toBe('');
  expect(written.memory.description).toBe(memory.description);
 });

 it('başka projeye ait dolu yollu hafıza kaydını sessizce kabul etmez',()=>{
  const root=setup();
  new Store(root);
  const key=memoryKey('D:/bir-proje');
  const directory=path.join(root,'projects',key);
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'project.json'),JSON.stringify({chat:[],memory:seedMemory('D:/başka-proje')},null,2));
  expect(()=>new Store(root)).toThrow(/farklı bir klasöre ait/);
 });
});
