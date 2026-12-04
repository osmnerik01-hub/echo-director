import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {OpenCodeInvalidOutputError,OpenCodeProviderUnavailableError,OpenCodeQuotaError,OpenCodeRetryLoopError,openCodeContract,openCodeInvocation,openCodeLimits,openCodePermission,openCodeResumePrompt,openCodeRetryLimit,openCodeTurnMs,parseOpenCodeObject,runOpenCode} from '../electron/opencode.js';
import {openDirectorTools} from '../electron/opencode-director-tools.js';

const originalLocalAppData=process.env.LOCALAPPDATA;
const originalPath=process.env.PATH;
const temporaryRoots:string[]=[];

function fakeCli(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'echo-opencode-cli-'));
 temporaryRoots.push(root);
 if(process.platform==='win32'){
  const directory=path.join(root,'Programs','ai.opencode.desktop','resources');
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'opencode-cli.exe'),'');
  process.env.LOCALAPPDATA=root;
 }else{
  const directory=path.join(root,'bin');
  fs.mkdirSync(directory,{recursive:true});
  fs.writeFileSync(path.join(directory,'opencode'),'');
  process.env.PATH=directory;
 }
 return root;
}

function project(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'echo-opencode-project-'));
 temporaryRoots.push(directory);
 return directory;
}

const emptyResult={exitCode:0,stdout:'',stderr:''};

afterEach(()=>{
 if(originalLocalAppData===undefined)delete process.env.LOCALAPPDATA;
 else process.env.LOCALAPPDATA=originalLocalAppData;
 if(originalPath===undefined)delete process.env.PATH;
 else process.env.PATH=originalPath;
 for(const root of temporaryRoots.splice(0))fs.rmSync(root,{recursive:true,force:true});
});

describe('OpenCode development permissions',()=>{
 it('gives the build agent Codex-style in-project read/write access',()=>{
  const permission=openCodePermission('build');
  expect(permission.edit).toBe('allow');
  expect(permission.bash).toBe('allow');
  expect(permission.webfetch).toBe('allow');
  expect(permission.websearch).toBe('allow');
  expect(permission.task).toBe('deny');
  expect(permission.external_directory).toBe('deny');
  expect(permission.read).toMatchObject({'*.env':'deny','*.env.*':'deny','*.env.example':'allow','**/auth.json':'deny'});
 });

 it('keeps the planning agent read-only and never auto-approves it',()=>{
  const permission=openCodePermission('plan');
  expect(permission.edit).toBe('deny');
  expect(permission.bash).toBe('deny');
  expect(permission.webfetch).toBe('deny');
  expect(permission.websearch).toBe('deny');
  expect(permission.task).toBe('deny');
  expect(permission.external_directory).toBe('deny');
  const invocation=openCodeInvocation('opencode/big-pickle','plan');
  expect(invocation.argv).not.toContain('--auto');
  expect(invocation.argv).toContain('--agent');
  expect(invocation.argv).toContain('plan');
 });

 it('passes the explicit build permissions and auto-approval to the OpenCode process',async()=>{
  fakeCli();
  const cwd=project();
  const calls:{argv:string[];cwd:string;timeout:number;environment:Record<string,string>}[]=[];
  const executor={
   stop:async()=>{},
   run:async(argv:string[],directory:string,timeout:number,output:(text:string)=>void,environment:Record<string,string>)=>{
    calls.push({argv,cwd:directory,timeout,environment});
    output(JSON.stringify({type:'text',part:{text:'ok'}})+'\n');
    output(JSON.stringify({type:'tool_use',part:{tool:'edit',state:{status:'completed',input:{path:path.join(directory,'source.txt')}}}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  const logs:string[]=[];
  const answer=await runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Görevi uygula.',Date.now()+60000,text=>logs.push(text),[]);
  expect(answer).toBe('ok');
  expect(calls).toHaveLength(1);
  expect(calls[0].argv).toContain('--auto');
  expect(calls[0].argv).toEqual(expect.arrayContaining(['--model','opencode/big-pickle','--agent','build']));
  const config=JSON.parse(calls[0].environment.OPENCODE_CONFIG_CONTENT);
  expect(config.permission).toMatchObject({edit:'allow',bash:'allow',task:'deny',external_directory:'deny'});
  expect(config.permission.read).toMatchObject({'*.env':'deny','**/auth.json':'deny'});
  expect(config.share).toBe('disabled');
  expect(logs.join('\n')).toContain('OpenCode · edit · source.txt');
 });
});

describe('OpenCode bounded turns',()=>{
 it('preserves a model review containing a literal newline inside a JSON string',()=>{
  expect(parseOpenCodeObject('{"summary":"Satır 1\nSatır 2","passed":true}')).toEqual({summary:'Satır 1\nSatır 2',passed:true});
  expect(()=>parseOpenCodeObject('{"summary":"incomplete')).toThrow(OpenCodeInvalidOutputError);
 });
 it('extracts the JSON object when the model prepends project prose',()=>{
  const output='TaskFlow projesi için öneri:\n{"summary":"Satır 1\\nSatır 2","passed":true}\nUmarım yardımcı olur.';
  expect(parseOpenCodeObject(output)).toEqual({summary:'Satır 1\nSatır 2',passed:true});
 });
 it('discards partial text from a retried step before parsing the next step',async()=>{
  fakeCli();
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'step_start',part:{sessionID:'ses_partial'}})+'\n');
    output(JSON.stringify({type:'text',part:{text:'{"summary":"yarım","stages":['}})+'\n');
    output(JSON.stringify({type:'retry',part:{attempt:2,nextRetryAt:Date.now()+1000}})+'\n');
    output(JSON.stringify({type:'step_start',part:{sessionID:'ses_partial'}})+'\n');
    output(JSON.stringify({type:'text',part:{text:'{"summary":"tamam","stages":[]}'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  const answer=await runOpenCode(executor as never,project(),'opencode/big-pickle','plan','Plan çıkar.',Date.now()+60000,()=>{});
  expect(parseOpenCodeObject(answer)).toEqual({summary:'tamam',stages:[]});
 });
 it('stops at the first provider failure so the gateway circuit stays closed',async()=>{
  fakeCli();
  let runs=0,stops=0;
  const providerError=JSON.stringify({type:'error',error:{type:'provider.internal',message:'PROVIDER_UNAVAILABLE',status:502,retryable:true}});
  const executor={
   stop:async()=>{stops++;},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    runs++;
    output(providerError+'\n');
    for(let attempt=2;attempt<=openCodeRetryLimit+1;attempt++)output(JSON.stringify({type:'retry',part:{attempt,nextRetryAt:Date.now()+5000}})+'\n');
    return {...emptyResult};
   }
  };
  const logs:string[]=[];
  const failure=await runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,text=>logs.push(text)).catch(error=>error);
  expect(failure).toBeInstanceOf(OpenCodeProviderUnavailableError);
  expect(failure.detail).toContain('PROVIDER_UNAVAILABLE');
  expect(runs).toBe(1);
  expect(stops).toBeGreaterThan(0);
  expect(logs.join('\n')).toContain('devresinin açılmaması için yeniden denemeden durduruluyor');
 });
 it('throws a typed provider error for a 502 without retry events',async()=>{
  fakeCli();
  const providerError=JSON.stringify({type:'error',error:{type:'provider.internal',message:'PROVIDER_UNAVAILABLE',status:502,retryable:true}});
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(providerError+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  const failure=await runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{}).catch(error=>error);
  expect(failure).toBeInstanceOf(OpenCodeProviderUnavailableError);
  expect(failure.detail).toContain('PROVIDER_UNAVAILABLE');
  expect(String(failure)).toContain('yeniden göndermeyecek');
 });
 it('treats an open gateway circuit as a terminal provider failure',async()=>{
  fakeCli();
  let stops=0;
  const executor={
   stop:async()=>{stops++;},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'error',error:{type:'gateway_error',code:'PROVIDER_CIRCUIT_OPEN',status:503}})+'\n');
    return {...emptyResult};
   }
  };
  const failure=await runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{}).catch(error=>error);
  expect(failure).toBeInstanceOf(OpenCodeProviderUnavailableError);
  expect(failure.detail).toContain('PROVIDER_CIRCUIT_OPEN');
  expect(stops).toBeGreaterThan(0);
 });
 it('preserves a completed minute-quota turn that reported retries',async()=>{
  fakeCli();
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'error',error:{code:429,status:'RESOURCE_EXHAUSTED',message:'Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.',details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure'},{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'2s'}]}})+'\n');
    for(let attempt=2;attempt<=openCodeRetryLimit+1;attempt++)output(JSON.stringify({type:'retry',part:{attempt,nextRetryAt:Date.now()+1000}})+'\n');
    output(JSON.stringify({type:'text',part:{text:'tamamlandı'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  const answer=await runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{});
  expect(answer).toBe('tamamlandı');
 });
 it('stops at the first provider failure even when progress events interleave',async()=>{
  fakeCli();
  let stops=0;
  const providerError=JSON.stringify({type:'error',error:{message:'PROVIDER_UNAVAILABLE',status:502}});
  const executor={
   stop:async()=>{stops++;},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(providerError+'\n');
    for(let attempt=2;attempt<=openCodeRetryLimit+1;attempt++){
     output(JSON.stringify({type:'retry',part:{attempt,nextRetryAt:Date.now()+1000}})+'\n');
     output(JSON.stringify({type:'text',part:{text:'parça '+attempt}})+'\n');
     output(JSON.stringify({type:'step_finish',part:{reason:'tool-calls'}})+'\n');
    }
    return {...emptyResult};
   }
  };
  const failure=await runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{}).catch(error=>error);
  expect(failure).toBeInstanceOf(OpenCodeProviderUnavailableError);
  expect(stops).toBeGreaterThan(0);
 });
 it('transports a project capture as an MCP image and a separate text summary',async()=>{
  const bridge=await openDirectorTools([{name:'project_capture',description:'Capture project',inputSchema:{type:'object'},invoke:async()=>({kind:'director-preview-image',data:'dGVzdA==',mimeType:'image/jpeg',summary:{status:'running'}})}]);
  try{
   const response=await fetch(bridge.config.url,{method:'POST',headers:{authorization:'Bearer '+bridge.environment.ECHO_DIRECTOR_TOOL_TOKEN},body:JSON.stringify({id:1,method:'tools/call',params:{name:'project_capture'}})});
   expect((await response.json()).result.content).toEqual([{type:'text',text:'{"status":"running"}'},{type:'image',data:'dGVzdA==',mimeType:'image/jpeg'}]);
  }finally{bridge.close();}
 });
 it('reports a provider quota even when it arrives after a long diagnostic',async()=>{
  fakeCli();
  const executor={
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'error',error:{message:'x'.repeat(2500),details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure'}]}})+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  await expect(runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{}))
   .rejects.toThrow('Geliştirme modelinin kullanım sınırına ulaşıldı.');
 });
 it('translates an OpenCode 402 balance error into a Turkish model-choice message',async()=>{
  fakeCli();
  const raw={type:'provider.quota',message:'Insufficient balance. Top up at https://opencode.ai/console/org_example/billing?credits=1.',status:402,response:{body:'{"error":{"code":402,"status":"UNKNOWN","message":"Insufficient balance."}}'}};
  const executor={
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'error',error:raw})+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  const failure=runOpenCode(executor as never,project(),'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{});
  await expect(failure).rejects.toThrow('OpenCode bakiyesi yetersiz.');
  await expect(failure).rejects.toThrow('farklı bir OpenCode modeli seçin');
  await expect(failure).rejects.not.toThrow('Insufficient balance');
 });
 it('does not inject provider credentials or provider overrides into the OpenCode process',async()=>{
  fakeCli();
  const cwd=project(),seen:Record<string,string>[]=[];
  const executor={
   run:async(_argv:string[],_directory:string,_timeout:number,output:(text:string)=>void,env:Record<string,string>)=>{
    seen.push(env);
    output('{"type":"text","part":{"text":"done"}}\n');
    return emptyResult;
   }
  };
  await runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Fixture task',Date.now()+60000,()=>{},[]);
  expect(seen).toHaveLength(1);
  expect(seen[0].GEMINI_API_KEY).toBeUndefined();
  const config=JSON.parse(seen[0].OPENCODE_CONFIG_CONTENT);
  expect(config.providers).toBeUndefined();
  expect(config.permission).toMatchObject({edit:'allow',bash:'allow'});
  expect(config.share).toBe('disabled');
 });
 it('tells Big Pickle it is inside Echo Director and when to stop',async()=>{
  fakeCli();
  const cwd=project();
  let taskFile='';
  const executor={
   stop:async()=>{},
   run:async(argv:string[],_directory:string,_timeout:number,output:(text:string)=>void)=>{
    taskFile=fs.readFileSync(argv[argv.indexOf('--file')+1],'utf8');
    output(JSON.stringify({type:'text',part:{text:'bitti'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  await runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Küçük bir düzeltme yap.',Date.now()+600000,()=>{},[]);
  expect(taskFile).toContain('ECHO DIRECTOR · BUILD AGENT');
  expect(taskFile).toContain('Workspace: '+cwd);
  expect(taskFile).toContain('stop immediately');
  expect(taskFile).toContain('Never start development servers');
  expect(openCodeContract('plan',cwd,60000)).toContain('ECHO DIRECTOR · PLANNING AGENT');
  expect(openCodeContract('plan',cwd,60000)).toContain('Do not edit files');
 });

 it('caps every turn independently of the overall task budget',()=>{
  const now=Date.now();
  expect(openCodeTurnMs('build',now+60*60*1000,now)).toBe(openCodeLimits.build);
  expect(openCodeTurnMs('plan',now+60*60*1000,now)).toBe(openCodeLimits.plan);
  expect(openCodeTurnMs('build',now+30000,now)).toBe(30000);
  expect(openCodeTurnMs('plan',now-1000,now)).toBe(1);
 });

 it('shows steps, shell commands and heartbeats in the Director log',async()=>{
  fakeCli();
  const cwd=project();
  const logs:string[]=[];
  const progress:{elapsedMs:number;activity:string}[]=[];
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_directory:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'step_start',part:{type:'step-start'}})+'\n');
    output(JSON.stringify({type:'tool_use',part:{tool:'bash',state:{status:'completed',input:{command:'npm test -- --run'}}}})+'\n');
    await new Promise(resolve=>setTimeout(resolve,70));
    output(JSON.stringify({type:'text',part:{text:'tamam'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  await runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Testleri çalıştır.',Date.now()+600000,text=>logs.push(text),[],{progressMs:20,onProgress:info=>progress.push(info)});
  const output=logs.join('\n');
  expect(output).toContain('OpenCode · yeni adım başladı');
  expect(output).toContain('OpenCode · bash · npm test -- --run');
  expect(output).toContain('OpenCode · adım tamamlandı · stop');
  expect(output).toContain('OpenCode çalışıyor');
  expect(progress.length).toBeGreaterThan(0);
 });

 it('stops a silent OpenCode process and reports a Turkish error',async()=>{
  fakeCli();
  const cwd=project();
  let finish:(result:{exitCode:number;stdout:string;stderr:string})=>void=()=>{};
  let stops=0;
  const executor={
   stop:async()=>{stops++;finish({exitCode:124,stdout:'',stderr:''});},
   run:async()=>await new Promise<{exitCode:number;stdout:string;stderr:string}>(resolve=>{finish=resolve;})
  };
  await expect(runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Sessiz kal.',Date.now()+600000,()=>{},[],{silenceMs:40,progressMs:100000})).rejects.toThrow(/çıktı vermedi/);
  expect(stops).toBeGreaterThan(0);
 });

 it('stops a turn that exceeds the per-turn limit',async()=>{
  fakeCli();
  const cwd=project();
  let finish:(result:{exitCode:number;stdout:string;stderr:string})=>void=()=>{};
  const executor={
   stop:async()=>finish({exitCode:124,stdout:'',stderr:''}),
   run:async()=>await new Promise<{exitCode:number;stdout:string;stderr:string}>(resolve=>{finish=resolve;})
  };
  await expect(runOpenCode(executor as never,cwd,'opencode/big-pickle','build','Uzun sür.',Date.now()+600000,()=>{},[],{turnMs:40,silenceMs:100000,progressMs:100000})).rejects.toThrow(/tur sınırını aştı/);
 });
});

describe('OpenCode free tier quota handling',()=>{
 function quotaDetail(message:string,retryDelay?:string){
  return JSON.stringify({type:'error',error:{code:429,status:'RESOURCE_EXHAUSTED',message,details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure'},...(retryDelay?[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay}]:[])]}});
 }

 it('reports real token usage from each finished step',async()=>{
  fakeCli();
  const usage:number[]=[];
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(JSON.stringify({type:'step_finish',part:{reason:'tool-calls',tokens:{input:100,output:20,reasoning:5,cache:{read:7,write:3}}}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    output(JSON.stringify({type:'text',part:{text:'bitti'}})+'\n');
    return {...emptyResult};
   }
  };
  const answer=await runOpenCode(executor as never,project(),'opencode/gemini-3.8-flash','build','Fixture task',Date.now()+60000,()=>{},[],{onUsage:tokens=>usage.push(tokens)});
  expect(answer).toBe('bitti');
  // Okuma önbelleği de sağlayıcı kotasından düşer; jetonu olmayan adım bildirilmez.
  expect(usage).toEqual([132]);
 });

 it('keeps a completed turn even when the provider also reported a minute quota',async()=>{
  fakeCli();
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(quotaDetail('Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.','12s')+'\n');
    output(JSON.stringify({type:'text',part:{text:'tamam'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  await expect(runOpenCode(executor as never,project(),'opencode/gemini-3.8-flash','build','Fixture task',Date.now()+60000,()=>{}))
   .resolves.toBe('tamam');
 });

 it('classifies a failed minute quota so the caller can wait and retry the same turn',async()=>{
  fakeCli();
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(quotaDetail('Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.','12s')+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  const failure=runOpenCode(executor as never,project(),'opencode/gemini-3.8-flash','build','Fixture task',Date.now()+60000,()=>{});
  await expect(failure).rejects.toMatchObject({kind:'minute',waitMs:13_000});
  await expect(failure).rejects.toThrow('Geliştirme modelinin kullanım sınırına ulaşıldı.');
 });

 it('treats a daily quota as a hard stop instead of a retry',async()=>{
  fakeCli();
  const executor={
   stop:async()=>{},
   run:async(_argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    output(quotaDetail('Quota exceeded for GenerateRequestsPerDayPerProjectPerModel-FreeTier.')+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  const failure=runOpenCode(executor as never,project(),'opencode/gemini-3.8-flash','build','Fixture task',Date.now()+60000,()=>{});
  await expect(failure).rejects.toMatchObject({kind:'day',waitMs:0});
 });
});

describe('OpenCode session continuation',()=>{
 function quotaDetail(message:string,retryDelay?:string){
  return JSON.stringify({type:'error',error:{code:429,status:'RESOURCE_EXHAUSTED',message,details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure'},...(retryDelay?[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay}]:[])]}});
 }

 it('only passes --session when a session is being continued',()=>{
  const fresh=openCodeInvocation('opencode/gemini-3.5-flash-lite','build');
  expect(fresh.argv).not.toContain('--session');
  const resumed=openCodeInvocation('opencode/gemini-3.5-flash-lite','build','ses_example123');
  expect(resumed.argv).toEqual(expect.arrayContaining(['--session','ses_example123']));
  expect(openCodeResumePrompt).toContain('kaldığın yerden sürdür');
  expect(openCodeResumePrompt).toContain('tekrar etme');
 });

 it('captures the session id from events so a failed turn can resume',async()=>{
  fakeCli();
  const sessions:string[]=[];
  let argvSeen:string[]=[];
  const executor={
   stop:async()=>{},
   run:async(argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    argvSeen=argv;
    output(JSON.stringify({type:'step_start',part:{type:'step-start',sessionID:'ses_capture1'}})+'\n');
    output(quotaDetail('Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.')+'\n');
    return {...emptyResult,exitCode:1};
   }
  };
  const failure=runOpenCode(executor as never,project(),'opencode/gemini-3.5-flash-lite','build','Fixture task',Date.now()+60000,()=>{},[],{onSession:id=>sessions.push(id)});
  await expect(failure).rejects.toMatchObject({kind:'minute'});
  expect(argvSeen).not.toContain('--session');
  expect(sessions).toEqual(['ses_capture1']);
 });

 it('resumes the same OpenCode session and reports provider retries in Turkish',async()=>{
  fakeCli();
  const sessions:string[]=[];
  const logs:string[]=[];
  let argvSeen:string[]=[];
  let taskFile='';
  const executor={
   stop:async()=>{},
   run:async(argv:string[],_cwd:string,_timeout:number,output:(text:string)=>void)=>{
    argvSeen=argv;
    taskFile=fs.readFileSync(argv[argv.indexOf('--file')+1],'utf8');
    output(JSON.stringify({type:'step_start',part:{sessionID:'ses_resume9'}})+'\n');
    output(JSON.stringify({type:'retry',part:{attempt:2,nextRetryAt:Date.now()+27000}})+'\n');
    output(JSON.stringify({type:'text',part:{text:'devam ettim'}})+'\n');
    output(JSON.stringify({type:'step_finish',part:{reason:'stop'}})+'\n');
    return {...emptyResult};
   }
  };
  const answer=await runOpenCode(executor as never,project(),'opencode/gemini-3.5-flash-lite','build',openCodeResumePrompt,Date.now()+60000,text=>logs.push(text),[],{session:'ses_resume9',onSession:id=>sessions.push(id)});
  expect(answer).toBe('devam ettim');
  expect(argvSeen).toEqual(expect.arrayContaining(['--session','ses_resume9']));
  expect(sessions).toEqual([]);
  expect(logs.join('\n')).toContain('sağlayıcı sınırı');
  expect(logs.join('\n')).toContain('deneme 2');
  expect(taskFile).toContain('resumed turn');
  expect(taskFile).toContain('kaldığın yerden sürdür');
 });

 it('keeps the raw provider detail on the quota error for diagnostics',()=>{
  const error=new OpenCodeQuotaError(quotaDetail('Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.','26.5s'));
  expect(error.detail).toContain('PerMinute');
  expect(error.detail.length).toBeLessThanOrEqual(4000);
  expect(error.waitMs).toBe(27_500);
 });
});
