import fs from 'node:fs';
import path from 'node:path';
import {readHealingJson} from './healing-io.js';
import type {RepairResult} from './healing-repair.js';

export function directorRollbackTarget(root:string):RepairResult|undefined{
 const home=path.join(root,'.self-heal');
 const {version,previous}=readHealingJson<{version?:string;previous?:string}>(path.join(home,'runtime.json'),{});
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(!version||!previous||version===previous||!uuid.test(version)||!uuid.test(previous))return;
 const bundle=path.join(home,'versions',previous);
 const stage=path.join(home,'stages',previous);
 if(!['dist/index.html','dist-electron/electron/main.js'].every(file=>fs.existsSync(path.join(bundle,file))))return;
 return {version:previous,previous:version,stage};
}

export function isDirectorRollbackRequest(message:string){
 return /^(?:director[’']?[ıi]?\s+)?(?:önceki|eski)\s+(?:sürüm(?:e|üne)|halin(?:e|i))\s+(?:geri\s+)?(?:dön|getir|yükle|al)\b(?!\s+(?:düğme|buton|özellik|seçenek))/iu.test(message.trim());
}
