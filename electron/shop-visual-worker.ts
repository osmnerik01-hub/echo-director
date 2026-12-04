export const shopVisualWorker=String.raw`
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const [project,out,channel,bundledPlaywright,browserRecovery]=process.argv.slice(2);
const {launchBrowserWithFallback}=await import(pathToFileURL(browserRecovery).href);
const localPlaywright=path.join(project,'node_modules/playwright/index.mjs');const {chromium}=await import(pathToFileURL(fs.existsSync(localPlaywright)?localPlaywright:bundledPlaywright).href);
const {safeLaunch}=await import(pathToFileURL(path.join(project,'scripts/browser-policy.mjs')).href);
const html='<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/style.css"><body><canvas id="game"></canvas><div id="overlay"></div><div id="hud"></div></body></html>';
const server=http.createServer((req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}const file=path.resolve(project,'.'+pathname);if(!file.startsWith(path.resolve(project)+path.sep))throw Error('Outside project');res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/plain');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await launchBrowserWithFallback(chromium,{...safeLaunch,headless:false,args:[...(safeLaunch.args??[]),'--force_high_performance_gpu']},channel);
 const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1}),errors=[],shots=[],checks=[];
 page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(async()=>{const {Game}=await import('/src/game.js');const {Renderer}=await import('/src/renderer.js');const canvas=document.querySelector('#game'),r=new Renderer(canvas),g=new Game(canvas,r);g.audio={unlock(){},play(){}};g.start('DIRECTOR-SHOP-VISUAL');g.currentNode={...g.currentNode,type:'shop',seed:'DIRECTOR-SHOP-VISUAL'};g.state='shop';window.shopScene={g,r};window.resetShop=async(scrap)=>{const {createShop}=await import('/src/economy.js');g.scrap=scrap;g.player.hp=50;g.shopItems=createShop(g);g.renderShop();r.draw(g);};});
 for(const width of [1280,390]){await page.setViewportSize({width,height:width===390?844:800});for(const scrap of [20,100]){
  await page.evaluate(scrap=>window.resetShop(scrap),scrap);
  assert.ok((await page.locator('.panel .description').innerText()).includes('Mevcut bakiye: '+scrap+' SCRAP'));
  const heal=page.locator('[data-buy="heal"]');assert.equal(await heal.isDisabled(),scrap<30);
  if(scrap===20)assert.ok((await heal.innerText()).includes('10 SCRAP eksik'));else{await heal.click();assert.ok((await heal.innerText()).includes('ALINDI'));assert.ok(!(await heal.innerText()).includes('SCRAP eksik'));assert.ok((await page.locator('.panel .description').innerText()).includes('70 SCRAP'));}
  const layout=await page.locator('.shop-grid').evaluate(grid=>({pageOverflow:document.documentElement.scrollWidth>innerWidth+1||document.querySelector("#overlay").scrollWidth>document.querySelector("#overlay").clientWidth+1,overflow:grid.scrollWidth>grid.clientWidth+1,cards:[...grid.children].map(card=>({overflow:card.scrollWidth>card.clientWidth+1,text:card.innerText}))}));assert.equal(layout.overflow,false,'Shop horizontal overflow');assert.ok(layout.cards.every(card=>!card.overflow),'Card text overflow');
  const file='shop-'+width+'-'+(scrap===20?'insufficient':'purchased')+'.png';await page.screenshot({path:path.join(out,file),fullPage:true});shots.push(file);checks.push({width,scrap,layout,status:layout.pageOverflow?'layout-issue':'passed'});
 }}
 assert.deepEqual(errors,[]);await page.setViewportSize({width:1280,height:800});await page.evaluate(()=>window.resetShop(20));
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({browser:channel,mode:'headed',method:'Actual Game.renderShop, createShop, buy, Renderer and project CSS; deterministic test state, not a full gameplay traversal.',checks,errors,shots},null,2));
 console.log('Shop interaction checks passed; layout findings: '+checks.filter(check=>check.status!=='passed').length+'. Screenshots require visual inspection.');
 // Keep Chrome visible briefly so the developer can observe the tested shop.
 await page.waitForTimeout(2500);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
`;
