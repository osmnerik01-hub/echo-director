import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';

const require=createRequire(import.meta.url);
const {resolveBootstrap}=require('../bootstrap-root.cjs') as {resolveBootstrap:(dir:string,smoke?:string,dev?:boolean)=>{root:string;entry:string}};
const temporary:string[]=[];
afterEach(()=>{for(const root of temporary.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function candidate(){
 const root=path.join(os.tmpdir(),'ed-bootstrap-'+randomUUID());
 fs.mkdirSync(path.join(root,'dist-electron','electron'),{recursive:true});
 fs.writeFileSync(path.join(root,'dist-electron','electron','main.js'),'');
 temporary.push(root);
 return root;
}

it('uses a valid repair candidate only outside development mode',()=>{
 const source=path.resolve('.'),smoke=candidate();
 expect(resolveBootstrap(source,smoke,false).root).toBe(smoke);
 expect(resolveBootstrap(source,smoke,true).root).toBe(source);
 expect(resolveBootstrap(source,'relative/path',false).root).toBe(source);
 expect(resolveBootstrap(source,path.join(smoke,'missing'),false).root).toBe(source);
});
