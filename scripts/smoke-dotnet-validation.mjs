import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {execFileSync} from 'node:child_process';
import {LocalExecutor} from '../dist-electron/electron/local-executor.js';
const root=path.resolve('artifacts/dotnet-validation-'+randomUUID()),sdk=execFileSync('dotnet',['--version'],{encoding:'utf8',windowsHide:true}).trim(),major=Number(sdk.split('.')[0]);
fs.mkdirSync(root,{recursive:true});
for(const name of ['One','Two','App']){fs.mkdirSync(path.join(root,name));fs.writeFileSync(path.join(root,name,name+'.csproj'),`<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net${major}.0</TargetFramework></PropertyGroup>${name==='App'?'<ItemGroup><ProjectReference Include="../One/One.csproj"/><ProjectReference Include="../Two/Two.csproj"/></ItemGroup>':''}</Project>`);fs.writeFileSync(path.join(root,name,'Class.cs'),`namespace ${name}; public class Fixture { public int Value => 1; }`);}
fs.writeFileSync(path.join(root,'Fixture.slnx'),'<Solution><Project Path="One/One.csproj"/><Project Path="Two/Two.csproj"/><Project Path="App/App.csproj"/></Solution>');
const executor=new LocalExecutor();let text='';
try{
 for(let i=0;i<2;i++){const result=await executor.run(['dotnet','build','Fixture.slnx','--nologo'],root,90000,chunk=>{text=(text+chunk).slice(-10000);});assert.equal(result.exitCode,0,text);assert.equal(executor.hasActive,false);}
 fs.writeFileSync(path.join(root,'App/Class.cs'),'not valid C# !');const failed=await executor.run(['dotnet','build','Fixture.slnx','--nologo'],root,90000,()=>{});assert.notEqual(failed.exitCode,0);assert.match(failed.stdout+failed.stderr,/error CS\d+/);assert.equal(executor.hasActive,false);
 console.log('PASS real .NET '+sdk+': two solution builds finish without persistent owned workers; real C# failure preserves nonzero exit and compiler diagnostics. No model calls; user project untouched. Fixture: '+root);
}finally{await executor.stop();}
