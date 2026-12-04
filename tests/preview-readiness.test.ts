import {it,expect,afterEach,vi} from 'vitest';import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {ProjectRunner} from '../electron/project-runner';
const roots:string[]=[],servers:http.Server[]=[];afterEach(async()=>{vi.restoreAllMocks();for(const server of servers.splice(0))await new Promise<void>(resolve=>server.close(()=>resolve()));for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
async function fixture(code=200){const root=fs.mkdtempSync(path.join(os.tmpdir(),'ed-preview-'));roots.push(root);const server=http.createServer((_req,res)=>{res.statusCode=code;res.end('fixture');});servers.push(server);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+(server.address() as any).port+'/';const runner=new ProjectRunner(root,()=>{});const internal=runner as any;internal.state={id:'same-session',projectPath:root,status:'running',debug:false,previewReady:true,url,logs:[],services:[{id:'web',status:'running',url,ready:true,previewReady:true}]};return {runner,internal,url};}
it('does not confuse a transient health refresh with a changed preview session',async()=>{
 const {runner,internal,url}=await fixture();vi.spyOn(internal.supervisor,'ownsPort').mockImplementation(async()=>{internal.state.status='starting';return true;});await expect(runner.requirePreview()).resolves.toBe(url);
});
it('still refuses a session that stops while opening the preview',async()=>{
 const {runner,internal}=await fixture();vi.spyOn(internal.supervisor,'ownsPort').mockImplementation(async()=>{internal.state.status='stopping';return true;});await expect(runner.requirePreview()).rejects.toThrow('oturumu değişti');
});
it('does not bypass ownership or current HTTP checks using stale readiness',async()=>{
 const first=await fixture();vi.spyOn(first.internal.supervisor,'ownsPort').mockResolvedValue(false);await expect(first.runner.requirePreview()).rejects.toThrow('sahipliği');
 const second=await fixture(500);vi.spyOn(second.internal.supervisor,'ownsPort').mockResolvedValue(true);await expect(second.runner.requirePreview()).rejects.toThrow('yanıt vermiyor');
});
