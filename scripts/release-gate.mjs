import path from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.cwd(),modulePath=path.join(root,'dist-electron','electron','release-gate.js');
const {ReleaseGate}=await import(pathToFileURL(modulePath).href);
const gate=new ReleaseGate(root,{
 stateFile:path.join(root,'.git','echo-director-release-gate.json'),
 reportDir:path.join(root,'.git','release-gate')
});
const [command,...args]=process.argv.slice(2);
const brief=state=>({
 status:state.status,
 progress:state.progress,
 packageId:state.verification?.packageId,
 steps:state.verification?.steps.map(step=>({id:step.id,ok:step.ok,detail:step.detail})),
 candidates:state.verification?.candidates,
 excluded:state.verification?.excluded,
 reportPath:state.verification?.reportPath,
 commit:state.commit?.hash,
 push:state.push?.remote,
 error:state.error
});
if(command==='status'){
 console.log(JSON.stringify(brief(gate.snapshot()),null,2));
}else if(command==='verify'){
 const packageId=args[0],message=args.slice(1).join(' ').trim()||packageId;
 if(!packageId)throw Error('Kullanım: node scripts/release-gate.mjs verify <package-id> <commit message>');
 const state=await gate.verify({packageId,package:message});
 console.log(JSON.stringify(brief(state),null,2));
 if(state.status!=='verified')process.exitCode=1;
}else if(command==='commit'){
 const message=args[0],files=args.slice(1);
 if(!message||!files.length)throw Error('Kullanım: node scripts/release-gate.mjs commit <message> <file> [file...]');
 const state=await gate.commit({message,files});
 console.log(JSON.stringify(brief(state),null,2));
 if(state.status!=='committed'&&state.status!=='pushed')process.exitCode=1;
}else if(command==='push'){
 const state=await gate.push();
 console.log(JSON.stringify(brief(state),null,2));
 if(state.status!=='pushed')process.exitCode=1;
}else{
 throw Error('Kullanım: verify | commit | push | status');
}
