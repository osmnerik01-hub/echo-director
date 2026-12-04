import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
const exec = promisify(execFile);
// Avoid ancestor realpath probes in the Windows sandbox; also inherited by Node test workers and Vite.
export const SANDBOX_NODE_OPTIONS='--preserve-symlinks --preserve-symlinks-main';
export const FULL_PROFILE=':danger-full-access';
export const READ_PROFILE='echo_director_v2_read';
export const WRITE_PROFILE='echo_director_v2_write';
export const TEST_PROFILE='echo_director_v2_test';
export async function nodeExecutable(){if(!process.versions.electron)return process.execPath;const result=await exec(process.platform==='win32'?'where.exe':'which',[process.platform==='win32'?'node.exe':'node'],{windowsHide:true,timeout:5000});const executable=result.stdout.trim().split(/\r?\n/)[0];if(!executable)throw Error('Node.js çalışma zamanı bulunamadı.');return fs.realpathSync(executable);}
const profile=(write:boolean,local=false)=>`{filesystem={":minimal"="read",":workspace_roots"={"."="${write?'write':'read'}",".git"="read","**/.env"="deny","**/auth.json"="deny"}},network={enabled=${local}${local?',domains={"127.0.0.1"="allow","localhost"="allow","::1"="allow"},mode="limited",allow_local_binding=true,allow_upstream_proxy=false':''}}}`;
export type RpcMessage = { id?: number | string; method?: string; params?: any; result?: any; error?: { code: number; message: string; data?: unknown } };
export interface RpcClient { request(method: string, params?: unknown): Promise<any>; reply(id: number | string, result: unknown): void; reject(id: number | string): void; on(event: string, listener: (...args: any[]) => void): this; off?(event:string,listener:(...args:any[])=>void):this; close(): void }
export function safeEnvironment() { const env = { ...process.env }; for(const key of Object.keys(env)) if((key.startsWith('CODEX_')&&key!=='CODEX_HOME')||key.startsWith('OPENAI_'))delete env[key]; delete env.ELECTRON_RUN_AS_NODE; return env; }
export async function findCli() {
 try { const result = await exec(process.platform === 'win32' ? 'where.exe' : 'which', [process.platform === 'win32' ? 'codex.exe' : 'codex'], { windowsHide: true, timeout: 5000 }); const executable = result.stdout.trim().split(/\r?\n/)[0]; if (executable) return executable; } catch { /* Explorer may not inherit the Codex desktop PATH. */ }
 if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
  const bin = path.join(process.env.LOCALAPPDATA,'OpenAI','Codex','bin');
  if (fs.existsSync(bin)) { const candidates = fs.readdirSync(bin,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>path.join(bin,d.name,'codex.exe')).filter(p=>fs.existsSync(p)).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs); if (candidates[0]) return candidates[0]; }
 }
 throw Error('Codex CLI bulunamadı. Resmî Codex CLI kurulumu gerekiyor.');
}
export interface CodexRpcOptions{
 /** Ek `-c`/CLI argümanları; varsayılan salt okunur profilden sonra eklenir. */
 extraArgs?:string[];
 env?:NodeJS.ProcessEnv;
 clientName?:string;
 clientTitle?:string;
 clientVersion?:string;
}
export class CodexRpc extends EventEmitter implements RpcClient {
 private child; private counter = 0; private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
 private closed = false; private options:CodexRpcOptions;
 constructor(executable: string, cwd: string, options:CodexRpcOptions = {}) {
  super();this.options=options;
  this.child = spawn(executable, ['app-server', '--listen', 'stdio://', '-c', 'approval_policy="on-request"', '-c', 'features.multi_agent=false', '-c', 'features.apps=false','-c','web_search="disabled"','-c','features.hooks=false','-c','features.goals=false','-c','features.remote_plugin=false','-c','features.network_proxy=true','-c',`default_permissions="${READ_PROFILE}"`,'-c',`permissions.${READ_PROFILE}=${profile(false)}`,'-c',`permissions.${WRITE_PROFILE}=${profile(true)}`,'-c',`permissions.${TEST_PROFILE}=${profile(true,true)}`, ...(process.platform==='win32'?['-c','windows.sandbox="mxc"']:[]), ...(options.extraArgs??[])], { cwd, stdio: ['pipe','pipe','pipe'], windowsHide: true, env: options.env??safeEnvironment() });
  createInterface({ input: this.child.stdout }).on('line', line => {
   try { const msg: RpcMessage = JSON.parse(line); if (msg.method) this.emit('message', msg); else if (typeof msg.id === 'number') { const pending = this.pending.get(msg.id); if (!pending) return; clearTimeout(pending.timer); this.pending.delete(msg.id); if (msg.error) pending.reject(Error(msg.error.message)); else pending.resolve(msg.result); } } catch { this.emit('protocolError', 'Codex geçersiz JSON gönderdi.'); }
  });
  // Do not persist raw stderr: inherited tools may include credentials in diagnostics.
  this.child.stderr.resume();
  this.child.on('error', error => this.finish(error.message));
  this.child.on('exit', code => this.finish(`Codex bağlantısı kapandı (${code ?? 'signal'}).`));
 }
 private finish(message: string) { if (this.closed) return; this.closed = true; for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(Error(message)); } this.pending.clear(); this.emit('disconnected', message); }
 request(method: string, params: unknown = {}) {
  if (this.closed) return Promise.reject(Error('Codex bağlantısı kapalı.'));
  const id = ++this.counter;
  const timeout = method==='command/exec' ? Math.min(305000,Number((params as any)?.timeoutMs??300000)+5000) : 25000;
  return new Promise<any>((resolve, reject) => { const timer = setTimeout(() => { this.pending.delete(id); reject(Error(`${method}: zaman aşımı.`)); }, timeout); this.pending.set(id, { resolve, reject, timer }); this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n', error => { if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); } }); });
 }
 notify(method: string) { this.child.stdin.write(JSON.stringify({ method, params: {} }) + '\n'); }
 reply(id: number | string, result: unknown) { if (!this.closed) this.child.stdin.write(JSON.stringify({ id, result }) + '\n'); }
 reject(id: number | string) { if (!this.closed) this.child.stdin.write(JSON.stringify({ id, error: { code: -32601, message: 'Bu istemci bu işlemi desteklemiyor; yetki verilmedi.' } }) + '\n'); }
 close() { this.finish('Codex bağlantısı kapatıldı.'); if(process.platform==='win32'&&this.child.pid) execFile('taskkill',['/PID',String(this.child.pid),'/T','/F'],{windowsHide:true},()=>{}); else this.child.kill(); this.child.stdin.end(); }
 async initialize() { await this.request('initialize', { clientInfo: { name: this.options.clientName??'echo_director', title: this.options.clientTitle??'ECHO DIRECTOR', version: this.options.clientVersion??'0.5.0' }, capabilities: { experimentalApi: true } }); this.notify('initialized'); }
}
