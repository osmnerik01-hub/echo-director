import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import {classifyChangeRequest} from '../electron/change-request';
import {resolveTargets} from '../electron/target-resolver';
import {prepareDirectAutomatic,buildDirectInstruction} from '../electron/automatic-pipeline';
import {EchoBatchClient,batchResultText,type EchoBatchGateway,type EchoBatchSubmission} from '../electron/echo-batch';
import {analyzeTargetsWithBatch} from '../electron/batch-targets';
import {GatewayManager} from '../electron/gateway-manager';
import type {AutomaticRun} from '../src/shared';

const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});

function project(files:Record<string,string>){
  const root=path.resolve('.echo-director','direct-edit-tests',randomUUID()),dir=path.join(root,'project');
  for(const [file,content] of Object.entries(files)){const target=path.join(dir,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,content);}
  return {root,dir};
}

describe('instruction-first automatic classification',()=>{
  it('keeps a concrete edit as a direct request and preserves the user sentence',()=>{
    const goal='src/header.tsx dosyasındaki "Eski Başlık" metnini "Yeni Başlık" olarak değiştir';
    const request=classifyChangeRequest(goal);
    expect(request.intent).toBe('direct-edit');
    expect(request.operation).toBe('replace');
    expect(request.text).toBe(goal);
    expect(request.explicitFiles).toContain('src/header.tsx');
    expect(request.hints.some(hint=>hint.kind==='quoted'&&hint.value==='Eski Başlık')).toBe(true);
  });
  it('turns a deictic Turkish edit request into a direct request',()=>{
    const request=classifyChangeRequest('Şu butonu düzelt');
    expect(request.intent).toBe('direct-edit');
    expect(request.hasDeicticTarget).toBe(true);
  });
  it('keeps genuinely multi-deliverable goals on the roadmap path',()=>{
    expect(classifyChangeRequest('Complete two distinct project features').intent).toBe('multi-stage');
    expect(classifyChangeRequest('Altyapı kur. Karakter sistemi. Düşman yapay zekâsı. Bütün testleri yaz.').intent).toBe('multi-stage');
    expect(classifyChangeRequest('Projeyi gerçek kaynaklarından analiz et').intent).toBe('multi-stage');
  });
  it('respects an explicit roadmap strategy for a bounded request',()=>{
    expect(classifyChangeRequest('Projeden Docker ayarlarını kaldır','roadmap').intent).toBe('multi-stage');
    expect(classifyChangeRequest('Projeden Docker ayarlarını kaldır','focused').intent).toBe('direct-edit');
  });
});

describe('deterministic target resolution',()=>{
  const files={
    'src/settings.ts':'export const SHOW_BALANCE = true;\nexport const title = "Ayarlar";',
    'src/other.ts':'export const other = 1;',
    'README.md':'# Proje\nKaydet metni burada.',
    'node_modules/pkg/index.js':'SHOW_BALANCE',
    '.env':'SHOW_BALANCE=1'
  };
  const read=(file:string)=>files[file as keyof typeof files];
  it('finds the file that contains the requested symbol',()=>{
    const goal='SHOW_BALANCE ayarını kaldır';
    const result=resolveTargets({request:classifyChangeRequest(goal),files:Object.keys(files),read});
    expect(result.resolved).toBe(true);
    expect(result.files[0]).toBe('src/settings.ts');
    expect(result.hits[0]!.snippet).toContain('SHOW_BALANCE');
  });
  it('finds a quoted UI string in the real source',()=>{
    const goal='"Kaydet" metnini "Kaydet ve kapat" yap';
    const result=resolveTargets({request:classifyChangeRequest(goal),files:Object.keys(files),read});
    expect(result.files).toContain('README.md');
  });
  it('never targets generated or sensitive paths',()=>{
    const goal='SHOW_BALANCE ayarını kaldır';
    const result=resolveTargets({request:classifyChangeRequest(goal),files:Object.keys(files),read});
    expect(result.files).not.toContain('node_modules/pkg/index.js');
    expect(result.files).not.toContain('.env');
  });
  it('reports an unresolved target instead of inventing one',()=>{
    const goal='"Bulunmayan metin" ifadesini kaldır';
    const result=resolveTargets({request:classifyChangeRequest(goal),files:Object.keys(files),read});
    expect(result.resolved).toBe(false);
    expect(result.files).toEqual([]);
  });
});

describe('direct automatic preparation',()=>{
  it('creates exactly one stage with the exact user goal',()=>{
    const files={'src/header.tsx':'export const title = "Eski Başlık";'};
    const goal='src/header.tsx dosyasındaki "Eski Başlık" metnini "Yeni Başlık" olarak değiştir';
    const prepared=prepareDirectAutomatic({goal,files,read:file=>files[file as keyof typeof files]});
    expect(prepared).toBeDefined();
    expect(prepared!.stage.goal).toBe(goal);
    expect(prepared!.resolution.files).toEqual(['src/header.tsx']);
    expect(prepared!.stage.criteria.length).toBeGreaterThanOrEqual(2);
  });
  it('returns no direct plan for multi-stage goals',()=>{
    expect(prepareDirectAutomatic({goal:'Complete two distinct project features',files:{},read:()=>undefined})).toBeUndefined();
  });
  it('builds an instruction from evidence without rewriting the request',()=>{
    const goal='src/header.tsx dosyasındaki "Eski Başlık" metnini "Yeni Başlık" olarak değiştir';
    const instruction=buildDirectInstruction({goal,directive:{operation:'replace',targets:[{path:'src/header.tsx',line:1,snippet:'export const title = "Eski Başlık";',reason:'alıntı bulundu'}],files:['src/header.tsx'],resolved:true,ambiguous:false,notes:[]}});
    expect(instruction).toContain(goal);
    expect(instruction).toContain('src/header.tsx:1');
    expect(instruction).toContain('Eski Başlık');
    expect(instruction).not.toContain('Onaylanan hedef');
  });
});

describe('ProjectOne direct edit',()=>{
  function setup(goal:string){
    const f=project({'src/header.tsx':'export const title = "Eski Başlık";\nexport function Header(){return title;}','src/other.ts':'export const other = 1;'});
    const store=new Store(path.join(f.root,'state'));
    store.state.settings.projectPath=f.dir;
    store.state.settings.developmentMode='guided';
    store.state.settings.maxAutoFixes=1;
    const manager=new ProjectOne(store,()=>{},f.root);
    manager.project.exists=true;
    manager.connection.limit='available';
    vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);
    vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
    const analyze=vi.spyOn(manager as any,'analyzeAutomatic').mockResolvedValue({goal,summary:'unexpected',stages:[]});
    cleanups.push(()=>manager.close());
    return {f,store,manager,analyze};
  }
  it('prepares a direct edit locally without a planning model call',async()=>{
    const goal='src/header.tsx dosyasındaki "Eski Başlık" metnini "Yeni Başlık" olarak değiştir';
    const f=setup(goal);
    await f.manager.prepareAutomatic(goal);
    const run=f.store.state.automatic!;
    expect(f.analyze).not.toHaveBeenCalled();
    expect(run.execution).toBe('focused');
    expect(run.stages).toHaveLength(1);
    expect(run.stages[0]!.goal).toBe(goal);
    expect(run.directive?.resolved).toBe(true);
    expect(run.directive?.files).toContain('src/header.tsx');
  });
  it('installs the coding task with the original sentence and target evidence',async()=>{
    const goal='src/header.tsx dosyasındaki "Eski Başlık" metnini "Yeni Başlık" olarak değiştir';
    const f=setup(goal);
    await f.manager.prepareAutomatic(goal);
    const run=f.store.state.automatic!;
    (f.manager as any).installAutomaticStage(run.stages[0]);
    const task=f.store.get(f.store.state.workflow!.taskId!);
    expect(task.prompt).toContain(goal);
    expect(task.prompt).toContain('src/header.tsx:1');
    expect(task.prompt).not.toContain('Onaylanan hedef');
    expect(task.focused).toBe(true);
    expect(task.maxMinutes).toBeLessThanOrEqual(10);
    expect(task.scope).toContain('src/header.tsx');
  });
  it('uses Echo batch to narrow an unresolved direct target',async()=>{
    const goal='"Kayıp metin" ifadesini düzelt';
    const f=project({'src/target.ts':'export const value = "Kayıp metin";'});
    const store=new Store(path.join(f.root,'state'));
    store.state.settings.projectPath=f.dir;
    store.state.settings.developmentMode='guided';
    const analyze=vi.fn(async()=>({batchId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',reused:false,state:'completed',cancelled:false,results:[{customId:'f0',state:'completed',text:'{"match":true,"reason":"dosyada"}'}]}));
    const manager=new ProjectOne(store,()=>{},f.root,undefined,async()=>[{id:'model-1',inferenceApproved:true,capabilities:{batch:true}}] as any,undefined,undefined,undefined,{analyze} as any);
    manager.project.exists=true;
    cleanups.push(()=>manager.close());
    const run={id:randomUUID(),projectPath:f.dir,goal,summary:'test',phase:'awaiting',current:0,signatures:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),directive:{intent:'direct-edit',text:goal,operation:'fix',targets:[],files:[],resolved:false,ambiguous:false,notes:[],analyzedBy:'local'},stages:[{id:randomUUID(),title:goal,goal,scope:['.'],criteria:['x'],status:'pending'}]} as AutomaticRun;
    await (manager as any).refineDirectTargets(run);
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(run.directive?.resolved).toBe(true);
    expect(run.directive?.files).toContain('src/target.ts');
    expect(run.directive?.analyzedBy).toBe('batch');
    expect(run.batch?.state).toBe('completed');
  });
});

describe('Echo Manipulator batch client',()=>{
  const batchId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  function gateway(overrides:Partial<EchoBatchGateway>={}):EchoBatchGateway{
    return {
      submitBatch:async(body)=>({data:{batch:{id:batchId,state:'queued',total:body.items.length},reused:false},reused:false}),
      batch:async()=>({id:batchId,state:'completed'}),
      batchResults:async()=>({batchId,results:[{customId:'f0',state:'completed',result:{choices:[{message:{content:'{"ok":true}'}}]}}]}),
      cancelBatch:async()=>({batch:{id:batchId,state:'cancelled'}}),
      ...overrides
    };
  }
  it('submits independent items and returns ordered results',async()=>{
    const submitted:EchoBatchSubmission[]=[];
    const client=new EchoBatchClient(gateway({submitBatch:async body=>{submitted.push(body);return {data:{batch:{id:batchId,state:'queued'},reused:false},reused:false};}}),{pollMs:1,sleep:async()=>{}});
    const outcome=await client.analyze({model:'model-1',idempotencyKey:'dir.test.1',items:[{customId:'f0',prompt:'bir'},{customId:'f1',prompt:'iki'}]});
    expect(outcome.batchId).toBe(batchId);
    expect(outcome.results.map(item=>item.customId)).toEqual(['f0']);
    expect(outcome.results[0]!.text).toContain('"ok":true');
    expect(submitted[0]!.independent).toBe(true);
    expect(submitted[0]!.mode).toBe('managed');
    expect(submitted[0]!.items).toHaveLength(2);
  });
  it('rejects duplicate custom ids and oversized item counts',async()=>{
    const client=new EchoBatchClient(gateway(),{pollMs:1,sleep:async()=>{}});
    await expect(client.analyze({model:'m',idempotencyKey:'k',items:[{customId:'x',prompt:'a'},{customId:'x',prompt:'b'}]})).rejects.toThrow('benzersiz');
    const tooMany=Array.from({length:501},(_,index)=>({customId:'f'+index,prompt:'p'}));
    await expect(client.analyze({model:'m',idempotencyKey:'k',items:tooMany})).rejects.toThrow('500');
  });
  it('cancels the active batch when the user pauses',async()=>{
    let client:EchoBatchClient;
    let cancels=0;
    const fake=gateway({
      batch:async()=>{await client.cancel();return {id:batchId,state:'running'};},
      cancelBatch:async()=>{cancels++;return {};}
    });
    client=new EchoBatchClient(fake,{pollMs:1,sleep:async()=>{}});
    const outcome=await client.analyze({model:'m',idempotencyKey:'k',items:[{customId:'f0',prompt:'p'}]});
    expect(outcome.cancelled).toBe(true);
    expect(cancels).toBeGreaterThanOrEqual(1);
  });
  it('extracts text from common provider result shapes',()=>{
    expect(batchResultText({choices:[{message:{content:'metin'}}]})).toBe('metin');
    expect(batchResultText({output_text:'ikinci'})).toBe('ikinci');
    expect(batchResultText({output:[{content:[{text:'üçüncü'}]}]})).toBe('üçüncü');
  });
  it('maps batch matches back to real candidate files',async()=>{
    const files:Record<string,string>={'src/a.ts':'bir','src/b.ts':'iki'};
    const client={analyze:vi.fn(async()=>({batchId,reused:false,state:'completed',cancelled:false,results:[{customId:'f1',state:'completed',text:'{"match":true}'}]}))} as unknown as EchoBatchClient;
    const result=await analyzeTargetsWithBatch({client,model:'m',goal:'iki değerini düzelt',candidates:Object.keys(files),read:file=>files[file],idempotencyKey:'k'});
    expect(result.files).toEqual(['src/b.ts']);
    expect(result.resolved).toBe(true);
  });
});

describe('Gateway batch endpoints',()=>{
  it('uses the documented /v1/batches routes',async()=>{
    const batchId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const calls:string[]=[];
    const transport=async(url:string,init:RequestInit)=>{
      calls.push(url);
      const body={headers:{'content-type':'application/json'},status:200} as ResponseInit;
      if(url.endsWith('/v1/client'))return new Response(JSON.stringify({client:'director'}),body);
      if(url.endsWith('/v1/models'))return new Response(JSON.stringify({data:[]}),body);
      if(url.endsWith('/v1/batches')&&init.method==='POST')return new Response(JSON.stringify({batch:{id:batchId,state:'queued'},reused:false}),{...body,status:202});
      if(url.endsWith('/v1/batches/'+batchId))return new Response(JSON.stringify({batch:{id:batchId,state:'completed'}}),body);
      if(url.endsWith('/v1/batches/'+batchId+'/results'))return new Response(JSON.stringify({batchId,results:[]}),body);
      if(url.endsWith('/v1/batches/'+batchId+'/cancel'))return new Response(JSON.stringify({batch:{id:batchId,state:'cancelled'}}),body);
      throw Error('Beklenmeyen istek: '+url);
    };
    const manager=new GatewayManager(()=>({enabled:true,baseUrl:'http://127.0.0.1:4310',token:'token'}),transport);
    await manager.refresh();
    const submitted=await manager.submitBatch({mode:'managed',independent:true,idempotencyKey:'k',items:[{customId:'f0',request:{model:'m',messages:[]}}]});
    expect(submitted.reused).toBe(false);
    expect(await manager.batch(batchId)).toMatchObject({state:'completed'});
    expect(await manager.batchResults(batchId)).toMatchObject({batchId});
    expect(await manager.cancelBatch(batchId)).toMatchObject({state:'cancelled'});
    expect(calls.filter(url=>url.includes('/v1/batches'))).toHaveLength(4);
  });
});


describe('Ajan modu: görev aynen iletilir', () => {
  function agentSetup(goal: string) {
    const f = project({'src/a.ts':'export const value = 1;'});
    const store = new Store(path.join(f.root, 'state'));
    store.state.settings.projectPath = f.dir;
    store.state.settings.developmentMode = 'agent';
    store.state.settings.maxMinutes = 60;
    const manager = new ProjectOne(store, () => {}, f.root);
    manager.project.exists = true;
    manager.connection.limit = 'available';
    vi.spyOn(manager as any, 'ready').mockResolvedValue(undefined);
    vi.spyOn(manager, 'verifyIsolation').mockResolvedValue(true);
    const analyze = vi.spyOn(manager as any, 'analyzeAutomatic').mockResolvedValue({goal, summary: 'unexpected', stages: []});
    cleanups.push(() => manager.close());
    return {store, manager, analyze, goal};
  }
  it('varsayılan mod ajandır', () => {
    const root = path.resolve('.echo-director', 'direct-edit-tests', randomUUID());
    const store = new Store(path.join(root, 'state'));
    expect(store.state.settings.developmentMode).toBe('agent');
  });
  it('planlama modelini hiç çağırmadan tek aşama ve tam cümle hazırlar', async () => {
    const goal = 'Şu projede ödeme akışını baştan sona çalışır hale getir; sepet, checkout ve doğrulamayı da kontrol et.';
    const f = agentSetup(goal);
    await f.manager.prepareAutomatic(goal);
    const run = f.store.state.automatic!;
    expect(f.analyze).not.toHaveBeenCalled();
    expect(run.agent).toBe(true);
    expect(run.execution).toBe('focused');
    expect(run.stages).toHaveLength(1);
    expect(run.stages[0]!.goal).toBe(goal);
    expect(run.goal).toBe(goal);
    expect(run.directive).toBeUndefined();
    expect(run.batch).toBeUndefined();
  });
  it('geliştirici görevine yalnızca kullanıcı cümlesini yazar; kural/guard eklemez', async () => {
    const goal = 'src/a.ts içindeki value değerini 2 yap ve ilgili testi güncelle.';
    const f = agentSetup(goal);
    await f.manager.prepareAutomatic(goal);
    const run = f.store.state.automatic!;
    (f.manager as any).installAutomaticStage(run.stages[0]);
    const task = f.store.get(f.store.state.workflow!.taskId!);
    expect(task.prompt).toBe(goal);
    expect(task.prompt).not.toContain('Onaylanan hedef');
    expect(task.prompt).not.toContain('FOCUSED TASK');
    expect(task.prompt).not.toContain('UYGULAMA KURALLARI');
    expect(task.maxMinutes).toBe(60);
    expect(task.focused).toBeUndefined();
  });
  it('açıkça yol haritası seçilirse eski planlı akış korunur', async () => {
    const f = agentSetup('Complete two distinct project features');
    await f.manager.prepareAutomatic('Complete two distinct project features', 'roadmap');
    expect(f.analyze).toHaveBeenCalledTimes(1);
    expect(f.store.state.automatic?.agent).toBeUndefined();
  });
});
