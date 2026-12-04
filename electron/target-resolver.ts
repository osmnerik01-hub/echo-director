import {extractFileHints, extractTargetHints, normalizeForMatch, type ChangeRequest, type TargetHint} from './change-request.js';

/**
 * Hedef çözücü: kullanıcının cümlesini çalışma alanındaki gerçek dosyalara
 * bağlar. Model çağrısı yapmaz; yalnızca dosya adları, semboller ve metin
 * eşleşmeleri üzerinden deterministik bir hedef listesi üretir. Bu liste
 * erişim kısıtı değil, geliştirici modele verilen başlangıç kanıtıdır.
 */
export interface TargetHit {
  path: string;
  line: number;
  snippet: string;
  score: number;
  reasons: string[];
}
export interface TargetResolution {
  hits: TargetHit[];
  files: string[];
  resolved: boolean;
  ambiguous: boolean;
  searched: number;
  notes: string[];
}

export interface TargetResolverInput {
  request: ChangeRequest;
  files: string[];
  read: (relative: string) => string | undefined;
  maxFiles?: number;
  maxTargets?: number;
}

const ignoredPath = /(?:^|\/)(?:node_modules|dist|dist-electron|release|build|coverage|vendor|\.git|\.echo-director|\.self-heal|\.next|\.nuxt|__pycache__|bin|obj|target)(?:\/|$)/i;
const sensitivePath = /(?:^|\/)(?:\.env(?!\.example$)(?:\..*)?|\.npmrc|\.netrc|credentials.*|auth\.json|[^/]+\.(?:pem|key|pfx))$/i;
const binaryExtension = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|tiff?|mp[34]|wav|ogg|woff2?|ttf|otf|eot|pdf|zip|gz|7z|rar|exe|dll|so|dylib|class|jar|wasm|psd|ai|sketch|fig|blend)$/i;
const codeExtension = /\.(?:[cm]?[jt]sx?|mjs|cjs|vue|svelte|astro|py|rb|php|go|rs|java|kt|swift|cs|fs|html?|css|scss|sass|less|json|jsonc|ya?ml|toml|ini|cfg|conf|md|mdx|txt|sql|sh|ps1|bat|xml|svg|graphql|prisma)$/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textFiles(files: string[]): string[] {
  return files.filter(file => {
    if (file.length > 250 || ignoredPath.test(file) || sensitivePath.test(file) || binaryExtension.test(file)) return false;
    if (/(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|composer\.lock|Cargo\.lock|poetry\.lock)$/i.test(file)) return false;
    return codeExtension.test(file) || !/\.[A-Za-z0-9]{1,10}$/.test(file);
  });
}

function lineOf(text: string, index: number): {line: number; snippet: string} {
  const before = text.slice(0, Math.max(0, index));
  const line = before.split('\n').length;
  const start = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const end = text.indexOf('\n', index);
  const snippet = text.slice(start, end === -1 ? Math.min(text.length, start + 400) : end).trim().slice(0, 280);
  return {line, snippet};
}

function pathScore(file: string, hints: TargetHint[], explicitFiles: string[]): {score: number; reasons: string[]} {
  const reasons: string[] = [];
  let score = 0;
  const lower = file.toLocaleLowerCase('tr-TR');
  for (const explicit of explicitFiles) {
    const value = explicit.toLocaleLowerCase('tr-TR');
    if (lower === value) { score += 120; reasons.push('dosya yolu birebir eşleşti: ' + explicit); }
    else if (lower.endsWith('/' + value) || lower === value.replace(/^\.\//, '')) { score += 90; reasons.push('dosya adı eşleşti: ' + explicit); }
    else if (value.includes('/') && lower.endsWith(value)) { score += 80; reasons.push('göreli yol eşleşti: ' + explicit); }
  }
  const tokens = hints.filter(hint => hint.kind === 'phrase' || hint.kind === 'symbol').map(hint => hint.value.toLocaleLowerCase('tr-TR'));
  for (const token of tokens) {
    if (token.length < 4) continue;
    if (lower.includes(token)) { score += 14; reasons.push('dosya adı ipucu: ' + token); }
  }
  // Kısa yollar genelde daha genel/ana dosyalardır; eşitlikte öne alınır.
  if (score > 0) score += Math.max(0, 6 - Math.floor(file.split('/').length / 2));
  return {score, reasons: [...new Set(reasons)].slice(0, 6)};
}

function contentScore(text: string, hints: TargetHint[]): {score: number; reasons: string[]; index: number} {
  const reasons: string[] = [];
  let score = 0;
  let index = -1;
  const lowerText = normalizeForMatch(text);
  for (const hint of hints) {
    if (hint.kind === 'phrase') continue;
    const value = hint.value;
    if (hint.kind === 'quoted') {
      const exact = text.indexOf(value);
      if (exact >= 0) { score += 95; reasons.push('alıntılanan metin bulundu: ' + value.slice(0, 80)); if (index < 0) index = exact; continue; }
      const loose = lowerText.indexOf(normalizeForMatch(value));
      if (loose >= 0) { score += 70; reasons.push('alıntılanan metin büyük/küçük harf farkıyla bulundu: ' + value.slice(0, 80)); if (index < 0) index = loose; }
    } else if (hint.kind === 'selector') {
      const exact = text.indexOf(value);
      if (exact >= 0) { score += 55; reasons.push('seçici bulundu: ' + value); if (index < 0) index = exact; }
    } else if (hint.kind === 'symbol') {
      const match = new RegExp('(?:^|[^\\w$])' + escapeRegex(value) + '(?:$|[^\\w$])').exec(text);
      if (match) { score += 60; reasons.push('sembol bulundu: ' + value); if (index < 0) index = match.index; }
    } else if (hint.kind === 'path') {
      const base = value.split('/').at(-1) ?? value;
      const exact = text.indexOf(base);
      if (exact >= 0 && base.length >= 4) { score += 10; reasons.push('dosya adı içerikte geçiyor: ' + base); if (index < 0) index = exact; }
    }
  }
  const phrases = hints.filter(hint => hint.kind === 'phrase').map(hint => normalizeForMatch(hint.value)).filter(value => value.length >= 4);
  const matched = phrases.filter(value => new RegExp('(?:^|[^\\p{L}\\p{N}_])' + escapeRegex(value) + '(?:$|[^\\p{L}\\p{N}_])', 'u').test(lowerText));
  if (matched.length) {
    score += Math.min(32, matched.length * 8);
    reasons.push('metin anahtarları bulundu: ' + matched.slice(0, 6).join(', '));
    if (index < 0) {
      const first = matched[0]!;
      const found = lowerText.indexOf(first);
      if (found >= 0) index = found;
    }
  }
  return {score, reasons: [...new Set(reasons)].slice(0, 8), index};
}

export function resolveTargets(input: TargetResolverInput): TargetResolution {
  const maxFiles = input.maxFiles ?? 120;
  const maxTargets = input.maxTargets ?? 10;
  const hints = input.request.hints.length ? input.request.hints : extractTargetHints(input.request.text);
  const explicitFiles = input.request.explicitFiles.length ? input.request.explicitFiles : extractFileHints(input.request.text);
  const candidates = textFiles(input.files);
  const scored = candidates
    .map(file => ({file, ...pathScore(file, hints, explicitFiles)}))
    .sort((a, b) => b.score - a.score || a.file.length - b.file.length || a.file.localeCompare(b.file));

  // Dosya ipucu yoksa tüm metin dosyalarını değil, önce olası giriş/arayüz
  // dosyalarını oku; içerik araması yine gerçek eşleşmeyle karar verir.
  const fallbackOrder = (file: string) => /^(?:src|app|components|pages|lib|public)\//i.test(file) || /^(?:index\.html|package\.json|README\.md)$/i.test(file) ? 0 : 1;
  const ordered = scored.some(item => item.score > 0)
    ? scored
    : scored.slice().sort((a, b) => fallbackOrder(a.file) - fallbackOrder(b.file) || a.file.localeCompare(b.file));

  const hits: TargetHit[] = [];
  let searched = 0;
  for (const candidate of ordered) {
    if (searched >= maxFiles) break;
    const text = input.read(candidate.file);
    if (text === undefined || text.includes('\u0000') || text.length > 400_000) continue;
    searched++;
    const content = contentScore(text, hints);
    if (content.score <= 0 && candidate.score <= 0) continue;
    const index = content.index >= 0 ? content.index : 0;
    const {line, snippet} = lineOf(text, index);
    const reasons = [...candidate.reasons, ...content.reasons];
    if (!reasons.length) continue;
    hits.push({path: candidate.file, line, snippet: snippet || '(dosya başlangıcı)', score: candidate.score + content.score, reasons});
  }

  hits.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
  const uniqueFiles = [...new Set(hits.map(hit => hit.path))].slice(0, maxTargets);
  const explicitExisting = explicitFiles
    .map(file => candidates.find(candidate => candidate === file || candidate.endsWith('/' + file)))
    .filter((file): file is string => Boolean(file));
  const files = uniqueFiles.length ? uniqueFiles : [...new Set(explicitExisting)].slice(0, maxTargets);
  const resolved = files.length > 0;
  const top = hits[0]?.score ?? 0;
  const ambiguous = resolved && (top < 30 || new Set(files).size >= 6);
  const notes: string[] = [];
  if (!resolved) notes.push('Hedef dosya yerel aramada bulunamadı; geliştirici model aynı proje içinde arayacak.');
  else if (ambiguous) notes.push('Hedef birden fazla dosyayı işaret ediyor; kanıt listesi geniş tutuldu.');
  if (searched < candidates.length) notes.push('Arama ' + searched + '/' + candidates.length + ' metin dosyasında sınırlandı.');
  return {hits: hits.slice(0, 24), files, resolved, ambiguous, searched, notes};
}
