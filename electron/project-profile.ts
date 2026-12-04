import fs from 'node:fs';
import path from 'node:path';
import type { ProjectProfile,TestPlan,PlannedCommand } from '../src/shared.js';
import { digest,safePath } from './workspace.js';
export function inspectProject(directory:string,depth=0):ProjectProfile {
 const entries=fs.readdirSync(directory,{withFileTypes:true}),names=entries.map(e=>e.name),has=(name:string)=>names.includes(name),kinds:string[]=[],markers:string[]=[],warnings:string[]=[];
 const add=(kind:string,files:string[])=>{const found=files.filter(has);if(found.length){kinds.push(kind);markers.push(...found);}};
 add('Node.js',['package.json']);add('Python',['pyproject.toml','requirements.txt','setup.py','pytest.ini','Pipfile']);add('Rust',['Cargo.toml']);add('Go',['go.mod']);add('C/C++',['CMakeLists.txt','Makefile']);add('Java',['pom.xml','build.gradle','build.gradle.kts']);add('Godot',['project.godot']);add('Unity',['ProjectSettings']);add('PHP',['composer.json']);add('Dart',['pubspec.yaml']);add('Ruby',['Gemfile']);add('Swift',['Package.swift']);
 const dotnet=names.filter(n=>/\.(slnx?|csproj|fsproj|vbproj)$/i.test(n));if(dotnet.length){kinds.push('.NET');markers.push(...dotnet);}if(has('.echo-director.json'))markers.push('.echo-director.json');
 let name=path.basename(directory);if(has('package.json')){try{const pkg=JSON.parse(fs.readFileSync(path.join(directory,'package.json'),'utf8'));if(typeof pkg.name==='string')name=pkg.name;const deps={...pkg.dependencies,...pkg.devDependencies};for(const [dependency,kind] of [['react','React'],['next','Next.js'],['vue','Vue'],['nuxt','Nuxt'],['@angular/core','Angular'],['svelte','Svelte'],['@sveltejs/kit','SvelteKit'],['electron','Electron'],['vite','Vite'],['express','Express'],['@nestjs/core','NestJS'],['three','Three.js'],['pixi.js','PixiJS'],['phaser','Phaser'],['typescript','TypeScript'],['firebase','Firebase'],['firebase-tools','Firebase CLI'],['esbuild','esbuild']])if(deps[dependency])kinds.push(kind);}catch{warnings.push('package.json okunamadı.');}}
 if(has('tsconfig.json')&&!kinds.includes('TypeScript')){kinds.push('TypeScript');markers.push('tsconfig.json');}
 const pythonManifests=['pyproject.toml','requirements.txt'].filter(has).map(file=>fs.readFileSync(path.join(directory,file),'utf8')).join('\n');for(const [token,kind] of [['django','Django'],['fastapi','FastAPI'],['flask','Flask'],['torch','PyTorch'],['tensorflow','TensorFlow'],['pygame','Pygame']])if(new RegExp('\\b'+token+'\\b','i').test(pythonManifests))kinds.push(kind);
 if(has('pubspec.yaml')&&/flutter:/.test(fs.readFileSync(path.join(directory,'pubspec.yaml'),'utf8')))kinds.push('Flutter');
 const subprojects:NonNullable<ProjectProfile['subprojects']>=[];if(depth===0)for(const entry of entries.filter(e=>e.isDirectory()&&!e.name.startsWith('.')&&!['node_modules','vendor','dist','build','target','bin','obj','release','Library','venv'].includes(e.name)).slice(0,30)){const child=path.join(directory,entry.name);let files:string[];try{files=fs.readdirSync(child);}catch{warnings.push('Alt klasör okunamadı: '+entry.name);continue;}if(files.some(file=>/^(package.json|pyproject.toml|requirements.txt|Cargo.toml|go.mod|pom.xml|pubspec.yaml|composer.json)$|\.(csproj|fsproj|vbproj)$/i.test(file))){const profile=inspectProject(child,1);subprojects.push({path:entry.name,kinds:profile.kinds});}}
 if(!kinds.length)kinds.push(subprojects.length?'Çoklu proje':'Genel proje');
 return {name,kinds,markers,warnings,subprojects,visualCapture:has('project.godot')||has('ProjectSettings')?'Projenin kendi görsel test araçları gerekir.':'Görsel kontroller yalnızca proje yapılandırmışsa çalıştırılır.'};
}
export function discoverProjectPlan(directory:string,depth=0):TestPlan {
 const profile=inspectProject(directory,depth),read=(name:string)=>fs.readFileSync(path.join(directory,name),'utf8'),has=(name:string)=>fs.existsSync(path.join(directory,name));
 const fingerprint=digest(profile.markers.map(file=>file+'\0'+(fs.statSync(path.join(directory,file)).isFile()?read(file):'directory')).join('\0'));
 const commands:PlannedCommand[]=[];
 const add=(name:string,argv:string[],runtime:'native'|'node'|'npm'='native',kind:'test'|'build'|'check'|'visual'='check')=>commands.push({name,argv,runtime,kind,valid:true,reason:'Seçili projenin dosyalarından keşfedildi.',fingerprint});
 if(has('.echo-director.json')&&(()=>{try{return JSON.parse(read('.echo-director.json')).commands!==undefined;}catch{return true;}})()){
  try{const config=JSON.parse(read('.echo-director.json'));if(!Array.isArray(config.commands)||config.commands.length>16)throw Error('commands en fazla 16 komut içermeli.');for(const command of config.commands){if(typeof command.name!=='string'||!command.name.trim()||!Array.isArray(command.argv)||!command.argv.length||command.argv.length>64||!command.argv.every((arg:unknown)=>typeof arg==='string'&&arg.length>0&&arg.length<4096&&!/[\x00\r\n]/.test(arg))||!['native','node','npm'].includes(command.runtime??'native')||!['test','build','check','visual'].includes(command.kind??'check'))throw Error('Komut adı, argv, runtime veya kind geçersiz.');if(commands.some(c=>c.name===command.name))throw Error('Komut adları benzersiz olmalı.');if(command.cwd!==undefined){if(typeof command.cwd!=='string'||!fs.statSync(safePath(directory,command.cwd)).isDirectory())throw Error('Komut çalışma klasörü geçersiz.');}add(command.name,command.argv,command.runtime??'native',command.kind??'check');commands.at(-1)!.cwd=command.cwd;}}
  catch(error){return {commands:[{name:'Proje doğrulama yapılandırması',argv:[],valid:false,reason:String(error),fingerprint}],fingerprint};}
  return {commands,fingerprint};
 }
 if(has('package.json')){
  let pkg:any;try{pkg=JSON.parse(read('package.json'));}catch{return {commands:[{name:'package.json',argv:[],valid:false,reason:'package.json geçerli JSON değil.',fingerprint}],fingerprint};}
  const scripts=pkg.scripts??{};const buildScript=typeof scripts.build==='string'?'build':Object.keys(scripts).find(key=>/^build:[a-z0-9:_-]+$/i.test(key));
  for(const [script,label,kind] of [['test','Node tests','test'],['build','Production build','build'],['typecheck','Type check','check'],['lint','Lint','check']] as const){
   const selectedScript=script==='build'?(buildScript??script):script;if(typeof scripts[selectedScript]!=='string'||!scripts[selectedScript].trim())continue;
   if(script==='test'&&/echo ["']?Error: no test specified/i.test(scripts[script]))continue;
   const extra=script==='test'&&/\bvitest\b/.test(scripts[script])&&!/\b(run|--run)\b/.test(scripts[script])?['--','--run']:script==='test'&&/\bjest\b/.test(scripts[script])?['--','--watch=false']:[];
   add(label,['npm','run',selectedScript,...extra],'npm',kind);
  }
  if(typeof scripts['test:coverage']==='string'&&scripts['test:coverage'].trim())add('Coverage tests',['npm','run','test:coverage'],'npm','test');
  const browserScript=['test:production','test:e2e','test:browser','e2e'].find(key=>typeof scripts[key]==='string'&&scripts[key].trim());if(browserScript)add('Browser tests',['npm','run',browserScript],'npm','visual');
 }
 if(profile.kinds.includes('Python')){
  const python=has('.venv/Scripts/python.exe')?path.join(directory,'.venv/Scripts/python.exe'):has('.venv/bin/python')?path.join(directory,'.venv/bin/python'):'python';
  const pytest=has('pytest.ini')||has('conftest.py')||['pyproject.toml','requirements.txt'].some(file=>has(file)&&/pytest/i.test(read(file)));
  if(pytest)add('Python tests',[python,'-m','pytest'],'native','test');
  else if(has('tests')&&fs.statSync(path.join(directory,'tests')).isDirectory()&&fs.readdirSync(path.join(directory,'tests')).some(file=>/^test.*\.py$/i.test(file)))add('Python tests',[python,'-m','unittest','discover','-s','tests'],'native','test');
  add('Python syntax',[python,'-m','compileall','-q','-x','(\.venv|venv|node_modules|\.git|\.echo-director|\\.local|__pycache__)', '.'],'native','check');
 }
 if(profile.kinds.includes('Rust')){add('Rust tests',['cargo','test'],'native','test');add('Rust build',['cargo','build'],'native','build');}
 if(profile.kinds.includes('Go')){add('Go tests',['go','test','./...'],'native','test');add('Go build',['go','build','./...'],'native','build');}
 if(profile.kinds.includes('.NET')){const target=profile.markers.find(file=>/\.slnx?$/i.test(file))??profile.markers.find(file=>/\.(csproj|fsproj|vbproj)$/i.test(file));add('.NET build',['dotnet','build',target!],'native','build');if(target&&(/test/i.test(target)||/Microsoft\.NET\.Test\.Sdk|xunit|NUnit|MSTest/i.test(read(target))))add('.NET tests',['dotnet','test',target],'native','test');}
 const commandLine=(tool:string,args:string[])=>process.platform==='win32'?['cmd.exe','/d','/s','/c',[tool,...args].join(' ')]:[tool,...args];
 if(has('pom.xml')){add('Java tests',commandLine('mvn',['test']),'native','test');add('Java build',commandLine('mvn',['package','-DskipTests']),'native','build');}
 else if(has('build.gradle')||has('build.gradle.kts')){const gradle=has(process.platform==='win32'?'gradlew.bat':'gradlew')?(process.platform==='win32'?'gradlew.bat':'./gradlew'):'gradle';add('Gradle tests',commandLine(gradle,['test']),'native','test');add('Gradle build',commandLine(gradle,['assemble']),'native','build');}
 if(has('pubspec.yaml')){const tool=profile.kinds.includes('Flutter')?'flutter':'dart';if(has('test'))add('Dart tests',commandLine(tool,['test']),'native','test');add('Dart analyze',commandLine(tool,['analyze']),'native','check');}
 if(has('composer.json')&&has('vendor/bin/phpunit'))add('PHP tests',['php','vendor/bin/phpunit'],'native','test');
 if(has('Package.swift')){add('Swift tests',['swift','test'],'native','test');add('Swift build',['swift','build'],'native','build');}
 if(has('CMakeLists.txt')){add('CMake configure',['cmake','-S','.','-B','.echo-director/build'],'native','build');add('CMake build',['cmake','--build','.echo-director/build'],'native','build');if(/enable_testing|include\s*\(\s*CTest/i.test(read('CMakeLists.txt')))add('CMake tests',['ctest','--test-dir','.echo-director/build','--output-on-failure'],'native','test');}
 if(depth===0&&profile.subprojects?.length&&(!commands.length||!has('package.json'))){const children:PlannedCommand[]=[];for(const child of profile.subprojects){const plan=discoverProjectPlan(path.join(directory,child.path),1);for(const command of plan.commands)children.push({...command,name:child.path+' · '+command.name,cwd:command.cwd?child.path+'/'+command.cwd:child.path});}const ordered=[...children.filter(command=>command.kind==='build'),...children.filter(command=>command.kind!=='build'),...commands];return {commands:ordered,fingerprint:digest(fingerprint+ordered.map(c=>JSON.stringify([c.fingerprint,c.name,c.argv,c.cwd])).join(''))};}
 return {commands,fingerprint};
}
