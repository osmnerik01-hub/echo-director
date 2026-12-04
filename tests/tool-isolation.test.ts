import { describe,it,expect,vi } from 'vitest';
import { isolatedToolConfig,verifyToolIsolation } from '../electron/tool-isolation';
import type { RpcClient } from '../electron/rpc';
const client=(request:ReturnType<typeof vi.fn>)=>({request} as unknown as RpcClient);
describe('oturuma özel harici araç izolasyonu',()=>{
 it('masaüstü eklentilerini ve bağımsız MCP sunucularını ayrı kapatır',async()=>{
  const pluginId=['codex-app-tools','openai-bundled'].join('@');
  const request=vi.fn().mockResolvedValue({data:[{name:'codex_app',pluginId},{name:'node_repl',pluginId:null}],nextCursor:null});
  expect(await isolatedToolConfig(client(request))).toEqual({[`plugins.${pluginId}.enabled`]:false,'mcp_servers.node_repl.enabled':false});
  expect(request.mock.calls.every(c=>c[0]==='mcpServerStatus/list')).toBe(true);
 });
 it('envanterin sonraki sayfasındaki sunucuyu da kapatır',async()=>{
  const request=vi.fn().mockResolvedValueOnce({data:[],nextCursor:'second'}).mockResolvedValueOnce({data:[{name:'late'}],nextCursor:null});
  expect(await isolatedToolConfig(client(request))).toEqual({'mcp_servers.late.enabled':false});
  expect(request.mock.calls[1][1].cursor).toBe('second');
 });
 it('devre dışı kalan boş sunucu kaydı güvenlidir',async()=>{
  const request=vi.fn().mockResolvedValue({data:[{name:'node_repl',runtimeStatus:'disabled',tools:{},resources:[],resourceTemplates:[]}],nextCursor:null});
  await expect(verifyToolIsolation(client(request),'thread')).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledWith('mcpServerStatus/list',{limit:100,threadId:'thread'});
 });
 it.each([
  {runtimeStatus:'connected',tools:{}},
  {runtimeStatus:'disabled',tools:{execute:{}}},
  {runtimeStatus:'disabled',resources:[{}]},
  {runtimeStatus:'disabled',resourceTemplates:[{}]},
  {tools:{}},
 ])('etkin veya doğrulanamayan araçlar modelden önce reddedilir: %j',async fields=>{
  const request=vi.fn().mockResolvedValue({data:[{name:'external',...fields}],nextCursor:null});
  await expect(verifyToolIsolation(client(request),'thread')).rejects.toThrow();
 });
 it('bozuk envanter ve tekrar eden imleç reddedilir',async()=>{
  await expect(isolatedToolConfig(client(vi.fn().mockResolvedValue({data:null})))).rejects.toThrow();
  await expect(isolatedToolConfig(client(vi.fn().mockResolvedValue({data:[],nextCursor:'loop'})))).rejects.toThrow();
 });
 it('config anahtarı enjekte edilemez',async()=>{
  const request=vi.fn().mockResolvedValue({data:[{name:'outside.enabled.other'}],nextCursor:null});
  await expect(isolatedToolConfig(client(request))).rejects.toThrow();
 });
});
