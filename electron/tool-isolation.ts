import type { RpcClient } from './rpc.js';

// Overrides are scoped to the new thread; never alter the user's Codex config.
async function inventory(rpc:RpcClient,threadId?:string){
 const servers:any[]=[];const seen=new Set<string>();let cursor:string|undefined;
 do{
  const page=await rpc.request('mcpServerStatus/list',{limit:100,...(threadId?{threadId}:{}),...(cursor?{cursor}:{})});
  if(!Array.isArray(page.data)||page.data.some((s:any)=>!s||typeof s.name!=='string')||(page.nextCursor!=null&&typeof page.nextCursor!=='string'))throw Error('Harici araç envanteri doğrulanamadı.');
  servers.push(...page.data);cursor=page.nextCursor??undefined;
  if(cursor){if(seen.has(cursor)||seen.size>=100)throw Error('Harici araç envanteri sayfalama sınırı aşıldı.');seen.add(cursor);}
 }while(cursor);
 return servers;
}
export async function isolatedToolConfig(rpc:RpcClient){
 const config:Record<string,boolean>={};
 for(const server of await inventory(rpc)){
  // Plugin-provided servers have no standalone transport config. Disable their
  // parent plugin rather than creating an invalid mcp_servers entry.
  const plugin=server.pluginId;
  if(plugin!=null&&typeof plugin!=='string')throw Error('Harici araç eklentisi doğrulanamadı.');
  const id=plugin||server.name;
  if(!/^[A-Za-z0-9_@/-]+$/.test(id)||id.includes('/../'))throw Error('Harici araç kimliği güvenli biçimde ayrılamadı.');
  config[plugin?`plugins.${id}.enabled`:`mcp_servers.${id}.enabled`]=false;
 }
 return config;
}
export async function verifyToolIsolation(rpc:RpcClient,threadId:string){
 for(const server of await inventory(rpc,threadId)){
  // Disabled standalone servers remain visible in the status API.
  if(server.runtimeStatus!=='disabled'||Object.keys(server.tools??{}).length||(server.resources?.length??0)||(server.resourceTemplates?.length??0))throw Error('Görev oturumunda harici araçlar kapatılamadı. Model görevi gönderilmedi.');
 }
}
