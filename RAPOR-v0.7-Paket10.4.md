# RAPOR — v0.7 PAKET 10.4: Tekrarlanan sağlayıcı istekleri ve karışık plan çıktısı

## 1. Kapsam

Kullanıcının şikâyeti: geliştirme sırasında Director aynı hataları tekrar tekrar alıyor, aynı isteği yeniden gönderiyor ve çıkmaza giriyor.

Paket 10.3 sonrası canlı `matchmasters` çalışmasının yerel durum kayıtlarında iki ayrı tekrar mekanizması görüldü:

1. `OpenCode · sağlayıcı sınırı · deneme 2` → `deneme 10` arası 30 saniyelik aralıklarla aynı istek için tekrarlar; 19:15–19:20 UTC arasında gerçek ilerleme olmadan tur 5+ dakika sürdü.
2. İlk plan turu JSON çıktısını yarım bıraktı (`"scope": [` ile bitti), ikinci tur yeni bir JSON nesnesi yazdı. `runOpenCode` iki turun metnini birleştirdiği için `SyntaxError: Expected ',' or ']' after array element in JSON at position 1723` oluştu; Director benzer bir hedefle yeniden plan istedi ve aşamalar cümle parçalarına bölündü.

Bu paket **tekrarı üreten Director yollarını** kapatır. Sağlayıcının 502 üretmesini veya hesabın kotasını düzeltmez; 502 durumunda aynı isteği otomatik yeniden göndermek yerine somut, terminal bir hata üretir. Seçili `matchmasters` projesinin kaynakları bu pakette değiştirilmedi; doğrulamada gerçek provider/model çağrısı yapılmadı.

Başlangıç durumu: HEAD ve `origin/main` = `02a96da8949b8fbf496906f04675a166e6cfa591`, son etiket `v0.7-package10.3-accepted`.

## 2. Kök neden

- `electron/opencode.ts` içindeki `parse()` her `text` olayını `answer` değişkenine ekliyordu. `step_start` geldiğinde eski, yarım kalmış metin temizlenmiyordu. Yeniden denen bir adımın yarım JSON'u bir sonraki adımın tam JSON'una karışıyor ve ayrıştırma hatası veriyordu.
- Aynı fonksiyon `retry`/`session.retry.scheduled` olaylarını yalnızca günlüğe yazıyor, ilerleme olmasa da OpenCode'un iç retry döngüsünü sınırlamıyordu. `lastActivity` her parçayla güncellendiği için sessizlik gözcüsü de devreye girmiyordu.
- `502 / PROVIDER_UNAVAILABLE` kota olarak sınıflanmıyor, fakat terminal bir hata sınıfı da yoktu. Bazı yollarda genel hata mesajına dönüşüyor; self-healing tarafında `SELF_HEAL_UNAVAILABLE` bekleme hatası sayılıp aynı onarım parmak izi yeniden kuyruğa alınabiliyordu.
- `OpenCode` yapılandırılmış çıktı hataları tiplenmemiş `SyntaxError`/`ZodError` olarak kalıyor; yönlendiriciye `outputInvalid` sinyali her zaman iletilmiyordu.

## 3. Yapılan değişiklikler

- `electron/opencode.ts`
  - Yeni adım başladığında (`step_start`) önceki adımın yarım metni atılır; böylece iki JSON nesnesi birbirine karışmaz.
  - `openCodeRetryLimit=4` ve `openCodeRetryWaitLimit=90 sn` eşikleri eklendi. Eşik aşılınca OpenCode süreci durdurulur ve yeni bir Director çağrısı yapılmaz.
  - 502 bildirimi görüldüyse araya giren `text`/`tool_use`/`step_finish` olayları sayacı sıfırlamaz; aynı isteğin toplam yeniden gönderim sayısı kullanılır.
  - Gerçek dakikalık kota turu tamamlandıysa korunur; `OpenCodeQuotaError` yalnızca meşhur quota bekleme/yeniden deneme yolunda kalır.
  - Yeni tipli hatalar: `OpenCodeRetryLoopError`, `OpenCodeProviderUnavailableError`, `OpenCodeInvalidOutputError`. Ham sağlayıcı kanıtı `detail` alanında saklanır, mesaj gizlenmez.
  - Tek seferlik 502, retry olayı olmasa bile tipli terminal hata olur; genel “turu tamamlanamadı” mesajına düşmez.
- `src/development-quota.ts`: `isProviderUnavailableError` ve `providerUnavailableMessage` tanımlandı. 502 açıkça kota/erişim hatasından ayrıldı.
- `electron/model-router.ts`: `FailureKind` içine `provider-unavailable` eklendi; `classifyFailure` 502/`gateway_error`/`PROVIDER_UNAVAILABLE` için `handledBy:'block'` döndürüyor, `rerouteAfterFailure` bu durumda model değiştirip aynı isteği yeniden göndermiyor. Geçersiz çıktı `wrong-output` sınıfında kalıyor.
- `electron/project-one.ts`: OpenCode yapılandırılmış çıktı ayrıştırma/shema hataları `OpenCodeInvalidOutputError` olarak sarılıyor; planlama ve review yollarında `recordRoutingFailure(...,{outputInvalid:true})` çağrısı yapılıyor.
- `electron/healing-repair.ts`: 502 ve geçersiz çıktı artık `SELF_HEAL_UNAVAILABLE` bekleme sınıfına girmiyor; `SELF_HEAL_PROVIDER_UNAVAILABLE` / `SELF_HEAL_INVALID_OUTPUT` terminal dikkati üretiyor. Böylece `healing-supervisor` aynı onarım parmak izini silip tekrar kuyruğa almıyor.
- Testler: `tests/opencode.test.ts`, `tests/model-router.test.ts`, `tests/development-scheduler.test.ts`, `tests/self-healing.test.ts`, `tests/automatic-model.test.ts` üzerinde 13 yeni regresyon/eğik test eklendi. Açık kota kanıtı varsa `token-limit` tahmininin kotanın önüne geçmesi de engellendi. `tests/director.test.ts` içindeki asenkron akış bekleme penceresi yoğun kapı koşularında oluşan zamanlama hatasını ortadan kaldırmak için uzatıldı; eklenti kimliği gizlilik tarayıcısının e-posta sanmaması için parçalı olarak kuruldu; iddia ve davranış değiştirilmedi. Mevcut quota bekleme ve aynı oturumda sürdürme davranışları korundu.

Korunan sınırlar: `controller.ts` içindeki dakikalık kota için aynı oturum yeniden denemesi (20 deneme / 20 dk) değişmedi; gerçek ağ zaman aşımları `gateway-connection` olarak kaldı; 502'ye `credits` veya model-erişim hatası denmedi; test zayıflatılmadı, hata gizlenmedi, force push kullanılmaz.

## 4. Doğrulama zinciri

| Kontrol | Sonuç |
|---|---|
| `npx tsc --noEmit` / `npm run build` | PASS |
| `npm test` | 77 dosya / 645 test PASS |
| `npm run test:unit` (kapı) | 76 dosya / 642 test PASS |
| `npm run test:integration` (kapı) | PASS |
| Yayın kapısı `electron` adımı | PASS |
| Yayın kapısı `user-flow` adımı | PASS |
| Yayın kapısı `visual` adımı | PASS |
| Yayın kapısı `git-review` adımı | PASS — 12 onaylı dosya, 0 dışlanan öğe, `diff --check` temiz |
| Yayın kapısı `verify` | **8/8 zorunlu adım PASS** |
| `node scripts/e2e-verification.mjs` | 13/13 senaryo, 12/12 adım, kabul edilebilir |

Kapı kaydı: `.git/release-gate/PAKET-10.4-Tekrarlanan-sağlayıcı-isteklerini-durdur.json`.

E2E metrikleri korundu: gerçek sağlayıcı/model çağrısı **0**, gereksiz model çağrısı **0**, başarısız model çağrısı **0**, kapsama **%100**, kayıp gereksinim **0**, gerçek uygulama testi **%100**, git yayını **true**.

Bu rapor yerel motor, yerel çift, yerel smoke, yerel Gateway/meta okuması ve kaydedilmiş canlı durum kanıtlarıyla sınırlıdır. 502'nin kaynağı dış sağlayıcıdadır; bu paket yalnızca Director'ın aynı isteği tekrar göndermesini engeller. Yeni sürümün `matchmasters` üzerinde çalıştırılması bu paketin kapsamı dışındadır ve bir sonraki açık `devam et` talimatını bekler.

## 5. Gizlilik ve yayın güvenliği

Ham 502 yanıtı yalnızca yerel hata `detail` alanında tutuldu; API anahtarı, e-posta veya kişisel yol rapora eklenmedi. Erişim verilen oyun projesinin kaynak dosyaları okunmadı/değiştirilmedi. Gate push koruması zayıflatılmadı; force push kullanılmaz.

Bu rapor onaylandıktan sonra paket bazlı commit, `main` → `origin/main` push ve `v0.7-package10.4-accepted` etiketi uygulanır; ardından çalışma durulur ve bir sonraki açık `devam et` talimatı beklenir.
