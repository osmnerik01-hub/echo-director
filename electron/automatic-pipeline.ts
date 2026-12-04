import {classifyChangeRequest, type ChangeRequest} from './change-request.js';
import {resolveTargets, type TargetResolution} from './target-resolver.js';
import type {AutomaticStage} from '../src/shared.js';
import type {TaskStrategy} from './task-strategy.js';

/**
 * Otomatik geliştirmenin yeni hazırlık katmanı.
 *
 * Eski akış her isteği önce bir modele "yol haritası" olarak yazdırıyor, sonra
 * o metni yeniden yorumluyordu. Bu katman tam tersini yapar: somut düzenleme
 * istekleri yerelde tek aşamaya indirilir, kullanıcının cümlesi birebir korunur
 * ve hedef dosya kanıtı doğrudan geliştirici talimatına eklenir. Yol haritası
 * yalnızca gerçekten çok aşamalı hedefler için kullanılır.
 */
export interface AutomaticPreparation {
  request: ChangeRequest;
  execution: 'focused';
  resolution: TargetResolution;
  stage: AutomaticStage;
  summary: string;
}

export interface PrepareDirectInput {
  goal: string;
  strategy?: TaskStrategy;
  files: Record<string, string>;
  read: (relative: string) => string | undefined;
}

function shortTitle(goal: string): string {
  const first = goal.split('\n').map(line => line.trim()).filter(Boolean)[0] ?? goal;
  return first.length <= 140 ? first : first.slice(0, 137) + '…';
}

export function directCriteria(request: ChangeRequest, resolution: TargetResolution): string[] {
  const criteria = [
    'Kullanıcının istediği değişiklik kaynakta birebir uygulanır: ' + request.text.replace(/\s+/g, ' ').slice(0, 240)
  ];
  if (resolution.files.length) {
    criteria.push('Değişiklik hedef kaynaklarda görülür ve aynı davranışa bağlı diğer başvurular güncellenir: ' + resolution.files.slice(0, 5).join(', '));
  } else {
    criteria.push('İsteği karşılayan gerçek kaynak dosya bulunup güncellenir; yalnızca plan veya özet üretilmez.');
  }
  criteria.push('İlgili otomatik kontroller gerçek sonuçlarıyla doğrulanır; başarısız veya atlanan zorunlu kontrol başarı sayılmaz.');
  return criteria;
}

export function buildDirectInstruction(input: {goal: string; directive: {operation: string; targets: Array<{path: string; line: number; snippet: string; reason: string}>; files: string[]; resolved: boolean; ambiguous: boolean; notes: string[]}}): string {
  const {goal, directive} = input;
  const evidence = directive.targets.length
    ? directive.targets.slice(0, 8).map(target => '- ' + target.path + ':' + target.line + ' — ' + target.reason + '\n  `' + target.snippet.replace(/`/g, "'").slice(0, 240) + '`').join('\n')
    : '- (yerel aramada kesin hedef bulunamadı)';
  const scopeLine = directive.files.length
    ? 'Başlangıç dosyaları: ' + directive.files.join(', ')
    : 'Başlangıç dosyası yok; isteği karşılayan kaynağı proje içinde bul.';
  const ambiguity = directive.ambiguous
    ? '\nHedef birden fazla dosyayı işaret ediyor. Yalnızca isteği gerçekten karşılayan dosyaları değiştir; kanıt listesini körü körüne genişletme.'
    : '';
  const notes = directive.notes.length ? '\nYerel arama notu: ' + directive.notes.join(' ') : '';
  return [
    'KULLANICI İSTEĞİ (aynen uygula; yeniden yorumlama, kapsamı büyütme):',
    goal,
    '',
    'DEĞİŞİKLİK TÜRÜ: ' + directive.operation,
    'HEDEF KANITLAR (yerel arama; uygulamadan önce doğrula):',
    evidence,
    scopeLine + ambiguity + notes,
    '',
    'UYGULAMA KURALLARI:',
    '1. İsteği olduğu gibi yerine getir. Yeni özellik, yeniden tasarım, yol haritası veya ekstra refactor üretme.',
    '2. Önce hedef kanıtı oku. Kanıt güncel değilse yalnızca aynı amaca hizmet eden yakın dosyalarda ara; projeyi baştan tarama.',
    '3. Değişikliği kaynak dosyada gerçekten uygula. Plan, özet veya niyet metniyle bitirme.',
    '4. Aynı davranışa bağlı eski metin, ayar, stiller ve çağrıları istek kapsamında güncelle; ilgisiz kodu değiştirme.',
    '5. Değişiklikle doğrudan ilgili testleri/dokümanı güncelle ve hedefli kontrol çalıştır. Director tam doğrulamayı ayrıca yapar.',
    '6. Mevcut kullanıcı değişikliklerini ve proje davranışını koru. Çözemediğin noktayı dürüstçe bildir.'
  ].join('\n').slice(0, 12000);
}

export function prepareDirectAutomatic(input: PrepareDirectInput): AutomaticPreparation | undefined {
  const request = classifyChangeRequest(input.goal, input.strategy ?? 'auto');
  if (request.intent === 'multi-stage') return undefined;
  const resolution = resolveTargets({
    request,
    files: Object.keys(input.files),
    read: input.read
  });
  const stage: AutomaticStage = {
    id: 'direct',
    title: shortTitle(request.text),
    goal: request.text,
    scope: resolution.files.length ? resolution.files : ['.'],
    criteria: directCriteria(request, resolution),
    status: 'pending'
  };
  const summary = request.intent === 'direct-edit'
    ? 'Doğrudan düzenleme: tek aşama, model planlaması yok.' + (resolution.files.length ? ' Hedef: ' + resolution.files.slice(0, 3).join(', ') + '.' : ' Hedef yerelde bulunamadı; geliştirici model arayacak.')
    : 'Sınırlı değişiklik: tek aşama olarak hazırlandı; yol haritası modeli çağrılmadı.';
  return {request, execution: 'focused', resolution, stage, summary};
}
