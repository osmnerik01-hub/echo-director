# RAPOR — v0.7 PAKET 10.3: Tek tırnaklı hata metninde plan reddi

## 1. Kapsam

Kullanıcının son aldığı hata iki parçadan oluşuyordu:

1. Oyun çalışma zamanında: `engine.js:48 Uncaught SyntaxError: Unexpected token '{'` ve `favicon.ico` için `404`.
2. Director tarafında: `Error: Akıllı plan kabul edilemez: REQ-001 kod bloğu dengeli sınırda bölünemedi; kapasite aşıldı.` ve arayüzde **“Çözülmesi gereken engel var · 0/0 aşama”**.

Bu paket Director’ın akıllı planlayıcısındaki yanlış reddi düzeltir. Oyun projesi erişim dışı bir konumda olduğu için oyunun kendi kaynak dosyalarına erişilmedi; erişim kapsamı yalnızca çalışma deposuyla sınırlıdır. Gerçek sağlayıcı/model çağrısı yapılmadı; test zayıflatılmadı, hata gizlenmedi.

Başlangıç durumu: HEAD ve `origin/main` = `1248e95b5fab8d15df94d16b52380826fab89367`, son etiket `v0.7-package10.2-accepted`.

## 2. Kök neden

`electron/intelligent-task-planner.ts` içindeki `delimiterState` yalnızca çift tırnağı (`"`) string sınırı sayıyordu. Tek tırnak (`'`) ve template literal/backtick (`` ` ``) yok sayılıyordu.

Kullanıcının hata metni tek tırnak içinde bir süslü parantez taşıyordu:

`Unexpected token '{'`

Planlayıcı bu `{` karakterini kod süslü parantezi sandı, `brace=1` kaldı ve `electron/intelligent-task-planner.ts:525` üzerinden şu uyarıyı üretti:

`REQ-001 kod bloğu dengeli sınırda bölünemedi; kapasite aşıldı.`

`electron/intelligent-task-planner.ts:533` bu uyarı nedeniyle `plan.acceptable=false` yaptı; `electron/project-one.ts:378` da akıllı planı reddetti. Sonuç: **0 aşamalık**, onarılamayan bir `blocked` durum.

Aynı hata sınıfı düz metindeki apostrof için de geçerliydi: `Sistem'in durumu.` gibi bir cümledeki tek tırnak açılmamış string sanılıyordu.

Yerel reproduction, kullanıcının aynı hata metniyle `plan.acceptable=false` ve yukarıdaki uyarıyı verdiğini doğruladı.

## 3. Yapılan değişiklikler

- `electron/intelligent-task-planner.ts`: `delimiterState` artık:
  - eşleşen tek tırnak ve backtick çiftlerini string olarak atlıyor,
  - eşleşmeyen apostrof/backtick’i düz metin noktalaması sayıp yok sayıyor,
  - üç veya daha fazla backtick’i Markdown kod fence’i olarak işliyor,
  - `//` ve `/* … */` yorumlarındaki parantezleri saymıyor,
  - çift tırnak, kaçış karakteri ve gerçek dengesiz süslü/köşeli parantez denetimini koruyor.
- `tests/intelligent-task-planner.test.ts`:
  - Kullanıcının tam hata metniyle planın kabul edildiğini doğrulayan regresyon testi eklendi.
  - Kod bloğunda `'{'` ve `` `}` `` gibi string içi parantezlerin doğrulamayı bozmadığı test eklendi.
  - Önceden var olan dengesiz `{"a":1}}` ve apostrof testleri korundu.

Etkilenmiş akış: konsol hatası metni → gereksinimler çıkarılıyor → plan kabul ediliyor → aşamalar oluşuyor → PAKET 10.2 düzeltmesiyle gerçek tarayıcı doğrulaması devreye giriyor → onarım talimatı üretiliyor.

## 4. Doğrulama zinciri

| Kontrol | Sonuç |
|---|---|
| `npx tsc --noEmit` / `npm run build` | PASS |
| `npm test` | 77 dosya / 632 test PASS |
| `npm run test:unit` (kapı) | 76 dosya / 629 test PASS |
| `npm run test:integration` (kapı) | PASS |
| Yayın kapısı `electron` adımı | PASS |
| Yayın kapısı `user-flow` adımı | PASS |
| Yayın kapısı `visual` adımı | PASS |
| Yayın kapısı `git-review` adımı | PASS — 3 onaylı dosya, 0 dışlanan öğe, `diff --check` temiz |
| Yayın kapısı `verify` | **8/8 zorunlu adım PASS** |
| `node scripts/e2e-verification.mjs` | 13/13 senaryo, 12/12 adım, kabul edilebilir |

Kapı kaydı: `.git/release-gate/PAKET-10.3-Tek-tırnaklı-hata-metninde-plan-reddi-düzeltildi.json`.

E2E metrikleri korundu: gerçek sağlayıcı/model çağrısı **0**, gereksiz model çağrısı **0**, başarısız model çağrısı **0**, kapsama **%100**, kayıp gereksinim **0**, onarım başarısı **%50**, gerçek uygulama testi **%100**, git yayını **true**.

Bu rapor yerel motor, yerel çift, yerel smoke ve yerel Gateway/meta okumasıyla sınırlıdır. Gerçek sağlayıcı kanıtı bulunmadığı için tek başına “v0.7 üretim ortamında tamamlandı” iddiası değildir.

## 5. Gizlilik ve yayın güvenliği

Hata metni yalnızca yerel plan/günlük bağlamında kullanıldı; API anahtarı, kişisel e-posta veya kullanıcı yolu rapora eklenmedi. Erişim dışı oyun projesinin kaynakları okunmadı/değiştirilmedi. Yayın kapısı 3 onaylı dosya, 0 dışlanan öğe bildirdi. Gate push koruması zayıflatılmadı; force push kullanılmaz.

Bu rapor onaylandıktan sonra paket bazlı commit, `main` → `origin/main` push ve `v0.7-package10.3-accepted` etiketi uygulanır; ardından çalışma durulur ve bir sonraki açık `devam et` talimatı beklenir.
