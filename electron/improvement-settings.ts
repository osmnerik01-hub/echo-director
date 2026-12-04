import path from 'node:path';import {readHealingJson,writeHealingJson} from './healing-io.js';
import type {Store} from './store.js';
/** Enables a user-requested mode at startup, never edits a running Store from another process. */
export function consumeImprovementRequest(root:string,store:Store){
 const file=path.join(root,'.self-heal/enable-improvement-once.json'),request=readHealingJson<{enabled?:boolean}>(file,{});
 if(!request.enabled)return;store.state.settings.selfImprovementEnabled=true;store.save();writeHealingJson(file,{enabled:false,appliedAt:new Date().toISOString()});
}
