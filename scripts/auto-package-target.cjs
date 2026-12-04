const fs = require('node:fs');
const path = require('node:path');

const MARKER = 'echo-director-auto-package';

/** Kabul edilmiş release'larla karışmaması için sabit, belirgin bir geliştirme paketi adı. */
function autoPackageName(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Geçersiz sürüm numarası.');
  return `ECHO-DIRECTOR-${version}-CANLI`;
}

function resolveAutoPackage(root, version) {
  const resolved = path.resolve(root);
  const name = autoPackageName(version);
  const target = path.join(resolved, 'release', name);
  if (path.dirname(target) !== path.join(resolved, 'release')) throw Error('Geçersiz otomatik paket yolu.');
  return { name, target, marker: path.join(target, '.auto-package.json') };
}

/** Yalnızca bu araç tarafından, bu depo için oluşturulmuş klasör silinebilir. */
function isOwnedDevPackage(target, marker, root) {
  try {
    const value = JSON.parse(fs.readFileSync(marker, 'utf8'));
    return value.marker === MARKER && path.resolve(value.root) === path.resolve(root);
  } catch {
    return false;
  }
}

module.exports = { MARKER, autoPackageName, resolveAutoPackage, isOwnedDevPackage };
