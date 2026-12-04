import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { compactState } from '../dist-electron/electron/state-compaction.js';

const target = path.resolve(process.argv[2] ?? '.echo-director/data/state.json');
if (!fs.existsSync(target)) {
  console.error('Durum dosyası bulunamadı:', target);
  process.exit(1);
}

const directory = path.dirname(target);
const archivePrefix = `${path.basename(target)}.compact-`;
const existingArchive = () =>
  fs
    .readdirSync(directory)
    .find(name => name.startsWith(archivePrefix) && (name.endsWith('.bak') || name.endsWith('.bak.gz')));

const before = fs.statSync(target).size;
const state = JSON.parse(fs.readFileSync(target, 'utf8'));
const payload = JSON.stringify(compactState(state), null, 2);

// Keep exactly one full-fidelity archive: the oldest pre-compaction copy is the
// most complete one, so repeated runs never stack multi-megabyte backups.
let archive = existingArchive();
let archiveCreated = false;
if (!archive) {
  archive = `${archivePrefix}${Date.now()}.bak`;
  fs.copyFileSync(target, path.join(directory, archive));
  archiveCreated = true;
}

const temporary = `${target}.tmp-compact`;
fs.writeFileSync(temporary, payload, { mode: 0o600 });
fs.renameSync(temporary, target);
fs.writeFileSync(`${target}.bak`, payload, { mode: 0o600 });

const after = Buffer.byteLength(payload);
console.log(`Sıkıştırıldı: ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);

const archivePath = path.join(directory, archive);
if (archive.endsWith('.bak')) {
  const compressed = `${archivePath}.gz`;
  fs.writeFileSync(compressed, zlib.gzipSync(fs.readFileSync(archivePath), { level: 9 }), { mode: 0o600 });
  fs.unlinkSync(archivePath);
  archive = path.basename(compressed);
  console.log('Orijinal arşiv sıkıştırıldı:', archive, `(${(fs.statSync(compressed).size / 1048576).toFixed(2)} MB)`);
} else {
  console.log('Orijinal arşiv korunuyor:', archive);
}
if (!archiveCreated) console.log('Yeni yedek oluşturulmadı; mevcut tam arşiv kullanıldı.');
