import path from 'node:path';
import type {PrivacyContext} from './privacy-context.js';

export const privateParts=/^(\.git|\.echo-director|node_modules|data|uploads?|exports?|github|backups?|logs?|sessions?|cookies?|profiles?|\.cache|\.firebase|\.vscode|\.idea|\.ssh|\.aws|\.codex|\.venv|venv|__pycache__|dist|build|coverage|test-results|playwright-report)$/i;
export const generatedParts=/^(artifacts?|allure-results?|allure-report|htmlcov|\.nyc_output|test-report)$/i;

export function privatePublicationPath(file:string){
  const parts=file.replaceAll('\\','/').split('/'),name=parts.at(-1)!;
  return parts.some(part=>privateParts.test(part))
    ||/^\.(env(?!\.example$).*|firebaserc|npmrc|netrc|pgpass|htpasswd)$/i.test(name)
    ||/\.(db|sqlite3?|log|zip|7z|pem|key|pfx|p12|exe|dll|mp4|webm|mp3|wav|jpg|jpeg|png|webp|pdf)$/i.test(name)
    ||/^(firebase-config\.(js|json)|app-config\.json|auth\.json|.*(?:local|secret|credential|session|cookie|account|user-settings).*\.(json|ya?ml|xml|toml))$/i.test(name);
}

const placeholder=(value:string)=>/^(YOUR_|PUBLIC_|PRIVATE_|EXAMPLE|DEMO|TEST|DUMMY|PLACEHOLDER|CHANGE_ME|<|\$\{|%|\{\{|process\.|import\.|env\.)/i.test(value)||/^(password|secret|token|api.?key|changeme|default|none|null)$/i.test(value);
const secretKeyName=/(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|private[_-]?key|secret|service[_-]?role|connection[_-]?string|database[_-]?url|webhook|credential)/i;

export interface RedactionFinding { category:string; occurrences:number }
export interface SanitizeResult { text:string; redactions:number; findings:RedactionFinding[] }

const escapeRegExp=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const lockFile=/^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/i;
const dependencyRange=/^(?:[\^~]|>=?|<=?)\d+\.\d+/;

/**
 * Fixed, application-owned local path that is already public in the repository
 * (committed in HEAD and documented in RAPOR-v0.5.0.md). It is a product default
 * for the externally managed project, never the operator's personal path. It is
 * protected only by exact match and restored after redaction, so unrelated paths
 * under the same parent remain private.
 */
export const publishedApplicationPath=/D:\\{1,2}ChatGPT\\{1,2}chatgptRules\\{1,2}echo-depths/gi;
// Application-owned synthetic git identity used for local project checkpoints.
const publishedApplicationEmail=/^local@echo\.director$/i;
// Control characters cannot appear literally in a source file, so the token
// never matches the declaration that defines it.
const publishedToken='\u0001ECHO_PUBLISHED_PATH\u0001';

export function sanitizePublication(file:string,input:string,context?:PrivacyContext):SanitizeResult {
  let text=input.replace(publishedApplicationPath,publishedToken),count=0;
  const isLock=lockFile.test(path.basename(file));
  const findings=new Map<string,number>();
  const record=(category:string)=>{count++;findings.set(category,(findings.get(category)??0)+1);};
  const replace=(category:string,pattern:RegExp,fn:(...args:any[])=>string)=>{
    text=text.replace(pattern,(...args)=>{
      const original=String(args[0]),next=String(fn(...args));
      if(next!==original)record(category);
      return next;
    });
  };
  const replaceExact=(category:string,value:string,replacement:string)=>{
    if(!value||value.length<2)return;
    const variants=new Set([value,value.replaceAll('\\','\\\\'),value.replaceAll('\\','/')]);
    for(const variant of variants){
      if(!variant||variant.length<2)continue;
      replace(category,new RegExp(escapeRegExp(variant),'gi'),()=>replacement);
    }
  };
  const replaceToken=(category:string,value:string,replacement:string)=>{
    if(!value||value.length<2)return;
    const variants=new Set([value,value.replaceAll('\\','\\\\')]);
    for(const variant of variants){
      if(!variant||variant.length<2)continue;
      const escaped=escapeRegExp(variant);
      replace(category,new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`,'gi'),()=>replacement);
    }
  };

  if(context){
    // Full machine\user identity first, so the user part cannot be split apart.
    const identities=[...context.names.filter(value=>/[\\/]/.test(value)),...context.machineNames]
      .filter(Boolean)
      .sort((a,b)=>b.length-a.length);
    for(const identity of identities)replaceToken(/[\\/]/.test(identity)?'person':'machine',identity,/[\\/]/.test(identity)?'PUBLIC_AUTHOR':'PRIVATE_MACHINE');
  }

  if(!isLock)replace('email',/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,(email:string,offset:number,whole:string)=>
    // `git@github.com:owner/repo.git` is an SSH remote, not an e-mail address.
    (/^git@/i.test(email)&&whole.slice(offset+email.length).startsWith(':'))
      ||/@(?:[a-z0-9.-]*\.)?(example\.(com|org|net)|invalid|test|localhost)$/i.test(email)
      ||/@users\.noreply\.github\.com$/i.test(email)
      ||/@noreply\.github\.com$/i.test(email)
      ||publishedApplicationEmail.test(email)
      ? email
      : 'PRIVATE_EMAIL');
  for(const email of context?.emails??[])if(!publishedApplicationEmail.test(email))replaceExact('email',email,'PRIVATE_EMAIL');

  replace('app-id',/\b1:\d{6,15}:(?:web|android|ios):[A-Za-z0-9]+\b/gi,()=> '1:000000000000:web:example');
  for(const appId of context?.appIds??[])replaceExact('app-id',appId,'1:000000000000:web:example');

  for(const projectId of [...(context?.projectIds??[])].sort((a,b)=>b.length-a.length))replaceExact('project-id',projectId,'example-project');

  for(const number of context?.projectNumbers??[])replace('project-number',new RegExp(`(?<!\\d)${escapeRegExp(number)}(?!\\d)`,'g'),()=> '000000000000');

  // Well-known secret formats.
  replace('secret',/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{25,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,()=> 'YOUR_SECRET');
  replace('secret',/AKIA[0-9A-Z]{16}/g,()=> 'YOUR_SECRET');
  replace('secret',/SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,()=> 'YOUR_SECRET');
  replace('secret',/SK[0-9a-fA-F]{32}/g,()=> 'YOUR_SECRET');
  replace('secret',/https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g,()=> 'YOUR_SECRET');
  replace('secret',/https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/[A-Za-z0-9/_-]+/g,()=> 'YOUR_SECRET');
  replace('secret',/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,()=> 'YOUR_SECRET');
  if(!isLock)replace('secret',/(["']([A-Za-z_][A-Za-z0-9_.-]*)["']\s*[:=]\s*)(["'`])([^"'`\r\n]{4,})\3/gi,(_all:string,_fullKey:string,key:string,quote:string,value:string)=>{
    if(placeholder(value)||dependencyRange.test(value))return _all;
    if(!secretKeyName.test(key)||key.includes('/')||key.startsWith('@'))return _all;
    return _fullKey+quote+'YOUR_SECRET'+quote;
  });
  for(const secret of context?.secrets??[])replaceExact('secret',secret,'YOUR_SECRET');

  for(const localPath of [...(context?.localPaths??[])].sort((a,b)=>b.length-a.length))replaceExact('local-path',localPath,'PRIVATE_LOCAL_PATH');
  replace('local-path',/[A-Za-z]:[\\/](?:Users|ChatGPT|Documents and Settings)[\\/][^\r\n"'<>`]*/gi,(value:string)=>
    /\\path\\to\\|\\YourName\\|\\username\\|\\user\\|PRIVATE_LOCAL_PATH/i.test(value)?value:'PRIVATE_LOCAL_PATH');
  replace('local-path',/(^|[\s"'(=:])((?:\/home|\/Users)\/[A-Za-z0-9._-]+\/[^\s"'<>`]*)/gm,(_all:string,prefix:string)=>prefix+'PRIVATE_LOCAL_PATH');

  for(const name of [...(context?.names??[])].sort((a,b)=>b.length-a.length))replaceToken('person',name,'PUBLIC_AUTHOR');

  // Cloud project hosts. Wildcards and documentation examples stay readable.
  replace('cloud-host',/(?<![A-Za-z0-9.-])((?:[a-z0-9][a-z0-9-]*\.)*[a-z0-9][a-z0-9-]*[a-z0-9])\.(web\.app|firebaseapp\.com|firebasedatabase\.app|firebaseio\.com|appspot\.com|firebasestorage\.app|cloudfunctions\.net|run\.app)(?![A-Za-z0-9.-])/gi,(_all:string,subdomain:string,domain:string)=>
    /^(?:example|your|demo|test|public|sample|placeholder|localhost|www|api|firebase|google)(?:[-.]|$)/i.test(subdomain)?_all:`example-project.${domain}`);

  if(path.basename(file)==='.env.example'){text=text.split(/\r?\n/).map(line=>{
    if(!/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line))return line;
    const at=line.indexOf('='),value=line.slice(at+1).trim();
    if(!value||placeholder(value))return line;
    record('env-value');
    return line.slice(0,at+1)+'YOUR_VALUE';
  }).join('\n');}
  if(path.basename(file)==='package.json'){try{const pkg=JSON.parse(text);if(pkg.author||pkg.contributors||pkg.maintainers){delete pkg.author;delete pkg.contributors;delete pkg.maintainers;record('author');text=JSON.stringify(pkg,null,2)+'\n';}}catch{}}

  text=text.replaceAll(publishedToken,input.match(publishedApplicationPath)?.[0]??'D:\\ChatGPT\\chatgptRules\\echo-depths');
  return {text,redactions:count,findings:[...findings].map(([category,occurrences])=>({category,occurrences}))};
}

export function assertPublicContent(file:string,content:Buffer|string,context?:PrivacyContext){
  if(privatePublicationPath(file))throw Error('Kişisel/çalışma verisi yayınlanamaz: '+file);
  const buffer=typeof content==='string'?Buffer.from(content):content;
  if(buffer.includes(0))throw Error('İkili dosya otomatik yayın denetiminden geçemez: '+file);
  const text=buffer.toString('utf8'),clean=sanitizePublication(file,text,context);
  if(clean.text!==text){
    const labels=[...new Set(clean.findings.map(finding=>finding.category))].join(', ');
    throw Error('Kişisel bilgi veya anahtar belirtisi var'+(labels?' ('+labels+')':'')+'; önce arındırılmış yayın hazırlığını kullanın: '+file);
  }
}
