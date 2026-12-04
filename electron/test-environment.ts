import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import net from 'node:net';import {spawn} from 'node:child_process';import {safeEnvironment} from './rpc.js';
export interface TestEnvironment {env:Record<string,string>;close:()=>Promise<void>}
export function needsPostgresTestEnvironment(directory:string,argv:string[],environment=process.env){return !environment.TEST_DATABASE_URL&&argv.includes('pytest')&&['tests/conftest.py','conftest.py','app/config.py'].some(file=>{try{return /TEST_DATABASE_URL/.test(fs.readFileSync(path.join(directory,file),'utf8'));}catch{return false;}});}
export async function freeTestPort(){const server=net.createServer();await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const port=(server.address() as net.AddressInfo).port;await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
/** Own a new loopback-only cluster. Never initialize, stop or alter an existing app database. */
export async function prepareTestEnvironment(directory:string,runPath:string|undefined,argv:string[],log:(text:string)=>void):Promise<TestEnvironment>{
 if(!needsPostgresTestEnvironment(directory,argv))return {env:{},close:async()=>{}};
 const executable=(name:string)=>name+(process.platform==='win32'?'.exe':'');
 const candidates=[path.join(directory,'.local/postgres/pgsql/bin'),path.join(directory,'.local/postgres/bin')];
 const bin=candidates.find(bin=>['initdb','pg_ctl','createdb'].every(name=>fs.existsSync(path.join(bin,executable(name)))));
 if(!bin)throw Error('TEST_DATABASE_URL gerekli. Projenin ayrı test PostgreSQL adresini sağlayın veya yerel PostgreSQL test araçlarını yapılandırın; uygulama veritabanı kullanılmadı.');
 const parent=runPath??path.join(os.tmpdir(),'echo-director-tests');fs.mkdirSync(parent,{recursive:true});const home=fs.mkdtempSync(path.join(parent,'postgres-test-')),data=path.join(home,'data'),port=await freeTestPort();let started=false,closed=false;
 const env={PGHOST:'127.0.0.1',PGPORT:String(port),PGUSER:'director',PGDATABASE:'director_test',PGPASSWORD:'',PGOPTIONS:''};
 // pg_ctl launches a background server which can inherit pipe handles on Windows.
 // Log to files and wait for the launcher itself; waiting for pipe closure can hang indefinitely.
 const command=async(name:string,args:string[])=>{const fd=fs.openSync(path.join(home,name+'-output.log'),'a');try{const code=await new Promise<number>((resolve,reject)=>{const child=spawn(path.join(bin,executable(name)),args,{cwd:directory,env:{...safeEnvironment(),...env},windowsHide:true,stdio:['ignore',fd,fd]});const timer=setTimeout(()=>{child.kill();reject(Error('PostgreSQL test aracı zaman aşımı: '+name));},90000);child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);resolve(code??130);});});if(code!==0)throw Error('İzole test PostgreSQL işlemi başarısız: '+name+' (çıkış '+code+'). Ayrıntılar: '+home);}finally{fs.closeSync(fd);}};
 const close=async()=>{if(closed)return;closed=true;if(started){await command('pg_ctl',['-D',data,'-m','fast','-w','-t','30','stop']);log('Director’ın başlattığı izole test PostgreSQL kapatıldı.');}};
 try{log('TEST_DATABASE_URL yok; yalnızca bu doğrulamaya ait izole PostgreSQL hazırlanıyor.');await command('initdb',['-D',data,'-U','director','-A','trust','--encoding=UTF8','--no-locale']);
  await command('pg_ctl',['-D',data,'-l',path.join(home,'server.log'),'-w','-t','30','-o',`-h 127.0.0.1 -p ${port} -F`,'start']);started=true;
  await command('createdb',['--maintenance-db=postgres','-h','127.0.0.1','-p',String(port),'-U','director','director_test']);log('Python testleri ayrı director_test veritabanıyla çalışacak; mevcut uygulama veritabanı korunuyor.');
  return {env:{...env,TEST_DATABASE_URL:`postgresql+psycopg://director@127.0.0.1:${port}/director_test`},close};
 }catch(error){if(fs.existsSync(path.join(data,'postmaster.pid')))started=true;try{await close();}catch{}throw error;}
}
