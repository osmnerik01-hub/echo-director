#!/usr/bin/env node
/**
 * Yayın öncesi gizlilik denetimi.
 *
 * Bir kaynak projeyi, gerçek yayın deposuna dokunmadan geçici bir Git
 * deposunda hazırlar; arındırılmış dosyalarda projeden türetilen kişisel
 * kimliklerin, Firebase/cloud kimliklerinin, e-postaların, sırların ve yerel
 * yolların kalıp kalmadığını denetler.
 *
 * Kullanım:
 *   node scripts/audit-publication-privacy.mjs <kaynak-klasör> [--json]
 *
 * Çıkış kodu: sızıntı yoksa 0, varsa 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const json = args.includes('--json');
const sourceArg = args.find(arg => !arg.startsWith('--'));
if (!sourceArg) {
  console.error('Kullanım: node scripts/audit-publication-privacy.mjs <kaynak-klasör> [--json]');
  process.exit(2);
}
const source = path.resolve(sourceArg);
if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
  console.error(`Kaynak klasör bulunamadı: ${source}`);
  process.exit(2);
}

const dist = path.join(root, 'dist-electron', 'electron');
if (!fs.existsSync(path.join(dist, 'publication.js'))) {
  console.error('Derlenmiş gizlilik motoru yok. Önce `npm run build` çalıştırın.');
  process.exit(2);
}

const { preparePublication } = await import(pathToFileURL(path.join(dist, 'publication.js')).href);
const { buildPrivacyContext } = await import(pathToFileURL(path.join(dist, 'privacy-context.js')).href);
const { publishedApplicationPath } = await import(pathToFileURL(path.join(dist, 'publication-privacy.js')).href);

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-privacy-audit-'));
const repository = path.join(base, 'repository');
const privateRoot = path.join(base, 'private');
fs.mkdirSync(repository, { recursive: true });
fs.mkdirSync(privateRoot, { recursive: true });
const git = (...command) => execFileSync('git', command, { cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
git('init', '-q');
git('config', 'user.email', 'audit@example.invalid');
git('config', 'user.name', 'Privacy Audit');

let exit = 0;
try {
  const context = buildPrivacyContext({ projectRoot: source, privateRoot });
  const preview = await preparePublication(source, repository, privateRoot, context);

  const publicTerms = new Set(context.publicIdentifiers.map(value => value.toLowerCase()));
  const terms = new Map();
  const add = (kind, values) => {
    for (const value of values ?? []) {
      const term = String(value).trim();
      if (term.length < 3) continue;
      const key = term.toLowerCase();
      if (publicTerms.has(key)) continue;
      if (!terms.has(key)) terms.set(key, { kind, term });
    }
  };
  add('name', context.names);
  add('email', context.emails);
  add('project-id', context.projectIds);
  add('project-number', context.projectNumbers);
  add('app-id', context.appIds);
  add('secret', context.secrets);
  add('local-path', context.localPaths);
  add('machine', context.machineNames);
  add('local-path', [source, source.replaceAll('/', '\\')]);

  const leaks = [];
  for (const file of preview.files) {
    // The application-owned published default path is intentionally public and
    // restored by the sanitizer; it is not a personal local path.
    const text = file.preview.replace(publishedApplicationPath, '').toLowerCase();
    for (const { kind, term } of terms.values()) {
      let index = text.indexOf(term.toLowerCase());
      let count = 0;
      while (index !== -1 && count < 1000) {
        count += 1;
        index = text.indexOf(term.toLowerCase(), index + term.length);
      }
      if (count > 0) leaks.push({ path: file.path, kind, count, term });
    }
  }

  const report = {
    source,
    files: preview.files.length,
    excluded: preview.excluded.length,
    findings: preview.findings,
    leaks,
    clean: leaks.length === 0
  };

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Kaynak: ${source}`);
    console.log(`Yayın dosyası: ${preview.files.length}, dışlanan: ${preview.excluded.length}`);
    console.log('Arındırma bulguları:');
    if (!preview.findings.length) console.log('  (yok)');
    for (const finding of preview.findings) {
      console.log(`  - ${finding.category}: ${finding.occurrences} (${finding.files.length} dosya)`);
    }
    console.log('Kalan sızıntı:');
    if (!leaks.length) {
      console.log('  (yok)');
    } else {
      for (const leak of leaks) console.log(`  - ${leak.path} [${leak.kind}] ${leak.count}x ${leak.term}`);
    }
    console.log(report.clean ? 'SONUÇ: TEMİZ' : 'SONUÇ: SIZINTI VAR');
  }
  if (!report.clean) exit = 1;
} catch (error) {
  console.error('Denetim başarısız:', error instanceof Error ? error.message : error);
  exit = 2;
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}
process.exit(exit);
