import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require=createRequire(import.meta.url);
const root=path.resolve(import.meta.dirname,'..');
const port=Number(process.env.ECHO_DIRECTOR_DEV_PORT??5173);
const debugPort=Number(process.env.ECHO_DIRECTOR_DEV_DEBUG_PORT??9333);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('ECHO_DIRECTOR_DEV_PORT geçersiz.');
if(!Number.isInteger(debugPort)||debugPort<1024||debugPort>65535)throw Error('ECHO_DIRECTOR_DEV_DEBUG_PORT geçersiz.');

const url=`http://127.0.0.1:${port}/`;
const check=process.argv.includes('--check');
const tsc=path.join(root,'node_modules','typescript','bin','tsc');
const vite=path.join(root,'node_modules','vite','bin','vite.js');
const electron=require('electron');
const env={...process.env};
delete env.ELECTRON_RUN_AS_NODE;
delete env.ECHO_DIRECTOR_SMOKE_ROOT;
env.ECHO_DIRECTOR_DEV='1';
env.ECHO_DIRECTOR_DEV_URL=url;

const children=new Set();
let electronChild;
let stopping=false;
let restarting=false;
let watcher;
let restartTimer;

function start(file,args,label){
 const child=spawn(process.execPath,[file,...args],{cwd:root,env,stdio:'inherit',windowsHide:true});
 children.add(child);
 child.on('exit',code=>{
  children.delete(child);
  if(stopping||child===electronChild||restarting)return;
  console.error(`${label} kapandı (${code??1}). Geliştirme oturumu durduruldu.`);
  stop(code??1);
 });
 return child;
}

function launchElectron(){
 const args=[root];
 if(check)args.push('--smoke',`--remote-debugging-port=${debugPort}`);
 const child=spawn(electron,args,{cwd:root,env,stdio:'inherit',windowsHide:true});
 children.add(child);
 electronChild=child;
 child.on('exit',code=>{
  children.delete(child);
  if(stopping||restarting)return;
  electronChild=undefined;
  console.log(`Electron kapandı (${code??0}).`);
  stop(code??0);
 });
 console.log(check?'Electron doğrulama oturumu başlatıldı.':'Electron başlatıldı.');
 return child;
}

async function waitFor(read,timeout,label){
 const deadline=Date.now()+timeout;
 while(!stopping&&Date.now()<deadline){
  try{if(await read())return true;}catch{}
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 if(stopping)return false;
 console.error(`${label} zaman aşımına uğradı.`);
 stop(1);
 return false;
}

async function ready(){
 const response=await fetch(url,{signal:AbortSignal.timeout(1000)});
 return response.ok;
}

async function cdpReady(){
 const response=await fetch(`http://127.0.0.1:${debugPort}/json/list`,{signal:AbortSignal.timeout(1000)});
 if(!response.ok)return false;
 const targets=await response.json();
 return Array.isArray(targets)&&targets.some(target=>typeof target.url==='string'&&target.url.startsWith(url));
}

function stop(code=0){
 if(stopping)return;
 stopping=true;
 clearTimeout(restartTimer);
 watcher?.close();
 for(const child of children)if(!child.killed)child.kill();
 setTimeout(()=>process.exit(code),300);
}

function restartElectron(){
 if(stopping||!electronChild)return;
 restarting=true;
 clearTimeout(restartTimer);
 console.log('Kaynak değişti; Electron yeniden başlatılıyor…');
 const previous=electronChild;
 electronChild=undefined;
 const force=setTimeout(()=>{if(!previous.killed)previous.kill('SIGKILL');},3000);
 previous.once('exit',()=>{
  clearTimeout(force);
  if(!stopping)launchElectron();
  restarting=false;
 });
 if(!previous.killed)previous.kill();
}

async function main(){
 const initial=spawnSync(process.execPath,[tsc,'-p','tsconfig.electron.json','--pretty','false'],{cwd:root,stdio:'inherit'});
 if(initial.status!==0)process.exit(initial.status??1);
 start(vite,['--host','127.0.0.1','--port',String(port),'--strictPort'],'Vite');
 start(tsc,['-p','tsconfig.electron.json','--watch','--pretty','false'],'TypeScript');
 console.log(`Kaynak geliştirme modu: ${url}`);
 if(!await waitFor(ready,30000,'Vite'))return;
 launchElectron();
 if(check){
  if(!await waitFor(cdpReady,30000,'Electron geliştirme görünümü'))return;
  console.log('PASS dev Electron: kaynak Vite adresini yükledi, release gerekmedi.');
  stop(0);
  return;
 }
 watcher=fs.watch(path.join(root,'dist-electron'),{recursive:true},(event,file)=>{
  if(!file?.endsWith('.js'))return;
  clearTimeout(restartTimer);
  restartTimer=setTimeout(restartElectron,400);
 });
 process.on('SIGINT',()=>stop(0));
 process.on('SIGTERM',()=>stop(0));
}

main().catch(error=>{console.error(error);stop(1);});
