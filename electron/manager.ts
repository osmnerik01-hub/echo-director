import { isolatedToolConfig,verifyToolIsolation } from './tool-isolation.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GAME_PATH, type Approval, type Connection, type Snapshot, type Task, type Log, type Project,type ModelOption } from '../src/shared.js';
import { emptyGit } from './git.js';
import { Store, redact } from './store.js';
import { CodexRpc, findCli, safeEnvironment, READ_PROFILE, type RpcClient, type RpcMessage } from './rpc.js';
const exec = promisify(execFile);
export function isLimitError(value: unknown): boolean { return /usageLimitExceeded|rateLimitExceeded|sessionBudgetExceeded|usage.limit|rate.limit|insufficient.quota|credit.*exhaust|quota.*exceed|"httpStatusCode"\s*:\s*429/i.test(value instanceof Error ? value.message : typeof value === 'string' ? value : JSON.stringify(value)); }
export function parseLimits(result: any): Partial<Connection> {
 const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
 const blocked = result.ordinaryUsageAllowed === false || bucket?.spendControlReached === true || bucket?.rateLimitReachedType != null;
 // Permission to start must be explicitly reported by the backend, not inferred from a reset timestamp.
 const limit = blocked ? 'blocked' : result.ordinaryUsageAllowed === true ? 'available' : 'unknown';
 const window=(value:any)=>value&&typeof value.usedPercent==='number'&&Number.isFinite(value.usedPercent)?{usedPercent:Math.min(100,Math.max(0,value.usedPercent)),...(Number.isFinite(value.windowDurationMins)&&value.windowDurationMins>0?{windowMinutes:value.windowDurationMins}:{}),...(Number.isFinite(value.resetsAt)&&value.resetsAt>0?{resetsAt:value.resetsAt}:{})}:undefined;
 const primary=window(bucket?.primary),secondary=window(bucket?.secondary),credits=bucket?.credits;
 return {limit,primary:primary?.usedPercent,secondary:secondary?.usedPercent,resetsAt:primary?.resetsAt,usage:{primary,secondary,...(credits&&typeof credits.hasCredits==='boolean'&&typeof credits.unlimited==='boolean'?{credits:{hasCredits:credits.hasCredits,unlimited:credits.unlimited,...(typeof credits.balance==='string'&&/^\d+(?:\.\d+)?$/.test(credits.balance)?{balance:credits.balance}:{})}}:{}),...(typeof bucket?.planType==='string'?{plan:bucket.planType}:{}),checkedAt:new Date().toISOString()}};
}
export class Manager {
 private streams = new Map<string,{raw: string; entry: Log}>();
 models:ModelOption[]=[];modelsError='';
 async reloadModels(){if(!this.rpc)await this.refresh();if(!this.rpc)throw Error('Codex bağlantısı yok.');try{const options:ModelOption[]=[];let cursor:string|undefined,pages=0;do{pages++;const reply=await this.rpc.request('model/list',{limit:100,...(cursor?{cursor}:{})});for(const model of reply.data??[])if(!model.hidden&&typeof model.model==='string')options.push({id:model.model,name:model.displayName??model.model,description:model.description??'',efforts:(model.supportedReasoningEfforts??[]).map((e:any)=>e.reasoningEffort).filter((e:string)=>e!=='ultra'),defaultEffort:model.defaultReasoningEffort??'medium',isDefault:Boolean(model.isDefault)});cursor=reply.nextCursor??undefined;}while(cursor&&options.length<300&&pages<10);this.models=options;this.modelsError='';}catch(error){this.modelsError=redact(String(error));throw error;}finally{this.publish();}}
 setAI(modelId:string,reasoningEffort:string){if(this.activeId)throw Error('Aktif görev sırasında model değiştirilemez.');const model=modelId?this.models.find(m=>m.id===modelId):this.models.find(m=>m.isDefault);if(modelId&&!model)throw Error('Önce model listesini yenileyin ve kullanılabilir bir model seçin.');if(reasoningEffort&&(!model||!model.efforts.includes(reasoningEffort)))throw Error('Bu model seçilen düşünme düzeyini desteklemiyor.');this.store.state.settings.modelId=modelId;this.store.state.settings.reasoningEffort=reasoningEffort;this.store.save();this.publish();}
 rpc: RpcClient | null = null;
 connection: Connection = { connected: false, cliVersion: '—', auth: 'none', limit: 'unknown', message: 'Bağlantı kontrol ediliyor…' };
 approval: Approval | null = null; activeId: string | null = null; private starting = false; private refreshing: Promise<void> | null = null;
 project: Project = { path: GAME_PATH, exists: false, git: 'Kontrol edilmedi', gitInfo: emptyGit() };
 constructor(public store: Store, private changed: () => void, private workspace = process.cwd()) {}
 snapshot(): Snapshot { return { models:this.models,modelsError:this.modelsError,state: {...this.store.state,projectWork:undefined,memories:Object.fromEntries(Object.entries(this.store.state.memories??{}).map(([key,{analysisFiles,discussionBatches,discussionFiles,discussionAnalyses,discussionSummary,...memory}])=>[key,memory])),tasks:this.store.state.tasks.map(t=>{const current=t.id===this.activeId||t.id===this.store.state.workflow?.taskId||t.id===this.store.state.tasks[0]?.id;return {...t,prompt:current?t.prompt:t.prompt.slice(0,1500),logs:current?t.logs.slice(-20).map(l=>({...l,text:l.text.slice(-2000)})):[],changes:current?t.changes:t.changes?.map(c=>({...c,preview:''})),results:current?t.results:t.results?.map(r=>({...r,detail:r.detail.slice(-1000)}))};})}, connection: this.connection, approval: this.approval, activeTaskId: this.activeId, project: this.project }; }
 protected publish() { this.changed(); }
 protected stream(task: Task, item: string, kind: string, delta: string) {
  const key = `${task.id}:${kind}:${item}`;
  let stream = this.streams.get(key);
  if (!stream) { if(this.streams.size>=100)this.streams.delete(this.streams.keys().next().value!); this.store.log(task.id,kind,''); stream = {raw:'',entry:task.logs[task.logs.length-1]}; this.streams.set(key,stream); }
  // Merge deltas before redaction, so credentials split across deltas are not written as separate fragments.
  stream.raw += delta;
  if(stream.raw.length>128000)stream.raw=redact(stream.raw).slice(-64000);
  stream.entry.text = redact(stream.raw).slice(-64000);
  this.store.scheduleSave();
 }
 protected get usesExternalDevelopment(){return false;}
 attach(rpc: RpcClient) { this.rpc = rpc; rpc.on('message', (message: RpcMessage) => this.event(message)); rpc.on('disconnected', (message: string) => { this.rpc = null; this.connection.connected = false; this.connection.limit = 'unknown'; this.connection.message = redact(message); if(!this.usesExternalDevelopment){if (this.activeId) this.store.update(this.activeId, 'Paused', message); this.activeId = null; this.approval = null;} this.publish(); }); }
 async refresh() { if (this.refreshing) return this.refreshing; this.refreshing = this.refreshInternal().finally(() => { this.refreshing = null; }); return this.refreshing; }
 private async refreshInternal() {
  try {
   this.project.exists = fs.existsSync(this.project.path);
   if (this.project.exists) { try { const git = await exec('git', ['-C', this.project.path, 'status', '--short'], { timeout: 5000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }); this.project.git = git.stdout.trim() || 'Çalışma ağacı temiz'; } catch { this.project.git = 'Git bilgisi alınamadı'; } }
   if (!this.rpc) { const executable = await findCli(); const version = await exec(executable, ['--version'], { timeout: 5000, windowsHide: true, env: safeEnvironment() }); this.connection.cliVersion = version.stdout.trim(); const rpc = new CodexRpc(executable, this.workspace); this.attach(rpc); try { await rpc.initialize(); } catch (error) { rpc.close(); throw error; } }
   this.connection.connected = true;
   const account = await this.rpc!.request('account/read', { refreshToken: false });
   this.connection.auth = account.account?.type === 'chatgpt' ? 'chatgpt' : account.account ? 'unsupported' : 'none';
   this.connection.limit = 'unknown';
   if (this.connection.auth === 'chatgpt') {
    try { const limits = await this.rpc!.request('account/rateLimits/read'); this.applyLimits(limits); } catch { this.connection.message = 'ChatGPT bağlı; kullanım limiti doğrulanamadı. Başlatma kapalı.'; }
    const currentLimit: string = this.connection.limit;
    if (currentLimit === 'available') this.connection.message = 'ChatGPT oturumu bağlı. Görevler için kullanıcı onayı gerekir.';
    else if (currentLimit === 'blocked') this.connection.message = 'Kullanım limiti dolu. Yeni görevler durduruldu.';
    else this.connection.message = 'ChatGPT bağlı; sunucu kullanım iznini doğrulamadı. Başlatma kapalı.';
   } else this.connection.message = this.connection.auth === 'none' ? 'ChatGPT ile giriş yapın.' : 'Bu sürüm yalnızca ChatGPT oturumunu destekler.';
  } catch (error) { this.connection.message = redact(String(error)); this.connection.limit = 'unknown'; }
  this.publish();
 }
 private applyLimits(result: any) { Object.assign(this.connection, parseLimits(result)); if (this.connection.limit !== 'unknown') { this.store.state.creditBlocked = this.connection.limit === 'blocked'; this.store.save(); } }
 async refreshUsage(){if(!this.rpc||!this.connection.connected||this.connection.auth!=='chatgpt')throw Error('Kullanım bilgisini almak için önce Codex hesabını bağlayın.');try{this.applyLimits(await this.rpc.request('account/rateLimits/read'));}catch(error){this.connection.limit='unknown';throw error;}finally{this.publish();}}
 async login() { if (!this.rpc) await this.refresh(); if (!this.rpc) throw Error('Codex bağlantısı yok.'); const result = await this.rpc.request('account/login/start', { type: 'chatgpt' }); return result.authUrl as string; }
 async start(id: string, confirm: (task: Task) => Promise<boolean>) {
  if (this.starting || this.activeId) throw Error('Tek görev modu: başka bir görev veya onay işlemi devam ediyor.');
  this.starting = true;
  try {
   const task = this.store.get(id); if (['Running','Completed'].includes(task.status)) throw Error('Bu görev başlatılamaz.');
   await this.refresh();
   if (this.connection.auth !== 'chatgpt' || !this.connection.connected) throw Error('ChatGPT oturumu gerekli.');
   if (this.connection.limit === 'blocked' || this.store.state.creditBlocked) { this.store.update(id, 'Waiting for Credits'); this.publish(); throw Error('Kullanım limiti dolu. Yenileme sonrası tekrar deneyin.'); }
   if (this.connection.limit !== 'available') throw Error('Kullanım izni doğrulanamadı. Ayarlardan bağlantıyı yenileyin.');
   if (!this.project.exists) throw Error('ECHO DEPTHS dizini bulunamadı.');
   if(task.deadline&&Date.now()>=task.deadline)throw Error('Maksimum çalışma süresi doldu.');
   if (!await confirm(task)) { this.store.update(id, 'Waiting for Approval'); this.publish(); return; }
   this.activeId = id; this.store.update(id, 'Running'); task.attempts++; this.store.log(id, 'system', 'Kullanıcı görev başlangıcını onayladı. Salt okunur oturum hazırlanıyor.'); this.publish();
   const rpc = this.rpc!;
   const toolConfig=await isolatedToolConfig(rpc);
   const started = await rpc.request('thread/start', { cwd: this.project.path, runtimeWorkspaceRoots: [this.project.path], model:this.store.state.settings.modelId||undefined,modelProvider: 'openai', permissions: READ_PROFILE, approvalPolicy: 'on-request', approvalsReviewer: 'user', ephemeral: true, developerInstructions: 'ECHO DIRECTOR v0.2: Only inspect and report. Never write, delete, rename, install, commit, reset, checkout, or modify files. Do not use external/MCP tools, spawn other agents, request elevated permissions or access credentials. Preserve all existing Git changes. No retries. Provide analysis and suggested patches as text only.', config: { ...toolConfig, 'features.multi_agent': false, 'features.apps': false } });
   task.threadId = started.thread.id;
   if (started.modelProvider !== 'openai' || started.activePermissionProfile?.id !== READ_PROFILE || !Array.isArray(started.runtimeWorkspaceRoots) || started.runtimeWorkspaceRoots.length!==1 || path.resolve(started.runtimeWorkspaceRoots[0])!==path.resolve(this.project.path) || started.approvalPolicy !== 'on-request' || started.approvalsReviewer !== 'user') throw Error('Codex güvenli salt okunur onay politikasını doğrulamadı. Görev gönderilmedi.');
   if (path.resolve(String(started.cwd)).toLowerCase() !== path.resolve(this.project.path).toLowerCase()) throw Error('Codex beklenmeyen proje dizini döndürdü.');
   await verifyToolIsolation(rpc,task.threadId!);
   if (this.activeId !== id) return;
   if(task.deadline&&Date.now()>=task.deadline)throw Error('Maksimum çalışma süresi doldu.');
   const turn = await rpc.request('turn/start', { threadId: task.threadId,effort:this.store.state.settings.reasoningEffort||undefined, input: [{ type: 'text', text: task.prompt, text_elements: [] }], approvalPolicy: 'on-request', approvalsReviewer: 'user', permissions: READ_PROFILE, runtimeWorkspaceRoots: [this.project.path] });
   task.turnId = turn.turn.id; this.store.save(); this.publish();
  } catch (error) { if (this.activeId === id) { const limited = isLimitError(error); if (this.store.get(id).threadId) this.rpc?.close(); if (limited) this.blockCredits(); this.store.update(id, limited ? 'Waiting for Credits' : 'Failed', String(error)); this.store.log(id, 'error', String(error)); this.activeId = null; this.approval = null; this.publish(); } throw error; }
  finally { this.starting = false; }
 }
 protected blockCredits() { this.store.state.creditBlocked = true; this.connection.limit = 'blocked'; this.connection.message = 'Kullanım sınırına ulaşıldı. Yeni görevler engellendi.'; this.store.save(); }
 async stop(id: string) { if (this.activeId !== id) throw Error('Bu görev çalışmıyor.'); const task = this.store.get(id); if (this.approval) await this.rejectApproval(); if (task.threadId && task.turnId) { try { await this.rpc?.request('turn/interrupt', { threadId: task.threadId, turnId: task.turnId }); } catch { this.rpc?.close(); } } else { this.rpc?.close(); } this.store.update(id, 'Paused'); this.store.log(id, 'system', 'Kullanıcı görevi durdurdu.'); this.activeId = null; this.approval = null; this.publish(); }
 async rejectApproval() { if (!this.approval || !this.rpc) return; const { requestId, method, taskId } = this.approval; if (method === 'item/permissions/requestApproval') this.rpc.reply(requestId, { permissions: {}, scope: 'turn' }); else if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') this.rpc.reply(requestId, { decision: 'decline' }); else this.rpc.reject(requestId); this.approval = null; this.store.log(taskId, 'approval', 'Kullanıcı izin talebini reddetti.'); if (this.activeId === taskId) this.store.update(taskId, 'Running'); this.publish(); }
 event(message: RpcMessage) {
  const p = message.params ?? {};
  if (message.method === 'account/rateLimits/updated') {
   // Rolling notifications do not carry ordinaryUsageAllowed. A full read is necessary to unlock.
   const limits = parseLimits(p); if (limits.limit === 'blocked') this.blockCredits();
   if (limits.primary !== undefined) this.connection.primary = limits.primary;
   if (limits.secondary !== undefined) this.connection.secondary = limits.secondary;
   this.publish(); void this.refresh(); return;
  }
  if (message.method === 'account/login/completed' || message.method === 'account/updated') { void this.refresh(); return; }
  const task = this.activeId ? this.store.get(this.activeId) : null;
  if (message.id !== undefined) {
   if (!task || this.approval) { this.rpc?.reject(message.id); return; }
   this.approval = { taskId: task.id, requestId: message.id, method: message.method ?? 'unknown', description: redact(String(p.command ?? p.reason ?? 'Codex kullanıcı izni istiyor. İlk sürümde ek yetki verilemez.')) };
   this.store.update(task.id, 'Waiting for Approval'); this.store.log(task.id, 'approval', this.approval.description); this.publish(); return;
  }
  if (!task || (p.threadId && task.threadId && p.threadId !== task.threadId)) return;
  if (message.method === 'turn/started') { task.turnId = p.turn?.id; this.store.save(); }
  if (message.method === 'item/agentMessage/delta' || message.method === 'item/commandExecution/outputDelta') this.stream(task,String(p.itemId ?? message.method),message.method.includes('agentMessage') ? 'agent' : 'command',String(p.delta ?? ''));
  if (message.method === 'item/started' && p.item?.type === 'commandExecution') this.store.log(task.id, 'command', String(p.item.command));
  if (message.method === 'error' && !p.willRetry) { if (isLimitError(p.error)) { this.blockCredits(); this.store.update(task.id, 'Waiting for Credits', p.error?.message); } else this.store.update(task.id, 'Failed', p.error?.message ?? 'Codex hatası'); }
  if (message.method === 'turn/completed') {
   const limited = this.connection.limit === 'blocked' || isLimitError(p.turn?.error);
   if (limited) this.blockCredits();
   this.store.update(task.id, limited ? 'Waiting for Credits' : p.turn?.status === 'completed' ? 'Completed' : p.turn?.status === 'interrupted' ? 'Paused' : 'Failed', p.turn?.error?.message);
   this.store.log(task.id, 'system', `Görev sonlandı: ${task.status}`); this.activeId = null; this.approval = null; this.streams.clear();
  }
  if (message.method === 'serverRequest/resolved' && this.approval?.requestId === p.requestId) { this.approval = null; this.store.update(task.id, 'Running'); }
  this.publish();
 }
 async runChecks() {
  await this.refresh(); const now = new Date().toISOString();
  this.store.state.tests = [
   { name: 'Codex CLI / app-server', passed: this.connection.connected, detail: this.connection.cliVersion, at: now },
   { name: 'ChatGPT kimlik doğrulama', passed: this.connection.auth === 'chatgpt', detail: 'Resmî account/read; belirteç okunmadı.', at: now },
   { name: 'Proje dizini', passed: this.project.exists, detail: this.project.path, at: now },
   { name: 'Güvenlik politikası', passed: this.store.state.settings.singleTask && !this.store.state.settings.autonomousLoop && ['READ ONLY','WRITE WITH APPROVAL'].includes(this.store.state.settings.mode), detail: `${this.store.state.settings.mode} • tek görev • sınırsız döngü kapalı`, at: now },
   { name: 'Kullanım izni', passed: this.connection.limit === 'available', detail: this.connection.limit === 'available' ? 'Sunucu görev kullanımına izin veriyor.' : 'Limit dolu veya izin doğrulanamadı; başlatma kapalı.', at: now }
  ]; this.store.save(); this.publish();
 }
 close() {this.store.flush(); if (this.activeId) this.store.update(this.activeId, 'Paused'); this.activeId = null; this.streams.clear(); this.rpc?.close(); }
}
