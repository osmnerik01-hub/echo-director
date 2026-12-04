import {_electron as electron} from 'playwright';
import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath:require('electron'),args:[root],env});
try{const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.getByLabel("Director'a mesaj",{exact:true}).waitFor();await page.evaluate(()=>{window.pendingConfirmation=window.director.initRepository();});await page.getByLabel('Onay bekleyen işlem',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);await page.screenshot({path:path.join(root,'artifacts','inline-approval-chat.png'),fullPage:true});await page.getByRole('button',{name:'Vazgeç',exact:true}).click();await page.evaluate(()=>window.pendingConfirmation);assert.equal((await page.evaluate(()=>window.director.snapshot())).confirmation,null);await page.getByLabel("Director'a mesaj",{exact:true}).fill('Bu projede sırada neye odaklanmalıyız?');assert.equal(errors.length,0,errors.join('\n'));console.log('PASS: native inline confirmation request/cancel and chat composer; no model call.');}finally{await app.close();}
