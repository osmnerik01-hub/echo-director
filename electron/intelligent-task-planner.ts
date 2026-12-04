export type RequirementCategory='foundation'|'gameplay'|'ai'|'content'|'progression'|'interface'|'audio'|'quality'|'delivery'|'general';

export interface PlannerCapacity {
 contextWindow?:number|null;
 maxOutput?:number|null;
 source:'gateway'|'unknown';
 modelId?:string;
}
export interface PlannedRequirement {
 id:string;
 text:string;
 index:number;
 category:RequirementCategory;
}
export interface PlannedFragment {
 id:string;
 requirementId:string;
 text:string;
}
export interface PlannedTask {
 id:string;
 subGoalId:string;
 title:string;
 prompt:string;
 requirementIds:string[];
 fragments:PlannedFragment[];
 dependsOn:string[];
 estimatedInputTokens:number;
 estimatedOutputTokens:number;
}
export interface PlannedSubGoal {
 id:string;
 title:string;
 category:RequirementCategory;
 requirementIds:string[];
 dependsOn:string[];
 taskIds:string[];
}
export interface CoverageItem {
 requirementId:string;
 text:string;
 covered:boolean;
}
export interface IntelligentPlan {
 originalGoal:string;
 mainGoal:{id:string;title:string;subGoalIds:string[]};
 summary:string;
 requirements:PlannedRequirement[];
 subGoals:PlannedSubGoal[];
 tasks:PlannedTask[];
 order:string[];
 capacity:PlannerCapacity;
 budgets:{inputTokens:number;promptTokens:number;outputTokens:number};
 coverage:CoverageItem[];
 warnings:string[];
 /**false ise kapasite, kapsama veya döngü nedeniyle üretimde kabul edilmemelidir.*/
 acceptable:boolean;
}
export interface OutputCheck {
 coveredRequirementIds:string[];
 missingRequirementIds:string[];
 truncated:boolean;
 malformedJson:boolean;
 ok:boolean;
}

const categoryTitles:Record<RequirementCategory,string>={
 foundation:'Temel sistem ve mimari',
 gameplay:'Oyun mekanikleri',
 ai:'Yapay zekâ ve düşman davranışı',
 content:'Bölüm, seviye ve içerik tasarımı',
 progression:'Yetenek, envanter ve kayıt sistemi',
 interface:'Menü ve arayüz',
 audio:'Ses ve müzik',
 quality:'Test, performans ve kalite',
 delivery:'Derleme, sürüm ve Git',
 general:'Genel gereksinimler'
};
const categoryRank:Record<RequirementCategory,number>={
 foundation:0,gameplay:1,general:1,ai:2,content:3,progression:4,interface:5,audio:6,quality:7,delivery:8
};
const categoryDependencies:Record<RequirementCategory,RequirementCategory[]>={
 foundation:[],
 gameplay:['foundation'],
 general:['foundation'],
 ai:['foundation','gameplay'],
 content:['foundation','gameplay'],
 progression:['foundation','gameplay'],
 interface:['foundation','content','progression'],
 audio:['foundation'],
 quality:['foundation','gameplay','ai','content','progression','interface','audio'],
 delivery:['foundation','gameplay','ai','content','progression','interface','audio','quality']
};
const categoryRules:[RequirementCategory,RegExp][]=[
 ['quality',/(test|testler|testi|doğrulama|kalite|performans|optimizasyon|hata|güvenlik|lint|sağlamlık)/i],
 ['delivery',/(git\b|commit|push|paket|dağıtım|release|yayın|ci\b|sürüm)/i],
 ['audio',/(ses|müzik|sfx|audio|efekt)/i],
 ['interface',/(menü|arayüz|ui\b|hud|ekran)/i],
 ['progression',/(yetenek|envanter|kayıt|skill|inventory|save|xp|seviye sistemi)/i],
 ['ai',/(yapay zekâ|yapay zeka|ai\b|düşman|enemy|boss)/i],
 ['content',/(bölüm|seviye|harita|tasarım|level|map|arena)/i],
 ['gameplay',/(karakter|animasyon|hareket|mekanik|savaş|gameplay|oyun)/i],
 ['foundation',/(altyapı|mimari|kurulum|motor|engine|temel|sistem)/i]
];

const normalize=(value:string)=>value.replace(/\s+/g,' ').trim();
const fold=(value:string)=>normalize(value).toLocaleLowerCase('tr-TR');
const pad=(value:number)=>String(value).padStart(3,'0');
const STAGE_GUARD_RESERVE=160;

export function estimateTokens(text:string):number {
 const length=[...text].length;
 return Math.max(1,Math.ceil(length/4)+Math.ceil(length/100));
}

function unique(values:string[]):string[] {
 const seen=new Set<string>();
 return values.filter(value=>{const key=fold(value);if(!key||seen.has(key))return false;seen.add(key);return true;});
}

function splitAnd(value:string):string[] {
 return value.split(/\s+ve\s+/i).map(item=>item.replace(/^ve\s+/i,'').trim()).filter(Boolean);
}

function splitList(clause:string):string[] {
 const parts=clause.split(/[,;]/).map(item=>item.trim()).filter(Boolean);
 if(parts.length>=2&&clause.length>40)return unique(parts.flatMap(splitAnd));
 const ands=splitAnd(clause);
 if(ands.length>=2&&clause.length>40)return unique(ands);
 return [clause.trim()].filter(Boolean);
}

/** Kod bloklarını bütün korur; diğer metinde satır/cümle/listeleri ayırır. */
function extractionUnits(text:string):string[] {
 return splitFencedBlocks(text).flatMap(part=>part.startsWith('`')?[part]:part.split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
}

/** Orijinal metni değiştirmeden cümle, madde ve liste birimlerine ayırır. */
export function extractRequirements(goal:string):PlannedRequirement[] {
 const clauses:string[]=[];
 for(const chunk of extractionUnits(goal)){
  const clean=chunk.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim();
  if(!clean)continue;
  if(clean.startsWith('```')){clauses.push(clean);continue;}
  const sentences=clean.split(/(?<=[.!?;])\s+/).map(item=>item.trim()).filter(Boolean);
  for(const sentence of sentences)clauses.push(...splitList(sentence));
 }
 return unique(clauses).map((text,index)=>({
  id:'REQ-'+pad(index+1),
  text,
  index:index+1,
  category:classifyRequirement(text)
 }));
}

export function classifyRequirement(text:string):RequirementCategory {
 for(const [category,pattern] of categoryRules)if(pattern.test(text))return category;
 return 'general';
}

function splitSentences(text:string):string[] {
 const sentences=text.split(/(?<=[.!?;])\s+/).map(item=>item.trim()).filter(Boolean);
 return sentences.length>1?sentences:[text];
}

function splitWords(text:string,budget:number):string[] {
 const words=text.split(/\s+/).filter(Boolean);
 const fragments:string[]=[];
 let current='';
 for(const word of words){
  const candidate=current?current+' '+word:word;
  if(current&&estimateTokens(candidate)>budget){fragments.push(current);current=word;}
  else current=candidate;
 }
 if(current)fragments.push(current);
 return fragments;
}

/** Üç veya daha fazla backtick'li blokları, kendi kapanış fence'iyle bütün olarak ayırır. */
function splitFencedBlocks(text:string):string[] {
 const parts:string[]=[],pattern=/(`{3,})([^\r\n]*)\r?\n([\s\S]*?)\r?\n\1+(?=[ \t]*(?:\r?\n|$))/g;
 let last=0,match:RegExpExecArray|null;
 while((match=pattern.exec(text))){
  const before=text.slice(last,match.index).trim();
  if(before)parts.push(before);
  parts.push(match[0].trim());last=match.index+match[0].length;
 }
 const after=text.slice(last).trim();
 if(after)parts.push(after);
 return parts;
}

function codeParts(block:string):{fence:string;language:string;body:string[]}|null {
 const lines=block.split(/\r?\n/);
 const opening=lines[0]?.trim()??'';
 const match=/^(`{3,})/.exec(opening);
 if(!match)return null;
 const fence=match[1]!;
 const language=opening.slice(fence.length).trim(),body:string[]=[];
 for(const line of lines.slice(1)){
  const closing=line.trim();
  if(/^`+$/.test(closing)&&closing.length>=fence.length)continue;
  body.push(line);
 }
 return {fence,language,body};
}

/** Satır sonrası süslü parantez/köşeli parantez/parantez dengesini döndürür. */
function scanDepths(lines:string[]):number[] {
 let depth=0,inString=false,quote='',escaped=false,blockComment=false;
 return lines.map(line=>{
  for(let index=0;index<line.length;index++){
   const char=line[index]!;
   if(blockComment){if(char==='*'&&line[index+1]==='/'){blockComment=false;index++;}continue;}
   if(inString){
    if(escaped){escaped=false;continue;}
    if(char==='\\'){escaped=true;continue;}
    if(char===quote)inString=false;
    continue;
   }
   if(char==='/'&&line[index+1]==='/')break;
   if(char==='/'&&line[index+1]==='*'){blockComment=true;index++;continue;}
   if(char==='"'||char==="'"||char==='`'){inString=true;quote=char;continue;}
   if(char==='{'||char==='['||char==='(')depth++;
   else if(char==='}'||char===']'||char===')')depth=Math.max(0,depth-1);
  }
  return depth;
 });
}

/** Kod bloklarını yalnızca dengeli sınırlarda böler; kapanmamış blok üretmez. */
function splitCodeBlock(block:string,budget:number):string[] {
 const parsed=codeParts(block);
 if(!parsed)return [block];
 if(estimateTokens(block)<=budget)return [block];
 const body=parsed.body.filter(line=>line.trim().length>0);
 const depths=scanDepths(body),units:string[][]=[];
 let unit:string[]=[];
 for(const [index,line] of body.entries()){
  unit.push(line);
  if(depths[index]===0){units.push(unit);unit=[];}
 }
 if(unit.length)units.push(unit);
 const chunks:string[][]=[];
 let current:string[]=[];
 for(const item of units){
  const candidate=[...current,...item];
  const rendered=parsed.fence+parsed.language+'\n'+candidate.join('\n')+'\n'+parsed.fence;
  if(current.length>0&&estimateTokens(rendered)>budget){chunks.push(current);current=[...item];}
  else current=candidate;
 }
 if(current.length)chunks.push(current);
 return chunks.map(lines=>parsed.fence+parsed.language+'\n'+lines.join('\n')+'\n'+parsed.fence);
}

/** Mantıksal birimler: kod blokları bölünmez, diğer metinler cümle/madde bazında ayrılır. */
export function logicalUnits(text:string):string[] {
 const parts=splitFencedBlocks(text);
 if(parts.some(part=>part.startsWith('`')))return parts.flatMap(part=>part.startsWith('`')?[part]:splitSentences(part));
 const lines=text.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
 const bullets=lines.filter(line=>/^(?:[-*•]|\d+[.)])\s*/.test(line));
 if(bullets.length>1)return bullets;
 const sentences=splitSentences(text);
 if(sentences.length>1)return sentences;
 const commas=text.split(',').map(item=>item.trim()).filter(Boolean);
 return commas.length>1?commas:[text];
}

/** Kod bloklarında kapanış fence tekrarlandığı için gövde satırları karşılaştırılır. */
export function requirementUnits(requirement:{text:string}):string[] {
 return logicalUnits(requirement.text).flatMap(unit=>codeParts(unit)?.body.map(line=>line.trim()).filter(Boolean)??[unit]);
}

/** Kod bloklarını ve cümleleri koruyarak, deterministik olarak kapasiteye sığar parçalar üretir. */
export function splitRequirementText(text:string,budget:number):string[] {
 if(estimateTokens(text)<=budget)return [text];
 const fragments:string[]=[];
 for(const unit of logicalUnits(text)){
  const candidate=unit.startsWith('`')?unit:normalize(unit);
  if(!candidate)continue;
  if(estimateTokens(candidate)<=budget){fragments.push(candidate);continue;}
  if(candidate.startsWith('`')){fragments.push(...splitCodeBlock(candidate,budget));continue;}
  fragments.push(...splitWords(candidate,budget));
 }
 return fragments.length>0?fragments:[text];
}

function resolveBudgets(capacity:PlannerCapacity):{inputTokens:number;promptTokens:number;outputTokens:number} {
 const context=typeof capacity.contextWindow==='number'&&capacity.contextWindow>0?capacity.contextWindow:null;
 const output=typeof capacity.maxOutput==='number'&&capacity.maxOutput>0?capacity.maxOutput:null;
 const inputTokens=context?Math.min(context,Math.max(256,Math.floor(context*0.55))):4000;
 return {
  inputTokens,
  promptTokens:Math.max(64,inputTokens-STAGE_GUARD_RESERVE),
  outputTokens:output?Math.min(output,Math.max(64,Math.floor(output*0.4))):1000
 };
}

function summaryOf(goal:string):string {
 const first=normalize(goal).split(/(?<=[.!?])\s+/)[0]??normalize(goal);
 return first.length>180?first.slice(0,177)+'...':first;
}

function goalForPrompt(plan:{originalGoal:string},inputBudget:number):{text:string;isOriginal:boolean} {
 if(estimateTokens(plan.originalGoal)<=Math.floor(inputBudget*0.4))return {text:plan.originalGoal,isOriginal:true};
 const maxChars=Math.max(120,Math.floor(inputBudget*0.4)*4);
 return {text:plan.originalGoal.slice(0,maxChars)+'…',isOriginal:false};
}

function buildPrompt(plan:{originalGoal:string;mainGoal:{id:string;subGoalIds:string[]}},subGoal:PlannedSubGoal,requirement:PlannedRequirement,fragment:string,part:number,total:number,dependsOn:string[],inputBudget:number):string {
 const goal=goalForPrompt(plan,inputBudget);
 const lines:string[]=[];
 lines.push(goal.isOriginal?'ANA HEDEF (orijinal kullanıcı isteği; değiştirilmeden saklanır):':'ANA HEDEF KISA YÖNLENDİRME (orijinal metnin başlangıcı; tam metin planda, görevlerde ve bağlam kaydındadır):');
 lines.push(goal.text);
 lines.push('ANA HEDEF KİMLİĞİ: '+plan.mainGoal.id+' → '+plan.mainGoal.subGoalIds.join(', '));
 lines.push('');
 lines.push('ALT HEDEF: '+subGoal.title+' ('+subGoal.id+')');
 lines.push('GÖREV: '+fragment);
 lines.push('KAYNAK GEREKSİNİM: '+requirement.id+' — bu parçanın tam metni GÖREV alanındadır; bütün parçalar plan ve bağlam kaydındadır.');
 if(dependsOn.length>0)lines.push('BAĞIMLILIKLAR: '+dependsOn.join(', '));
 if(total>1)lines.push('PARÇA: '+part+'/'+total);
 lines.push('');
 lines.push('KABUL KRİTERLERİ:');
 lines.push('- Görev kendi başına anlaşılır ve uygulanabilir olmalı.');
 lines.push('- GÖREV metnindeki her öğe korunmalı; parçalar birleştiğinde kaynak gereksinim eksiksiz geri üretilmeli.');
 lines.push('- Kod blokları, bağımlılıklar ve teknik kararlar mantıksal bütünlük içinde kalmalı.');
 lines.push('- Çıktı kesik, eksik/bozuk JSON veya yarım kod blokuysa görev başarılı sayılmaz.');
 const compact:string[]=[];
 for(const line of lines){
  if(line===''&&compact.at(-1)==='')continue;
  compact.push(line);
 }
 return compact.join('\n');
}

function dependenciesFor(category:RequirementCategory,subGoals:PlannedSubGoal[]):string[] {
 const wanted=categoryDependencies[category];
 return subGoals.filter(subGoal=>wanted.includes(subGoal.category)).map(subGoal=>subGoal.id);
}

function topologicalOrder(tasks:PlannedTask[]):{order:string[];cycle:boolean} {
 const byId=new Map(tasks.map(task=>[task.id,task]));
 const done=new Set<string>();
 const order:string[]=[];
 let remaining=tasks.slice();
 let cycle=false;
 while(remaining.length>0){
  const ready=remaining.filter(task=>task.dependsOn.every(id=>done.has(id)||!byId.has(id)));
  if(ready.length===0){cycle=true;order.push(...remaining.map(task=>task.id));break;}
  for(const task of ready){if(!done.has(task.id)){order.push(task.id);done.add(task.id);}}
  remaining=remaining.filter(task=>!done.has(task.id));
 }
 return {order,cycle};
}

export function requirementCovered(requirement:PlannedRequirement,text:string):boolean {
 const haystack=fold(text);
 return requirementUnits(requirement).every(unit=>{
  const needle=fold(unit);
  return needle.length===0||haystack.includes(needle);
 });
}

export function coverageReport(plan:IntelligentPlan):CoverageItem[] {
 const text=plan.tasks.flatMap(task=>task.fragments.map(fragment=>fragment.text)).join(' ');
 return plan.requirements.map(requirement=>({requirementId:requirement.id,text:requirement.text,covered:requirementCovered(requirement,text)}));
}

function closingQuote(text:string,start:number,quote:string):number {
 let escaped=false;
 for(let index=start+1;index<text.length;index++){
  const char=text[index]!;
  if(escaped){escaped=false;continue;}
  if(char==='\\'){escaped=true;continue;}
  if(char===quote)return index;
 }
 return -1;
}
function delimiterState(output:string):{brace:number;bracket:number;inString:boolean;extraClosers:number} {
 let brace=0,bracket=0,inString=false,escaped=false,extraClosers=0,blockComment=false;
 for(let index=0;index<output.length;index++){
  const char=output[index]!;
  if(blockComment){if(char==='*'&&output[index+1]==='/'){blockComment=false;index++;}continue;}
  if(inString){
   if(escaped){escaped=false;continue;}
   if(char==='\\'){escaped=true;continue;}
   if(char==='"')inString=false;
   continue;
  }
  if(char==='/'&&output[index+1]==='/'){while(index<output.length&&output[index]!=='\n')index++;continue;}
  if(char==='/'&&output[index+1]==='*'){blockComment=true;index++;continue;}
  if(char==='`'){
   // Markdown fence runners are delimiters, not template-literal strings.
   let run=1;while(output[index+run]==='`')run++;
   if(run>=3){index+=run-1;continue;}
  }
  if(char==="'"||char==='`'){
   // Prose apostrophes are not string delimiters; only paired quotes are.
   const closing=closingQuote(output,index,char);
   if(closing>=0)index=closing;
   continue;
  }
  if(char==='"'){inString=true;continue;}
  if(char==='{')brace++;
  else if(char==='}'){if(brace===0)extraClosers++;else brace--;}
  else if(char==='[')bracket++;
  else if(char===']'){if(bracket===0)extraClosers++;else bracket--;}
 }
 return {brace,bracket,inString,extraClosers};
}

function jsonCandidates(output:string):string[] {
 const candidates:string[]=[];
 for(const block of splitFencedBlocks(output)){
  const parsed=codeParts(block);
  if(!parsed)continue;
  const body=parsed.body.join('\n').trim();
  if(body.startsWith('{')||body.startsWith('['))candidates.push(body);
 }
 const prose=splitFencedBlocks(output).filter(block=>!block.startsWith('`')).join('\n');
 for(let start=0;start<prose.length;start++){
  const opening=prose[start];
  if(opening!=='{'&&opening!=='[')continue;
  const closing=opening==='{'?'}':']';
  let depth=0,inString=false,escaped=false,quote='';
  for(let index=start;index<prose.length;index++){
   const char=prose[index]!;
   if(inString){
    if(escaped){escaped=false;continue;}
    if(char==='\\'){escaped=true;continue;}
    if(char===quote)inString=false;
    continue;
   }
   if(char==='"'||char==="'"){inString=true;quote=char;continue;}
   if(char===opening)depth++;
   else if(char===closing){
    depth--;
    if(depth===0){
     const candidate=prose.slice(start,index+1);
     if(opening==='['||candidate.includes(':'))candidates.push(candidate);
     break;
    }
   }
  }
 }
 return [...new Set(candidates)];
}

function hasMalformedJson(output:string):boolean {
 return jsonCandidates(output).some(candidate=>{try{JSON.parse(candidate);return false;}catch{return true;}});
}

/** Çıktı kesilmesi, kapanmamış kod/JSON blokları ve eksik gereksinimleri denetler. */
export function verifyTaskOutput(plan:IntelligentPlan,taskId:string,output:string,coveredFragmentIds?:string[]):OutputCheck {
 const task=plan.tasks.find(item=>item.id===taskId);
 if(!task)throw Error('Bilinmeyen görev: '+taskId);
 const haystack=fold(output),coveredSet=new Set<string>(),missingSet=new Set<string>();
 const verified=coveredFragmentIds?new Set(coveredFragmentIds):undefined;
 for(const fragment of task.fragments){
  const covered=verified?verified.has(fragment.id):requirementUnits({text:fragment.text}).every(unit=>{
   const needle=fold(unit);return needle.length===0||haystack.includes(needle);
  });
  (covered?coveredSet:missingSet).add(fragment.requirementId);
 }
 for(const id of missingSet)coveredSet.delete(id);
 const covered=[...coveredSet],missing=[...missingSet];
 const backticks=(output.match(/```/g)??[]).length;
 const delimiters=delimiterState(output);
 const malformedJson=hasMalformedJson(output)||delimiters.extraClosers>0;
 const truncated=backticks%2!==0||delimiters.brace>0||delimiters.bracket>0||delimiters.inString;
 return {coveredRequirementIds:covered,missingRequirementIds:missing,truncated,malformedJson,ok:missing.length===0&&!truncated&&!malformedJson};
}

function makeTask(plan:{originalGoal:string;mainGoal:{id:string;subGoalIds:string[]}},subGoal:PlannedSubGoal,requirement:PlannedRequirement,fragment:string,fragmentIndex:number,fragmentCount:number,budgets:{promptTokens:number;outputTokens:number},dependsOn:string[],id:string):PlannedTask {
 const prompt=buildPrompt(plan,subGoal,requirement,fragment,fragmentIndex+1,fragmentCount,dependsOn,budgets.promptTokens);
 return {
  id,
  subGoalId:subGoal.id,
  title:fragmentCount>1?requirement.text.slice(0,60)+' · '+String(fragmentIndex+1):requirement.text.slice(0,120),
  prompt,
  requirementIds:[requirement.id],
  fragments:[{id:requirement.id+'-F'+(fragmentIndex+1),requirementId:requirement.id,text:fragment}],
  dependsOn,
  estimatedInputTokens:estimateTokens(prompt),
  estimatedOutputTokens:Math.max(1,estimateTokens(fragment)+64)
 };
}

/**
 * Kullanıcı isteğini yerel, deterministik olarak analiz eder. Model çağrısı yapmaz;
 * Gateway kapasitesi verilirse görevleri bu kapasiteye göre ölçekler.
 */
export function planIntelligentTasks(goal:string,capacity:PlannerCapacity={source:'unknown'}):IntelligentPlan {
 const originalGoal=goal;
 if(!originalGoal.trim())throw Error('Geliştirme isteği boş olamaz.');
 const requirements=extractRequirements(originalGoal);
 const budgets=resolveBudgets(capacity);
 const warnings:string[]=[];
 if(capacity.source==='unknown')warnings.push('Gateway kapasitesi bilinmiyor; muhafazakâr yerel bütçe kullanıldı.');
 const grouped=new Map<RequirementCategory,PlannedRequirement[]>();
 for(const requirement of requirements){
  const list=grouped.get(requirement.category)??[];
  list.push(requirement);
  grouped.set(requirement.category,list);
 }
 const categories=[...grouped.keys()].sort((a,b)=>categoryRank[a]-categoryRank[b]);
 const subGoals:PlannedSubGoal[]=categories.map((category,index)=>{
  const items=grouped.get(category)??[];
  return {
   id:'SG-'+pad(index+1),
   title:categoryTitles[category],
   category,
   requirementIds:items.map(item=>item.id),
   dependsOn:[],
   taskIds:[]
  };
 });
 for(const subGoal of subGoals)subGoal.dependsOn=dependenciesFor(subGoal.category,subGoals);
 const tasks:PlannedTask[]=[];
 const mainGoal={id:'MAIN',title:summaryOf(originalGoal),subGoalIds:subGoals.map(subGoal=>subGoal.id)};
 const base={originalGoal,mainGoal,summary:mainGoal.title};
 let fragmentBudget=Math.max(32,Math.min(budgets.promptTokens-180,budgets.outputTokens-64));
 for(const subGoal of subGoals){
  const requirementsForGoal=requirements.filter(requirement=>subGoal.requirementIds.includes(requirement.id));
  for(const requirement of requirementsForGoal){
   let fragments=splitRequirementText(requirement.text,fragmentBudget);
   let previous=tasks.filter(task=>task.subGoalId===subGoal.id).at(-1);
   let inherited=subGoal.dependsOn.flatMap(parentId=>tasks.filter(task=>task.subGoalId===parentId).map(task=>task.id));
   let dependsOn=[...new Set([...inherited,...(previous?[previous.id]:[])])];
   let attempts=0;
   while(attempts<4){
    const made=fragments.map((fragment,index)=>makeTask(base,subGoal,requirement,fragment,index,fragments.length,budgets,dependsOn,'TASK-'+pad(tasks.length+index+1)));
    if(made.every(task=>task.estimatedInputTokens<=budgets.promptTokens&&task.estimatedOutputTokens<=budgets.outputTokens)){
     for(const task of made){tasks.push(task);subGoal.taskIds.push(task.id);}
     previous=tasks.at(-1);
     break;
    }
    attempts+=1;
    fragmentBudget=Math.max(32,Math.floor(fragmentBudget*0.75));
    fragments=splitRequirementText(requirement.text,fragmentBudget);
    inherited=subGoal.dependsOn.flatMap(parentId=>tasks.filter(task=>task.subGoalId===parentId).map(task=>task.id));
    dependsOn=[...new Set([...inherited,...(previous?[previous.id]:[])])];
   }
   if(attempts>=4)warnings.push(requirement.id+'prompt kapasiteye sığmadı; görev elle denetlenmeli.');
   if(fragments.length>1)warnings.push(requirement.id+' kapasiteye sığması için '+fragments.length+' parçaya bölündü.');
   if(fragments.some(fragment=>estimateTokens(fragment)>fragmentBudget))warnings.push(requirement.id+' mantıksal birimi bölünemedi; kapasite aşıldı.');
    if(fragments.some(fragment=>{
     const backticks=(fragment.match(/```/g)??[]).length,delimiters=delimiterState(fragment);
     return backticks%2!==0||delimiters.brace>0||delimiters.bracket>0||delimiters.inString||delimiters.extraClosers>0;
    }))warnings.push(requirement.id+' kod bloğu dengeli sınırda bölünemedi; kapasite aşıldı.');
  }
 }
 const {order,cycle}=topologicalOrder(tasks);
 if(cycle)warnings.push('Görev bağımlılıklarında döngü tespit edildi; sıra güvenli değil.');
 const plan:IntelligentPlan={originalGoal,mainGoal,summary:mainGoal.title,requirements,subGoals,tasks,order,capacity,budgets,coverage:[],warnings,acceptable:false};
 plan.coverage=coverageReport(plan);
 if(plan.coverage.some(item=>!item.covered))warnings.push('Bazı gereksinimler parçalardan tam olarak geri üretilemedi; plan kabul edilmemeli.');
 plan.acceptable=!cycle&&plan.coverage.every(item=>item.covered)&&!warnings.some(warning=>/kapasite aşıldı|prompt kapasiteye sığmadı/.test(warning));
 return plan;
}
