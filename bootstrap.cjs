const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {resolveBootstrap}=require('./bootstrap-root.cjs');
const dev=process.env.ECHO_DIRECTOR_DEV==='1';
const {root,entry}=resolveBootstrap(__dirname,process.env.ECHO_DIRECTOR_SMOKE_ROOT,dev);
process.env.ECHO_DIRECTOR_ROOT=root;
let active=entry;
// Geliştirme modunda kaynak her değiştiğinde yeniden derlenir. Onarılmış
// anlık görüntünün eski kodu geri getirmemesi için bu geçersizleştirilir.
if(!dev){
 try{
  const current=JSON.parse(fs.readFileSync(path.join(root,'.self-heal/runtime.json'),'utf8'));
  if(typeof current.version==='string'&&/^[a-f0-9-]{36}$/i.test(current.version)){
   const candidate=path.join(root,'.self-heal/versions',current.version,'dist-electron/electron/main.js');
   // A healed snapshot may only override the app root when it was installed
   // after the current build. Otherwise a deployment or a new release would be
   // silently ignored and stale code (for example an old privacy sanitizer)
   // would keep running.
   if(fs.existsSync(candidate)&&fs.statSync(candidate).mtimeMs>=fs.statSync(entry).mtimeMs)active=candidate;
  }
 }catch{}
}
import(pathToFileURL(active).href).catch(error=>{try{fs.mkdirSync(path.join(root,'.self-heal'),{recursive:true});fs.appendFileSync(path.join(root,'.self-heal/bootstrap-errors.log'),new Date().toISOString()+' '+String(error.stack||error)+'\n');}catch{}process.exit(1);});
