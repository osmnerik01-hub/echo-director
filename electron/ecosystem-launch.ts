import fs from 'node:fs';import path from 'node:path';import type {LaunchProfile,LaunchService} from '../src/shared.js';
/** New runtime adapters use project evidence; they never install tools or alter a project. */
export function ecosystemLaunchProfiles(directory:string):LaunchProfile[]{
 const has=(file:string)=>fs.existsSync(path.join(directory,file)),read=(file:string)=>has(file)&&fs.statSync(path.join(directory,file)).size<=128000?fs.readFileSync(path.join(directory,file),'utf8'):'';
 const profiles:LaunchProfile[]=[];
 const add=(id:string,name:string,argv:string[],kind:'web'|'terminal')=>{const service:LaunchService={id:'app',name,cwd:'.',kind,argv,...(kind==='web'?{url:'http://127.0.0.1:{port}'}:{})};profiles.push({id:'detected-'+id,name,kind,description:'Projenin manifest ve giriş dosyalarından otomatik oluşturuldu. Araçlar kurulu olmalıdır.',source:'detected',services:[service]});};
 const pom=read('pom.xml'),gradle=read('build.gradle')+'\n'+read('build.gradle.kts');
 const maven=has(process.platform==='win32'?'mvnw.cmd':'mvnw')?(process.platform==='win32'?'./mvnw.cmd':'./mvnw'):'mvn';
 const gradleTool=has(process.platform==='win32'?'gradlew.bat':'gradlew')?(process.platform==='win32'?'./gradlew.bat':'./gradlew'):'gradle';
 if(/spring-boot(?:-maven-plugin|-starter)/.test(pom))add('spring-maven','Spring Boot · Maven',[maven,'spring-boot:run','-Dspring-boot.run.arguments=--server.address=127.0.0.1 --server.port={port}'],'web');
 else if(/exec-maven-plugin/.test(pom)&&/<mainClass>[^<]+<\/mainClass>/.test(pom))add('java-maven','Java · Maven',[maven,'compile','exec:java'],'terminal');
 if(/org\.springframework\.boot/.test(gradle))add('spring-gradle','Spring Boot · Gradle',[gradleTool,'bootRun','--args=--server.address=127.0.0.1 --server.port={port}'],'web');
 else if(/\bapplication\b/.test(gradle)&&/mainClass/.test(gradle))add('java-gradle','Java · Gradle',[gradleTool,'run'],'terminal');
 if(has('artisan')&&/laravel\/framework/.test(read('composer.json')))add('laravel','Laravel · PHP',['php','artisan','serve','--host=127.0.0.1','--port={port}'],'web');
 else if(has('public/index.php')&&has('composer.json'))add('php-public','PHP · public',['php','-S','127.0.0.1:{port}','-t','public'],'web');
 if(has('bin/rails')&&/\brails\b/.test(read('Gemfile')))add('rails','Ruby on Rails',['ruby','bin/rails','server','--binding','127.0.0.1','--port','{port}'],'web');
 return profiles;
}
