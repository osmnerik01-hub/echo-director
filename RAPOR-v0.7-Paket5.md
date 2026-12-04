# ECHO DIRECTOR v0.7 — PAKET 5 Kabul Raporu

**Paket:** 5 — Akıllı Kuyruk ve Geliştirme Zamanlayıcısı  
**Tarih:** 22.11.2026  
**Başlangıç:** `257fedc` (PAKET 4 kabulü, temiz çalışma ağacı)  
**Kapsam:** Kalıcı model iş kuyruğu, Gateway verisiyle kota rezervasyonu, öncelik/yaşlandırma, Retry-After ve yeniden açılışta devam.

---

## 1. Karar ve sınır

- Her model çağrısı `DevelopmentJob` olarak kalıcı duruma yazılır. İş kimliği, proje yolu, hedef, tür, öncelik, model, durum, zamanlar, deneme sayısı ve rezervasyon kaydı korunur.
- İş durumları: `Queued`, `Waiting for Quota`, `Processing`, `Completed`, `Failed`, `Retry Pending`, `Cancelled`.
- Rezervasyon kararı yalnızca Gateway’in Director anahtarıyla erişilebilen gerçek verisinden yapılır. Gateway bir sınır bildirmediyse `rpm/tpm/rpd/tpd/concurrent` `null` kalır; statik tablo, varsayılan kota veya tahmini sınır üretilmez.
- `src/model-rate-limits.ts` karar kaynağı olarak kullanılmadı. Admin anahtarı, `/api/quota` ve gerçek sağlayıcı/model çıkarımı doğrulamaya dahil edilmedi.
- Gateway atomik rezervasyon kimliği (`x-echo-reservation-id`) verdiğinde yerel sayaç tahmini yerine gerçek Gateway onayı esas alınır.
- İstek başarısız olduğunda yerel rezervasyon anında serbest bırakılır; günlük/dakikalık kota ve `Retry-After`/`retry_at` bilgisi varsa tam olarak uygulanır.
- Aynı istek otomatik olarak tekrar gönderilmez. `Retry Pending` işi yalnızca kuyrukta bekler; kullanıcı onayı ve mevcut akışlar korunur.
- PAKET 0/1/2/3/4 kabul kayıtları, mevcut testler ve kullanıcı verisi değiştirilmedi; hiçbir test silinmedi, atlanmadı veya zayıflatılmadı.

---

## 2. `electron/development-scheduler.ts`

### 2.1 Kalıcı kuyruk

- `Store.state.scheduler` isteğe bağlı (`optional`) şemayla eklenir; eski `state.json` kayıtları korunur.
- `enqueue()` iş oluşturur ve anında kaydeder.
- `recover()` uygulama yeniden açıldığında yarım kalan `Processing` işlerini `Retry Pending` yapar, yerel rezervasyonu serbest bırakır ve süresi dolan `Waiting for Quota` işlerini `Queued` durumuna döndürür.
- `complete()`, `fail()`, `cancel()` ve `tick()` durum geçişlerini ve rezervasyon serbest bırakmayı kalıcı hâle getirir.

### 2.2 Kota rezervasyonu

- `GatewayManager` gerçek yanıt başlıklarından gelen limit/kalan/rezervasyon bilgilerini `GatewayQuotaView` alanlarına yazar.
- `admit()` istek gönderilmeden önce çağrılır:
  - RPM/RPD/eşzamanlılık için aktif rezervasyon sayısını,
  - TPM/TPD için girdi+çıktı token toplamını,
  - Gateway’in bildirdiği kalan kotayı ve eşzamanlı kullanım sayısını,
  - `quotaWaitMs` bekleme süresini birlikte değerlendirir.
- Uygunluk yoksa iş `Waiting for Quota` olur ve model çağrısı yapılmaz.
- Gateway verisi yoksa iş kabul edilir ancak rezervasyon `source:'unknown'`, `atomic:false` ve tüm sınırlar `null` olarak kaydedilir.

### 2.3 Öncelik ve yaşlandırma

Beş öncelik seviyesi:

| Seviye | Değer |
|---|---|
| Kritik hata onarımı | 100 |
| Devam eden geliştirme aşaması | 80 |
| Geliştirme doğrulaması | 60 |
| Yol haritası denetimi | 40 |
| Arka plan analizleri | 20 |

`effectivePriority()` beklenen her dakika için +2 puan uygular ve 60 puanla sınırlar. Böylece uzun süre bekleyen arka plan işi sürekli geriye atılmaz. `next()` zamanı gelmiş en yüksek etkin öncelikli işi döndürür.

### 2.4 Akıllı bekleme ve hata ayrımı

- `classifyFailure()` ile günlük kota, dakikalık kota ve diğer hata sınıfları ayrılır.
- `Retry-After`, `retry_at` veya Gateway `retryAt` değeri varsa iş tam o zamana kadar bekler.
- Günlük kota kanıtı varsa ve Gateway yeniden deneme zamanı vermediyse günlük pencereye kadar bekler.
- Günlük/dakika ayrımı yoksa tahmin yapılmaz; iş güvenli kısa bekleme kuyruğunda tutulur.
- Aynı model için açık kota beklemesi varken yeni istek de aynı pencerede bekletilir; atomik Gateway rezervasyonu bu yerel beklemeyi geçerli şekilde geçersiz kılabilir.
- Yalnızca günlük/dakikalık kota ve Gateway bağlantı hataları `Retry Pending` olur. Bozuk çıktı, token sınırı, model erişimi ve görev başarısızlığı doğrudan `Failed` işaretlenir; aynı istek yeniden gönderilmez.

---

## 3. Üretim yolu entegrasyonu

- `electron/main.ts` başlangıçta `manager.recoverScheduler()` çağırır; süresi dolan bekleyen işleri kuyruğa alan yerel sayaç uygulama kapanışında temizlenir. Sayaç model çağrısı yapmaz.
- `ProjectOne.callWithModelJob()` tüm model çağrılarından önce işi kaydeder ve rezervasyon ister.
- Kapsanan çağrı yolları:
  - Gateway `gatewayStructured`,
  - OpenCode `openCodeStructured`,
  - Director/Codex `analyzeAutomatic` ve `runDirector`,
  - ChatGPT Plan / analiz API sohbet istekleri,
  - Codex sohbet,
  - geliştirme aşaması `start`.
- Doğrulama kontrollerinin tamamı model çağrısı olmadığından `finishWrite` ayrıca iş olarak kaydedilmez; yalnızca gerçek Director/OpenCode/Gateway istekleri kayıt altına alınır.
- `src/automatic-panel.tsx` kuyrukta bekleyen, yeniden deneme için hazır ve işlemdeki iş sayılarını gösterir.
- `store.ts` şeması `scheduler`, `routing` ve rezervasyon alanlarını kabul eder; eski kayıtlar bozulmaz.

---

## 4. Yeni testler

Toplam **16 yeni test** eklendi; mevcut testler korundu.

- `tests/development-scheduler.test.ts` — 10 test: kalıcılık/kurtarma, öncelik yaşlandırması, `remaining=0` + bekleme, atomik rezervasyon, eşzamanlılık/token rezervasyonu, Retry-After, günlük kota, tekrar edilmeyen hatalar, süresi dolan beklemenin kuyruğa alınması, aynı model kota penceresi ve bilinmeyen sınırlarda tahmin yapmama.
- `tests/package5-scheduler.test.ts` — 4 test: Gateway çağrısının iş olarak kaydedilmesi, kota doluyken istek gönderilmemesi, 429 Retry-After ve aynı isteğin tekrar gönderilmemesi, yeniden açılış kurtarması.
- `tests/gateway-manager.test.ts` — +1 test: gerçek kota başlıklarının okunması ve bildirilmeyen alanların `null` kalması.

Tüm testler yerel fake Gateway verisi kullanır; **gerçek sağlayıcı veya model çağrısı yoktur**.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **70 dosya / 588 test PASS** (PAKET 4: 68 / 572; +2 dosya, +16 test) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; renderer hatası yok, auth/model çağrısı yok |
| `powershell -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş v0.5 smoke | PASS — güncel panel, Gelişmiş ayarlar ve secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (sabit) |

`PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı.

---

## 6. Kabul kararı

**PAKET 5 kabul edildi.**

Görevler kalıcı olarak kuyrukta tutulur; kota rezervasyonu yalnızca gerçek Gateway verisiyle yapılır, bildirilmeyen sınırlar tahmin edilmez. Beş seviyeli öncelik ve yaşlandırma uygulanır. 429/Retry-After ve günlük kota yenilenmesi doğru zamana kadar beklenir; başarısız istek tekrar gönderilmez ve rezervasyon serbest bırakılır. Uygulama yeniden açıldığında yarım kalan işler kurtarılır.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
