import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import postcss from 'postcss';

it('contains long task logs and file paths and scrolls expanded activity within the viewport',()=>{
 const source=readFileSync(new URL('../src/simple-app.tsx',import.meta.url),'utf8');
 expect(source).toMatch(/<details className="one-detail task-activity">\s*<summary>Görev günlüğü ve dosya değişiklikleri<\/summary>/);
 const css=postcss.parse(readFileSync(new URL('../src/dashboard.css',import.meta.url),'utf8'));
 const styles=(selector:string)=>{
  const result:Record<string,string>={};
  css.walkRules(selector,rule=>{rule.walkDecls(decl=>{result[decl.prop]=decl.value;});});
  return result;
 };
 expect(styles('.task-activity')).toMatchObject({'min-width':'0','max-width':'100%','overflow-wrap':'anywhere'});
 expect(styles('.task-activity[open]')).toMatchObject({'max-height':'min(480px,60vh)',overflow:'auto'});
 expect(styles('.task-activity>ul')).toMatchObject({'white-space':'pre-wrap','padding-left':'20px'});
});
