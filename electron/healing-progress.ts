import fs from 'node:fs';import path from 'node:path';
import {readHealingJson,writeHealingJson} from './healing-io.js';import {redact} from './store.js';
import type {HealingProgress} from '../src/shared.js';
export class HealingProgressLog {
 private file:string;private pending:NodeJS.Timeout|undefined;
 constructor(root:string,private value:HealingProgress){this.file=path.join(root,'.self-heal/progress.json');this.save();}
 private save(){this.value.updatedAt=new Date().toISOString();try{writeHealingJson(this.file,this.value,{transient:true});}catch{/* Progress metadata must not terminate a running repair. */}}
 phase(phase:HealingProgress['phase'],summary:string){this.value.phase=phase;this.value.summary=summary;this.value.events.push({at:new Date().toISOString(),text:summary});this.value.events=this.value.events.slice(-30);this.save();}
 stage(directory:string){this.value.stage=directory;this.save();}
 output(text:string){const lines=text.split(/\r?\n/).filter(Boolean).map(line=>{try{const event=JSON.parse(line);if(event.item?.type==='agent_message')return event.item.text??'';if(event.item?.type==='command_execution')return event.item.command??'';if(event.type==='text')return event.part?.text??'';if(event.type==='tool_use')return 'OpenCode · '+String(event.part?.tool??'araç');if(event.type==='step_finish')return '';return '';}catch{return line;}}).filter(Boolean);this.value.logs.push(...lines.map(line=>redact(line).slice(0,1200)));this.value.logs=this.value.logs.slice(-60);if(!this.pending)this.pending=setTimeout(()=>{this.pending=undefined;this.save();},300);}
 check(name:string,status:'running'|'passed'|'failed',detail?:string){const old=this.value.checks.find(c=>c.name===name);if(old)Object.assign(old,{status,detail});else this.value.checks.push({name,status,detail});this.save();}
 files(files:string[]){this.value.files=files;this.save();}
 close(){if(this.pending)clearTimeout(this.pending);this.pending=undefined;this.save();}
}
export function readHealingProgress(root:string):HealingProgress|undefined{
 try{
 const saved=readHealingJson<HealingProgress|undefined>(path.join(root,'.self-heal/progress.json'),undefined);if(saved&&Array.isArray(saved.checks)&&Array.isArray(saved.events)&&Array.isArray(saved.files)&&Array.isArray(saved.logs)&&typeof saved.id==='string'&&typeof saved.summary==='string')return saved;
 const request=readHealingJson<any>(path.join(root,'.self-heal/request.json'),null),home=path.join(root,'.self-heal/stages');if(!request||!fs.existsSync(home))return;
 const stage=fs.readdirSync(home,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>path.join(home,d.name)).filter(d=>fs.existsSync(path.join(d,'repair-output.log'))&&fs.statSync(path.join(d,'repair-output.log')).mtimeMs>=Date.parse(request.at)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];if(!stage)return;
 const names=['TypeScript kontrolü','Arayüz derlemesi','Electron derlemesi','Tam test takımı','Gerçek uygulama testi'],checks:HealingProgress['checks']=[];let failed=false,logs:string[]=[];
 for(let i=0;i<names.length;i++){const file=path.join(stage,`validation-${i}.log`);if(!fs.existsSync(file))continue;const stat=fs.statSync(file),fd=fs.openSync(file,'r'),buffer=Buffer.alloc(Math.min(6000,stat.size));try{fs.readSync(fd,buffer,0,buffer.length,Math.max(0,stat.size-buffer.length));}finally{fs.closeSync(fd);}const tail=buffer.toString('utf8');failed=/FAIL|\d+ failed|Filename too long|başarısız/i.test(tail);const passed=i<3?fs.existsSync(path.join(stage,`validation-${i+1}.log`)):i===3?fs.existsSync(path.join(stage,'validation-4.log')):/PASS dashboard|all passed|passed/i.test(tail);checks.push({name:names[i],status:failed?'failed':passed?'passed':'unknown'});logs=tail.split(/\r?\n/).slice(-22);}
 return {id:request.id,capabilityKey:request.capabilityKey,phase:failed?'failed':'unknown',summary:failed?'Önceki aday doğrulamadan geçemedi; çalışan sürüm korunuyor.':'Önceki denemenin kayıtları bulundu; güncel işlem durumu doğrulanamadı.',startedAt:request.at,updatedAt:fs.statSync(stage).mtime.toISOString(),stage,events:[],checks,files:[],logs,legacy:true};
 }catch{return undefined;}
}
export function finishHealingProgress(root:string,phase:'completed'|'failed'|'cancelled',summary:string){
 const file=path.join(root,'.self-heal/progress.json'),current=readHealingJson<HealingProgress|undefined>(file,undefined);if(!current||phase==='completed'&&current.phase!=='activating')return;
 current.phase=phase;current.summary=summary;current.updatedAt=new Date().toISOString();current.events.push({at:current.updatedAt,text:summary});writeHealingJson(file,current);
}
