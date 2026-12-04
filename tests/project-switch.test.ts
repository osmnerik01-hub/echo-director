import {it,expect,vi,afterEach} from 'vitest';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Controller} from '../electron/controller';import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
const roots:string[]=[];afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'ed-switch-'));roots.push(root);const first=path.join(root,'first'),second=path.join(root,'second');fs.mkdirSync(first);fs.mkdirSync(second);const store=new Store(path.join(root,'data'));store.state.settings.projectPath=first;store.save();const controller=new Controller(store,()=>{},root);vi.spyOn(controller,'refresh').mockResolvedValue();return {root,first,second,store,controller};}
it('waits for session shutdown before changing the selected project and blocks overlapping switches',async()=>{
 const f=fixture();let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});f.controller.beforeProjectChange=vi.fn(()=>gate);
 const switching=f.controller.selectProject(f.second);expect(f.controller.projectChanging).toBe(true);expect(f.controller.project.path).toBe(f.first);expect(f.store.state.settings.projectPath).toBe(f.first);
 await expect(f.controller.selectProject(f.second)).rejects.toThrow('proje değiştirilemez');release();await switching;expect(f.controller.project.path).toBe(f.second);expect(f.controller.projectChanging).toBe(false);expect(JSON.parse(fs.readFileSync(f.store.file,'utf8')).settings.projectPath).toBe(f.second);f.controller.close();
});
it('keeps the original project selected when stopping its session fails or is declined',async()=>{
 const f=fixture();f.controller.beforeProjectChange=vi.fn(async()=>{throw Error('Kapanış onaylanmadı');});await expect(f.controller.selectProject(f.second)).rejects.toThrow('onaylanmadı');expect(f.controller.project.path).toBe(f.first);expect(f.store.state.settings.projectPath).toBe(f.first);expect(f.controller.projectChanging).toBe(false);f.controller.close();
});
it('does not stop the session for the same project, an invalid destination or a rejected active coding switch',async()=>{
 const f=fixture(),stop=vi.fn(async()=>{});f.controller.beforeProjectChange=stop;await f.controller.selectProject(f.first);await expect(f.controller.selectProject(path.join(f.root,'missing'))).rejects.toThrow();f.controller.activeId='active';await expect(f.controller.selectProject(f.second)).rejects.toThrow('Aktif görev');expect(stop).not.toHaveBeenCalled();f.controller.activeId=null;f.controller.close();
});
it('parks a paused project workflow and roadmap across project changes and restarts',async()=>{
 const f=fixture(),manager=new ProjectOne(f.store,()=>{},f.root);
 vi.spyOn(manager,'refresh').mockResolvedValue();
 const now=new Date().toISOString();
 f.store.state.workflow={id:'flow',projectPath:f.first,simulated:false,scenario:'success',phase:'Paused',summary:'Saved',startedAt:now,deadline:Date.now()+60000,maxTasks:1,completedTasks:0,directorTaskIds:[]};
 f.store.state.automatic={id:'roadmap',projectPath:f.first,goal:'Goal',summary:'Saved',phase:'paused',stages:[],current:0,signatures:[],createdAt:now,updatedAt:now};
 await manager.selectProject(f.second);
 expect(f.store.state.workflow).toBeUndefined();
 expect(f.store.state.automatic).toBeUndefined();
 const restored=new ProjectOne(new Store(path.dirname(f.store.file)),()=>{},f.root);
 vi.spyOn(restored,'refresh').mockResolvedValue();
 await restored.selectProject(f.first);
 expect(restored.snapshot().state.workflow?.id).toBe('flow');
 expect(restored.snapshot().state.automatic?.id).toBe('roadmap');
 manager.close();restored.close();f.controller.close();
});
