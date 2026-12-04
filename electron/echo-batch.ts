import {z} from 'zod';

/**
 * Echo Manipulator Batch API istemcisi.
 *
 * Sözleşme: POST /v1/batches, GET /v1/batches/:id, GET /v1/batches/:id/results,
 * POST /v1/batches/:id/cancel. Batch yalnızca birbirinden bağımsız, araç/session
 * gerektirmeyen analiz istekleri için kullanılır; kodlama turu parçalanmaz.
 */
export type BatchMode = 'managed' | 'native';

export interface EchoBatchRequestItem {
  customId: string;
  protocol?: 'chat-completions' | 'responses' | 'messages' | 'gemini';
  request: Record<string, unknown>;
}
export interface EchoBatchSubmission {
  mode: BatchMode;
  independent: true;
  idempotencyKey: string;
  accountId?: string;
  items: EchoBatchRequestItem[];
}
export interface EchoBatchGateway {
  submitBatch(body: EchoBatchSubmission): Promise<{data: unknown; reused: boolean}>;
  batch(id: string): Promise<unknown>;
  batchResults(id: string): Promise<unknown>;
  cancelBatch(id: string): Promise<unknown>;
}

const batchViewSchema = z.object({
  id: z.string().min(1),
  state: z.string().min(1),
  total: z.number().int().nonnegative().optional(),
  progress: z.number().optional(),
  counts: z.record(z.string(), z.number()).optional(),
  cancel_requested: z.boolean().optional(),
  items: z.array(z.object({custom_id: z.string().optional(), customId: z.string().optional(), state: z.string()}).passthrough()).optional()
}).passthrough();
const submitSchema = z.object({batch: batchViewSchema, reused: z.boolean().optional()}).passthrough();
const resultsSchema = z.object({
  batchId: z.string().min(1),
  results: z.array(z.object({
    customId: z.string().min(1),
    state: z.string().min(1),
    error: z.string().nullable().optional(),
    result: z.unknown()
  }).passthrough())
}).passthrough();

export const batchLimits = {maxItems: 500, maxBytes: 4_000_000} as const;
const terminalStates = new Set(['completed', 'partial', 'failed', 'cancelled', 'uncertain']);
const customIdPattern = /^[A-Za-z0-9_.:-]{1,80}$/;
const idempotencyPattern = /^[A-Za-z0-9_.:-]{1,100}$/;

export interface BatchPromptItem {customId: string; prompt: string}
export interface BatchAnalysisItemResult {customId: string; state: string; text: string; error?: string}
export interface BatchAnalysisOutcome {batchId: string; reused: boolean; state: string; results: BatchAnalysisItemResult[]; cancelled: boolean}
export interface BatchAnalysisInput {
  model: string;
  idempotencyKey: string;
  items: BatchPromptItem[];
  mode?: BatchMode;
  system?: string;
  maxTokens?: number;
  pollMs?: number;
  maxWaitMs?: number;
}

export interface EchoBatchClientOptions {
  pollMs?: number;
  maxWaitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function sleepDefault(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
}

function textFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(part => {
    if (typeof part === 'string') return part;
    if (part && typeof part === 'object') {
      const value = part as Record<string, unknown>;
      if (typeof value.text === 'string') return value.text;
      if (typeof value.content === 'string') return value.content;
    }
    return '';
  }).filter(Boolean).join('\n');
  return '';
}

export function batchResultText(result: unknown): string {
  if (typeof result === 'string') return result;
  if (!result || typeof result !== 'object') return '';
  const value = result as Record<string, unknown>;
  const choices = value.choices;
  if (Array.isArray(choices) && choices.length) {
    const first = choices[0] as Record<string, unknown> | undefined;
    if (first) {
      const message = first.message as Record<string, unknown> | undefined;
      const fromMessage = textFromContent(message?.content);
      if (fromMessage) return fromMessage;
      const fromText = textFromContent(first.text);
      if (fromText) return fromText;
    }
  }
  for (const key of ['output_text', 'content', 'text']) {
    const text = textFromContent(value[key]);
    if (text) return text;
  }
  const output = value.output;
  if (Array.isArray(output)) {
    const text = output.map(entry => {
      if (!entry || typeof entry !== 'object') return '';
      return textFromContent((entry as Record<string, unknown>).content);
    }).filter(Boolean).join('\n');
    if (text) return text;
  }
  if (value.response) return batchResultText(value.response);
  if (value.result) return batchResultText(value.result);
  try { return JSON.stringify(result).slice(0, 8000); } catch { return ''; }
}

export class EchoBatchClient {
  private active: string | undefined;
  private cancelled = false;
  private readonly pollMs: number;
  private readonly maxWaitMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(private readonly gateway: EchoBatchGateway, options: EchoBatchClientOptions = {}) {
    this.pollMs = Math.max(250, options.pollMs ?? 2000);
    this.maxWaitMs = Math.max(1000, options.maxWaitMs ?? 20 * 60_000);
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? sleepDefault;
  }

  async analyze(input: BatchAnalysisInput): Promise<BatchAnalysisOutcome> {
    if (!input.model.trim()) throw Error('Batch için model kimliği gerekli.');
    if (!idempotencyPattern.test(input.idempotencyKey)) throw Error('Batch idempotencyKey biçimi geçersiz.');
    if (!input.items.length) throw Error('Batch en az bir öğe gerektirir.');
    if (input.items.length > batchLimits.maxItems) throw Error('Batch en fazla ' + batchLimits.maxItems + ' öğe kabul eder.');
    const customIds = input.items.map(item => item.customId);
    if (new Set(customIds).size !== customIds.length) throw Error('Batch customId değerleri benzersiz olmalı.');
    for (const id of customIds) if (!customIdPattern.test(id)) throw Error('Batch customId biçimi geçersiz: ' + id.slice(0, 40));
    const maxTokens = Math.max(16, Math.min(8192, Math.round(input.maxTokens ?? 600)));
    const body: EchoBatchSubmission = {
      mode: input.mode ?? 'managed',
      independent: true,
      idempotencyKey: input.idempotencyKey,
      items: input.items.map(item => ({
        customId: item.customId,
        request: {
          model: input.model,
          messages: [
            ...(input.system ? [{role: 'system', content: input.system}] : []),
            {role: 'user', content: item.prompt}
          ],
          max_tokens: maxTokens
        }
      }))
    };
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > batchLimits.maxBytes) throw Error('Batch isteği 4 MB sınırını aşıyor.');
    this.cancelled = false;
    const submitted = submitSchema.parse((await this.gateway.submitBatch(body)).data);
    const batchId = submitted.batch.id;
    this.active = batchId;
    let view = submitted.batch;
    const started = this.now();
    try {
      while (!terminalStates.has(view.state)) {
        if (this.cancelled) {
          await this.gateway.cancelBatch(batchId);
          return {batchId, reused: submitted.reused === true, state: view.state, results: [], cancelled: true};
        }
        if (this.now() - started >= this.maxWaitMs) {
          await this.gateway.cancelBatch(batchId);
          throw Error('Batch zaman aşımına uğradı; iptal istendi.');
        }
        await this.sleep(input.pollMs ?? this.pollMs);
        view = batchViewSchema.parse(await this.gateway.batch(batchId));
      }
      const parsed = resultsSchema.parse(await this.gateway.batchResults(batchId));
      const results = parsed.results.map(item => ({
        customId: item.customId,
        state: item.state,
        text: batchResultText(item.result),
        ...(item.error ? {error: item.error} : {})
      }));
      return {batchId, reused: submitted.reused === true, state: view.state, results, cancelled: false};
    } finally {
      if (this.active === batchId) this.active = undefined;
    }
  }

  async cancel(): Promise<boolean> {
    this.cancelled = true;
    if (!this.active) return false;
    await this.gateway.cancelBatch(this.active);
    return true;
  }
}
