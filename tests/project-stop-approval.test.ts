import {it,expect} from 'vitest';
import {approveManagedProcesses,directorForceApproval,turnProcessesApproval} from '../electron/project-stop-approval';
import type {OwnedProcess} from '../electron/process-supervisor';

const owned=(over:Partial<OwnedProcess>={}):OwnedProcess=>({
 pid:10,parentPid:0,birth:'10',executable:'C:/app/app.exe',commandLine:'app',
 session:'turn-session',service:'app',cwd:'D:/project',taskId:'task-1',...over
});

it('auto-approves only the verified processes of the active task and session',async()=>{
 const approve=turnProcessesApproval('turn-session','task-1');
 await expect(approve([owned(),owned({pid:11,parentPid:10})])).resolves.toBe(true);
 await expect(approve([owned({session:'other-session'})])).resolves.toBe(false);
 await expect(approve([owned({taskId:'task-2'})])).resolves.toBe(false);
 await expect(approve([owned({taskId:undefined})])).resolves.toBe(false);
 await expect(approve([owned(),owned({pid:11,session:'other-session'})])).resolves.toBe(false);
 await expect(approve([])).resolves.toBe(false);
});

it('does not auto-approve when the turn identity is missing',async()=>{
 await expect(turnProcessesApproval('','task-1')([owned({session:''})])).resolves.toBe(false);
 await expect(turnProcessesApproval('turn-session','')([owned({taskId:''})])).resolves.toBe(false);
});

it('approves managed project processes only when the supervisor reports verified targets',async()=>{
 await expect(approveManagedProcesses([])).resolves.toBe(false);
 await expect(approveManagedProcesses([owned({taskId:undefined,session:'any'})])).resolves.toBe(true);
});

it('closes verified build/test children without asking the user',async()=>{
 let prompts=0;
 const approve=directorForceApproval(()=>({}),async()=>{prompts++;return false;});
 const children=[owned({service:'validation',taskId:undefined,session:'a'}),owned({pid:11,parentPid:10,service:'validation',taskId:undefined,session:'b'})];
 await expect(approve(children)).resolves.toBe(true);
 expect(prompts).toBe(0);
 await expect(approve([owned({service:'validation',taskId:undefined}),owned({pid:11,service:'web'})])).resolves.toBe(false);
});

it('closes Director-managed processes without asking while automated development is active',async()=>{
 let prompts=0;
 const state={automatic:undefined as string|undefined,workflow:undefined as string|undefined};
 const approve=directorForceApproval(()=>state,async()=>{prompts++;return false;});
 for(const automatic of ['planning','running','awaiting','credits','completed','blocked']){state.automatic=automatic;state.workflow=undefined;await expect(approve([owned()])).resolves.toBe(true);}
 for(const workflow of ['Planning','Developing','Testing','Reviewing']){state.automatic=undefined;state.workflow=workflow;await expect(approve([owned()])).resolves.toBe(true);}
 expect(prompts).toBe(0);
 await expect(approve([])).resolves.toBe(false);
});

it('keeps the user confirmation when automated development is paused or idle',async()=>{
 const state={automatic:'paused' as string|undefined,workflow:'Paused' as string|undefined};
 const seen:number[][]=[];
 const approve=directorForceApproval(()=>state,async processes=>{seen.push(processes.map(p=>p.pid));return true;});
 await expect(approve([owned()])).resolves.toBe(true);
 expect(seen).toEqual([[10]]);
 state.automatic=undefined;state.workflow='Idle';
 await expect(approve([owned()])).resolves.toBe(true);
 expect(seen).toEqual([[10],[10]]);
 const declined=directorForceApproval(()=>state,async()=>false);
 await expect(declined([owned()])).resolves.toBe(false);
});
