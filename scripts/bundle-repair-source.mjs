import fs from 'node:fs';import path from 'node:path';
/** Ship Director source/toolchain locally. No user project, credentials or state enter this bundle. */
export function bundleRepairSource(root,app){
 const target=path.join(app,'repair-source');fs.mkdirSync(target,{recursive:true});
 for(const entry of ['electron','src','tests','scripts','package.json','package-lock.json','tsconfig.json','tsconfig.electron.json','tsconfig.node.json','vite.config.ts','vitest.config.ts','index.html','bootstrap.cjs','bootstrap-root.cjs']){const from=path.join(root,entry);if(fs.existsSync(from))fs.cpSync(from,path.join(target,entry),{recursive:true});}
 fs.cpSync(path.join(root,'node_modules'),path.join(target,'node_modules'),{recursive:true,filter:source=>{const relative=path.relative(path.join(root,'node_modules'),source);return relative!=='electron'&&!relative.startsWith('electron'+path.sep);}});
}
