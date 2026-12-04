import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {activeRepairManifest,healingSourceView,promoteHealingSource,validatePromotionRoot} from '../electron/healing-promotion';

const temporary:string[]=[];
const temp=()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'ed-promotion-'));temporary.push(root);return root;};
afterEach(()=>{for(const root of temporary.splice(0))fs.rmSync(root,{recursive:true,force:true});});
const hash=(file:string)=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const git=(dir:string,...args:string[]) => {const result=spawnSync('git',args,{cwd:dir,encoding:'utf8'});if(result.status!==0)throw Error(result.stderr||'git failed');return result.stdout;};
const scaffold=(root:string,mode:'director'|'project')=>{
 const app=path.join(root,'app'),target=path.join(root,'source'),version=randomUUID(),stage=path.join(app,'.self-heal','stages',version);
 fs.mkdirSync(app,{recursive:true});fs.mkdirSync(path.join(app,'repair-source'),{recursive:true});fs.mkdirSync(target,{recursive:true});git(target,'init','-q');
 const baseFiles=mode==='director'?['electron/main.ts','src/feature.ts','tests/feature.test.ts','package.json','node_modules/typescript/bin/tsc','node_modules/vitest/vitest.mjs','node_modules/vite/bin/vite.js']:['src/feature.ts'];
 for(const file of baseFiles){fs.mkdirSync(path.dirname(path.join(target,file)),{recursive:true});fs.writeFileSync(path.join(target,file),'{}\n');}
 if(mode==='director'){
  fs.writeFileSync(path.join(target,'electron/main.ts'),'export const before=true;\n');
  fs.writeFileSync(path.join(target,'tests/feature.test.ts'),'test("before",()=>{});\n');
 }
 fs.writeFileSync(path.join(target,'src/feature.ts'),'export const value=1;\n');
 git(target,'add','.');git(target,'-c','user.name=Director','-c','user.email=local@echo.director','commit','-q','-m','base');
 fs.mkdirSync(stage,{recursive:true});for(const file of ['electron/main.ts','src/feature.ts','tests/promotion.test.ts'])fs.mkdirSync(path.dirname(path.join(stage,file)),{recursive:true});
 fs.writeFileSync(path.join(stage,'electron/main.ts'),'export const before=true;\n');
 fs.writeFileSync(path.join(stage,'src/feature.ts'),'export const value=2;\n');
 fs.writeFileSync(path.join(stage,'tests/promotion.test.ts'),'test("promotion",()=>{});\n');
 const changes=[
  {path:'electron/main.ts',kind:'modified' as const,beforeHash:fs.existsSync(path.join(target,'electron/main.ts'))?hash(path.join(target,'electron/main.ts')):undefined,afterHash:hash(path.join(stage,'electron/main.ts'))},
  {path:'src/feature.ts',kind:'modified' as const,beforeHash:hash(path.join(target,'src/feature.ts')),afterHash:hash(path.join(stage,'src/feature.ts'))},
  {path:'tests/promotion.test.ts',kind:'added' as const,afterHash:hash(path.join(stage,'tests/promotion.test.ts'))}
 ];
 fs.mkdirSync(path.join(app,'.self-heal','versions',version),{recursive:true});
 fs.writeFileSync(path.join(app,'.self-heal','versions',version,'source-changes.json'),JSON.stringify({version,stage,base:target,at:new Date().toISOString(),changes}));
 return {app,target,version,stage,changes,mode};
};

describe('onaylı kaynak aktarımı',()=>{
 it('validates target roots without allowing the app or repair area',()=>{
  const root=temp(),fixture=scaffold(root,'director');
  expect(validatePromotionRoot(fixture.app,fixture.app,'director')).toMatch(/Uygulama klasörü/);
  expect(validatePromotionRoot(fixture.app,path.join(fixture.app,'repair-source'),'project')).toMatch(/Uygulama klasörü|Onarım kaynağı/);
  expect(validatePromotionRoot(fixture.app,path.join(root,'empty'),'project')).toMatch(/Kaynak ağacı|Geçerli bir klasör|Git deposu/);
  expect(validatePromotionRoot(fixture.app,fixture.target,'director')).toBeUndefined();
  expect(validatePromotionRoot(fixture.app,fixture.target,'project')).toBeUndefined();
  // Paketlenmiş uygulama Director deposunun altında olduğunda depo geçerli hedeftir.
  const packagedApp=path.join(fixture.target,'release','ECHO-DIRECTOR','resources','app');
  fs.mkdirSync(packagedApp,{recursive:true});
  expect(validatePromotionRoot(packagedApp,fixture.target,'director')).toBeUndefined();
  expect(validatePromotionRoot(fixture.target,packagedApp,'director')).toMatch(/Uygulama klasörü/);
  const view=healingSourceView(fixture.app,fixture.target,'director');
  expect(view.version).toBe(fixture.version);
  expect(view.changes).toHaveLength(3);
  expect(view.valid).toBe(true);
 });

 it('copies verified changes into the source tree without committing',async()=>{
  const fixture=scaffold(temp(),'director');
  let calls=0;
  const result=await promoteHealingSource({root:fixture.app,target:fixture.target,mode:'director',run:async()=>{calls++;return {code:0,output:'ok'};}});
  expect(result.ok).toBe(true);
  expect(result.applied).toHaveLength(3);
  expect(calls).toBe(4);
  expect(fs.readFileSync(path.join(fixture.target,'src/feature.ts'),'utf8')).toContain('value=2');
  expect(fs.existsSync(path.join(fixture.target,'tests/promotion.test.ts'))).toBe(true);
  const status=git(fixture.target,'status','--porcelain');
  expect(status).toContain(' M src/feature.ts');
  expect(status).toContain('?? tests/promotion.test.ts');
  expect(activeRepairManifest(fixture.app)?.version).toBe(fixture.version);
 });

 it('refuses conflicts and leaves the target untouched',async()=>{
  const fixture=scaffold(temp(),'director');
  fs.writeFileSync(path.join(fixture.target,'src/feature.ts'),'export const value=99;\n');
  await expect(promoteHealingSource({root:fixture.app,target:fixture.target,mode:'director',verify:false,run:async()=>({code:0,output:''})})).rejects.toThrow(/Çakışma/);
  expect(fs.readFileSync(path.join(fixture.target,'src/feature.ts'),'utf8')).toContain('value=99');
 });

 it('restores files when post-copy verification fails',async()=>{
  const fixture=scaffold(temp(),'director');
  const result=await promoteHealingSource({root:fixture.app,target:fixture.target,mode:'director',run:async()=>({code:1,output:'validation failed'})});
  expect(result.ok).toBe(false);
  expect(result.restored).toBe(true);
  expect(result.applied).toEqual([]);
  expect(fs.readFileSync(path.join(fixture.target,'src/feature.ts'),'utf8')).toContain('value=1');
  expect(fs.existsSync(path.join(fixture.target,'tests/promotion.test.ts'))).toBe(false);
  expect(healingSourceView(fixture.app,fixture.target,'director').history[0]?.restored).toBe(true);
 });

 it('transfers only matching paths to a project repository',async()=>{
  const fixture=scaffold(temp(),'project');
  fs.mkdirSync(path.join(fixture.target,'src'),{recursive:true});
  fs.writeFileSync(path.join(fixture.target,'src/feature.ts'),'export const value=1;\n');
  let calls=0;
  const result=await promoteHealingSource({root:fixture.app,target:fixture.target,mode:'project',run:async()=>{calls++;return {code:0,output:''};}});
  expect(result.ok).toBe(true);
  expect(result.applied).toEqual(['src/feature.ts']);
  expect(result.skipped).toEqual(['electron/main.ts','tests/promotion.test.ts']);
  expect(calls).toBe(0);
  expect(fs.readFileSync(path.join(fixture.target,'src/feature.ts'),'utf8')).toContain('value=2');
  expect(fs.existsSync(path.join(fixture.target,'electron/main.ts'))).toBe(false);
 });
});
