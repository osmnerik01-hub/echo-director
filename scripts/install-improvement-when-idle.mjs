// Installation helper: never interrupts an active task, kills a process, or writes live state.
import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import {randomUUID} from 'node:crypto';
import {readHealingJson,writeHealingJson,processAlive} from '../dist-electron/electron/healing-io.js';
import {WindowsProcessAdapter,sameProcess} from '../dist-electron/electron/process-supervisor.js';
import {activateRepair} from '../dist-electron/electron/healing-repair.js';
const source=process.cwd(),root=path.resolve(process.argv[2]??'release/ECHO-DIRECTOR-0.4.0/resources/app'),home=path.join(root,'.self-heal'),statusFile=path.join(home,'improvement-install.json');
if(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).name!=='echo-director')throw Error('Director installation required.');
const status=(phase,detail)=>writeHealingJson(statusFile,{phase,detail,pid:process.pid,at:new Date().toISOString()});
const previousJob=readHealingJson(statusFile,{});if(previousJob.pid!==process.pid&&processAlive(previousJob.pid)&&['staging','waiting','installing'].includes(previousJob.phase))throw Error('An update is already pending.');
const id=randomUUID(),stage=path.join(home,'stages',id),version=path.join(home,'versions',id),delay=ms=>new Promise(r=>setTimeout(r,ms));
const activeVersion=()=>readHealingJson(path.join(home,'runtime.json'),{}).version??null;
const baseline=activeVersion();
if(typeof baseline==='string'&&/^[a-f0-9-]{36}$/i.test(baseline)){
 const activeTests=path.join(home,'stages',baseline,'tests');
 if(fs.existsSync(activeTests)){
  const missing=fs.readdirSync(activeTests,{recursive:true}).filter(file=>/\.test\.[cm]?[jt]sx?$/.test(file)&&!fs.existsSync(path.join(source,'tests',file)));
  if(missing.length)throw Error('Kurulu sürümdeki testler güncelleme kaynağında eksik: '+missing.join(', '));
 }
}
status('staging','Doğrulanmış kendini geliştirme sürümü hazırlanıyor.');
for(const dir of ['dist','dist-electron'])fs.cpSync(path.join(source,dir),path.join(version,dir),{recursive:true});
fs.mkdirSync(stage,{recursive:true});for(const entry of ['electron','src','tests','scripts','package.json','package-lock.json','tsconfig.json','tsconfig.electron.json','vite.config.ts','vitest.config.ts','index.html','bootstrap.cjs','bootstrap-root.cjs'])if(fs.existsSync(path.join(source,entry)))fs.cpSync(path.join(source,entry),path.join(stage,entry),{recursive:true});
fs.symlinkSync(path.join(root,'repair-source/node_modules'),path.join(stage,'node_modules'),'junction');writeHealingJson(path.join(version,'source.json'),{stage});
const adapter=new WindowsProcessAdapter(),deadline=Date.now()+2*3600000;
let originalConfig,ownsControl=false,activatedResult;
try{
 status('waiting','Aktif geliştirme bitince kurulacak; görev kesilmeyecek.');let config,owned;
 while(Date.now()<deadline){
  const state=readHealingJson(path.join(root,'.echo-director/data/state.json'),{}),beat=readHealingJson(path.join(home,'heartbeat.json'),{});config=readHealingJson(path.join(home,'config.json'),null);
  if(!config?.executable)throw Error('Director configuration missing.');
  const supervisor=readHealingJson(path.join(home,'supervisor-status.json'),{});
  if(processAlive(supervisor.pid)&&['repairing','validating','activating'].includes(supervisor.phase)){await delay(3000);continue;}
  owned=(await adapter.inventory()).processes.find(p=>p.pid===beat.pid&&p.executable.toLowerCase()===config.executable.toLowerCase());
  if(owned&&Number(BigInt(owned.birth)/10000n-62135596800000n)>beat.at)throw Error('Eski PID kaydı yeniden kullanılmış; süreç kapatılmadı.');
  if(owned&&(beat.busy||['running','planning'].includes(state.automatic?.phase)||['Developing','Testing','Reviewing','Planning'].includes(state.workflow?.phase))){await delay(3000);continue;}
  if(owned&&config.enabled&&Date.now()-beat.at>15000){await delay(3000);continue;}break;
 }
 if(Date.now()>=deadline)throw Error('Aktif iş bitmedi; sürüm hazır tutuldu, kurulum yapılmadı.');
 const supervisor=readHealingJson(path.join(home,'supervisor-status.json'),{});
 if(processAlive(supervisor.pid)&&['repairing','validating','activating'].includes(supervisor.phase))throw Error('Başka bir onarım sürüyor; kurulum yapılmadı.');
 originalConfig=config;
 status('installing','İş tamamlandı. Kontrollü yeniden başlatma hazırlanıyor.');
 writeHealingJson(path.join(home,'config.json'),{...config,enabled:false});ownsControl=true;
 // Avoid two independent launch owners during a controlled restart.
 for(let i=0;i<30&&processAlive(supervisor.pid);i++)await delay(250);
 if(processAlive(supervisor.pid))throw Error('Önceki gözetmen kapanmadı; kurulum yapılmadı.');
 if(activeVersion()!==baseline)throw Error('Bekleme sırasında kurulu Director sürümü değişti. Güncelleme kaynakları yeniden karşılaştırılmalı.');
 const freshState=readHealingJson(path.join(root,'.echo-director/data/state.json'),{}),freshBeat=readHealingJson(path.join(home,'heartbeat.json'),{});
 const freshOwner=(await adapter.inventory()).processes.find(p=>p.pid===freshBeat.pid&&p.executable.toLowerCase()===config.executable.toLowerCase());
 if(freshOwner&&(!owned||!sameProcess(freshOwner,owned)||freshBeat.busy||['running','planning'].includes(freshState.automatic?.phase)||['Developing','Testing','Reviewing','Planning'].includes(freshState.workflow?.phase)))throw Error('Yeni oturum veya görev başladı; kurulum ertelendi.');
 if(owned){
  const current=(await adapter.inventory()).processes.find(p=>p.pid===owned.pid);if(!current||!sameProcess(owned,current))throw Error('Director identity changed; retry after the current session.');
  if(config.enabled)writeHealingJson(path.join(home,'control.json'),{restart:true,resume:false});else await adapter.signal(owned,false);let exited=false;
  for(let i=0;i<50;i++){await delay(500);const current=(await adapter.inventory()).processes.find(p=>p.pid===owned.pid);if(!current||!sameProcess(owned,current)){exited=true;break;}}
  if(!exited)throw Error('Director normal kapanışı tamamlamadı; zorla kapatılmadı.');
 }
 writeHealingJson(path.join(home,'control.json'),{});
 const result={version:id,previous:readHealingJson(path.join(home,'runtime.json'),{}).version??null,stage};
 const latestState=readHealingJson(path.join(root,'.echo-director/data/state.json'),{});if(!Object.prototype.hasOwnProperty.call(latestState.settings??{},'selfImprovementEnabled'))writeHealingJson(path.join(home,'enable-improvement-once.json'),{enabled:true});writeHealingJson(path.join(home,'activation.json'),{pending:true,result});activateRepair(root,result);activatedResult=result;
 writeHealingJson(path.join(home,'config.json'),{...config,enabled:true});
 const child=spawn(config.executable,config.args??[],{cwd:path.dirname(config.executable),detached:true,stdio:'ignore',windowsHide:false,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined}});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
 status('installed','Kendini geliştir etkinleştirildi. Yeni sürüm açılış/geri dönüş denetimine alındı.');
 console.log('Installed validated self-improvement version '+id);
}catch(error){
 if(ownsControl){writeHealingJson(path.join(home,'control.json'),{});const current=readHealingJson(path.join(home,'config.json'),null);if(current&&originalConfig)writeHealingJson(path.join(home,'config.json'),{...current,enabled:originalConfig.enabled});}if(activatedResult){writeHealingJson(path.join(home,'runtime.json'),{version:activatedResult.previous});writeHealingJson(path.join(home,'activation.json'),{pending:false,rolledBack:true,result:activatedResult});}status('attention',String(error));throw error;
}
