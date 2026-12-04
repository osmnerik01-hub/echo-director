import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import {assertLocalUrl} from './launch-profiles.js';

export function endpointPort(url:string){const parsed=new URL(url);return Number(parsed.port)||(parsed.protocol==='https:'?443:80);}
export async function availablePort(){
 const server=net.createServer();await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const port=(server.address() as net.AddressInfo).port;await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;
}
export async function allocatePort(fixed:number|undefined,used:Iterable<number>){
 if(!fixed){let port:number;const occupied=new Set(used);do{port=await availablePort();}while(occupied.has(port));return port;}
 const server=net.createServer();
 try{await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(fixed,'127.0.0.1',resolve);});await new Promise<void>(resolve=>server.close(()=>resolve()));return fixed;}
 catch(error){server.close();throw Object.assign(Error('Yerel port '+fixed+' zaten kullanımda veya açılamıyor. Başka bir uygulama durdurulmadı; profildeki portu değiştirin.'),{code:(error as NodeJS.ErrnoException).code,port:fixed});}
}
export function probe(url:string){return new Promise<number|undefined>(resolve=>{
 let settled=false;const finish=(code?:number)=>{if(!settled){settled=true;resolve(code);}};
 try{const target=new URL(assertLocalUrl(url));if(target.hostname==='localhost')target.hostname='127.0.0.1';const request=(target.protocol==='https:'?https:http).get(target,response=>{response.resume();finish(response.statusCode);});request.setTimeout(1200,()=>{request.destroy();finish();});request.on('error',()=>finish());}catch{finish();}
});}
export function listenerMatches(address:string,hostname:string){
 const host=hostname.replace(/^\[|\]$/g,'');
 return host==='::1'?['::','::1'].includes(address):['0.0.0.0','127.0.0.1','::','::ffff:127.0.0.1'].includes(address);
}
