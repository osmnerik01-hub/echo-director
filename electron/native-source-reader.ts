import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {redact} from './store.js';
/** Fixed read-only argv interface: avoids fragile `node -e` quoting in Windows shells. */
export function readNativeSource(root:string,relative:string){
 const base=fs.realpathSync(root),file=fs.realpathSync(path.resolve(base,relative)),inside=path.relative(base,file);
 if(inside==='..'||inside.startsWith('..'+path.sep)||path.isAbsolute(inside))throw Error('Kaynak dosyası seçili projenin dışında.');
 if(!fs.statSync(file).isFile())throw Error('Kaynak yolu dosya olmalı.');if(fs.statSync(file).size>256000)throw Error('Dosya tek okuma sınırını aşıyor.');
 const text=fs.readFileSync(file,'utf8');return {path:inside,sha256:createHash('sha256').update(text).digest('hex'),text:redact(text).slice(0,24000),truncated:text.length>24000};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{if(!process.argv[2]||!process.argv[3])throw Error('Proje kökü ve göreli kaynak dosyası gerekli.');process.stdout.write(JSON.stringify(readNativeSource(process.argv[2],process.argv[3])));}catch(error){process.stderr.write(redact(String(error)));process.exitCode=1;}
}
