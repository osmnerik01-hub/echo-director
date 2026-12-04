import {it,expect} from 'vitest';
import {ProcessSupervisor,type ProcessAdapter,type ProcessIdentity,type ProcessInventory} from '../electron/process-supervisor';
import {RuntimeIncidents} from '../electron/runtime-incidents';
const identity=(pid:number,parentPid=0,birth=String(pid)):ProcessIdentity=>({pid,parentPid,birth,executable:'C:/fixture/app.exe',commandLine:'fixture'});
class FixtureAdapter implements ProcessAdapter {
 processes=[identity(10),identity(11,10),identity(90)];listeners=[{port:5000,pid:11,address:'127.0.0.1'},{port:5001,pid:90,address:'::1'}];signals:{pid:number;force:boolean}[]=[];cooperative=false;
 async inventory():Promise<ProcessInventory>{return {processes:this.processes.map(p=>({...p})),listeners:this.listeners};}
 async signal(p:ProcessIdentity,force:boolean){this.signals.push({pid:p.pid,force});if(force||this.cooperative)this.processes=this.processes.filter(current=>current.pid!==p.pid);return true;}
}
const context={session:'session',service:'gateway',cwd:'D:/fixture',taskId:'task'};
it('tracks descendants and refuses a foreign port without terminating its owner',async()=>{
 const adapter=new FixtureAdapter(),supervisor=new ProcessSupervisor(adapter,async()=>true,0);
 await supervisor.register(10,context);expect(supervisor.records.map(p=>p.pid)).toEqual([10,11]);
 expect(await supervisor.ownsPort('gateway',5000)).toBe(true);expect(await supervisor.ownsPort('gateway',5001)).toBe(false);
 await supervisor.stop();expect(adapter.signals.map(p=>p.pid)).not.toContain(90);expect(adapter.processes.map(p=>p.pid)).toEqual([90]);
});
it('does not kill a reused PID even when it changes while approval is displayed',async()=>{
 const adapter=new FixtureAdapter(),supervisor=new ProcessSupervisor(adapter,async()=>{adapter.processes=[identity(10,0,'999'),identity(90)];return true;},0);
 await supervisor.register(10,context);await supervisor.stop();expect(adapter.signals.filter(p=>p.force)).toEqual([]);expect(adapter.processes.map(p=>p.pid)).toEqual([10,90]);
});
it('keeps a surviving child tracked when its parent exits, and requires force approval',async()=>{
 const adapter=new FixtureAdapter(),supervisor=new ProcessSupervisor(adapter,async()=>false,0);
 await supervisor.register(10,context);adapter.processes=adapter.processes.filter(p=>p.pid!==10);
 await expect(supervisor.stop()).rejects.toThrow('onaylanmadı');expect(supervisor.records.map(p=>p.pid)).toEqual([11]);expect(adapter.signals.some(p=>p.force)).toBe(false);
});
it('verifies graceful shutdown without asking for force approval',async()=>{
 const adapter=new FixtureAdapter();adapter.cooperative=true;let asks=0;
 const supervisor=new ProcessSupervisor(adapter,async()=>{asks++;return true;},0);await supervisor.register(10,context);await supervisor.stop();expect(asks).toBe(0);expect(supervisor.records).toEqual([]);
});
it('uses a per-call approval instead of the configured force prompt',async()=>{
 const adapter=new FixtureAdapter();let prompts=0,seen:number[]=[];
 const supervisor=new ProcessSupervisor(adapter,async()=>{prompts++;return false;},0);
 await supervisor.register(10,context);
 await supervisor.stop(async processes=>{seen=processes.map(p=>p.pid);return true;});
 expect(prompts).toBe(0);expect(seen).toEqual([10,11]);expect(adapter.processes.map(p=>p.pid)).toEqual([90]);
});
it('refuses to report stopped when approved termination did not work',async()=>{
 const adapter=new FixtureAdapter();adapter.signal=async()=>false;
 const supervisor=new ProcessSupervisor(adapter,async()=>true,0);await supervisor.register(10,context);await expect(supervisor.stop()).rejects.toThrow('doğrulanamadı');
});
it('merges recurring evidence and keeps a new post-repair error unresolved',()=>{
 const incidents=new RuntimeIncidents();incidents.report({kind:'http',service:'gateway',code:503,detail:'unavailable'});incidents.report({kind:'http',service:'gateway',code:503,detail:'still unavailable'});
 expect(incidents.snapshot()).toHaveLength(1);expect(incidents.snapshot()[0].count).toBe(2);
 incidents.resolve('http','gateway');incidents.report({kind:'exit',service:'gateway',code:1,detail:'new failure'});
 expect(incidents.snapshot().map(p=>p.status)).toEqual(['verified','unresolved']);
});

it('recovers only exact recorded identities and rejects a reused PID after a crash',async()=>{
 const adapter=new FixtureAdapter(),original=new ProcessSupervisor(adapter,async()=>true,0);await original.register(10,context);const records=original.records;
 adapter.processes=adapter.processes.map(p=>p.pid===10?{...p,birth:'999'}:p);
 const recovered=new ProcessSupervisor(adapter,async()=>true,0);await recovered.recover(records);expect(recovered.records.map(p=>p.pid)).toEqual([11]);await recovered.stop();expect(adapter.processes.map(p=>p.pid)).toEqual([10,90]);
});
it('does not confuse an IPv6 listener with the IPv4 endpoint',async()=>{
 const adapter=new FixtureAdapter();adapter.listeners=[{port:5000,pid:11,address:'::1'},{port:5000,pid:90,address:'127.0.0.1'}];
 const supervisor=new ProcessSupervisor(adapter);await supervisor.register(10,context);expect(await supervisor.ownsPort('gateway',5000)).toBe(false);expect(await supervisor.ownsPort('gateway',5000,'[::1]')).toBe(true);
});

it('validates Windows DateTime ticks against the actual launch window',async()=>{
 const now=Date.now(),adapter=new FixtureAdapter();adapter.processes=[{...identity(10),birth:String((BigInt(now)+62135596800000n)*10000n)}];
 const supervisor=new ProcessSupervisor(adapter);await expect(supervisor.register(10,context,{executable:'C:/fixture/app.exe',after:now-10,before:now+10,active:()=>true})).resolves.toMatchObject({pid:10});
 const other=new ProcessSupervisor(adapter);await expect(other.register(10,context,{executable:'C:/fixture/app.exe',after:now-1000,before:now-500,active:()=>true})).rejects.toThrow('sahiplenilmedi');
});
it('does not mistake unreadable identity for a confirmed shutdown',async()=>{
 const adapter=new FixtureAdapter(),supervisor=new ProcessSupervisor(adapter);await supervisor.register(10,context);adapter.processes=adapter.processes.map(p=>p.pid===10?{...p,birth:'',executable:''}:p);await expect(supervisor.stop()).rejects.toThrow('doğrulanamadı');expect(adapter.signals).toEqual([]);
});
