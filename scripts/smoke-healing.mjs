import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import assert from 'node:assert/strict';
import {writeHealingJson,readHealingJson,processAlive} from '../dist-electron/electron/healing-io.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'director-supervisor-smoke-')),home=path.join(root,'.self-heal');fs.mkdirSync(home);
const fake=path.join(root,'fake-director.cjs');fs.writeFileSync(fake,`const fs=require('node:fs'),path=require('node:path');const root=process.argv[2],home=path.join(root,'.self-heal');function beat(){const config=JSON.parse(fs.readFileSync(path.join(home,'config.json')));fs.writeFileSync(path.join(home,'heartbeat.json'),JSON.stringify({nonce:config.nonce,pid:process.pid,at:Date.now(),intentionalStop:false,busy:false,rendererReady:true,automaticRunning:false,version:'base'}));}beat();setInterval(beat,500);`);
const config={enabled:true,aiEnabled:false,nonce:'smoke-owned',root,node:process.execPath,cli:'unused-no-AI',executable:process.execPath,args:[fake,root],model:'',effort:''};writeHealingJson(path.join(home,'config.json'),config);
const delay=ms=>new Promise(r=>setTimeout(r,ms));async function until(fn,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(fn())return;await delay(200);}throw Error('Smoke timed out');}
let first,supervisor,recovered;
try{
 first=spawn(process.execPath,[fake,root],{windowsHide:true,stdio:'ignore'});await until(()=>readHealingJson(path.join(home,'heartbeat.json'),{}).pid===first.pid);
 supervisor=spawn(process.execPath,[path.resolve('dist-electron/electron/healing-supervisor.js'),root],{windowsHide:true,stdio:['ignore','pipe','pipe']});let errors='';supervisor.stderr.on('data',b=>errors+=b);await until(()=>readHealingJson(path.join(home,'supervisor-status.json'),{}).pid===supervisor.pid);
 first.kill();await until(()=>{const pid=readHealingJson(path.join(home,'heartbeat.json'),{}).pid;if(pid&&pid!==first.pid){recovered=pid;return processAlive(pid);}return false;});assert.notEqual(recovered,first.pid);
 // Disable the fixture heartbeat writer before persisting an intentional stop.
 process.kill(recovered);await until(()=>!processAlive(recovered));const beat=readHealingJson(path.join(home,'heartbeat.json'),{});writeHealingJson(path.join(home,'heartbeat.json'),{...beat,intentionalStop:true});await until(()=>!processAlive(supervisor.pid));await delay(3500);assert.equal(readHealingJson(path.join(home,'heartbeat.json'),{}).pid,recovered);assert.equal(errors,'');
 console.log('PASS independent supervisor: unexpected process exit recovered; intentional quit stays closed; no Codex/model invocation.');
}finally{writeHealingJson(path.join(home,'config.json'),{...config,enabled:false});for(const pid of [first?.pid,recovered,supervisor?.pid])if(pid&&processAlive(pid)){try{process.kill(pid);}catch{}}fs.rmSync(root,{recursive:true,force:true});}
