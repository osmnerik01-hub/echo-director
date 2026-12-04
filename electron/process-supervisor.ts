import {listenerMatches} from './port-gateway.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';

export interface ProcessIdentity {pid:number;parentPid:number;birth:string;executable:string;commandLine:string}
export interface ProcessInventory {processes:ProcessIdentity[];listeners:{port:number;pid:number;address:string}[]}
export interface ProcessAdapter {
 inventory():Promise<ProcessInventory>;
 signal(identity:ProcessIdentity,force:boolean,group?:number):Promise<boolean>;
}
export interface OwnedProcess extends ProcessIdentity {session:string;service:string;cwd:string;taskId?:string}
export type ForceApproval=(processes:OwnedProcess[])=>Promise<boolean>;
export const sameProcess=(a:ProcessIdentity,b:ProcessIdentity)=>a.pid===b.pid&&a.birth===b.birth&&a.executable.toLowerCase()===b.executable.toLowerCase();
const exec=promisify(execFile);
// Scripts are fixed code. All process identifiers are supplied as JSON data, never shell fragments.
async function powershell(script:string,input:unknown={}) {
 const executable=path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const wrapped="$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';try{$result=& {"+script+"};[Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$result)));exit 0}catch{[Console]::Error.WriteLine($_.Exception.Message);exit 1}";
 try{
  const result=await exec(executable,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(wrapped,'utf16le').toString('base64')],{windowsHide:true,timeout:12000,maxBuffer:8*1024*1024,env:{...process.env,ECHO_PROCESS_INPUT:JSON.stringify(input)}});
  return JSON.parse(Buffer.from(result.stdout.trim(),'base64').toString('utf8'));
 }catch(error){const detail=error as {stderr?:string;code?:string|number};throw Error('Windows süreç tanılaması başarısız ('+detail.code+'): '+(detail.stderr??String(error)).slice(0,1800));}
}
export class WindowsProcessAdapter implements ProcessAdapter {
 async inventory():Promise<ProcessInventory>{return powershell(`$ErrorActionPreference='Stop'; $p=@(Get-CimInstance Win32_Process | ForEach-Object { try{if(-not $_.ExecutablePath){throw 'unverified'};[pscustomobject]@{pid=[int]$_.ProcessId;parentPid=[int]$_.ParentProcessId;birth=([Diagnostics.Process]::GetProcessById([int]$_.ProcessId)).StartTime.ToUniversalTime().Ticks.ToString();executable=$_.ExecutablePath;commandLine=[string]$_.CommandLine}}catch{[pscustomobject]@{pid=[int]$_.ProcessId;parentPid=[int]$_.ParentProcessId;birth='';executable='';commandLine=''}} }); $l=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{address=[string]$_.LocalAddress;port=[int]$_.LocalPort;pid=[int]$_.OwningProcess} }); @{processes=$p;listeners=$l}|ConvertTo-Json -Depth 4 -Compress`);}
 async signal(identity:ProcessIdentity,force:boolean,group?:number):Promise<boolean>{return powershell(`
$ErrorActionPreference='Stop';$i=$env:ECHO_PROCESS_INPUT|ConvertFrom-Json
try {$p=[Diagnostics.Process]::GetProcessById([int]$i.identity.pid);$h=$p.Handle
if($p.StartTime.ToUniversalTime().Ticks.ToString() -ne $i.identity.birth -or $p.MainModule.FileName -ine $i.identity.executable){return 'false'}
if($i.force){$p.Kill();return 'true'}
if($p.CloseMainWindow()){return 'true'}
if($i.group -eq $i.identity.pid){
 Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class DirectorConsole { [DllImport("kernel32.dll")]public static extern bool AttachConsole(uint pid);[DllImport("kernel32.dll")]public static extern bool FreeConsole();[DllImport("kernel32.dll")]public static extern bool GenerateConsoleCtrlEvent(uint type,uint group); }'
 [DirectorConsole]::FreeConsole()|Out-Null
 if([DirectorConsole]::AttachConsole([uint32]$i.group)){try{return ([DirectorConsole]::GenerateConsoleCtrlEvent(1,[uint32]$i.group)|ConvertTo-Json)}finally{[DirectorConsole]::FreeConsole()|Out-Null}}
}
return 'false'
}catch [ArgumentException]{return 'false'}
`,{identity,force,group});}
}
export class ProcessSupervisor {
 private owned=new Map<number,OwnedProcess>();
 private roots=new Map<string,number>();
 private pending:Promise<ProcessInventory>|undefined;
 constructor(private adapter:ProcessAdapter=new WindowsProcessAdapter(),private approve:ForceApproval=async()=>false,private graceMs=3000){}
 get records(){return [...this.owned.values()].map(p=>({...p}));}
 async recover(records:OwnedProcess[]){
  const inventory=await this.inventory();
  for(const recorded of records){const current=inventory.processes.find(p=>sameProcess(recorded,p)&&p.commandLine===recorded.commandLine);if(current)this.owned.set(current.pid,{...recorded,...current});}
  // Recovered descendants stay individually owned; no new console group is assumed.
  this.observe(inventory);
 }
 private inventory(){if(!this.pending)this.pending=this.adapter.inventory().finally(()=>{this.pending=undefined;});return this.pending;}
 async register(pid:number,context:{session:string;service:string;cwd:string;taskId?:string},expected?:{executable:string;after:number;before:number;consoleGroup?:boolean;active:()=>boolean}) {
  const snapshot=await this.inventory(),identity=snapshot.processes.find(p=>p.pid===pid);
  if(!identity)throw Error('Süreç kimliği doğrulanamadı: '+pid);
  if(expected){
   const started=Number(BigInt(identity.birth)/10000n-62135596800000n);
   const executableMatches=path.isAbsolute(expected.executable)?path.resolve(identity.executable).toLowerCase()===path.resolve(expected.executable).toLowerCase():[expected.executable.toLowerCase(),expected.executable.toLowerCase()+'.exe'].includes(path.basename(identity.executable).toLowerCase());
   if(!expected.active()||!executableMatches||started<expected.after-10||started>expected.before+10)throw Error('Başlatılan sürecin kimliği değişti; PID sahiplenilmedi: '+pid);
  }
  this.owned.set(pid,{...identity,...context});if(expected?.consoleGroup!==false)this.roots.set(context.service,pid);else this.roots.delete(context.service);
  this.observe(snapshot);return this.owned.get(pid)!;
 }
 private observe(snapshot:ProcessInventory){
  for(const [pid,owned] of this.owned){const current=snapshot.processes.find(p=>p.pid===pid);if(current&&(!current.birth||!current.executable))throw Error('Canlı süreç kimliği okunamadı; kapanış doğrulanamadı: '+pid);if(!current||!sameProcess(owned,current))this.owned.delete(pid);}
  // Only descendants of an identity verified in this SAME observation can be adopted.
  let added=true;while(added){added=false;for(const child of snapshot.processes){if(this.owned.has(child.pid)||!child.birth||!child.executable)continue;const parent=this.owned.get(child.parentPid);if(parent&&BigInt(child.birth)>=BigInt(parent.birth)){this.owned.set(child.pid,{...parent,...child});added=true;}}}
 }
 async refresh(){const inventory=await this.inventory();this.observe(inventory);return inventory;}
 ownsPortIn(service:string,port:number,inventory:ProcessInventory,hostname='127.0.0.1'){return inventory.listeners.some(listener=>listener.port===port&&listenerMatches(listener.address,hostname)&&this.owned.get(listener.pid)?.service===service);}
 async ownsPort(service:string,port:number,hostname='127.0.0.1'){return this.ownsPortIn(service,port,await this.refresh(),hostname);}
 async stop(approve:ForceApproval=this.approve){
  await this.refresh();if(!this.owned.size)return;
  for(const owned of this.records){const root=this.roots.get(owned.service);await this.adapter.signal(owned,false,root===owned.pid?root:undefined);}
  const deadline=Date.now()+this.graceMs;
  do {await this.refresh();if(!this.owned.size)return;await new Promise(resolve=>setTimeout(resolve,150));}while(Date.now()<deadline);
  const targets=this.records;
  if(!await approve(targets))throw Error('Süreçler kapanmadı; zorla kapatma onaylanmadı. Derleme ve yeniden başlatma yapılmadı.');
  // Approval does not authorize a newly reused PID, nor descendants discovered after the prompt.
  await this.refresh();for(const target of targets){const current=this.owned.get(target.pid);if(current&&sameProcess(target,current))await this.adapter.signal(current,true);}
  await this.refresh();if(this.owned.size)throw Error('Süreç kapanışı doğrulanamadı. Kalan PID: '+this.records.map(p=>p.pid).join(', '));
 }
}
