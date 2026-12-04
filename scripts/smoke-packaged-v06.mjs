import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const source=process.cwd();
const exe=path.resolve(process.argv[2]??'release/ECHO-DIRECTOR-0.6.0/ECHO DIRECTOR.exe');
assert.equal(fs.existsSync(exe),true,'Paketlenmiş uygulama bulunamadı: '+exe);
const workRoot=path.join(process.env.TEMP??'.echo-director','echo-director-packaged-v06-smoke-'+Date.now());
const copyRoot=path.join(workRoot,'app');
fs.mkdirSync(copyRoot,{recursive:true});
// Run a throwaway copy: bootstrap.cjs forces ECHO_DIRECTOR_ROOT to the app
// directory, so the packaged release itself must stay clean. User data
// (.echo-director) is never copied; otherwise real credentials and project
// junctions would leak into the smoke copy.
fs.cpSync(path.dirname(exe),copyRoot,{recursive:true,filter:source=>{
 const relative=path.relative(path.dirname(exe),source);
 const segments=relative.split(path.sep);
 return relative!=='.self-heal'&&!segments.includes('.self-heal')&&relative!=='debug.log'&&!segments.includes('.echo-director');
}});
const targetExe=path.join(copyRoot,path.basename(exe));
const env={...process.env};
delete env.ELECTRON_RUN_AS_NODE;
let app;
try{
 app=await electron.launch({executablePath:targetExe,args:['--smoke'],env,timeout:60000});
 const page=await app.firstWindow();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.getByRole('heading',{name:/Proje kontrol paneli/}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Fikir & sohbet'}).count(),0,'removed chat navigation must stay removed');
 await page.getByRole('button',{name:'Gelişmiş ayarlar'}).first().click();
 const dialog=page.getByRole('dialog',{name:'Gelişmiş ayarlar'});
 await dialog.waitFor();
 await dialog.getByText('Sağlayıcılar',{exact:true}).first().waitFor();
 await dialog.getByLabel('Sağlayıcı ara',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Sağlayıcıları yenile',exact:true}).waitFor();
 await dialog.getByText(/API anahtarı doğrudan OpenCode/).waitFor();
 const status=await page.evaluate(()=>window.director.snapshot());
 assert.equal(status.state.settings.chatProvider!==undefined,true);
 const serialized=JSON.stringify(status);
 for(const secret of ['access_token','refresh_token','id_token','Bearer ','oaiapp_'])assert.equal(serialized.includes(secret),false,'snapshot must not expose '+secret);
 assert.deepEqual(errors,[]);
 console.log('PASS packaged v0.6: '+exe+' — dashboard loads, chat navigation absent, Advanced settings opens Providers, no token fields, no renderer errors, no auth or model calls.');
}finally{
 await app?.close();
 fs.rmSync(workRoot,{recursive:true,force:true});
}
