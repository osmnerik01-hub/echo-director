import {extractRequirements as extractPlannerRequirements} from './intelligent-task-planner.js';

/**
 * PAKET 3 gereksinim çıkarma katmanı.
 *
 * PAKET 2'deki yerel, deterministik ayrıştırıcıyı tek kaynak olarak kullanır;
 * buna ek olarak kararlı kimlikler ve parmak izleri üretir. Model çağrısı yapmaz.
 */
export interface UserRequirement {
  id:string;
  text:string;
  index:number;
  fingerprint:string;
}

export interface RequirementExtraction {
  originalGoal:string;
  requirements:UserRequirement[];
}

const fold=(value:string)=>value.replace(/\s+/g,' ').trim().toLocaleLowerCase('tr-TR');
const pad=(value:number)=>String(value).padStart(3,'0');

export function extractUserRequirements(goal:string):UserRequirement[] {
  if(!goal.trim())throw Error('Kullanıcı isteği boş olamaz.');
  const seen=new Set<string>();
  return extractPlannerRequirements(goal).map((item,index)=>{
   const fingerprint=fold(item.text);
   if(seen.has(fingerprint))throw Error('Yinelenen gereksinim parmak izi: '+item.id);
   seen.add(fingerprint);
   return {id:'REQ-'+pad(index+1),text:item.text,index:index+1,fingerprint};
  });
}

export function extractRequirementsWithGoal(goal:string):RequirementExtraction {
  return {originalGoal:goal,requirements:extractUserRequirements(goal)};
}

/** Orijinal isteğin parmak izi; gereksinim listesinin hangi hedefe ait olduğunu doğrular. */
export function requirementSetFingerprint(requirements:UserRequirement[]):string {
  return requirements.map(item=>item.id+':'+item.fingerprint).join('|');
}
