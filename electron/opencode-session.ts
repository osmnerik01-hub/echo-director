import path from 'node:path';
import {memoryKey} from './memory.js';
import type {OpenCodeSessionRecord} from '../src/shared.js';

/**
 * Proje başına tek OpenCode sohbeti tutulur. Anahtar, mesaj veya kimlik bilgisi
 * saklanmaz; yalnız oturum kimliği, model, tur sayısı ve zaman damgaları.
 */
export function projectSession(records:Record<string,OpenCodeSessionRecord>|undefined,directory:string){
 return records?.[memoryKey(directory)];
}

export function beginOpenCodeSession(records:Record<string,OpenCodeSessionRecord>,directory:string,id:string,model:string,now=new Date().toISOString()){
 const key=memoryKey(directory),existing=records[key];
 if(existing?.id!==id){
  const record:OpenCodeSessionRecord={id,projectPath:path.resolve(directory),model,createdAt:now,updatedAt:now,turns:0};
  records[key]=record;
  return record;
 }
 existing.updatedAt=now;existing.model=model;
 return existing;
}

export function completeOpenCodeTurn(records:Record<string,OpenCodeSessionRecord>|undefined,directory:string,id:string|undefined,now=new Date().toISOString()){
 if(!id)return;
 const record=projectSession(records,directory);
 if(!record||record.id!==id)return;
 record.turns+=1;record.updatedAt=now;
}

/** Yalnız bu projenin sohbetini unutur; diğer projelerin oturumları korunur. */
export function resetOpenCodeSession(records:Record<string,OpenCodeSessionRecord>|undefined,directory:string){
 if(records)delete records[memoryKey(directory)];
}
