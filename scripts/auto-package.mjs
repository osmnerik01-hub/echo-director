import fs from 'node:fs';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {MARKER, resolveAutoPackage, isOwnedDevPackage} from './auto-package-target.cjs';

const root = path.resolve(import.meta.dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const {name, target, marker} = resolveAutoPackage(root, version);
const check = process.argv.includes('--check');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

function run(command, args) {
  const result = spawnSync(command, args, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (fs.existsSync(target)) {
  if (!isOwnedDevPackage(target, marker, root)) throw Error(`Hedef bu araç tarafından oluşturulmadı; dokunulmadı: ${target}`);
  try {
    fs.rmSync(target, {recursive: true, force: true});
  } catch (error) {
    throw Error(`Önceki canlı paket silinemedi (uygulama açık olabilir); kapatıp tekrar deneyin. ${String(error)}`);
  }
}

// Aynı build sırası: tsc --noEmit && vite build && tsc -p tsconfig.electron.json
run(process.execPath, [tsc, '--noEmit']);
run(process.execPath, [vite, 'build']);
run(process.execPath, [tsc, '-p', 'tsconfig.electron.json']);
run(process.execPath, [path.join(root, 'scripts', 'package.mjs'), name]);
fs.writeFileSync(marker, JSON.stringify({marker: MARKER, root, version, builtAt: new Date().toISOString()}, null, 2));

const executable = path.join(target, 'ECHO DIRECTOR.exe');
if (!fs.existsSync(executable)) throw Error('Paketlenmiş uygulama bulunamadı.');
console.log(`Canlı paket hazır: ${executable}`);

if (check) {
  console.log('PASS otomatik paket: kaynak derlendi, gerçek uygulama paketlendi.');
  process.exit(0);
}

const child = spawn(executable, [], {cwd: target, detached: true, stdio: 'ignore', windowsHide: false});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.unref();
console.log('ECHO DIRECTOR başlatıldı.');
