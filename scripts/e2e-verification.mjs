import fs from 'node:fs';
import path from 'node:path';
import {buildE2EReport,runLocalScenarios} from '../dist-electron/electron/e2e-verification.js';
import {defaultReleaseRunner} from '../dist-electron/electron/release-gate.js';
import {inspectUserRepository} from '../dist-electron/electron/repository-hub.js';
import {git} from '../dist-electron/electron/git.js';
import {redact} from '../dist-electron/electron/store.js';

const root=process.cwd();
const clean=value=>redact(String(value??'').replaceAll(root,'<repo>').replaceAll(root.replaceAll('\\','/'),'<repo>').replace(/\s+/g,' ').trim()).slice(0,2400);
const remoteLabel=value=>String(value??'').split(/[\\/]/).filter(Boolean).at(-1)?.replace(/\.git$/i,'')??'<remote>';
const smokeScripts=[
 'scripts/smoke-dashboard.mjs',
 'scripts/smoke-chat-ideas.mjs',
 'scripts/smoke-runner.mjs',
 'scripts/smoke-chatgpt-plan.mjs',
 'scripts/smoke-preview-layout.mjs',
 'scripts/smoke-e2e-panel.mjs'
];

async function realAppEvidence(){
 const started=Date.now(),results=[];
 for(const script of smokeScripts){
  const result=await defaultReleaseRunner('node',[script],root);
  results.push({
   script,ok:result.code===0,
   detail:clean(result.code===0?(result.stdout||result.stderr||'çıktı yok'):(result.stderr||result.stdout||'çıktı yok'))
  });
 }
 const passed=results.filter(item=>item.ok).length;
 return {
  ok:passed===results.length,
  detail:`${passed}/${results.length} Electron smoke doğrulaması geçti.`+
   (passed===results.length?'':` Başarısız: ${results.filter(item=>!item.ok).map(item=>item.script).join(', ')}.`),
  source:`smoke-fixture: ${results.map(item=>`${item.script} [${item.ok?'PASS':'FAIL'}] ${item.detail}`).join(' | ')}`,
  durationMs:Date.now()-started
 };
}

function releaseVerificationEvidence(gate){
 const steps=gate?.verification?.steps??[];
 const ok=steps.length===8&&steps.every(step=>step.ok)&&Boolean(gate?.verification?.package);
 return {
  ok,
  detail:ok?`${gate.verification.package} · 8/8 zorunlu adım`:
   `Yayın kapısı kaydı eksik: ${steps.filter(step=>step.ok).length}/8 adım`,
  source:'release-gate: zorunlu 8 adım kaydı',
  durationMs:0
 };
}

async function gitEvidence(gate){
 const info=await inspectUserRepository(root);
 const commit=gate?.commit,push=gate?.push;
 let upstreamHead;
 try{if(info.upstream)upstreamHead=(await git(root,['rev-parse','--verify',`refs/remotes/${info.upstream}`])).stdout.trim();}catch{}
 const synced=Boolean(info.head&&upstreamHead&&info.head===upstreamHead&&info.behind===0&&info.ahead===0);
 const commitOk=Boolean(info.head&&(synced||commit?.hash&&['committed','pushed'].includes(gate?.status)&&info.head===commit.hash));
 const pushOk=Boolean(synced&&info.branch&&info.remote&&(!push||push.branch===info.branch&&push.remote===info.remote));
 return {
  commit:{
   ok:commitOk,
   detail:commit?`${String(commit.hash).slice(0,8)} · ${commit.branch??info.branch??'dal yok'} · ${commit.files?.length??0} onaylı dosya`:
    (info.head?`${info.head.slice(0,8)} · ${info.branch??'dal yok'} · upstream ile eşit`:'Commit kaydı yok.'),
   source:'release-gate: commit kaydı + git HEAD/upstream',
   durationMs:0
  },
  push:{
   ok:pushOk,
   detail:push?`${push.branch} → ${remoteLabel(push.remote)}${synced?' · HEAD upstream ile eşit':''}`:
    (synced?`${info.branch} → ${remoteLabel(info.remote)} · HEAD upstream ile eşit`:'Upstream ile eşleşen push kaydı yok.'),
   source:'git: upstream/ref durumu + release-gate kaydı (varsa)',
   durationMs:0
  }
 };
}

const required=['dist-electron/electron/e2e-verification.js','dist','dist-electron'];
for(const entry of required)if(!fs.existsSync(path.join(root,entry)))throw Error('Önce npm run build çalıştırılmalı; eksik: '+entry);

const stateFile=path.join(root,'.git','echo-director-release-gate.json');
let gate;
try{gate=JSON.parse(fs.readFileSync(stateFile,'utf8'));}catch{}
const local=await runLocalScenarios();
const [realApp,gitEvidenceResult]=await Promise.all([realAppEvidence(),gitEvidence(gate)]);
const report=buildE2EReport({
 local,realApp,
 releaseVerification:releaseVerificationEvidence(gate),
 gitCommit:gitEvidenceResult.commit,
 gitPush:gitEvidenceResult.push
});
const reportPath=path.join(root,'.git','release-gate','e2e-v0.7.json');
fs.mkdirSync(path.dirname(reportPath),{recursive:true});
fs.writeFileSync(reportPath,JSON.stringify(report,null,2));

console.log(JSON.stringify({
 reportPath:path.relative(root,reportPath),
 acceptable:report.acceptable,
 scenarios:`${report.scenarios.filter(item=>item.ok).length}/${report.scenarios.length}`,
 failed:report.scenarios.filter(item=>!item.ok).map(item=>({id:item.id,detail:clean(item.detail)})),
 flow:`${report.flow?.filter(item=>item.ok).length??0}/${report.flow?.length??0}`,
 flowFailed:report.flow?.filter(item=>!item.ok).map(item=>({id:item.id,detail:item.detail}))??[],
 metrics:report.metrics
},null,2));
if(!report.acceptable)process.exitCode=1;
