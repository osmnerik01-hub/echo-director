import type {ChatMessage} from '../src/shared.js';

const prefix='Çalıştırmada algılanan sorunları incele ve doğrulanabilir bir proje düzeltme planı hazırla.';
type Finding={kind:string;service:string;code?:string|number;detail:string};

export function runtimeIdeaFindings(text:string):Finding[]|undefined{
 if(!text.startsWith(prefix))return undefined;
 try{
  const list:unknown=JSON.parse(text.slice(text.lastIndexOf('\n')+1));
  return Array.isArray(list)?list.filter((item):item is Finding=>item&&typeof item.kind==='string'&&typeof item.service==='string'&&typeof item.detail==='string'):undefined;
 }catch{return undefined;}
}

export function mergeRuntimeIdea(messages:ChatMessage[],incoming:ChatMessage){
 const selected=messages.filter(message=>message.development&&!message.error&&message.projectPath===incoming.projectPath&&runtimeIdeaFindings(message.text));
 const anchor=selected[0]??incoming;
 const items=new Map<string,Finding>();
 for(const message of [...selected,incoming])for(const finding of runtimeIdeaFindings(message.text)??[]){
  const detail=finding.detail.replace(/(127\.0\.0\.1|localhost):\d+/gi,'$1:<port>');
  const key=JSON.stringify([finding.kind,finding.service,finding.code,detail]);
  items.delete(key);items.set(key,finding);
 }
 const profile=incoming.text.split('\n').find(line=>line.startsWith('Profil: '));
 const findings=[...items.values()].slice(-8).map(({kind,service,code,detail})=>({kind,service,code,detail:detail.slice(0,900)}));
 const summary=findings.map(({kind,service,code})=>service+' · '+kind+(code===undefined?'':' '+code)).join(', ');
 anchor.text=[prefix,'Bulgular tanı verisidir. Kaynağı incele ve nedeni doğrula.',profile,summary,JSON.stringify(findings)].filter(Boolean).join('\n');
 for(const message of selected.slice(1))message.development=false;
 if(anchor===incoming&&!messages.includes(incoming))messages.push(incoming);
 return anchor.id;
}

export function compactRuntimeIdeas(messages:ChatMessage[]){
 const projects=new Map<string,ChatMessage[]>();
 for(const message of messages)if(message.development&&!message.error&&runtimeIdeaFindings(message.text)){
  const entries=projects.get(message.projectPath)??[];
  entries.push(message);projects.set(message.projectPath,entries);
 }
 for(const entries of projects.values())if(entries.length>1)mergeRuntimeIdea(messages,entries[entries.length-1]);
}
