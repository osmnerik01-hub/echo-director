import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const {browser}=vi.hoisted(()=>{
 const handlers:Record<string,((...args:any[])=>void)[]>= {};
 const page:any={
  on:(event:string,handler:(...args:any[])=>void)=>{(handlers[event]??=[]).push(handler);},
  goto:vi.fn(async()=>{
   for(const handler of handlers.console??[])handler({type:()=> 'error',text:()=> 'browser_error_sample',location:()=>({url:'http://127.0.0.1:4599/app.js',lineNumber:7})});
   return {ok:()=>true,status:()=>200};
  }),
  locator:vi.fn(()=>({waitFor:vi.fn(async()=>{}),count:vi.fn(async()=>0),first:()=>({isVisible:vi.fn(async()=>false),scrollIntoViewIfNeeded:vi.fn(async()=>{})})})),
  waitForLoadState:vi.fn(async()=>{}),
  evaluate:vi.fn(async()=>({content:true,overflow:false})),
  waitForFunction:vi.fn(async()=>{}),
  screenshot:vi.fn(async()=>{}),
  close:vi.fn(async()=>{}),
  url:vi.fn(()=> 'http://127.0.0.1:4599/')
 };
 const browser:any={newPage:vi.fn(async()=>page),close:vi.fn(async()=>{})};
 return {page,browser};
});
vi.mock('playwright',()=>({chromium:{launch:vi.fn(async()=>browser)}}));

import {verifyWebDelivery} from '../electron/web-delivery';
import {WebDeliveryFailure} from '../electron/web-delivery-failure';

it('fails real browser delivery on a plain console.error, not only hydration or uncaught text',async()=>{
 const dir=path.resolve('.echo-director','web-delivery-console',randomUUID());
 const runPath=path.join(dir,'run'),projectPath=path.join(dir,'project');
 fs.mkdirSync(runPath,{recursive:true});fs.mkdirSync(projectPath,{recursive:true});
 const task:any={id:'task',projectPath,runPath,status:'Running',deadline:Date.now()+60000,prompt:'Browser game',criteria:[]};
 const state:any={id:'session',status:'running',previewReady:true,logs:[],services:[]};
 const runner:any={hasActive:false,profiles:()=>[{id:'web',kind:'web',source:'configured',services:[{id:'web'}]}],start:vi.fn(async()=>{}),snapshot:()=>state,requirePreview:vi.fn(async()=> 'http://127.0.0.1:4599/'),stop:vi.fn(async()=>{})};
 let failure:unknown;
 try{await verifyWebDelivery(runner,task,()=>{});}catch(error){failure=error;}
 expect(failure).toBeInstanceOf(WebDeliveryFailure);
 expect(String(failure)).toContain('browser_error_sample');
 expect(String(failure)).toContain('app.js:8');
});
