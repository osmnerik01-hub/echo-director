import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const {browser}=vi.hoisted(()=>{
 const page:any={
  on:vi.fn(),
  goto:vi.fn(async()=>({ok:()=>true,status:()=>200})),
  locator:vi.fn(()=>({waitFor:vi.fn(async()=>{}),count:vi.fn(async()=>0),first:()=>({isVisible:vi.fn(async()=>false),scrollIntoViewIfNeeded:vi.fn(async()=>{})})})),
  waitForLoadState:vi.fn(async()=>{}),
  evaluate:vi.fn(async()=>({content:true,overflow:false})),
  screenshot:vi.fn(async()=>{}),
  close:vi.fn(async()=>{}),
  url:vi.fn(()=> 'http://127.0.0.1:4599/')
 };
 const browser:any={newPage:vi.fn(async()=>page),close:vi.fn(async()=>{})};
 return {page,browser};
});
vi.mock('playwright',()=>({chromium:{launch:vi.fn(async()=>browser)}}));

import {verifyWebDelivery} from '../electron/web-delivery';

const fixture=()=>{
 const dir=path.resolve('.echo-director','web-delivery-session-rebind',randomUUID());
 const runPath=path.join(dir,'run'),projectPath=path.join(dir,'project');
 fs.mkdirSync(runPath,{recursive:true});fs.mkdirSync(projectPath,{recursive:true});
 const task:any={id:'task',projectPath,runPath,status:'Running',deadline:Date.now()+60000,prompt:'Website',criteria:[]};
 const profile={id:'web',kind:'web' as const,source:'configured' as const,services:[{id:'web'}]};
 return {task,profile};
};

const runnerFor=(task:any,profile:any,replacement:{id:string;profileId:string})=>{
 const state:any={id:'session-a',projectPath:task.projectPath,profileId:'web',status:'starting',previewReady:false,logs:[],services:[]};
 let snapshots=0;
 return {
  state,
  runner:{
   hasActive:false,
   profiles:()=>[profile],
   start:vi.fn(async()=>{state.id='session-a';state.profileId='web';state.status='starting';state.previewReady=false;}),
   snapshot:vi.fn(()=>{
    snapshots++;
    if(snapshots===2){state.id=replacement.id;state.profileId=replacement.profileId;state.status='running';state.previewReady=true;}
    return {...state};
   }),
   requirePreview:vi.fn(async()=> 'http://127.0.0.1:4599/'),
   stop:vi.fn(async()=>{})
  } as any
 };
};

it('continues verification when Director restores the same web profile under a new session id',async()=>{
 const {task,profile}=fixture();
 const {runner}=runnerFor(task,profile,{id:'session-b',profileId:'web'});
 const messages:string[]=[];
 const result=await verifyWebDelivery(runner,task,text=>messages.push(text),{profileId:'web',keepRunning:()=>false,onRetained:()=>{}});
 expect(result.files).toHaveLength(2);
 expect(messages.join('\n')).toContain('session-b');
 expect(runner.start).toHaveBeenCalledExactlyOnceWith(task.projectPath,'web',false,'task');

 const {task:otherTask,profile:otherProfile}=fixture();
 const foreign=runnerFor(otherTask,otherProfile,{id:'session-c',profileId:'other'});
 await expect(verifyWebDelivery(foreign.runner,otherTask,()=>{})).rejects.toThrow('Tarayıcı doğrulama oturumu değişti.');
});
