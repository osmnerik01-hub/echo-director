import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventory,digest } from '../dist-electron/electron/workspace.js';
import { GAME_PATH } from '../dist-electron/src/shared.js';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),exe=process.argv[2]?path.resolve(process.argv[2]):null;
fs.mkdirSync(path.join(root,'artifacts'),{recursive:true});
const before=digest(JSON.stringify(inventory(GAME_PATH))),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const errors=[];let app;
const launch=async()=>{app=await electron.launch({executablePath:exe??require('electron'),args:exe?['--smoke']:[root,'--smoke'],env,timeout:30000});const page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));await page.getByRole('button',{name:'Gelişmiş ayarlar',exact:true}).waitFor();return page;};
const state=page=>page.evaluate(()=>window.director.snapshot());
async function poll(page,predicate){for(let i=0;i<600;i++){const s=await state(page);if(predicate(s))return s;await page.waitForTimeout(100);}throw Error('Beklenen uygulama durumu oluşmadı.');}
async function settings(page,fn){await page.getByRole('button',{name:'Gelişmiş ayarlar',exact:true}).click();await fn();await page.getByRole('button',{name:'Pencereyi kapat',exact:true}).click();}
async function scenario(page,name){await settings(page,async()=>{const summary=page.locator('summary').filter({hasText:/^Simülasyon$/});await summary.click();await page.getByLabel('Simülasyon modu',{exact:true}).check();await page.getByLabel('Simülasyon senaryosu',{exact:true}).selectOption(name);});await page.getByRole('button',{name:'SİMÜLASYONU BAŞLAT',exact:true}).click();await poll(page,s=>s.state.workflow?.phase==='AwaitingDeveloper');await page.getByRole('button',{name:'DEVAM ETMEYİ ONAYLA',exact:true}).click();}
try{
 let page=await launch();await poll(page,s=>s.connection.connected&&s.connection.auth==='chatgpt');
 // An old smoke run may have a paused simulation. Stop that fixture before taking the clean screen.
 const initial=await state(page);if(initial.state.workflow&&!['Completed','Failed','Idle'].includes(initial.state.workflow.phase))await page.evaluate(()=>window.director.stopDevelopment());
 await page.evaluate(()=>window.director.configure({maxMinutes:30}));
 for(const [width,height] of [[1000,750],[1366,768]]){
  await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setSize(width,height),{width,height});await page.waitForTimeout(150);
  const layout=await page.evaluate(()=>{const controls=[...document.querySelectorAll('button')].filter(b=>['GELİŞTİRMEYİ BAŞLAT','Geçmiş','Gelişmiş ayarlar'].includes(b.textContent.trim()));return {height:innerHeight,width:innerWidth,controls:controls.map(b=>({text:b.textContent.trim(),top:b.getBoundingClientRect().top,bottom:b.getBoundingClientRect().bottom})),scroll:document.documentElement.scrollHeight};});
  assert.equal(layout.controls.length,3);assert.ok(layout.controls.every(c=>c.top>=0&&c.bottom<=layout.height),JSON.stringify(layout));
  assert.equal(await app.evaluate(({Menu})=>Menu.getApplicationMenu()===null),true);
  await page.screenshot({path:path.join(root,'artifacts',`${exe?'packaged-':''}v03-${width}x${height}.png`),fullPage:true});
 }
 assert.equal(await page.getByRole('button',{name:'Dashboard',exact:true}).count(),0);
 await settings(page,async()=>{await page.locator('summary').filter({hasText:/^Çalışma sınırları$/}).click();assert.equal(await page.getByLabel('Maksimum görev sayısı').inputValue(),'1');assert.equal(await page.getByLabel('Otomatik düzeltme sınırı').inputValue(),'3');});
 await scenario(page,'revision');await poll(page,s=>s.state.workflow?.phase==='AwaitingApply');
 await page.getByRole('button',{name:'SONUCU İNCELE',exact:true}).click();await page.getByRole('dialog',{name:'İşlem ayrıntıları'}).waitFor();
 await page.screenshot({path:path.join(root,'artifacts',`${exe?'packaged-':''}v03-simulation-result.png`),fullPage:true});
 await page.getByRole('button',{name:'ONAYLA VE PROJEYE UYGULA',exact:true}).click();await poll(page,s=>s.state.workflow?.phase==='Completed');
 await scenario(page,'credits');await poll(page,s=>s.state.workflow?.phase==='WaitingCredits');assert.ok(await page.getByText('Güvenilir bir yeniden başlama zamanı bildirilmedi.').isVisible());await page.getByRole('button',{name:'Beklemeyi durdur',exact:true}).click();
 await scenario(page,'crash');await poll(page,s=>s.state.workflow?.phase==='Paused');await app.close();app=null;
 page=await launch();await poll(page,s=>s.state.workflow?.phase==='Paused'&&s.connection.connected&&s.connection.auth==='chatgpt');let restored=await state(page);assert.equal(restored.state.workflow.simulated,true);
 await page.getByRole('button',{name:'Geçmiş',exact:true}).click();assert.ok(await page.getByRole('dialog',{name:'Görev geçmişi'}).isVisible());await page.getByRole('button',{name:'Pencereyi kapat',exact:true}).click();
 assert.equal(restored.state.tasks.filter(t=>t.role==='DIRECTOR'&&!t.simulated).length,0);
 const after=digest(JSON.stringify(inventory(GAME_PATH)));assert.equal(after,before);assert.equal(errors.length,0,errors.join('\n'));
 const report={version:JSON.parse(fs.readFileSync(path.join(exe?path.join(path.dirname(exe),'resources','app'):root,'package.json'),'utf8')).version,at:new Date().toISOString(),packaged:Boolean(exe),cli:restored.connection.cliVersion,realModelTasks:0,simulationScenarios:['revision','credits','crash'],sourceUnchanged:before===after,sourceDigest:after,sourceFiles:Object.keys(inventory(GAME_PATH)).length,resolutions:[[1000,750],[1366,768]],basicControlsVisibleWithoutScrolling:true,nativeMenuRemoved:true,restartPaused:true,rendererErrors:errors};
 fs.writeFileSync(path.join(root,'artifacts',`${exe?'packaged-':''}smoke-v03.json`),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{if(app)await app.close();}
