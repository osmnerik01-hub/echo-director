import fs from 'node:fs';import path from 'node:path';
import {readHealingJson,writeHealingJson,type HealingConfig,type HealingHeartbeat} from './healing-io.js';
import {redact} from './store.js';
/** Called only by the main process after it wins Electron's single-instance lock. */
export function announceStartup(root:string,version:string){
 const home=path.join(root,'.self-heal'),config=readHealingJson<HealingConfig|null>(path.join(home,'config.json'),null);
 if(!config?.enabled)return;
 const beat:HealingHeartbeat={nonce:config.nonce,pid:process.pid,at:Date.now(),intentionalStop:false,busy:true,rendererReady:false,automaticRunning:false,version};
 writeHealingJson(path.join(home,'heartbeat.json'),beat,{transient:true});
}
export function recordStartupFailure(root:string,error:unknown){
 const home=path.join(root,'.self-heal'),message=redact(error instanceof Error?error.stack??error.message:String(error)).slice(0,12000);
 fs.mkdirSync(home,{recursive:true});writeHealingJson(path.join(home,'last-error.json'),{source:'main-startup',message});
 fs.appendFileSync(path.join(home,'bootstrap-errors.log'),new Date().toISOString()+' '+message+'\n');
 const beat=readHealingJson<HealingHeartbeat|null>(path.join(home,'heartbeat.json'),null);
 if(beat?.pid===process.pid)writeHealingJson(path.join(home,'heartbeat.json'),{...beat,at:Date.now(),busy:false},{transient:true});
}
