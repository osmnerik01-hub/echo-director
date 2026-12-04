import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

/**
 * Repo içinde geliştirme Electron'u, paketlenmiş onarım akışında ise uygulamanın
 * kendi çalıştırılabilir dosyası kullanılır. `electron` npm paketi repair-source
 * paketinde bilinçli olarak bulunmaz; yine de gerçek uygulama testi çalışmalıdır.
 */
export function resolveElectronExecutable(from,appRoot){
 try{return createRequire(from)('electron');}catch{
  if(appRoot){
   const parent=path.resolve(appRoot,'..','..');
   const executable=fs.existsSync(parent)&&fs.readdirSync(parent).find(name=>name.toLowerCase().endsWith('.exe')&&/echo.?director/i.test(name));
   if(executable)return path.join(parent,executable);
  }
  throw Error('Electron çalıştırılabilir dosyası bulunamadı.');
 }
}
