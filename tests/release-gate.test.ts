import {afterEach,describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ReleaseGate,type ReleaseCommandRunner} from '../electron/release-gate';
import {assertPublicContent} from '../electron/publication-privacy';
import {buildPrivacyContext} from '../electron/privacy-context';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'echo-release-gate-'));
 roots.push(root);
 gitSync(root,['init','--initial-branch=main']);
 gitSync(root,['config','user.name','Release Gate Test']);
 gitSync(root,['config','user.email','release@test.invalid']);
 fs.writeFileSync(path.join(root,'README.md'),'# Fixture\n');
 gitSync(root,['add','README.md']);
 gitSync(root,['commit','--no-verify','-m','Initial fixture']);
 const calls:string[]=[];
 const runner:ReleaseCommandRunner=async(command,args,cwd)=>{
  calls.push([command,...args].join(' '));
  expect(cwd).toBe(root);
  return {stdout:'',stderr:'',code:0};
 };
 const gate=new ReleaseGate(root,{runner,reportDir:path.join(root,'.git','reports'),stateFile:path.join(root,'.git','gate.json')});
 return {root,calls,runner,gate};
}
function gitSync(cwd:string,args:string[]){
 // Synchronous fixture setup; production code always uses the async git helper.
 execFileSync('git',args,{cwd,windowsHide:true,stdio:'ignore'});
}

describe('PAKET 8 · ReleaseGate doğrulama zinciri',()=>{
 it('sekiz adımı çalıştırır, gerçek kaynak parmak izini ve raporu kaydeder',async()=>{
  const f=fixture();
  const state=await f.gate.verify({packageId:'v0.7.0-package8',package:'v0.7.0 - Package 8 - Real application verification'});
  expect(state.status).toBe('verified');
  expect(state.verification?.steps.map(step=>step.id)).toEqual(['typecheck','unit','integration','build','electron','user-flow','visual','git-review']);
  expect(state.verification?.steps.every(step=>step.ok)).toBe(true);
  expect(f.calls.slice(0,7)).toEqual([
   'npx tsc --noEmit','npm run test:unit','npm run test:integration','npm run build',
   'node scripts/smoke-dashboard.mjs','node scripts/smoke-runner.mjs','node scripts/smoke-preview-layout.mjs'
  ]);
  expect(state.verification?.sourceDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(state.verification?.token).toMatch(/^[a-f0-9]{32}$/);
  expect(fs.existsSync(state.verification?.reportPath??'')).toBe(true);
  expect(state.error).toBeUndefined();
 });

 it('başarısız test adımından sonra commit kapısını kapatır',async()=>{
  const f=fixture();
  const failing:ReleaseCommandRunner=async(command,args)=>({stdout:'FAIL unit',stderr:'2 failed',code:command==='npm'&&args.includes('test:unit')?1:0});
  const gate=new ReleaseGate(f.root,{runner:failing});
  const state=await gate.verify({packageId:'pkg-fail',package:'fail package'});
  expect(state.status).toBe('failed');
  expect(state.verification?.steps.find(step=>step.id==='unit')?.ok).toBe(false);
  expect(state.error).toContain('Unit testler başarısız');
  await expect(gate.commit({message:'should not commit',files:['README.md']})).rejects.toThrow('zorunlu test zinciri');
 });

 it('doğrulamadan sonra kaynak değişirse commit reddedilir',async()=>{
  const f=fixture();
  await f.gate.verify({packageId:'pkg-stale',package:'stale package'});
  fs.writeFileSync(path.join(f.root,'README.md'),'# Fixture changed\n');
  await expect(f.gate.commit({message:'stale commit',files:['README.md']})).rejects.toThrow('kaynak değişti');
 });

 it('kişisel veri yollarını doğrulanmış dosya listesinden çıkarır',async()=>{
  const f=fixture();
  fs.writeFileSync(path.join(f.root,'.env'),'TOKEN=abc123\n');
  fs.mkdirSync(path.join(f.root,'data'),{recursive:true});
  fs.writeFileSync(path.join(f.root,'data','state.json'),'{"private":true}\n');
  const state=await f.gate.verify({packageId:'pkg-private',package:'private files'});
  expect(state.status).toBe('verified');
  expect(state.verification?.candidates).not.toContain('.env');
  expect(state.verification?.candidates).not.toContain('data/state.json');
  expect(state.verification?.excluded.some(item=>item.path==='.env')).toBe(true);
  await expect(f.gate.commit({message:'leak',files:['.env']})).rejects.toThrow('doğrulanmış commit kapsamında değil');
 });

 it('bozuk biçimlendirmeyi Git inceleme adımında yakalar',async()=>{
  const f=fixture();
  fs.writeFileSync(path.join(f.root,'bad.txt'),'<<<<<<< HEAD\nconflict\n>>>>>>> other\n');
  const state=await f.gate.verify({packageId:'pkg-diff',package:'diff check'});
  expect(state.status).toBe('failed');
  expect(state.verification?.steps.find(step=>step.id==='git-review')?.ok).toBe(false);
 });

 it('doğrulama durumunu yeniden açılışta aynı token ile geri yükler',async()=>{
  const f=fixture();
  const before=await f.gate.verify({packageId:'pkg-reload',package:'reload package'});
  const reloaded=new ReleaseGate(f.root,{runner:f.runner,stateFile:path.join(f.root,'.git','gate.json')});
  const after=reloaded.snapshot();
  expect(after.status).toBe('verified');
  expect(after.verification?.token).toBe(before.verification?.token);
 });

 it('already published application path is not excluded from commit candidates',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'echo-privacy-'));
  roots.push(temp);
  const context=buildPrivacyContext({projectRoot:temp});
  const published='export const GAME_PATH = \'D:\\ChatGPT\\chatgptRules\\echo-depths\';';
  expect(()=>assertPublicContent('src/shared.ts',published,context)).not.toThrow();
  const privatePath='export const P = \''+temp.replaceAll('\\','\\\\')+'\\secret\';';
  expect(()=>assertPublicContent('src/other.ts',privatePath,context)).toThrow();
 });
});
