import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {
 buildChatPrompt,CHAT_MODE_LABEL,collectReferences,formatAnalysisForPrompt,readonlyAnalysis
} from '../electron/readonly-analysis';
import {seedMemory} from '../electron/memory';
import {digest,safePath} from '../electron/workspace';
import type {ProjectMemory} from '../src/shared';

const roots:string[]=[];
function project(){
 const root=path.resolve('.echo-director','readonly-tests',randomUUID());
 fs.mkdirSync(root,{recursive:true});roots.push(root);
 const write=(relative:string,content:string|Buffer)=>{const file=path.join(root,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);};
 write('README.md','# Demo\nBu bir mağaza uygulamasıdır.\n');
 write('package.json',JSON.stringify({name:'demo',scripts:{test:'vitest'}}));
 write('src/app.ts','import {add} from "./math";\n\nexport function main(){\n return add(1,2);\n}\n');
 write('src/math.ts','export const add=(a:number,b:number)=>a+b;\n');
 write('docs/notes.txt','Notlar\n');
 write('.env','SECRET=super-secret-value\nTOKEN=abc\n');
 write('.npmrc','//registry.npmjs.org/:_authToken=secret-token\n');
 write('cert.pem','YOUR_SECRET\n');
 write('assets/logo.png',Buffer.from([0x89,0x50,0x4e,0x47,0,0,0,0]));
 return root;
}
function memoryFor(root:string):ProjectMemory{return seedMemory(root);}
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

describe('salt okunur proje kaynağı',()=>{
 it('kaynağı README olmadan da bulur, hassas dosyaları dışlar ve SHA256 üretir',()=>{
  const root=project();
  const analysis=readonlyAnalysis(root,memoryFor(root));
  const paths=analysis.files.map(file=>file.path);
  expect(paths).toContain('src/app.ts');
  expect(paths).toContain('src/math.ts');
  expect(paths).toContain('package.json');
  expect(paths).toContain('README.md');
  expect(paths).not.toContain('.env');
  expect(paths).not.toContain('.npmrc');
  expect(paths).not.toContain('cert.pem');
  expect(paths).not.toContain('assets/logo.png');
  expect(analysis.inventoryCount).toBeGreaterThan(0);
  expect(Object.keys(analysis.hashes)).toContain('src/app.ts');
  expect(Object.keys(analysis.hashes)).not.toContain('.env');
  expect(analysis.tree).toContain('src/app.ts');
  expect(analysis.tree).not.toContain('.env');
  expect(analysis.hashes['src/app.ts']).toBe(digest(fs.readFileSync(path.join(root,'src','app.ts'))));
  const app=analysis.files.find(file=>file.path==='src/app.ts')!;
  expect(app.sha256).toBe(analysis.hashes['src/app.ts']);
  expect(app.lines).toBeGreaterThanOrEqual(5);
  expect(analysis.sourceDigest).toHaveLength(64);
  expect(analysis.projectName).toBe(path.basename(root));
  expect(analysis.mode).toBe('chat');
  expect(analysis.change.mode).toBe('initial');
 });

 it('prompt satır numaraları, dosya yolu ve eksik okuma uyarısı içerir',()=>{
  const root=project();
  const analysis=readonlyAnalysis(root,memoryFor(root),{mode:'analysis'});
  const prompt=formatAnalysisForPrompt(analysis,memoryFor(root));
  expect(prompt).toContain('=== src/app.ts · ');
  expect(prompt).toContain('1| import {add} from "./math";');
  expect(prompt).toContain('2| ');
  expect(prompt).toContain('SHA256');
  expect(prompt).toContain('PROJE HAFIZASI');
  expect(analysis.mode).toBe('analysis');
  expect(CHAT_MODE_LABEL.analysis).toBe('Proje analizi');
  expect(prompt).not.toContain('super-secret-value');
  expect(prompt).not.toContain('secret-token');
 });

 it('okuma bütçesini uygular ve eksik dosyaları açıkça bildirir',()=>{
  const root=project();
  const analysis=readonlyAnalysis(root,memoryFor(root),{maxFiles:2});
  expect(analysis.files.length).toBeLessThanOrEqual(2);
  expect(analysis.truncated).toBe(true);
  expect(analysis.omitted.length).toBeGreaterThan(0);
  expect(analysis.omitted.every(item=>item.path&&item.reason)).toBe(true);
  expect(analysis.omitted.some(item=>item.reason==='Dosya bütçesi doldu.')).toBe(true);
  const prompt=formatAnalysisForPrompt(analysis,memoryFor(root));
  expect(prompt).toContain('KISMİ OKUMA');
  expect(prompt).toContain('OKUNAMAYAN/DIŞLANAN DOSYALAR');
  expect(prompt).toContain('UYARI: Kaynak okuması bütçe nedeniyle eksiktir.');
 });

 it('karakter bütçesinde dosyayı keser ve KIRPILDI olarak işaretler',()=>{
  const root=project();
  fs.writeFileSync(path.join(root,'src','big.ts'),'x'.repeat(6000));
  const analysis=readonlyAnalysis(root,memoryFor(root),{maxFiles:60,maxChars:2000});
  expect(analysis.totalChars).toBeLessThanOrEqual(2000);
  expect(analysis.truncated).toBe(true);
  const big=analysis.files.find(file=>file.path==='src/big.ts');
  expect(big).toBeTruthy();
  expect(big!.content.length).toBeLessThan(6000);
  expect(big!.bytes).toBe(6000);
  expect(big!.truncated).toBe(true);
  const prompt=formatAnalysisForPrompt(analysis,memoryFor(root));
  expect(prompt).toContain('=== src/big.ts');
  expect(prompt).toContain('KIRPILDI');
 });

 it('büyük dosyayı bayt sınırında keser, ikili dosyayı göndermez',()=>{
  const root=project();
  fs.writeFileSync(path.join(root,'src','large.ts'),'y'.repeat(5000));
  fs.writeFileSync(path.join(root,'src','blob.bin'),Buffer.alloc(40,7));
  const analysis=readonlyAnalysis(root,memoryFor(root),{maxFiles:60,maxChars:60000,maxFileBytes:1024});
  const large=analysis.files.find(file=>file.path==='src/large.ts')!;
  expect(large).toBeTruthy();
  expect(large.bytes).toBe(5000);
  expect(large.content.length).toBe(1024);
  expect(large.truncated).toBe(true);
  // .bin is not a source extension, so it is never read or reported.
  expect(analysis.files.some(file=>file.path==='src/blob.bin')).toBe(false);
  expect(analysis.omitted.some(item=>item.path==='src/blob.bin')).toBe(false);
 });

 it('ikili içerik taşıyan kaynak dosyayı okumaz',()=>{
  const root=project();
  const file=path.join(root,'src','fake.ts');
  fs.writeFileSync(file,Buffer.concat([Buffer.from('const a='),Buffer.from([0]),Buffer.from('1;')]));
  const analysis=readonlyAnalysis(root,memoryFor(root),{maxFiles:60});
  expect(analysis.files.some(item=>item.path==='src/fake.ts')).toBe(false);
  expect(analysis.omitted.some(item=>item.path==='src/fake.ts'&&item.reason==='İkili dosya; içerik gönderilmedi.')).toBe(true);
 });

 it('değişimi SHA256 karşılaştırmasıyla artımlı bildirir',()=>{
  const root=project();
  const memory=memoryFor(root);
  const first=readonlyAnalysis(root,memory);
  expect(first.change.mode).toBe('initial');
  memory.analysisFiles=first.hashes;
  memory.analysisSummary='Önceki özet';
  fs.writeFileSync(path.join(root,'src','app.ts'),'export const changed=1;\n');
  fs.writeFileSync(path.join(root,'src','new.ts'),'export const added=1;\n');
  fs.rmSync(path.join(root,'docs','notes.txt'));
  const second=readonlyAnalysis(root,memory);
  expect(second.change.mode).toBe('incremental');
  expect(second.change.previousSummary).toBe('Önceki özet');
  expect(second.change.modified).toContain('src/app.ts');
  expect(second.change.added).toContain('src/new.ts');
  expect(second.change.deleted).toContain('docs/notes.txt');
  expect(second.change.totalChanges).toBeGreaterThanOrEqual(3);
  expect(second.sourceDigest).not.toBe(first.sourceDigest);
 });

 it('uydurulmuş yolları referans olarak kabul etmez, gerçek yolları satırla döndürür',()=>{
  const root=project();
  const analysis=readonlyAnalysis(root,memoryFor(root));
  const text=[
   'Doğrulanmış bulgu: src/app.ts:3 ve src/math.ts gerçek.',
   'Uydurma: src/missing.ts:99 ve ghost/file.ts:12 gösterilmemeli.',
   'Tekrar: src/app.ts:3 ve src/app.ts:7.',
   'Windows biçimi: src\\app.ts:1 da kabul edilmemeli.'
  ].join('\n');
  const refs=collectReferences(analysis,text);
  expect(refs).toEqual([
   {path:'src/app.ts',line:3},
   {path:'src/math.ts'},
   {path:'src/app.ts',line:7}
  ]);
  expect(refs.some(ref=>ref.path.includes('missing')||ref.path.includes('ghost'))).toBe(false);
  const limited=collectReferences(analysis,'src/app.ts src/math.ts package.json',1);
  expect(limited).toHaveLength(1);
 });

 it('safePath kapsam dışına çıkan yolları reddeder',()=>{
  const root=project();
  const outside=path.resolve(root,'..','outside.txt');
  fs.writeFileSync(outside,'gizli');
  try{
   expect(()=>readonlyAnalysis(root,memoryFor(root),{question:'../outside.txt'})).not.toThrow();
   const analysis=readonlyAnalysis(root,memoryFor(root));
   expect(analysis.allPaths.every(item=>!item.includes('..'))).toBe(true);
   // Direct requests cannot escape the project through inventory; verify the guard itself.
   expect(()=>safePath(root,'../outside.txt')).toThrow();
   expect(()=>safePath(root,'src/../../outside.txt')).toThrow();
   expect(()=>safePath(root,'C:/Windows/win.ini')).toThrow();
   expect(()=>safePath(root,'src\\app.ts')).toThrow();
   expect(()=>safePath(root,'/etc/passwd')).toThrow();
   expect(safePath(root,'src/app.ts')).toBe(path.join(root,'src','app.ts'));
  }finally{fs.rmSync(outside,{force:true});}
 });

 it('sembolik bağlantıyı envanterde engeller',()=>{
  const root=project();
  const link=path.join(root,'linked-dir');
  let created=false;
  try{fs.symlinkSync(path.join(root,'src'),link,'junction');created=true;}catch{/* Windows izni yok */ }
  if(!created){
   expect(readonlyAnalysis(root,memoryFor(root)).allPaths.length).toBeGreaterThan(0);
   return;
  }
  expect(()=>readonlyAnalysis(root,memoryFor(root))).toThrow(/Sembolik bağlantı/);
 });

 it('sohbet istemini kurallar, geçmiş ve seçili fikirlerle kurar',()=>{
  const root=project();
  const analysis=readonlyAnalysis(root,memoryFor(root),{mode:'plan'});
  const prompt=buildChatPrompt({
   analysis,
   memory:memoryFor(root),
   history:[{role:'user',text:'Önceki soru'},{role:'assistant',text:'Önceki yanıt'}],
   userText:'Yeni soru',
   selectedIdeas:['Sepet toplamını iyileştir']
  });
  expect(prompt).toContain('DEĞİŞMEZ KURALLAR');
  expect(prompt).toContain('Salt okunur danışmansın');
  expect(prompt).toContain('DOĞRULANMIŞ KAYNAK BULGULARI');
  expect(prompt).toContain('TEST GEREKTİREN İDDİALAR');
  expect(prompt).toContain('README tek başına kanıt değildir');
  expect(prompt).toContain('KULLANICI: Önceki soru');
  expect(prompt).toContain('ASİSTAN: Önceki yanıt');
  expect(prompt).toContain('KULLANICI MESAJI\nYeni soru');
  expect(prompt).toContain('Sepet toplamını iyileştir');
  expect(prompt).not.toContain('super-secret-value');
 });
});
