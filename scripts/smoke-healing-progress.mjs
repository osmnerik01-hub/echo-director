import {_electron as electron} from 'playwright';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {createRequire} from 'node:module';
import {Store} from '../dist-electron/electron/store.js';import {writeHealingJson} from '../dist-electron/electron/healing-io.js';
const source=process.cwd(),root=path.resolve('.echo-director/progress-smoke',randomUUID());fs.mkdirSync(root,{recursive:true});for(const dir of ['dist','dist-electron'])fs.cpSync(path.join(source,dir),path.join(root,dir),{recursive:true});for(const file of ['package.json','bootstrap.cjs','bootstrap-root.cjs'])fs.copyFileSync(path.join(source,file),path.join(root,file));fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),'junction');
const project=path.join(root,'project');fs.mkdirSync(project);fs.writeFileSync(path.join(project,'index.html'),'<h1>Progress UI fixture</h1><script>console.error("fixture project runtime error")</script>');const store=new Store(path.join(root,'.echo-director/smoke'));store.state.settings.projectPath=project;store.state.settings.selfHealingEnabled=false;store.state.settings.selfImprovementEnabled=false;store.save();
// Explicit UI fixture data, never reported as an actual validation result.
const progress={id:'ui-fixture',phase:'failed',summary:'Fixture: test validation failed; previous version retained.',startedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),events:[{at:new Date().toISOString(),text:'Fixture validation began'}],checks:[{name:'TypeScript kontrolü',status:'passed'},{name:'Arayüz derlemesi',status:'passed'},{name:'Electron derlemesi',status:'passed'},{name:'Tam test takımı',status:'failed',detail:'Çıkış kodu: 1'}],files:['electron/python-desktop-launch.ts'],logs:['Fixture: Filename too long'],stage:'Fixture candidate'};
const file=path.join(root,'.self-heal/progress.json');writeHealingJson(file,progress);const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;let app;
writeHealingJson(path.join(root,'.self-heal/supervisor-status.json'),{pid:process.pid,phase:'watching',summary:'Fixture supervisor',at:new Date().toISOString()});
writeHealingJson(path.join(root,'.self-heal/incidents.json'),[{id:randomUUID(),at:new Date().toISOString(),source:'director-feature',message:'Fixture completed request details',kind:'feature',fingerprint:'fixture-completed',status:'resolved',attempts:1}]);
try{
 app=await electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[root,'--smoke'],env});const page=await app.firstWindow();await page.setViewportSize({width:1400,height:1100});
 const health=page.locator('#health-area');
 await health.waitFor();
 assert.equal(await health.evaluate(node=>node.open),false);
 await page.getByRole('button',{name:'Director çalışma ayrıntıları',exact:true}).click();
 assert.equal(await health.evaluate(node=>node.open),true);
 const toggle=page.getByRole('checkbox',{name:'Kendini geliştir',exact:true});await toggle.check();
 const completed=health.locator('ol[aria-label="Director istekleri"] details').first();
 assert.equal(await completed.evaluate(node=>node.open),false);
 await completed.locator('summary').click();
 await completed.getByText('Fixture completed request details',{exact:true}).waitFor();
 await completed.locator('summary').click();
 assert.equal(await completed.evaluate(node=>node.open),false);
 await health.locator(':scope > summary').click();
 assert.equal(await health.evaluate(node=>node.open),false);
 await health.locator(':scope > summary').click();
 const panel=page.getByRole('region',{name:'Kendini geliştirme süreci',exact:true});await panel.getByText('Doğrulamada durdu',{exact:true}).waitFor();await panel.getByText(/Tam test takımı.*Başarısız/).waitFor();
 await panel.getByText('Yapılan değişiklikler · 1',{exact:true}).click();await panel.getByText('electron/python-desktop-launch.ts',{exact:true}).waitFor();await panel.getByText('Canlı günlük ve işlem geçmişi',{exact:true}).click();await panel.getByText('Fixture: Filename too long',{exact:true}).waitFor();await panel.screenshot({path:path.resolve('artifacts/director-healing-progress-failed.png')});
 writeHealingJson(file,{...progress,phase:'validating',summary:'Fixture: validation running',checks:[{name:'Tam test takımı',status:'running'}],logs:['Fixture: live validation output']});await panel.getByText('Derleme ve test çalışıyor',{exact:true}).waitFor({timeout:15000});await panel.getByText('Fixture: live validation output',{exact:true}).waitFor();await panel.screenshot({path:path.resolve('artifacts/director-healing-progress-live.png')});
 assert.equal(fs.existsSync(path.join(root,'.self-heal/request.json')),false);
 const form=page.getByRole('region',{name:'Director geliştirme isteği',exact:true});
 await form.getByLabel('İstenen sonuç').fill('Director görev geçmişine süre filtresi ekle.');
 await form.getByRole('button',{name:'Kuyruğa ekle'}).click();
 await form.getByText(/Yeni özellik · İşleme alındı/).waitFor({timeout:15000});
 const request=JSON.parse(fs.readFileSync(path.join(root,'.self-heal/request.json'),'utf8'));
 assert.equal(request.purpose,'feature');
 assert.equal(request.message,'Director görev geçmişine süre filtresi ekle.');
 await page.evaluate(async()=>{
  const profiles=await window.director.launchProfiles();
  await window.director.startProject(profiles[0].id,false,false);
 });
 await page.waitForFunction(async()=>{
  const run=await window.director.runSnapshot();
  if(run.status!=='running'||!run.previewReady)return false;
  try{await window.director.openProjectRun('preview');return true;}
  catch(error){if(/Önizleme henüz doğrulanmadı|Önizleme oturumu değişti/.test(String(error)))return false;throw error;}
 },null,{timeout:30000,polling:500});
 await page.waitForFunction(async()=>{const snapshot=await window.director.snapshot();return snapshot.state.chat.some(message=>message.development&&message.text.includes('fixture project runtime error'));},null,{timeout:10000});
 assert.equal(JSON.parse(fs.readFileSync(path.join(root,'.self-heal/request.json'),'utf8')).id,request.id);
 const projectSession=await page.evaluate(()=>window.director.runSnapshot());
 const sessions=page.getByRole('region',{name:'Aktif oturumlar',exact:true});
 await sessions.getByRole('button',{name:'Director çalışmasını durdur',exact:true}).click();
 await sessions.getByRole('button',{name:'Director kuyruğunu devam ettir',exact:true}).waitFor();
 const control=JSON.parse(fs.readFileSync(path.join(root,'.self-heal/work-control.json'),'utf8'));
 assert.equal(control.cancelId,request.id);
 const stillOpen=await page.evaluate(()=>window.director.runSnapshot());
 assert.equal(stillOpen.id,projectSession.id);
 assert.ok(['starting','running'].includes(stillOpen.status));
 await sessions.getByRole('button',{name:'Proje oturumunu kapat',exact:true}).click();
 await page.waitForFunction(async()=>{
  const current=await window.director.snapshot();
  if(current.confirmation?.title==='Yönetilen süreçleri zorla kapat?')await window.director.respondConfirmation(current.confirmation.id,1);
  return (await window.director.runSnapshot()).status==='stopped';
 },null,{timeout:20000,polling:400});
 await toggle.uncheck();console.log('PASS real Electron progress panel and feature submission. Fixture supervisor prevented model calls.');
}finally{await app?.close().catch(()=>{});}
