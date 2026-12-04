import {expect,it,vi} from 'vitest';
import {openDirectorTools} from '../electron/opencode-director-tools';

it('dispatches only registered tools for the current authenticated connection',async()=>{
 const invoke=vi.fn(async()=>({status:'starting'}));
 const bridge=await openDirectorTools([{name:'project_run',description:'Run project',inputSchema:{type:'object'},invoke}]);
 try{
  const send=(name:string,token?:string)=>fetch(bridge.config.url,{
   method:'POST',headers:token?{Authorization:'Bearer '+token}:{},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{profileId:'fixture'}}})
  });
  expect((await send('project_run')).status).toBe(403);
  expect(invoke).not.toHaveBeenCalled();
  const token=bridge.environment.ECHO_DIRECTOR_TOOL_TOKEN;
  expect(await (await send('unknown',token)).json()).toMatchObject({error:{code:-32602}});
  expect(invoke).not.toHaveBeenCalled();
  expect(await (await send('project_run',token)).json()).toMatchObject({result:{content:[{type:'text',text:'{"status":"starting"}'}]}});
  expect(invoke).toHaveBeenCalledExactlyOnceWith({profileId:'fixture'});
 }finally{bridge.close();}
});
