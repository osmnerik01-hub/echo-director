import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {expect,it} from 'vitest';
import {developmentProjectContext} from '../electron/development-context';
import {seedMemory} from '../electron/memory';
import {digest} from '../electron/workspace';
import type {Task} from '../src/shared';

it('reuses current source references and flags changed findings before coding',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echo-development-context-'));
 const current=path.join(root,'index.html'),changed=path.join(root,'catalog.ts');
 try{
  await fs.writeFile(current,'existing page');await fs.writeFile(changed,'changed');
  const memory=seedMemory(root);
  memory.discussionSummary='Use the catalog contract';
  memory.discussionAnalyses={analysis:{key:'fixture',text:memory.discussionSummary,refs:[{path:'index.html',line:1},{path:'catalog.ts',line:1}]}};
  memory.discussionFiles={'index.html':digest('existing page'),'catalog.ts':digest('old')};
  const result=await developmentProjectContext(root,{} as Task,undefined,memory);
  expect(result).toContain('"entryHints":["index.html"]');
  expect(result).toContain('"checkedReferences":[{"path":"index.html","line":1}]');
  expect(result).toContain('"changedOrUnavailableReferences":["catalog.ts"]');
 }finally{await fs.unlink(current);await fs.unlink(changed);await fs.rmdir(root);}
});
