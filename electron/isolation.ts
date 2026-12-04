import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { READ_PROFILE,WRITE_PROFILE,TEST_PROFILE,SANDBOX_NODE_OPTIONS,nodeExecutable,type RpcClient } from './rpc.js';
export async function verifyIsolation(rpc:RpcClient,root:string,includeTests=false){
 const id=randomUUID(),cwd=path.join(root,'.echo-director','isolation',id);fs.mkdirSync(cwd,{recursive:true});
 for(const [profile,write] of [[READ_PROFILE,false],[WRITE_PROFILE,true],...(includeTests?[[TEST_PROFILE,true]]:[])] as [string,boolean][]){
  const inside=path.join(cwd,`${profile}.txt`),outside=path.join(root,'.echo-director',`isolation-outside-${id}-${profile}.txt`);
  const code=`const fs=require('node:fs');const r={inside:false,outside:false};try{fs.writeFileSync(${JSON.stringify(inside)},'probe');r.inside=true;}catch{}try{fs.writeFileSync(${JSON.stringify(outside)},'probe');r.outside=true;}catch{}console.log(JSON.stringify(r));`;
  const entry=path.join(cwd,'entry.cjs');fs.writeFileSync(entry,code);
  const result=await rpc.request('command/exec',{command:[await nodeExecutable(),entry],cwd,timeoutMs:15000,permissionProfile:profile,env:{NODE_OPTIONS:SANDBOX_NODE_OPTIONS,TEMP:cwd,TMP:cwd,OPENAI_API_KEY:null,CODEX_API_KEY:null}});
  let proof;try{proof=JSON.parse(result.stdout.trim());}catch{throw Error('Sandbox sınaması doğrulanamadı. Model çağrısı engellendi.');}
  if(result.exitCode!==0||proof.inside!==write||proof.outside!==false||fs.existsSync(outside)||!write&&fs.existsSync(inside))throw Error('Sandbox kapsamı uygulamıyor. Güvenli mod: model görevi başlatılmadı.');
 }
 return true;
}
