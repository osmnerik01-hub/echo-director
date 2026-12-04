// Real protocol metadata check only: never send turn/start or a model prompt.
import assert from 'node:assert/strict';
import {CodexRpc,findCli,READ_PROFILE} from '../dist-electron/electron/rpc.js';
import {isolatedToolConfig,verifyToolIsolation} from '../dist-electron/electron/tool-isolation.js';
const rpc=new CodexRpc(await findCli(),process.cwd());
try {
 await rpc.initialize();
 const config=await isolatedToolConfig(rpc);
 const thread=await rpc.request('thread/start',{
  cwd:process.cwd(),permissions:READ_PROFILE,runtimeWorkspaceRoots:[process.cwd()],
  approvalPolicy:'on-request',approvalsReviewer:'user',ephemeral:true,config,
 });
 assert.equal(thread.activePermissionProfile?.id,READ_PROFILE);
 await verifyToolIsolation(rpc,thread.thread.id);
 console.log('PASS: Codex external tools disabled for this thread; no model call.');
} finally {rpc.close();}
