import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {RunBrowser} from '../dist-electron/electron/run-browser.js';
const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><style>html,body{margin:0;width:100%;min-height:300vh;background:#143145;color:white}h1{margin:0;padding:24px}#edge{position:fixed;right:0;top:0;bottom:0;width:6px;background:#50dfba}</style><h1>Responsive preview fixture</h1><div id="edge"></div>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=new RunBrowser(()=>{}),url='http://127.0.0.1:'+server.address().port;
try{
 await browser.open(url);const context=browser.context,page=context.pages()[0];assert.equal(page.viewportSize(),null,'Chrome must use its native window size');const cdp=await context.newCDPSession(page),{windowId}=await cdp.send('Browser.getWindowForTarget');
 for(const windowState of ['maximized','fullscreen']){
  await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState}});await page.waitForFunction(()=>Math.abs(innerWidth-outerWidth)<40);
  const size=await page.evaluate(()=>({inner:innerWidth,outer:outerWidth,client:document.documentElement.clientWidth,edge:document.getElementById('edge').getBoundingClientRect().right}));assert.ok(size.inner-size.client>=0&&size.inner-size.client<32);assert.ok(Math.abs(size.edge-size.client)<2);console.log('PASS Chrome '+windowState+': '+JSON.stringify(size));
 }
 fs.mkdirSync(path.resolve('artifacts'),{recursive:true});await page.screenshot({path:path.resolve('artifacts/director-chrome-fullscreen.png')});await browser.open(url);assert.equal(context.pages()[0].viewportSize(),null);await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
 console.log('PASS responsive Chrome viewport, scrollbar edge and reuse. Isolated local fixture; no model calls.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
