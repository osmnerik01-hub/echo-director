import fs from 'node:fs';
import path from 'node:path';
import { spawn,execFile } from 'node:child_process';
import type { ExternalApp } from '../src/shared.js';
export function installedApps():ExternalApp[]{const local=process.env.LOCALAPPDATA??'',pf=process.env.ProgramFiles??'C:\\Program Files',x86=process.env['ProgramFiles(x86)']??'C:\\Program Files (x86)',apps:ExternalApp[]=[];
 const add=(id:string,name:string,candidates:string[],args:string[])=>{const executable=candidates.find(file=>fs.existsSync(file));if(executable)apps.push({id,name,executable,args});};
 const sourceTreeRoot=path.join(local,'SourceTree'),versions=fs.existsSync(sourceTreeRoot)?fs.readdirSync(sourceTreeRoot).filter(name=>/^app-[0-9.]+$/.test(name)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true})).map(name=>path.join(sourceTreeRoot,name,'SourceTree.exe')):[];
 add('sourcetree','SourceTree',[...versions,path.join(local,'SourceTree/SourceTree.exe')],['-f','{project}','log']);
 add('vscode','Visual Studio Code',[path.join(local,'Programs/Microsoft VS Code/Code.exe'),path.join(pf,'Microsoft VS Code/Code.exe')],['{project}']);
 add('cursor','Cursor',[path.join(local,'Programs/cursor/Cursor.exe')],['{project}']);
 add('chrome','Google Chrome',[path.join(pf,'Google/Chrome/Application/chrome.exe'),path.join(x86,'Google/Chrome/Application/chrome.exe'),path.join(local,'Google/Chrome/Application/chrome.exe')],['{url}']);
 add('explorer','Dosya Gezgini',[path.join(process.env.WINDIR??'C:\\Windows','explorer.exe')],['{project}']);return apps;
}
export async function openApplication(app:ExternalApp,project:string,url?:string){
 if(!path.isAbsolute(app.executable)||!fs.existsSync(app.executable))throw Error('Uygulama bulunamadı: '+app.name);if(app.args.some(arg=>arg.includes('{url}'))){const parsed=new URL(url??'http://127.0.0.1:5173');if(!['http:','https:'].includes(parsed.protocol))throw Error('Tarayıcı için HTTP/HTTPS adresi gerekir.');url=parsed.href;}
 const args=app.args.map(arg=>arg.replaceAll('{project}',project).replaceAll('{url}',url??''));await new Promise<void>((resolve,reject)=>{const child=spawn(app.executable,args,{cwd:project,detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
}
// Use .NET's XML parser; untrusted paths/names are passed via stdin, never interpolated into PowerShell code.
const bookmarkScript=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::InputEncoding=[System.Text.Encoding]::UTF8
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
function HashFile([string]$filePath){$algorithm=[System.Security.Cryptography.SHA256]::Create();$stream=[System.IO.File]::OpenRead($filePath);try{return [Convert]::ToBase64String($algorithm.ComputeHash($stream))}finally{$stream.Dispose();$algorithm.Dispose()}}
$inputData=[Console]::In.ReadToEnd() | ConvertFrom-Json
$target=[System.IO.Path]::GetFullPath([string]$inputData.bookmarks)
$folder=[System.IO.Path]::GetDirectoryName($target)
[System.IO.Directory]::CreateDirectory($folder) | Out-Null
$doc=New-Object System.Xml.XmlDocument
$doc.XmlResolver=$null
$before=$null
if(Test-Path -LiteralPath $target){$before=(HashFile $target);$settings=New-Object System.Xml.XmlReaderSettings;$settings.DtdProcessing=[System.Xml.DtdProcessing]::Prohibit;$settings.XmlResolver=$null;$reader=[System.Xml.XmlReader]::Create($target,$settings);try{$doc.Load($reader)}finally{$reader.Dispose()}}
else{$doc.LoadXml('<ArrayOfTreeViewNode xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" />')}
if($doc.DocumentElement.Name -ne 'ArrayOfTreeViewNode'){throw 'SourceTree yer imleri biçimi tanınmadı; dosya değiştirilmedi.'}
foreach($entry in $doc.SelectNodes('//TreeViewNode')){if($entry.Path -and [string]$entry.Path -eq [string]$inputData.project){Write-Output 'already-registered';exit 0}}
$node=$doc.CreateElement('TreeViewNode');$attr=$doc.CreateAttribute('xsi','type','http://www.w3.org/2001/XMLSchema-instance');$attr.Value='BookmarkNode';[void]$node.Attributes.Append($attr)
foreach($pair in @(@('Level','0'),@('IsExpanded','false'),@('IsLeaf','true'),@('Name',[string]$inputData.name),@('Children',''),@('CanSelect','true'),@('HasError','false'),@('RepoType','Git'),@('Path',[string]$inputData.project))){$item=$doc.CreateElement($pair[0]);$item.InnerText=$pair[1];[void]$node.AppendChild($item)}
[void]$doc.DocumentElement.AppendChild($node)
$temp=$target+'.echo-'+[Guid]::NewGuid().ToString()+'.tmp';$doc.Save($temp)
if($before){if((HashFile $target) -ne $before){throw 'SourceTree yer imleri eşzamanlı değişti; mevcut dosya korundu.'};[System.IO.File]::Replace($temp,$target,$target+'.echo-backup-'+[DateTime]::UtcNow.Ticks)}else{[System.IO.File]::Move($temp,$target)}
Write-Output 'registered'
`;
export async function registerSourceTree(project:string,name:string,bookmarks=path.join(process.env.LOCALAPPDATA??'','Atlassian/SourceTree/bookmarks.xml')){
 if(process.platform!=='win32')return;
 return await new Promise<string>((resolve,reject)=>{const child=execFile('powershell.exe',['-NoProfile','-NonInteractive','-OutputFormat','Text','-EncodedCommand',Buffer.from(bookmarkScript,'utf16le').toString('base64')],{windowsHide:true,timeout:10000},(error,stdout,stderr)=>{if(error)reject(Error(stderr||error.message));else resolve(stdout.trim());});child.stdin!.end(JSON.stringify({project:fs.realpathSync(project),name,bookmarks}));});
}
