import type {TaskStrategy} from './task-strategy.js';

/**
 * Otomatik geliştirmenin giriş sözleşmesi.
 *
 * Kullanıcının cümlesi burada yalnızca sınıflandırılır ve hedef ipuçlarına
 * ayrılır. Metin asla yeniden yazılmaz; geliştirici modeline giden talimat
 * kullanıcının kendi cümlesidir. Amaç, "şurayı düzenle" gibi doğrudan
 * isteklerin yol haritası/prompt zincirine takılmadan tek bir düzenlemeye
 * dönüşmesidir.
 */
export type ChangeIntent = 'direct-edit' | 'bounded-change' | 'multi-stage';
export type ChangeOperation = 'replace' | 'remove' | 'add' | 'rename' | 'fix' | 'style' | 'update' | 'unknown';
export type TargetHintKind = 'path' | 'quoted' | 'symbol' | 'selector' | 'phrase';

export interface TargetHint {
  kind: TargetHintKind;
  value: string;
}
export interface ChangeRequest {
  text: string;
  normalized: string;
  intent: ChangeIntent;
  operation: ChangeOperation;
  explicitFiles: string[];
  hints: TargetHint[];
  hasDeicticTarget: boolean;
  reasons: string[];
  bounded: boolean;
}

const operations: Array<{operation: ChangeOperation; pattern: RegExp}> = [
  {operation: 'remove', pattern: /\b(?:kaldır|kaldir|sil|temizle|remove|delete|drop|strip|hide)\b/i},
  {operation: 'rename', pattern: /\b(?:adlandır|adlandir|yeniden adlandır|ismini|rename|label)\b/i},
  {operation: 'add', pattern: /\b(?:ekle|ilave et|oluştur|olustur|add|insert|create|append)\b/i},
  {operation: 'style', pattern: /\b(?:renk|renklendir|tasarım|tasarim|görsel|gorsel|hizala|boyut|stil|style|color|colour|theme|spacing)\b/i},
  {operation: 'fix', pattern: /\b(?:düzelt|duzelt|onar|hata|bug|fix|repair|çöz|coz|resolve)\b/i},
  {operation: 'replace', pattern: /\b(?:değiştir|degistir|replace|swap|yerine)\b/i},
  {operation: 'update', pattern: /\b(?:güncelle|guncelle|düzenle|duzenle|update|edit|adjust|refactor|move|taşı|tasi)\b/i}
];

const actionPattern = /\b(?:ekle|kaldır|kaldir|sil|düzelt|duzelt|değiştir|degistir|güncelle|guncelle|adlandır|adlandir|düzenle|duzenle|oluştur|olustur|gizle|göster|goster|aç|kapat|büyüt|küçült|hizala|renklendir|çevir|onar|temizle|ekle|taşı|tasi|add|remove|delete|fix|change|update|rename|move|edit|create|make|hide|show|toggle|enable|disable|replace|refactor|adjust|increase|decrease|style|redesign|build|implement|rewrite|insert|append|delete)\b/i;

// Türkçe harfler `\b` sınırına girmediği için kelime sınırları Unicode
// lookaround ile kurulur; aksi halde "üç", "şu butonu" gibi ifadeler kaçar.
const multiStagePattern = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:baştan|bastan|sıfırdan|sifirdan|yeniden tasarla|uçtan uca|uctan uca|tüm projeyi|tum projeyi|bütün projeyi|butun projeyi|projeyi (?:analiz|incele|yeniden)|yol haritası|yol haritasi|roadmap|birden fazla|çoklu|coklu|multiple|end[- ]to[- ]end|entire project|whole project|several|two|three|four|five|iki|üç|uc|dört|dort|beş|bes)(?![\p{L}\p{N}_])`,'iu');
const analysisPattern = /\b(?:analiz et|analiz etsin|incele ve planla|plan hazırla|plan hazirla|planla|audit|analy[sz]e|assess|review the project)\b/i;
const deicticPattern = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:` +
  String.raw`(?:şu|bu|su)(?:rayı|rayi|ranın|ranin|rda|ndaki|raki|nu|nun|na|nda)` +
  String.raw`|(?:şu|bu|su)\s+(?:buton|metin|başlık|baslik|satır|satir|dosya|kısım|kisim|bölüm|bolum|alan|yer|kart|menü|menu|ekran|panel|renk|ikon|görsel|gorsel|yazı|yazi|bağlantı|baglanti|kutu|liste|form|menü|öğe|oge)\w*` +
  String.raw`|(?:yukarıdaki|yukaridaki|aşağıdaki|asagidaki)` +
  String.raw`|(?:this|that)\s+(?:part|section|button|text|header|footer|title|label|line|file|element|page|screen|component|menu|sidebar|modal)\w*` +
  String.raw`|the\s+(?:header|footer|button|title|label|placeholder|menu|sidebar|modal)\w*` +
  String.raw`)(?![\p{L}\p{N}_])`,'iu');

const stopwords = new Set([
  'ama','ancak','ile','için','icin','gibi','daha','çok','cok','sonra','önce','once','olarak','olan','bir','bu','şu','su','ve','veya','the','and','for','with','that','this','from','into','please','lütfen','lutfen','bunu','şunu','sunu','hep','tüm','tum','bütün','butun','küçük','kucuk','büyük','buyuk','yeni','eski','şimdi','simdi','artık','artik','sadece','yalnızca','yalnizca','üzerinde','uzerinde','içinde','icinde','arasında','arasinda','de','da','ki','mi','mı','mu','mü',
  'add','remove','delete','fix','change','update','rename','move','edit','create','make','hide','show','toggle','enable','disable','replace','refactor','adjust','increase','decrease','style','redesign','build','implement','rewrite','insert','append','part','section','button','text','header','title','line','file','element','page','screen','component','should','must','need','want'
]);

export function normalizeForMatch(value: string): string {
  return value.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').replace(/\s+/g, ' ').trim();
}

function detectOperation(text: string): ChangeOperation {
  for (const entry of operations) if (entry.pattern.test(text)) return entry.operation;
  return 'unknown';
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function cleanHint(value: string): string {
  return value.replace(/^[\s"'`“”‘’(\[{]+|[\s"'`“”‘’)\]}:;,.!?]+$/g, '').trim();
}

const fileExtension = /\.(?:[cm]?[jt]sx?|mjs|cjs|vue|svelte|astro|py|rb|php|go|rs|java|kt|swift|cs|fs|html?|css|scss|sass|less|json|jsonc|ya?ml|toml|ini|cfg|conf|md|mdx|txt|sql|sh|ps1|bat|xml|svg|graphql|prisma|env\.example)$/i;

export function extractFileHints(text: string): string[] {
  const files: string[] = [];
  const path = /(?:^|[\s("'`])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,10})(?=$|[\s)"'`,.;:])/g;
  for (const match of text.matchAll(path)) {
    const value = cleanHint(match[1]!);
    if (fileExtension.test(value)) files.push(value.replaceAll('\\', '/').replace(/^\.\//, ''));
  }
  const base = /(?:^|[\s("'`])([A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,10})(?=$|[\s)"'`,.;:])/g;
  for (const match of text.matchAll(base)) {
    const value = cleanHint(match[1]!);
    if (fileExtension.test(value)) files.push(value);
  }
  return unique(files).slice(0, 20);
}

function extractQuoted(text: string): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(/[`"'“”‘’]([^`"'“”‘’\n]{2,160})[`"'“”‘’]/g)) {
    const value = cleanHint(match[1]!);
    if (value.length >= 2 && !/^https?:/i.test(value)) values.push(value);
  }
  return unique(values).slice(0, 10);
}

function extractSelectors(text: string): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(/(?:^|\s)([#.][A-Za-z_][\w-]{1,60})(?=\s|$|,|;)/g)) values.push(match[1]!);
  for (const match of text.matchAll(/(\[data-[\w-]+(?:=["'][^"']*["'])?\])/g)) values.push(match[1]!);
  return unique(values).slice(0, 10);
}

function extractSymbols(text: string): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(/\b([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\b/g)) {
    const value = match[1]!;
    if (!fileExtension.test(value) && value.length >= 4) values.push(value);
  }
  for (const match of text.matchAll(/\b([a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+|[a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g)) {
    if (match[1]!.length >= 4) values.push(match[1]!);
  }
  for (const match of text.matchAll(/\b([A-Z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*)\b/g)) {
    if (match[1]!.length >= 4) values.push(match[1]!);
  }
  return unique(values).slice(0, 12);
}

function extractPhrases(text: string): string[] {
  const words = normalizeForMatch(text)
    .split(/[^\p{L}\p{N}_.-]+/u)
    .map(word => word.trim())
    .filter(word => word.length >= 4 && !stopwords.has(word) && !fileExtension.test(word) && !/^\d+$/.test(word));
  return unique(words).slice(0, 24);
}

export function extractTargetHints(text: string): TargetHint[] {
  const hints: TargetHint[] = [];
  for (const value of extractFileHints(text)) hints.push({kind: 'path', value});
  for (const value of extractQuoted(text)) hints.push({kind: 'quoted', value});
  for (const value of extractSelectors(text)) hints.push({kind: 'selector', value});
  for (const value of extractSymbols(text)) hints.push({kind: 'symbol', value});
  for (const value of extractPhrases(text)) hints.push({kind: 'phrase', value});
  return hints;
}

function sentenceCount(text: string): number {
  return text.split(/[.!?\n]+/).map(part => part.trim()).filter(part => part.length >= 3).length;
}

function hasDeliverableList(text: string): boolean {
  const bullets = (text.match(/(?:^|\n)\s*(?:[-*•]|\d+[).])\s+/g) ?? []).length;
  if (bullets >= 2) return true;
  const commas = (text.match(/,/g) ?? []).length;
  const conjunctions = (text.match(/\b(?:ve|and|ayrıca|ayrica|sonra|then)\b/gi) ?? []).length;
  return commas >= 4 && conjunctions >= 2;
}

export function classifyChangeRequest(text: string, strategy: TaskStrategy = 'auto'): ChangeRequest {
  const goal = text.trim();
  const normalized = normalizeForMatch(goal);
  const explicitFiles = extractFileHints(goal);
  const hints = extractTargetHints(goal);
  const hasDeicticTarget = deicticPattern.test(goal);
  const operation = detectOperation(goal);
  const hasAction = actionPattern.test(goal);
  const sentences = sentenceCount(goal);
  const reasons: string[] = [];

  let intent: ChangeIntent;
  if (strategy === 'intelligent') {
    intent = 'multi-stage';
    reasons.push('Kullanıcı akıllı parçalama yaklaşımını seçti.');
  } else if (strategy === 'roadmap') {
    intent = 'multi-stage';
    reasons.push('Kullanıcı yol haritası yaklaşımını seçti.');
  } else if (strategy === 'focused') {
    intent = hasAction || hints.some(hint => hint.kind !== 'phrase') ? 'direct-edit' : 'bounded-change';
    reasons.push('Kullanıcı odaklı yaklaşımı seçti; istek tek aşamaya indirildi, planlama modeli çağrılmadı.');
  } else if (multiStagePattern.test(goal) || hasDeliverableList(goal) || sentences >= 4 || goal.length > 900) {
    intent = 'multi-stage';
    reasons.push('İstek birden fazla teslimat veya uçtan uca hedef içeriyor.');
  } else if (hasAction && (explicitFiles.length > 0 || hasDeicticTarget || hints.some(hint => hint.kind !== 'phrase'))) {
    intent = 'direct-edit';
    reasons.push('İstek somut bir düzenleme fiili ve hedef kanıtı içeriyor.');
  } else if (hasAction) {
    intent = 'direct-edit';
    reasons.push('İstek tek ve sınırlı bir düzenleme; hedef çalışma alanında yerelde aranacak.');
  } else if (analysisPattern.test(goal) || !hasAction) {
    intent = 'multi-stage';
    reasons.push('İstek analiz/planlama gerektiriyor; somut düzenleme hedefi yok.');
  } else {
    intent = 'bounded-change';
    reasons.push('İstek tek teslimat olarak yorumlandı.');
  }

  if (intent !== 'multi-stage' && strategy !== 'focused' && !explicitFiles.length && !hints.some(hint => hint.kind !== 'phrase') && !hasDeicticTarget) {
    reasons.push('Dosya/sembol ipucu yok; hedef yerelde içerik aramasıyla çözülecek.');
  }

  return {
    text: goal,
    normalized,
    intent,
    operation,
    explicitFiles,
    hints,
    hasDeicticTarget,
    reasons,
    bounded: intent !== 'multi-stage'
  };
}
