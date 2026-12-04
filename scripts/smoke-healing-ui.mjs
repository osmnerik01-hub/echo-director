import {_electron as electron} from 'playwright';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';
import {Store} from '../dist-electron/electron/store.js';import {readHealingJson,processAlive} from '../dist-electron/electron/healing-io.js';
const source=process.cwd(),root=path.join(source,'.echo-director','healing-ui-smoke',randomUUID());fs.mkdirSync(root,{recursive:true});for(const dir of ['dist','dist-electron'])fs.cpSync(path.join(source,dir),path.join(root,dir),{recursive:true});for(const file of ['bootstrap.cjs','bootstrap-root.cjs','package.json'])fs.copyFileSync(path.join(source,file),path.join(root,file));fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),'junction');
const project=path.join(root,'fixture-project');fs.mkdirSync(project);const store=new Store(path.join(root,'.echo-director/smoke'));store.state.settings.projectPath=project;store.state.settings.selfHealingEnabled=false;const task=store.create('Korunan test görevi','Kurtarma sırasında görev ve ilerleme korunmalı.');store.save();
async function until(read,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(await read())return;await new Promise(r=>setTimeout(r,200));}throw Error('UI smoke timed out');}
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;let app;
try{
 app=await electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[root,'--smoke'],env});const page=await app.firstWindow();await page.getByRole('checkbox',{name:'Kendini iyileştir',exact:true}).waitFor();await page.getByRole('checkbox',{name:'Kendini iyileştir',exact:true}).check();
 await until(async()=>{const s=await page.evaluate(()=>window.director.snapshot());return s.healing?.enabled&&s.healing.status?.phase==='watching';});
 const watcher=readHealingJson(path.join(root,'.self-heal/supervisor-status.json'),{}).pid;assert.ok(processAlive(watcher));
 await page.evaluate(()=>window.director.reportUiError('Smoke: renderer recovery test'));
 await until(async()=>{try{const s=await page.evaluate(()=>window.director.snapshot());return s.healing?.incidents.some(i=>i.message.includes('Smoke: renderer recovery test')&&i.status==='resolved');}catch{return false;}});
 assert.equal((await page.evaluate(()=>window.director.snapshot())).state.tasks.find(t=>t.id===task.id).prompt,task.prompt);
 await page.locator('[aria-label="Kendini iyileştir"] summary').first().click();await page.screenshot({path:path.join(source,'artifacts/self-healing-ui.png'),fullPage:true});
 await page.getByRole('checkbox',{name:'Kendini iyileştir',exact:true}).uncheck();await until(async()=>!(await page.evaluate(()=>window.director.snapshot())).healing?.enabled);
 console.log('PASS real Electron UI: mode toggle, independent watcher PID, renderer reload, incident journal and task preservation. No paid model calls.');
}finally{await app?.close();const config=readHealingJson(path.join(root,'.self-heal/config.json'),null);if(config)fs.writeFileSync(path.join(root,'.self-heal/config.json'),JSON.stringify({...config,enabled:false}));}
