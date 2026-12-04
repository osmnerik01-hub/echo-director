import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {Store} from '../dist-electron/electron/store.js';

const source=process.cwd(),reportFile=path.join(source,'.git','release-gate','e2e-v0.7.json');
if(!fs.existsSync(reportFile)){console.log('SKIP E2E panel smoke: rapor henüz oluşturulmadı.');process.exit(0);}
const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
assert.equal(report.acceptable,true,'E2E report must be acceptable');
const passed=report.scenarios.filter(scenario=>scenario.ok).length;
const root=path.join(source,'.echo-director/e2e-panel-smoke',randomUUID());
fs.mkdirSync(root,{recursive:true});
for(const entry of ['dist','dist-electron'])fs.cpSync(path.join(source,entry),path.join(root,entry),{recursive:true});
for(const entry of ['package.json','bootstrap.cjs','bootstrap-root.cjs'])fs.copyFileSync(path.join(source,entry),path.join(root,entry));
fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),'junction');
fs.mkdirSync(path.join(root,'.git','release-gate'),{recursive:true});
fs.copyFileSync(reportFile,path.join(root,'.git','release-gate','e2e-v0.7.json'));
const project=path.join(root,'.echo-director/e2e-panel-fixture');
fs.mkdirSync(project,{recursive:true});
const store=new Store(path.join(root,'.echo-director/smoke'));
store.state.settings.projectPath=project;
store.state.settings.selfHealingEnabled=false;
store.save();
let app;
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
try{
 app=await electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[root,'--smoke'],env});
 const page=await app.firstWindow(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.getByRole('navigation',{name:'Çalışma alanları'}).waitFor();
 await page.getByRole('button',{name:'Yönetim paneli',exact:true}).click();
 const block=page.getByRole('region',{name:'Uçtan uca doğrulama'});
 await block.waitFor();
 const text=(await block.textContent())??'';
 assert.match(text,new RegExp(`${passed}/${report.scenarios.length} başarılı`));
 assert.match(text,/12\/12 adım/);
 assert.deepEqual(errors,[],'no renderer errors');
 console.log(`PASS E2E panel smoke: ${passed}/${report.scenarios.length} senaryo, 12/12 adım, no renderer errors.`);
}finally{
 await app?.close();
 fs.rmSync(root,{recursive:true,force:true});
}
