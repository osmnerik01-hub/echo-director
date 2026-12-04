import {consumeImprovementRequest} from '../electron/improvement-settings';
import {Store} from '../electron/store';
import {it,expect,afterEach,vi} from 'vitest';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {ImprovementMemory,capabilityEvidence} from '../electron/improvement-memory';
import {discoverLaunchProfiles} from '../electron/launch-profiles';
import {announceStartup,recordStartupFailure} from '../electron/startup-health';
import {SelfHealing,type HealingHooks} from '../electron/self-healing';
import {writeHealingJson,readHealingJson} from '../electron/healing-io';
const roots:string[]=[];const temp=()=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'director-improve-'));roots.push(p);return p;};
const put=(root:string,file:string,text:string)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);};
afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
it.each([
 ['pom.xml','<artifactId>spring-boot-starter-web</artifactId>','Spring Boot · Maven','spring-boot:run'],
 ['build.gradle.kts','plugins { id("org.springframework.boot") }','Spring Boot · Gradle','bootRun'],
 ['composer.json','{"require":{"laravel/framework":"*"}}','Laravel · PHP','artisan'],
 ['Gemfile','gem "rails"','Ruby on Rails','bin/rails']
])('creates a profile from %s without a model call',(file,text,name,command)=>{
 const root=temp();put(root,file,text);if(file==='composer.json')put(root,'artisan','<?php');if(file==='Gemfile')put(root,'bin/rails','ruby');
 const profile=discoverLaunchProfiles(root).find(p=>p.name===name)!;expect(profile).toBeDefined();expect(profile.services[0].argv).toContain(command);expect(profile.services[0].argv.join(' ')).toContain('{port}');expect(profile.source).toBe('detected');
});
it('keeps unknown technology gaps across restarts and queues once per Director version',()=>{
 const root=temp(),project=temp(),memory=new ImprovementMemory(root),evidence=memory.observe(project,[]);
 expect(memory.queue(evidence.key,'version-one')).toBe(true);expect(new ImprovementMemory(root).queue(evidence.key,'version-one')).toBe(false);
 put(project,'notes.txt','ordinary unrelated edit');expect(capabilityEvidence(project).key).toBe(evidence.key);
 expect(new ImprovementMemory(root).queue(evidence.key,'version-two')).toBe(true);expect(memory.snapshot().opportunities).toHaveLength(1);
});
it('invalidates learned profiles on manifest changes and separates detection from actual runtime verification',()=>{
 const root=temp(),project=temp(),memory=new ImprovementMemory(root);put(project,'index.html','hello');const profiles=discoverLaunchProfiles(project);
 memory.observe(project,profiles);expect(memory.snapshot().verifiedProfiles).toBe(0);memory.verified(project,profiles[0].id);expect(new ImprovementMemory(root).snapshot().verifiedProfiles).toBe(1);
 put(project,'package.json','{"name":"new-app"}');memory.observe(project,profiles);expect(memory.snapshot().verifiedProfiles).toBe(0);
});
it('does not put private file contents or environment files into capability evidence',()=>{
 const root=temp();put(root,'.env','PASSWORD=private-value');put(root,'pom.xml','<password>private-value</password>');const evidence=JSON.stringify(capabilityEvidence(root));expect(evidence).not.toContain('private-value');expect(evidence).not.toContain('.env');
});
it('turns a capability gap into an isolated source improvement request while leaving project work stopped',async()=>{
 const root=temp(),project=temp(),memory=new ImprovementMemory(root),evidence=memory.observe(project,[]);memory.queue(evidence.key,'base');
 const hooks:HealingHooks={busy:()=>false,automatic:()=>false,activity:()=>Date.now(),error:()=>'',model:()=>({model:'fixture',effort:'low'}),rendererReady:()=>true,recover:vi.fn(async()=>{}),checkpoint:vi.fn(async()=>{}),restart:vi.fn(),changed:()=>{}};
 const healing=new SelfHealing(root,'worker','base',[],hooks);Object.assign(healing,{enabled:true,nonce:'fixture'});
 healing.report('capability-gap','Capability key: '+evidence.key+'\nNo launch adapter');await (healing as any).tick();
 const request=readHealingJson<any>(path.join(root,'.self-heal/request.json'),null);expect(request).toMatchObject({purpose:'capability',capabilityKey:evidence.key,resume:false});expect(hooks.recover).not.toHaveBeenCalled();expect(healing.snapshot().improvement.opportunities[0].status).toBe('queued');healing.stop();
});
it('publishes startup identity before the renderer exists and journals failure without a modal',()=>{
 const root=temp(),home=path.join(root,'.self-heal');writeHealingJson(path.join(home,'config.json'),{enabled:true,nonce:'test'});announceStartup(root,'candidate');
 expect(readHealingJson<any>(path.join(home,'heartbeat.json'),{})).toMatchObject({pid:process.pid,rendererReady:false,intentionalStop:false,busy:true,version:'candidate'});
 recordStartupFailure(root,Error('startup fixture'));expect(readHealingJson<any>(path.join(home,'last-error.json'),{})).toMatchObject({source:'main-startup'});expect(readHealingJson<any>(path.join(home,'heartbeat.json'),{}).busy).toBe(false);
});
it('never enables crash recovery after an explicitly disabled mode',()=>{
 const root=temp();writeHealingJson(path.join(root,'.self-heal/config.json'),{enabled:false});announceStartup(root,'base');expect(fs.existsSync(path.join(root,'.self-heal/heartbeat.json'))).toBe(false);
});

it('enables a requested mode once without overwriting a later user choice',()=>{
 const root=temp(),store=new Store(path.join(root,'data')),file=path.join(root,'.self-heal/enable-improvement-once.json');writeHealingJson(file,{enabled:true});consumeImprovementRequest(root,store);expect(store.state.settings.selfImprovementEnabled).toBe(true);store.state.settings.selfImprovementEnabled=false;store.save();consumeImprovementRequest(root,store);expect(store.state.settings.selfImprovementEnabled).toBe(false);
});
it('defers background capability development while the authorized automatic project run continues',async()=>{
 const root=temp(),hooks:HealingHooks={busy:()=>false,automatic:()=>true,activity:()=>Date.now(),error:()=>'',model:()=>({model:'fixture',effort:'low'}),rendererReady:()=>true,recover:vi.fn(async()=>{}),checkpoint:vi.fn(async()=>{}),restart:vi.fn(),changed:()=>{}};
 const healing=new SelfHealing(root,'worker','base',[],hooks);Object.assign(healing,{enabled:true,nonce:'fixture'});healing.report('capability-gap','Capability key: abc123\nNo profile');await (healing as any).tick();expect(hooks.checkpoint).not.toHaveBeenCalled();expect(fs.existsSync(path.join(root,'.self-heal/request.json'))).toBe(false);expect(healing.snapshot().incidents[0].status).toBe('queued');healing.stop();
});
