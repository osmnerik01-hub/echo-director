import fs from 'node:fs';
import path from 'node:path';

/**
 * Installed-state migration: rewrites absolute paths after a package upgrade.
 *
 * The live state stores run directories, evidence paths and healing stages as
 * absolute paths. Moving a package to a new folder would otherwise break task
 * resumes, apply operations and self-healing rollbacks.
 */

const [oldRootArg, newRootArg] = process.argv.slice(2);
if (!oldRootArg || !newRootArg) {
  console.error('Kullanım: node scripts/migrate-installed-state.mjs <eski-paket-kökü> <yeni-paket-kökü>');
  process.exit(1);
}

const oldRoot = path.resolve(oldRootArg);
const newRoot = path.resolve(newRootArg);
for (const [label, root] of [['Eski paket', oldRoot], ['Yeni paket', newRoot]]) {
  if (!fs.existsSync(root)) throw new Error(`${label} bulunamadı: ${root}`);
}
if (oldRoot === newRoot) throw new Error('Eski ve yeni paket aynı.');
const oldApp = path.join(oldRoot, 'resources', 'app');
const newApp = path.join(newRoot, 'resources', 'app');
for (const directory of [oldApp, newApp]) {
  if (!fs.existsSync(directory)) throw new Error(`Uygulama kökü bulunamadı: ${directory}`);
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = new RegExp(escape(oldRoot), 'gi');
// Some historical log/result strings embed escaped JSON, so the full path no
// longer matches literally. When only the leaf folder changes, replacing the
// package folder name is both precise and safe.
const sameParent = path.dirname(oldRoot).toLowerCase() === path.dirname(newRoot).toLowerCase();
const namePattern = new RegExp(escape(path.basename(oldRoot)), 'gi');
const renameLeaf = sameParent && path.basename(oldRoot) !== path.basename(newRoot);

let rewrittenFiles = 0;
let rewrittenPaths = 0;

function countMatches(value) {
  if (typeof value === 'string') {
    if (renameLeaf) return (value.match(namePattern) ?? []).length;
    return (value.match(pattern) ?? []).length;
  }
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + countMatches(item), 0);
  if (value && typeof value === 'object') {
    return Object.values(value).reduce((sum, item) => sum + countMatches(item), 0);
  }
  return 0;
}

function rewrite(value) {
  if (typeof value === 'string') {
    const full = value.replace(pattern, newRoot);
    return renameLeaf ? full.replace(namePattern, path.basename(newRoot)) : full;
  }
  if (Array.isArray(value)) return value.map(rewrite);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item)]));
  }
  return value;
}

function migrateJson(file, { atomic = false } = {}) {
  const before = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(before);
  const hits = countMatches(data);
  if (hits === 0) return 0;
  const payload = JSON.stringify(rewrite(data), null, 2);
  if (atomic) {
    const temporary = `${file}.tmp-migrate`;
    fs.writeFileSync(temporary, payload, { mode: 0o600 });
    fs.renameSync(temporary, file);
  } else {
    fs.writeFileSync(file, payload, { mode: 0o600 });
  }
  console.log(`${path.relative(process.cwd(), file)}: ${hits} yol güncellendi`);
  rewrittenFiles += 1;
  rewrittenPaths += hits;
  return hits;
}

function jsonFiles(directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) found.push(...jsonFiles(full));
    else if (entry.name.endsWith('.json')) found.push(full);
  }
  return found;
}

const dataDirectory = path.join(newApp, '.echo-director', 'data');
const stateFile = path.join(dataDirectory, 'state.json');
const backupFile = `${stateFile}.bak`;
if (fs.existsSync(stateFile)) migrateJson(stateFile, { atomic: true });
if (fs.existsSync(backupFile)) migrateJson(backupFile, { atomic: true });

const healingHome = path.join(newApp, '.self-heal');
if (fs.existsSync(healingHome)) {
  const targets = fs
    .readdirSync(healingHome, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => path.join(healingHome, entry.name));
  const versions = path.join(healingHome, 'versions');
  if (fs.existsSync(versions)) targets.push(...jsonFiles(versions));
  for (const file of targets) migrateJson(file);
}

const remaining = [stateFile, backupFile]
  .filter(file => fs.existsSync(file))
  .map(file => countMatches(JSON.parse(fs.readFileSync(file, 'utf8'))))
  .reduce((sum, value) => sum + value, 0);

console.log(`Tamamlandı: ${rewrittenFiles} dosya, ${rewrittenPaths} yol.`);
if (remaining > 0) throw new Error(`Durum dosyasında ${remaining} eski yol kaldı.`);
if (fs.readdirSync(dataDirectory).some(name => name.endsWith('.bak.gz'))) {
  console.log('Not: sıkıştırılmış tam arşiv (*.bak.gz) yol güncellemesi için açılmadı; yalnızca yedek olarak duruyor.');
}
