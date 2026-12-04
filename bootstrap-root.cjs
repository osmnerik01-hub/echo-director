const fs = require('node:fs');
const path = require('node:path');

/**
 * Paketlenmiş uygulama, onarım adayı ve kaynak geliştirme modu için tek kök
 * çözümü. Geliştirme modunda aday kökü ve iyileştirilmiş anlık görüntü
 * devre dışıdır; her zaman derlenmiş kaynak çalışır.
 */
function resolveBootstrap(dir, smokeRootValue, dev) {
  const smokeRoot = !dev && smokeRootValue && path.isAbsolute(smokeRootValue)
    ? path.resolve(smokeRootValue)
    : undefined;
  const candidate = smokeRoot && fs.existsSync(path.join(smokeRoot, 'dist-electron', 'electron', 'main.js'))
    ? smokeRoot
    : undefined;
  const root = candidate ?? path.resolve(dir);
  return { root, entry: path.join(root, 'dist-electron', 'electron', 'main.js') };
}

module.exports = { resolveBootstrap };
