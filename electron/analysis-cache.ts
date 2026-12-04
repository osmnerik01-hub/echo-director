import type {ProjectMemory} from '../src/shared.js';import {inventory,digest} from './workspace.js';
function discussionContext(memory:ProjectMemory,files:Record<string,string>){
 const report=Object.values(memory.discussionAnalyses??{}).find(item=>item?.text.slice(0,3000)===memory.discussionSummary);
 const summary=report?.text??memory.discussionSummary;
 const reviewed=memory.discussionFiles;
 if(!summary?.trim()||!reviewed||!Object.keys(reviewed).length)return undefined;
 const stale=Object.keys(reviewed).filter(file=>reviewed[file]!==files[file]);
 const unchanged=Object.keys(reviewed).length-stale.length;
 if(!unchanged)return undefined;
 return {
  summary:compactModelText(summary,4500),
  unchanged,
  changedOrRemoved:stale.slice(0,40),
  changedOrRemovedCount:stale.length,
  references:(report?.refs??[]).filter(ref=>reviewed[ref.path]&&reviewed[ref.path]===files[ref.path]).slice(0,20)
 };
}
export function localAnalysisContext(directory:string,memory:ProjectMemory){
 const files=inventory(directory),before=memory.analysisFiles;
 const added=Object.keys(files).filter(file=>!before||!(file in before)),modified=Object.keys(files).filter(file=>before&&file in before&&before[file]!==files[file]),deleted=Object.keys(before??{}).filter(file=>!(file in files));
 return {files,sourceDigest:digest(JSON.stringify(files)),context:{mode:before?'incremental':'initial',discussion:discussionContext(memory,files),previousSummary:memory.analysisSummary??'',previousAnalysisAt:memory.analysisAt,sourceDigest:digest(JSON.stringify(files)),fileCount:Object.keys(files).length,added:added.slice(0,100),modified:modified.slice(0,100),deleted:deleted.slice(0,100),totalChanges:added.length+modified.length+deleted.length,localCheck:'SHA256 comparison performed locally without a model call. Source may be outside Git; publication repository is never used as the source baseline.'}};
}
export function rememberAnalysis(memory:ProjectMemory,files:Record<string,string>,summary:string){memory.analysisFiles={...files};memory.analysisSummary=summary.slice(0,3000);memory.analysisAt=new Date().toISOString();memory.localChanges={added:0,modified:0,deleted:0,checkedAt:memory.analysisAt};}

export function compactModelText(text:string,limit=4000){return text.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\r\n]+/gi,'[image data omitted; inspect the actual image file]').replace(/sourceMappingURL=data:[^\r\n]+/g,'sourceMappingURL=[omitted]').slice(0,limit);}
