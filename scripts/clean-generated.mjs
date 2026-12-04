import fs from 'node:fs';
import path from 'node:path';

const GENERATED = new Set([
  'analysis-tests', 'artifact-tests', 'automatic-tests', 'chat-idea-tests',
  'chatgpt-plan-project-tests', 'full-access-tests', 'generic-tests', 'hub-tests',
  'inventory-tests', 'privacy-tests', 'readonly-tests', 'sandbox-tests',
  'store-migration-tests', 'stream-tests', 'test-runs', 'v2-tests', 'v3-tests',
]);

function megabytes(bytes) {
  return (bytes / 1024 / 1024).toFixed(1);
}

function measure(target) {
  let files = 0;
  let bytes = 0;
  const stack = [target];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      let stat;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        stack.push(full);
        continue;
      }
      files += 1;
      bytes += stat.size;
    }
  }
  return { files, bytes };
}

function assertInside(root, target) {
  const resolved = path.resolve(target);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Güvenlik: hedef proje kökü dışında: ${resolved}`);
  }
  return resolved;
}

export function cleanGenerated(root, { dryRun = false, log = console.log } = {}) {
  const base = fs.realpathSync(root);
  const targets = [];
  const director = path.join(base, '.echo-director');
  if (fs.existsSync(director) && !fs.lstatSync(director).isSymbolicLink()) {
    for (const entry of fs.readdirSync(director, { withFileTypes: true })) {
      if (!GENERATED.has(entry.name) || !entry.isDirectory() || entry.isSymbolicLink()) continue;
      targets.push(path.join(director, entry.name));
    }
  }

  const results = [];
  for (const target of targets) {
    const safe = assertInside(base, fs.realpathSync(target));
    const size = measure(safe);
    results.push({ path: path.relative(base, safe), ...size });
    if (!dryRun) {
      fs.rmSync(safe, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
    }
  }

  const files = results.reduce((sum, item) => sum + item.files, 0);
  const bytes = results.reduce((sum, item) => sum + item.bytes, 0);

  if (log) {
    if (results.length === 0) {
      log('Temizlenecek üretilmiş dosya yok.');
    } else {
      for (const item of results) {
        log(`${dryRun ? '[deneme] ' : ''}${item.path}: ${item.files} dosya, ${megabytes(item.bytes)} MB`);
      }
      log(`${dryRun ? 'Silinecek' : 'Silindi'}: ${results.length} öğe, ${files} dosya, ${megabytes(bytes)} MB`);
    }
  }

  return { results, files, bytes };
}
