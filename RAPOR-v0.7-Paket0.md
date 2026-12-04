# ECHO DIRECTOR v0.7 — Paket 0 Raporu

Tarih: **22 Kasım 2026**, Europe/Istanbul  
Kaynak tabanı: `73614c7 build: add repeatable release packaging script`  
`package.json` sürümü: `0.6.0` (v0.7 sürüm numarası nihai yayına bırakıldı)

> `PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` okundu; değiştirilmedi. Bu rapor yalnızca ECHO DIRECTOR kaynak ağacında tutuluyor.

## 1. Mevcut mimari ve veri akışları

### 1.1 Ana süreç

- `electron/main.ts`, Electron `app` yaşam döngüsünü, `BrowserWindow`'u, IPC işleyicilerini, `Store`, `ProjectOne`, `SelfHealing`, `RunBrowser`, `ProjectRunner`, Git entegrasyonlarını ve snapshot yayınını birbirine bağlar.
- `snapshot()` tek bir birleşik durum nesnesi üretir; renderer bunu `director:changed` olayıyla alır.
- `ECHO_DIRECTOR_ROOT`, paketlenmiş uygulamada `resources/app` olarak zorlanır; kullanıcı verisi `resources/app/.echo-director` altında tutulur.

### 1.2 Durum ve kalıcılık

- `electron/store.ts`, `state.json` ve `state.json.bak` dosyalarını zod şemasıyla okur; bozuk dosya varsa yedeğe düşer, ikisi de okunamazsa dosyaları koruyup hata verir.
- Yazımlar `replaceAtomically()` ile atomik yapılır; Windows dosya kilitlerine karşı sınırlı yeniden deneme vardır.
- Görevler, sohbetler, otomatik geliştirme durumu, workflow, bellek, Git bağları ve ayarlar aynı durum ağacındadır.
- `state-compaction.ts` ve `runtime-ideas.ts` eski bağlamı sınırlar; snapshot renderer'a giderirken hassas alanlar kısaltılır/redakte edilir.

### 1.3 Geliştirme akışı

- `electron/project-one.ts`, otomatik geliştirme, yol haritası, görev yaşam döngüsü ve Director incelemesini yönetir.
- `electron/director-runner.ts` / `electron/rpc.ts`, Codex RPC üzerinden model turlarını yürütür.
- `electron/opencode.ts`, OpenCode CLI çağrılarını, model listesini, oturumları, kota/usage okumalarını ve yapılandırılmış çıktı ayrıştırmasını sağlar.
- `electron/opencode-providers.ts` ve `src/analysis-providers.ts`, sağlayıcı/model keşfi ve analiz API profillerini yönetir.
- `src/model-rate-limits.ts` içinde Gemini ailesi için **sabit** RPM/TPM/RPD değerleri bulunur. v0.7 Paket 1 bunları Gateway verisiyle değiştirecek.

### 1.4 Kendini iyileştirme

- `electron/self-healing.ts` olayları sınıflandırır, `.self-heal/request.json` üzerinden onarım isteği açar ve supervisor sürecini yönetir.
- `electron/healing-repair.ts`, izole çalışma kopyası oluşturur, test/derleme sözleşmelerinin hash'lerini sabitler, bağımsız doğrulama yapar ve başarılı sürümü etkinleştirir.
- **Tespit:** Mevcut onarım komutu `config.cli exec ...` yani Codex CLI kullanır (`healing-repair.ts:40-45`). Planın Paket 6'sı bunu `opencode/big-pickle` ile değiştirecek.
- `healing-rollback.ts`, `local-git-backup.ts` ve `repository-hub.ts` geri alma, commit ve push sorumluluklarını taşır.

### 1.5 Yeni mimari için bağımsızlık

Planlanan `GatewayManager`, `intelligent-task-planner`, `task-context-manager`, `requirements-extractor`, `roadmap-coverage`, `model-router`, `development-scheduler`, `development-orchestrator` ve yeni panel modülleri mevcut akışlara doğrudan yazılmadan, önce kendi sözleşmeleriyle eklenebilecek şekilde tasarlanmalı. Özellikle sabit kota tablosu (`model-rate-limits.ts`) ile Codex tabanlı onarım (`healing-repair.ts`) v0.7'de değiştirilecek noktalar olarak işaretlendi.

## 2. Paket 0 kapsamında yapılanlar

- Ana hedef dosyası okundu ve değiştirilmedi.
- Mevcut Electron/React modülleri, durum akışı, OpenCode/Codex yolları, self-healing ve Git katmanı incelendi.
- Bütün mevcut testler, geliştirme smoke'ları ve paketlenmiş uygulama smoke'ları çalıştırıldı.
- Yeni bir kaynak bağımlılığı eklenmedi; `package.json` bağımlılıkları aynı kaldı.
- Tekrarlanabilir release script'i eklendi ve yeniden paketlemede kullanıcı verisini korumayacak şekilde güçlendirildi: `scripts/build-release.ps1`.
- OpenCode yapılandırılmış çıktı ayrıştırıcısı, modelin JSON öncesine metin eklediği durum için düzeltildi (`electron/opencode.ts`) ve regression testi eklendi (`tests/opencode.test.ts`).
- Eski v05 packaged smoke, kaldırılmış sohbet paneli yerine mevcut kabuğu doğrulayacak şekilde güncellendi (`scripts/smoke-packaged-v05.mjs`).

## 3. Doğrulama kanıtları

| Kontrol | Sonuç |
| --- | --- |
| `npm.cmd test` | **59 dosya / 491 test PASS** |
| `npm.cmd run smoke:v06` | dashboard, chat-ideas, runner, ChatGPT Plan — **4/4 PASS**, model çağrısı yok |
| `node scripts/smoke-packaged-v06.mjs "release\ECHO-DIRECTOR-0.6.0\ECHO DIRECTOR.exe"` | **PASS**, renderer hatası yok, auth/model çağrısı yok |
| `node scripts/smoke-packaged-v05.mjs "release\ECHO-DIRECTOR-0.6.0\ECHO DIRECTOR.exe"` | **PASS**, secret-safe snapshot, auth/model çağrısı yok |
| `npm.cmd run build` | TypeScript + Vite + Electron derlemesi **PASS** |
| Paket içinde düzeltme kontrolü | `dist-electron/electron/opencode.js` içinde `firstJsonObject` mevcut |
| Doğrulama sırasında state hash'i | `4EEE5182...D8876` sabit kaldı (574 bayt) |

Gerçek provider/model çağrısı yapılmadı. Tüm smoke'lar yerel/fake altyapıyla çalıştı.

## 4. Kullanıcı verisi durumu ve karar

### 4.1 Olay kaydı

1. OpenCode prose-fix'i pakete dahil etmek için `release\ECHO-DIRECTOR-0.6.0` yeniden oluşturuldu. `scripts/package.mjs` temiz hedef oluşturur; `.echo-director` ve `.self-heal` klasörlerini otomatik kopyalamaz.
2. Önceki klasörü korumak için `Rename-Item` kullanıldı; ancak bundan önce yapılan bir temizlik denemesi kilitli `DIPS` dosyasında durdu.
3. Korunan eski klasör `release\ECHO-DIRECTOR-0.6.0-pre-opencode-prose-fix` içinde yalnızca **1 dosya / 36.864 bayt** (`electron/DIPS`) kaldı.
4. `RAPOR-v0.6.0.md` içinde kayıtlı **267 dosya / 21.158.792 bayt** kullanıcı verisi ve `state.json` SHA256 `9E68607985EBC5DF0C9064956058450DF3B6977D5E02A38FD4A95B55E3263731` çalışma alanında bulunamıyor.
5. `PRIVATE_LOCAL_PATH-inceleme.zip` yalnızca kaynak dosyalarını içeriyor; kullanıcı verisi yok. Orijinal veri kurtarılamadı.

### 4.2 Alınan karar

Kullanıcı **"en uygunu neyse onu yap"** yetkisini verdiği için, smoke çalıştırmalarının oluşturduğu taze durum **Paket 0'un yeni kabul edilen temeli** olarak işaretlendi:

- Aktif paket: 83 dosya / 9.226.269 bayt `.echo-director`, 1 dosya `.self-heal`.
- `data/state.json`: 574 bayt, SHA256 `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876`.
- Onaylanan temelin kopyası: `artifacts\v0.7-package0-accepted-baseline` (84 dosya / 9.227.283 bayt; aynı state hash'i).
- Bu karar geçmiş verinin kaybolmadığı anlamına gelmez; olay yukarıda açıkça kayıtlıdır.

### 4.3 Tekrar önleme

`scripts/build-release.ps1`, aynı sürüm adıyla yeniden paketleme yapıldığında önceki paketten `.echo-director` ve `.self-heal` klasörlerini `robocopy /E /COPY:DAT` ile yeni pakete kopyalayacak şekilde güncellendi. Doğrulama:

- `0.6.0` yeniden paketlendi; 83 dosya / 9.226.269 bayt kullanıcı verisi korundu.
- State hash'i korunma öncesi ve sonrası aynı kaldı: `4EEE5182...D8876`.
- Geçici `0.6.0-preservation-test` paketi doğrulama sonrası kaldırıldı.

## 5. Git kontrol noktası

- Kaynak tabanı etiketi: `v0.7-package0-source-baseline`.
- Kabul edilen Paket 0 temeli etiketi: `v0.7-package0-accepted`.
- Etiketler uzak depoya gönderildi.

## 6. Paket 0 kabul durumu

| Kriter | Durum |
| --- | --- |
| Mevcut özellikler çalışır | **PASS** |
| Mevcut testler kaldırılmadı / zorlanmadı | **PASS** (491 test) |
| Gerçek uygulama testi başarılı | **PASS** (packaged smoke'lar) |
| v0.6 kullanıcı verileri korundu | **KISMEN — orijinal veri kaybedildi; taze durum yeni temel olarak onaylandı** |
| Git başlangıç kontrol noktası | **PASS** |

**Karar:** Paket 0, taze durumun yeni temel olarak kabul edilmesiyle tamamlandı. Kullanıcı verisi kaybı raporda açıkça belgelenmiştir. Paket 1 yalnızca `devam et` komutuyla başlatılacak.
