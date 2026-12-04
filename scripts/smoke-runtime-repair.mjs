import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {ProjectRunner} from '../dist-electron/electron/project-runner.js';
const exec=promisify(execFile),root=path.resolve('artifacts/runtime-repair-'+randomUUID());
fs.mkdirSync(root,{recursive:true});
const sdk=(await exec('dotnet',['--version'],{windowsHide:true})).stdout.trim(),major=Number(sdk.split('.')[0]);
fs.writeFileSync(path.join(root,'Fixture.csproj'),`<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net${major}.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings></PropertyGroup><Target Name="LockFixture" AfterTargets="Build"><Copy SourceFiles="lock-source.txt" DestinationFiles="$(TargetDir)locked-output.dll" SkipUnchangedFiles="false" Retries="0" /></Target></Project>`);
fs.writeFileSync(path.join(root,'lock-source.txt'),'fixture output');
fs.writeFileSync(path.join(root,'Program.cs'),`var builder=WebApplication.CreateBuilder(args);var app=builder.Build();using var locked=new FileStream(Path.Combine(AppContext.BaseDirectory,"locked-output.dll"),FileMode.Open,FileAccess.ReadWrite,FileShare.None);app.MapGet("/health",()=>"healthy");app.Run();`);
fs.writeFileSync(path.join(root,'.echo-director.json'),JSON.stringify({launch:[{id:'fixture',name:'DLL lock fixture',kind:'web',services:[{id:'gateway',name:'Gateway',cwd:'.',kind:'web',argv:['dotnet','run','--no-build','--no-launch-profile','--','--urls','http://127.0.0.1:{port}'],url:'http://127.0.0.1:{port}',healthUrl:'http://127.0.0.1:{port}/health'}]}]}));
const build=()=>exec('dotnet',['build','Fixture.csproj','--nologo','--verbosity','quiet'],{cwd:root,windowsHide:true,timeout:90000});
await build();let forcePrompts=0;
// This is explicit approval for fixture processes only, never user projects.
const runner=new ProjectRunner(root,()=>{},{approveForce:async processes=>{assert.ok(processes.every(p=>p.cwd===root));forcePrompts++;return true;},startupTimeoutMs:30000});
try{
 await runner.start(root,'fixture');await assert.rejects(runner.requirePreview(),/henüz/);
 const deadline=Date.now()+40000;while(Date.now()<deadline&&runner.snapshot().status==='starting')await new Promise(resolve=>setTimeout(resolve,200));
 const state=runner.snapshot();assert.equal(state.status,'running',JSON.stringify(state));assert.equal(state.services[0].httpStatus,200);assert.equal(state.services[0].previewStatus,404);assert.equal(state.previewReady,false);await assert.rejects(runner.requirePreview(),/henüz/);
 await assert.rejects(build(),error=>/MSB3021|MSB3027|MSB3026|being used|kullanıl/i.test(error.stdout+error.stderr));
 await runner.prepareForBuild(root);assert.equal(runner.snapshot().status,'stopped');await build();
 assert.equal(fs.readFileSync(path.join(root,'Program.cs'),'utf8').includes('FileShare.None'),true);
 console.log(`PASS .NET ${sdk}: real locked DLL copy fails before shutdown; managed process tree stops; rebuild succeeds; early preview and health-200/root-404 preview blocked. Force approval requests: ${forcePrompts}. No model calls. Fixture: ${root}`);
}finally{await runner.stop();}
