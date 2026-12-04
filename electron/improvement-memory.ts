import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {readHealingJson,writeHealingJson} from './healing-io.js';
import type {LaunchProfile,ImprovementOpportunity} from '../src/shared.js';
const hash=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,24);
const markers=['package.json','pom.xml','build.gradle','build.gradle.kts','composer.json','Gemfile','Cargo.toml','go.mod','pyproject.toml','requirements.txt','pubspec.yaml','Package.swift','CMakeLists.txt','Makefile','project.godot'];
export function capabilityEvidence(directory:string){
 const root=fs.realpathSync(directory),names=fs.readdirSync(root).filter(name=>!name.startsWith('.')&&!/^(node_modules|vendor|bin|obj|dist|build|artifacts|instance|media)$/i.test(name)).sort().slice(0,80);
 const selected=[...markers,...names.filter(name=>/\.(?:slnx?|csproj|fsproj|vbproj)$/i.test(name))].filter(file=>fs.existsSync(path.join(root,file)));
 const signatures=selected.map(file=>{const stat=fs.statSync(path.join(root,file));if(!stat.isFile()||stat.size>256000)return file+':large';return file+':'+hash(fs.readFileSync(path.join(root,file),'utf8'));});
 // No source text, credentials, file contents or user data enter the repair prompt.
 return {project:root,key:hash(root.toLowerCase()+'\0'+signatures.join('\0')),markers:selected,files:names.slice(0,40)};
}
interface LearnedProject {key:string;project:string;profiles:LaunchProfile[];updatedAt:string;verified?:{profileId:string;at:string}}
export class ImprovementMemory {
 private file:string;private data:{opportunities:ImprovementOpportunity[];projects:LearnedProject[]};
 constructor(root:string){this.file=path.join(root,'.self-heal/improvement-memory.json');this.data=readHealingJson(this.file,{opportunities:[],projects:[]});}
 private reload(){this.data=readHealingJson(this.file,{opportunities:[],projects:[]});}
 private save(){this.data.opportunities=this.data.opportunities.slice(-100);this.data.projects=this.data.projects.slice(-100);writeHealingJson(this.file,this.data);}
 snapshot(){this.reload();return {opportunities:this.data.opportunities.slice(-15).reverse().map(item=>({...item})),learnedProfiles:this.data.projects.reduce((sum,p)=>sum+p.profiles.length,0),verifiedProfiles:this.data.projects.filter(p=>p.verified).length};}
 observe(directory:string,profiles:LaunchProfile[]){
  this.reload();
  const evidence=capabilityEvidence(directory),at=new Date().toISOString();
  if(profiles.length){const old=this.data.projects.find(p=>p.project===evidence.project);if(old?.key===evidence.key&&JSON.stringify(old.profiles)===JSON.stringify(profiles))return evidence;this.data.projects=this.data.projects.filter(p=>p.project!==evidence.project);this.data.projects.push({...evidence,profiles,updatedAt:at});const gap=this.data.opportunities.find(p=>p.id===evidence.key);if(gap&&gap.status!=='verified'){gap.status='available';gap.detail='Yeni çalıştırma profili bulundu; gerçek çalıştırma doğrulaması bekleniyor.';}this.save();}
  else if(!this.data.opportunities.some(item=>item.id===evidence.key)){this.data.opportunities.push({id:evidence.key,project:evidence.project,at,kind:'profile',status:'detected',detail:'Çalıştırma profili bulunamadı. İşaretler: '+(evidence.markers.join(', ')||'standart manifest yok')});this.save();}
  return evidence;
 }
 queue(key:string,version:string){this.reload();const entry=this.data.opportunities.find(p=>p.id===key);if(!entry||entry.attemptedVersion===version)return false;entry.status='queued';entry.attemptedVersion=version;entry.detail='Eksik teknoloji desteği, test edilen Director aday sürümünde geliştirilecek.';this.save();return true;}
 activated(key:string){this.reload();const entry=this.data.opportunities.find(p=>p.id===key);if(entry){entry.status='available';entry.detail='Director adayı testlerden geçti ve açıldı. Profilin gerçek projede çalışması henüz doğrulanmadı.';this.save();}}
 verified(directory:string,profileId:string){this.reload();const project=this.data.projects.find(p=>p.project.toLowerCase()===path.resolve(directory).toLowerCase());if(!project||!project.profiles.some(p=>p.id===profileId)||project.verified?.profileId===profileId)return;project.verified={profileId,at:new Date().toISOString()};const entry=this.data.opportunities.find(p=>p.id===project.key);if(entry){entry.status='verified';entry.detail='Profil gerçek süreç ve gerekli HTTP kontrolleriyle çalıştırıldı.';}this.save();}
}
