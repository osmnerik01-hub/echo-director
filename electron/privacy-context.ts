import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Project-derived privacy context.
 *
 * Regexes alone cannot know which values are private. This module reads the
 * user's own project metadata (Git identity, environment, package/LICENSE
 * authors, Firebase/cloud configuration, local paths) and derives a bounded
 * list of exact terms that must never leave the machine.
 *
 * The context is intentionally data-only: it never contains credentials.
 */
export interface PrivacyContext {
  projectRoot:string;
  /** Person names, usernames and full machine\user identities. */
  names:string[];
  emails:string[];
  /** Firebase/GCP project identifiers such as `myawesomeproject-9995e`. */
  projectIds:string[];
  projectNumbers:string[];
  /** Firebase app ids (`1:000000000000:web:example`). */
  appIds:string[];
  secrets:string[];
  localPaths:string[];
  machineNames:string[];
  /** Public identities that must stay readable (configured GitHub owner). */
  publicIdentifiers:string[];
}

export interface PrivacyContextOptions {
  projectRoot:string;
  gitHubRoot?:string;
  privateRoot?:string;
  publicIdentifiers?:string[];
}

const genericNames = new Set([
  'user', 'users', 'admin', 'administrator', 'root', 'guest', 'owner', 'author',
  'developer', 'dev', 'test', 'tester', 'runner', 'github', 'gitlab', 'npm',
  'node', 'public', 'private', 'director', 'main', 'master', 'windows',
  'system', 'desktop', 'home', 'workstation', 'pc', 'localhost', 'unknown',
  'none', 'null', 'default', 'local', 'machine', 'computer', 'host',
  'the', 'authors', 'author', 'contributors', 'team', 'inc', 'llc', 'ltd',
  'corp', 'company', 'copyright', 'rights', 'reserved',
]);

const genericTokens = new Set([
  'firebase', 'google', 'gstatic', 'apis', 'www', 'api', 'cdn', 'static',
  'localhost', 'example', 'your', 'demo', 'test', 'sample', 'public',
]);

const publicEmailDomains = [
  'example.com', 'example.org', 'example.net', 'invalid', 'localhost',
  'users.noreply.github.com', 'noreply.github.com', 'github.com',
  'firebase.google.com', 'google.com', 'npmjs.com', 'nodejs.org',
  'microsoft.com', 'openai.com', 'schema.org', 'w3.org',
];

const genericEmailLocal = new Set([
  'noreply', 'no-reply', 'donotreply', 'support', 'info', 'hello', 'contact',
  'admin', 'team', 'security', 'help', 'mail', 'example', 'test',
]);

const excludedDirectories = /^(?:\.git|\.hg|\.svn|node_modules|dist|build|out|bin|obj|target|coverage|test-results|playwright-report|data|uploads?|exports?|backups?|logs?|sessions?|cookies?|profiles?|\.cache|\.firebase|\.echo-director|\.self-heal|\.vscode|\.idea|\.ssh|\.aws|\.codex|\.venv|venv|__pycache__|\.next|\.nuxt|\.parcel-cache|artifacts?)$/i;

const textFile = /\.(?:js|mjs|cjs|ts|tsx|jsx|json|jsonc|html?|css|scss|sass|less|vue|svelte|md|mdx|txt|ya?ml|toml|xml|rules|example|env|config|csproj|fsproj|sln|sh|ps1|bat|cmd|gradle|properties|ini|conf)$/i;

const lockFile = /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/i;
const dependencyRange = /^(?:[\^~]|>=?|<=?)\d+\.\d+/;

const neutralValue = (value:string) => !value || /^(?:YOUR[_-]|PUBLIC[_-]|PRIVATE[_-]|EXAMPLE|DEMO|TEST|DUMMY|PLACEHOLDER|CHANGE[_-]?ME|SAMPLE|TODO|NONE|NULL|LOCALHOST|DEFAULT|<|\$\{|%|\{\{|process\.|import\.|env\.|https?:\/\/(?:example|your|demo|test)\b)/i.test(value);

const unique = (values:string[]) => {
  const seen = new Set<string>();
  return values.filter(value => {
    const key = value.toLowerCase();
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const cleanValue = (value:string) => value.replace(/^\uFEFF/, '').trim().replace(/^[({\[]+/, '').replace(/[)}\],;]+$/, '').trim();

const isEmail = (value:string) => /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value);

const isPublicEmail = (email:string) => {
  const [local, domain = ''] = email.toLowerCase().split('@');
  if (!domain) return true;
  if (genericEmailLocal.has(local)) return true;
  return publicEmailDomains.some(item => domain === item || domain.endsWith('.' + item));
};

const isProjectId = (value:string) => /^[a-z][a-z0-9-]{3,28}[a-z0-9]$/i.test(value);

const isSecretKey = (key:string) => /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|client[_-]?id|password|passwd|private[_-]?key|secret|service[_-]?role|connection[_-]?string|database[_-]?url|webhook|credential)/i.test(key);

const isSecretValue = (value:string) => value.length >= 8 && !neutralValue(value) && !/[\s]/.test(value) && !/^https?:\/\/(?:example|your|demo|test)\b/i.test(value);

function addName(list:string[], value:string, publicIdentifiers:Set<string>, machineNames:string[]) {
  const cleaned = cleanValue(value).replace(/^["']|["']$/g, '');
  if (!cleaned || neutralValue(cleaned) || cleaned.length < 2) return;
  if (/^https?:\/\//i.test(cleaned) || isEmail(cleaned)) return;
  if (publicIdentifiers.has(cleaned.toLowerCase())) return;
  const parts = cleaned.split(/[\\/]/).map(part => part.trim()).filter(Boolean);
  const full = parts.join(cleaned.includes('\\') ? '\\' : '/');
  if (parts.length > 1) {
    const machine = parts[0];
    if (machine.length >= 3 && !genericNames.has(machine.toLowerCase())) machineNames.push(machine);
    if (!genericNames.has(full.toLowerCase())) list.push(full);
  }
  for (const part of parts) {
    const name = part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, '');
    if (name.length < 2 || genericNames.has(name.toLowerCase()) || publicIdentifiers.has(name.toLowerCase())) continue;
    if (neutralValue(name)) continue;
    list.push(name);
  }
}

function addEmail(list:string[], value:string, publicIdentifiers:Set<string>) {
  const email = cleanValue(value).replace(/^mailto:/i, '').toLowerCase();
  if (!isEmail(email) || neutralValue(email) || isPublicEmail(email)) return;
  if (publicIdentifiers.has(email)) return;
  list.push(email);
}

function addProjectId(list:string[], value:string, publicIdentifiers:Set<string>) {
  const id = cleanValue(value).replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0].split('.')[0].toLowerCase();
  if (!isProjectId(id) || neutralValue(id) || genericTokens.has(id) || publicIdentifiers.has(id)) return;
  list.push(id);
}

function addProjectNumber(list:string[], value:string) {
  const number = cleanValue(value).replace(/\D/g, '');
  if (/^\d{6,15}$/.test(number)) list.push(number);
}

function addPath(list:string[], value:string|undefined) {
  if (!value) return;
  const resolved = path.resolve(value).replace(/[\\/]+$/, '');
  if (!resolved || resolved.length < 4 || /^[A-Za-z]:$/.test(resolved)) return;
  list.push(resolved);
}

function gitValue(root:string, key:string) {
  try {
    return execFileSync('git', ['-c', 'core.fsmonitor=false', 'config', key], {
      cwd: root, encoding: 'utf8', timeout: 5000, windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function packageAuthorValues(value:unknown, names:string[], emails:string[], publicIdentifiers:Set<string>) {
  if (!value) return;
  if (typeof value === 'string') {
    const text = value.trim();
    const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
    if (email) addEmail(emails, email, publicIdentifiers);
    const name = text.replace(/<[^>]*>/g, '').replace(/\([^)]*\)/g, '').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '').trim();
    if (name) addName(names, name, publicIdentifiers, []);
    return;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string') addName(names, record.name, publicIdentifiers, []);
    if (typeof record.email === 'string') addEmail(emails, record.email, publicIdentifiers);
  }
}

function scanText(text:string, file:string, context:Omit<PrivacyContext, 'projectRoot' | 'localPaths' | 'publicIdentifiers'>) {
  for (const match of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) context.emails.push(match[0]);

  for (const match of text.matchAll(/(?:https?:\/\/)?((?:[a-z0-9][a-z0-9-]*\.)*[a-z0-9][a-z0-9-]*[a-z0-9])\.(?:web\.app|firebaseapp\.com|firebasedatabase\.app|firebaseio\.com|appspot\.com|firebasestorage\.app|cloudfunctions\.net|run\.app)\b/gi)) {
    context.projectIds.push(match[1].split('.')[0].replace(/-default-rtdb$/i, ''));
  }

  const projectPatterns: [RegExp, (value:string) => void][] = [
    [/(?:["']?(?:projectId|project_id|firebaseProject|firebase_project|gcpProject|gcloudProject)["']?)\s*[:=]\s*["']([^"'\r\n]+)["']/gi, value => context.projectIds.push(value)],
    [/(?:["']?(?:projectNumber|project_number|messagingSenderId)["']?)\s*[:=]\s*["']?(\d{6,15})["']?/gi, value => context.projectNumbers.push(value)],
    [/(?:["']?(?:appId|app_id)["']?)\s*[:=]\s*["'](1:\d{6,15}:[^"']+)["']/gi, value => context.appIds.push(value)],
    [/(?:["']?(?:storageBucket)["']?)\s*[:=]\s*["']([^"'\r\n]+)["']/gi, value => context.projectIds.push(value.split('.')[0])],
    [/(?:["']?(?:authDomain)["']?)\s*[:=]\s*["']([^"'\r\n]+)["']/gi, value => context.projectIds.push(value.split('.')[0])],
  ];
  for (const [pattern, add] of projectPatterns) {
    for (const match of text.matchAll(pattern)) add(match[1]);
  }

  if (path.basename(file) === '.firebaserc') {
    try {
      const walk = (value: unknown) => {
        if (typeof value === 'string') context.projectIds.push(value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') Object.values(value).forEach(walk);
      };
      walk(JSON.parse(text));
    } catch {}
  }

  // Firebase Hosting site names are commonly the project id as well. Collect
  // them only from firebase.json so unrelated `site` keys stay untouched.
  if (path.basename(file) === 'firebase.json') {
    try {
      const walk = (value: unknown, key = '') => {
        if (typeof value === 'string') {
          if (key === 'site' || key === 'projectId' || key === 'project_id') context.projectIds.push(value);
        } else if (Array.isArray(value)) value.forEach(item => walk(item, key));
        else if (value && typeof value === 'object') for (const [next, item] of Object.entries(value)) walk(item, next);
      };
      walk(JSON.parse(text));
    } catch {}
  }

  if (!lockFile.test(path.basename(file))) {
    const secretPattern = /["']([A-Za-z_][A-Za-z0-9_.-]*)["']\s*[:=]\s*["'`]([^"'`\r\n]{4,})["'`]/g;
    for (const match of text.matchAll(secretPattern)) {
      if (!isSecretKey(match[1]) || match[1].includes('/') || match[1].startsWith('@')) continue;
      if (dependencyRange.test(match[2])) continue;
      context.secrets.push(match[2]);
    }

    const envSecret = /(?:^|\n)\s*(?:export\s+)?([A-Z0-9_]*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE[_-]?KEY|SERVICE[_-]?ROLE|WEBHOOK)[A-Z0-9_]*)\s*=\s*([^\s#\r\n]{6,})/g;
    for (const match of text.matchAll(envSecret)) context.secrets.push(match[2]);
  }

  if (path.basename(file) === 'package.json') {
    try {
      const pkg = JSON.parse(text) as Record<string, unknown>;
      packageAuthorValues(pkg.author, context.names, context.emails, new Set());
      for (const key of ['contributors', 'maintainers']) {
        const list = pkg[key];
        if (Array.isArray(list)) for (const item of list) packageAuthorValues(item, context.names, context.emails, new Set());
      }
    } catch {}
  }

  if (/^(?:LICENSE|LICENCE|COPYING)/i.test(path.basename(file))) {
    const copyright = text.match(/Copyright\s*(?:\(c\)|©)?\s*(?:\d{4}(?:\s*[-–]\s*\d{4})?)\s+(?:by\s+)?([^\r\n<]{2,100})/i);
    if (copyright) {
      const holder = copyright[1].replace(/all rights reserved\.?/i, '').replace(/<[^>]*>/g, '').trim();
      if (holder) addName(context.names, holder, new Set(), []);
    }
  }
}

function walkTextFiles(root:string, maxFiles = 300, maxBytes = 262144) {
  const found:string[] = [];
  let visited = 0;
  const walk = (directory:string) => {
    if (found.length >= maxFiles || visited >= maxFiles * 4) return;
    let entries:fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= maxFiles) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (excludedDirectories.test(entry.name)) continue;
        walk(path.join(directory, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const name = entry.name;
      if (!textFile.test(name) && !/^(?:firebase\.json|package(-lock)?\.json|README.*|LICENSE.*|\.firebaserc|\.env)/i.test(name)) continue;
      const full = path.join(directory, name);
      try {
        if (fs.statSync(full).size > maxBytes) continue;
      } catch {
        continue;
      }
      visited += 1;
      found.push(full);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return found;
}

export function buildPrivacyContext(options:PrivacyContextOptions):PrivacyContext {
  const projectRoot = path.resolve(options.projectRoot);
  const publicIdentifiers = new Set(
    (options.publicIdentifiers ?? [])
      .map(value => cleanValue(value).toLowerCase())
      .filter(Boolean),
  );
  publicIdentifiers.add('public_author');
  publicIdentifiers.add('private_email');
  // Application-owned synthetic checkpoint identity; intentionally public.
  publicIdentifiers.add('local@echo.director');

  const context = {
    names: [] as string[],
    emails: [] as string[],
    projectIds: [] as string[],
    projectNumbers: [] as string[],
    appIds: [] as string[],
    secrets: [] as string[],
    localPaths: [] as string[],
    machineNames: [] as string[],
  };

  // Git identity, including the `DESKTOP\user` form often configured on Windows.
  for (const key of ['user.name', 'user.email']) {
    const value = gitValue(projectRoot, key);
    if (!value) continue;
    if (key === 'user.email') addEmail(context.emails, value, publicIdentifiers);
    else addName(context.names, value, publicIdentifiers, context.machineNames);
  }

  // Operating-system and environment identity.
  try {
    const user = os.userInfo();
    addName(context.names, user.username, publicIdentifiers, context.machineNames);
  } catch {}
  addName(context.machineNames, os.hostname(), publicIdentifiers, []);
  for (const key of ['USERNAME', 'USER', 'LOGNAME', 'COMPUTERNAME', 'GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) {
    const value = process.env[key];
    if (!value) continue;
    if (key === 'COMPUTERNAME') context.machineNames.push(value);
    else addName(context.names, value, publicIdentifiers, context.machineNames);
  }
  for (const key of ['EMAIL', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) {
    const value = process.env[key];
    if (value) addEmail(context.emails, value, publicIdentifiers);
  }
  for (const key of ['FIREBASE_PROJECT_ID', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
    const value = process.env[key];
    if (value) addProjectId(context.projectIds, value, publicIdentifiers);
  }
  for (const key of ['GCLOUD_PROJECT_NUMBER', 'GOOGLE_CLOUD_PROJECT_NUMBER']) {
    const value = process.env[key];
    if (value) addProjectNumber(context.projectNumbers, value);
  }

  // Local paths that must never be published.
  addPath(context.localPaths, projectRoot);
  addPath(context.localPaths, path.dirname(projectRoot));
  addPath(context.localPaths, os.homedir());
  addPath(context.localPaths, os.tmpdir());
  addPath(context.localPaths, options.gitHubRoot);
  addPath(context.localPaths, options.privateRoot);
  for (const key of ['USERPROFILE', 'HOME']) {
    const value = process.env[key];
    if (value) addPath(context.localPaths, value);
  }

  // Project metadata: Firebase configuration, cloud hosts, package authors and
  // license holders. Bounded so a large project cannot stall publication.
  for (const file of walkTextFiles(projectRoot)) {
    let text:string;
    try {
      const raw = fs.readFileSync(file);
      if (raw.includes(0)) continue;
      text = raw.toString('utf8');
    } catch {
      continue;
    }
    scanText(text, file, context);
  }

  // Normalize every detected value through the same filters.
  const names = unique(context.names.flatMap(value => {
    const cleaned = cleanValue(value);
    if (!cleaned) return [];
    const parts = cleaned.split(/[\\/]/).map(part => part.trim()).filter(Boolean);
    return [cleaned, ...parts];
  }).filter(value => value.length >= 2 && !genericNames.has(value.toLowerCase()) && !neutralValue(value)));
  const machineNames = unique(context.machineNames.filter(value => value.length >= 3 && !genericNames.has(value.toLowerCase())));
  const emails = unique(context.emails.filter(value => isEmail(value) && !isPublicEmail(value)));
  const projectIds = unique(context.projectIds.map(value => cleanValue(value).toLowerCase()).filter(value => isProjectId(value) && !genericTokens.has(value)));
  const projectNumbers = unique(context.projectNumbers);
  const appIds = unique(context.appIds);
  const secrets = unique(context.secrets.filter(isSecretValue));
  const localPaths = unique(context.localPaths.map(value => value.replace(/[\\/]+$/, '')).filter(value => value.length >= 4));
  const publicList = [...publicIdentifiers];

  return {
    projectRoot,
    names,
    emails,
    projectIds,
    projectNumbers,
    appIds,
    secrets,
    localPaths,
    machineNames,
    publicIdentifiers: publicList,
  };
}
