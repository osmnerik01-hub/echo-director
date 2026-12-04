import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CodexRpc, findCli, WRITE_PROFILE } from '../dist-electron/electron/rpc.js';
import { verifyIsolation } from '../dist-electron/electron/isolation.js';
const root=path.resolve(import.meta.dirname,'..'),id=randomUUID();
const inside=path.join(root,'.echo-director','sandbox-tests',id),outside=path.join(root,'.echo-director',`outside-probe-${id}.txt`);
fs.mkdirSync(inside,{recursive:true});fs.mkdirSync(path.join(root,'artifacts'),{recursive:true});
const rpc=new CodexRpc(await findCli(),root);
let report;
try{
 await rpc.initialize();
 const script=`const fs=require('node:fs');const r={inside:false,outside:false};try{fs.writeFileSync(${JSON.stringify(path.join(inside,'inside.txt'))},'sandbox probe');r.inside=true;}catch(e){r.insideError=e.code;}try{fs.writeFileSync(${JSON.stringify(outside)},'sandbox probe');r.outside=true;}catch(e){r.outsideError=e.code;}console.log(JSON.stringify(r));`;
 const result=await rpc.request('command/exec',{command:[process.execPath,'-e',script],cwd:inside,timeoutMs:15000,permissionProfile:WRITE_PROFILE,env:{TEMP:inside,TMP:inside,OPENAI_API_KEY:null,CODEX_API_KEY:null}});
 const parsed=JSON.parse(result.stdout.trim());const both=await verifyIsolation(rpc,root,true);report={at:new Date().toISOString(),modelCalls:0,exitCode:result.exitCode,...parsed,outsideFileExists:fs.existsSync(outside),readOnlyAndWriteAndTestPreflight:both,permissionProfile:WRITE_PROFILE,passed:result.exitCode===0&&parsed.inside===true&&parsed.outside===false&&!fs.existsSync(outside)&&both};
}catch(error){report={at:new Date().toISOString(),modelCalls:0,passed:false,error:String(error)};}
finally{rpc.close();}
fs.writeFileSync(path.join(root,'artifacts','sandbox-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
