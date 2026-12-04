import type {EchoBatchClient} from './echo-batch.js';
import {normalizeForMatch} from './change-request.js';

/**
 * Belirsiz hedefleri Echo Manipulator batch API'siyle daraltır.
 *
 * Yalnızca yerel arama tek bir dosyayı kesinleştiremediğinde çalışır. Her
 * dosya bağımsız bir batch öğesidir; model yalnızca "bu dosya istenen
 * değişikliği içeriyor mu?" sorusunu yanıtlar. Dönen eşleşmeler yine gerçek
 * dosya yollarıyla doğrulanır; modelin cevabı tek başına kanıt sayılmaz.
 */
export interface BatchTargetAnalysis {
  files: string[];
  resolved: boolean;
  notes: string[];
  batch?: {id: string; state: string; items: number; completed: number; reused: boolean};
}

export interface BatchTargetInput {
  client: EchoBatchClient;
  model: string;
  goal: string;
  candidates: string[];
  read: (relative: string) => string | undefined;
  idempotencyKey: string;
  maxItems?: number;
  maxChars?: number;
}

const requestSystem = [
  'Sen bir kaynak hedefleme yardımcısısın. Kullanıcının düzenleme isteğini ve tek bir dosya içeriğini alırsın.',
  'Bu dosyanın isteği uygulamak için değiştirilmesi gerekiyor mu? Yalnızca kanıta bak.',
  'Yanıtı SADECE şu JSON biçiminde ver: {"match":true|false,"reason":"kısa gerekçe"}',
  'Emin değilsen match=false döndür. Kod önerisi yazma, dosyayı yeniden yazma.'
].join(' ');

function parseMatch(text: string): boolean | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as {match?:unknown};
    return typeof value.match === 'boolean' ? value.match : undefined;
  } catch {
    return undefined;
  }
}

function rankCandidates(goal: string, candidates: string[], maxItems: number): string[] {
  const tokens = normalizeForMatch(goal).split(/[^\p{L}\p{N}_.-]+/u).filter(token => token.length >= 4);
  const scored = candidates
    .filter(file => file.length <= 250)
    .map(file => {
      const lower = file.toLocaleLowerCase('tr-TR');
      let score = 0;
      for (const token of tokens) if (lower.includes(token)) score += 1;
      if (/^(?:src|app|components|pages|lib|public)\//i.test(file)) score += 0.5;
      return {file, score};
    })
    .sort((a, b) => b.score - a.score || a.file.length - b.file.length || a.file.localeCompare(b.file));
  return scored.slice(0, maxItems).map(item => item.file);
}

export async function analyzeTargetsWithBatch(input: BatchTargetInput): Promise<BatchTargetAnalysis> {
  const maxItems = Math.max(1, Math.min(40, input.maxItems ?? 12));
  const maxChars = Math.max(1000, Math.min(12_000, input.maxChars ?? 5000));
  const candidates = rankCandidates(input.goal, input.candidates, maxItems);
  const items: Array<{customId: string; prompt: string}> = [];
  for (const [index, path] of candidates.entries()) {
    const content = input.read(path);
    if (!content || content.includes('\u0000')) continue;
    items.push({
      customId: 'f' + index,
      prompt: 'KULLANICI İSTEĞİ:\n' + input.goal.slice(0, 4000) + '\n\nDOSYA: ' + path + '\n\nİÇERİK (kısaltılmış):\n' + content.slice(0, maxChars)
    });
  }
  if (!items.length) return {files: [], resolved: false, notes: ['Batch hedefleme için okunabilir aday dosya yok.']};
  const outcome = await input.client.analyze({
    model: input.model,
    idempotencyKey: input.idempotencyKey,
    items,
    system: requestSystem,
    maxTokens: 160
  });
  const matched = new Set<string>();
  const notes: string[] = [];
  let completed = 0;
  for (const result of outcome.results) {
    if (result.state === 'completed') completed++;
    if (result.error) { notes.push(result.customId + ': ' + result.error); continue; }
    const match = parseMatch(result.text);
    if (match === true) {
      const index = Number(result.customId.replace(/^f/, ''));
      const path = candidates[index];
      if (path) matched.add(path);
    }
  }
  const files = [...matched];
  if (!files.length) notes.push('Batch analizi isteği karşılayan dosya bildirmedi.');
  return {
    files,
    resolved: files.length > 0,
    notes,
    batch: {id: outcome.batchId, state: outcome.state, items: items.length, completed, reused: outcome.reused}
  };
}
