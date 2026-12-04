import {CodexRpc,findCli,FULL_PROFILE} from '../dist-electron/electron/rpc.js';
import {isolatedToolConfig,verifyToolIsolation} from '../dist-electron/electron/tool-isolation.js';
import fs from 'node:fs';import path from 'node:path';
const cwd=path.resolve('.echo-director/direct-probe');fs.mkdirSync(cwd,{recursive:true});const rpc=new CodexRpc(await findCli(),process.cwd());
try{await rpc.initialize();const config=await isolatedToolConfig(rpc);const r=await rpc.request('thread/start',{cwd,config,permissions:FULL_PROFILE,runtimeWorkspaceRoots:[cwd],modelProvider:'openai',approvalPolicy:'never',approvalsReviewer:'user',ephemeral:true});await verifyToolIsolation(rpc,r.thread.id);const result=await rpc.request('command/exec',{command:[process.execPath,'-e',"console.log(require('fs').realpathSync('D:/'));console.log(require('fs').realpathSync(process.cwd()))"],cwd,permissionProfile:FULL_PROFILE,timeoutMs:15000});console.log(JSON.stringify({profile:r.activePermissionProfile,approvalPolicy:r.approvalPolicy,result}));if(r.activePermissionProfile?.id!==FULL_PROFILE||r.approvalPolicy!=='never'||result.exitCode!==0)process.exitCode=1;}finally{rpc.close();}

