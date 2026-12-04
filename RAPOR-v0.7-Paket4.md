# ECHO DIRECTOR v0.7 — PAKET 4 Kabul Raporu

**Paket:** 4 — Akıllı Model Seçimi ve Görev Yönlendirme  
**Tarih:** 22.11.2026  
**Başlangıç:** `0006825` (PAKET 3 kabulü, temiz çalışma ağacı)  
**Kapsam:** Görev türünden model gereksinimi çıkarma; Gateway kataloğu/profil/başlıklarından dinamik model seçimi; yedi hata sınıfı; kota sonrası güvenli yeniden yönlendirme.

---

## 1. Karar ve sınır

- Görev türü → model kimliği şeklinde **sabit eşleştirme yoktur**. Profiller yalnızca bağlam, çıktı, araç çağrısı, görsel girdi ve akıl yürütme gereksinimlerini tanımlar.
- Seçim; Gateway’in gerçek `/v1/models` kataloğu, `inference_approved` durumu, yetenek alanları, `/v1/opencode/profile` limitleri ve yanıt başlıklarındaki rezervasyon/bekletme verileriyle yapılır.
- “Hata onarımı → Big Pickle” maddesi, yalnızca Gateway kataloğunda **onaylı ve yetenekleri karşılayan** bir Big Pickle adayı varsa üstünlük olarak uygulanır. Model yoksa, onaylanmamışsa veya yeteneği yetersizse başka aday seçilir; sabit kimlik zorlanmaz.
- RPM/TPM/RPD/TPD ve eşzamanlılık Gateway tarafından Director anahtarına açılmıyor; bu alanlar `null` kalır. `src/model-rate-limits.ts` karar kaynağı olarak kullanılmadı; statik kota/yetenek tablosu üretilmedi.
- Kota hatasında **aynı istek otomatik olarak tekrar gönderilmez**. Yeniden yönlendirme yalnızca aday listesini günceller; görev metni, kabul kriterleri ve bağlam korunur. Kullanıcı onayı ve mevcut duraklatma/kurtarma akışları değiştirilmedi.
- Gateway sohbet kanalı yalnızca kullanıcı Gateway’i yapılandırdığında ve seçim kabul edilebilir olduğunda Director analiz/inceleme çağrıları için kullanılır. Geliştirme çalıştırıcısının modeli, yalnızca seçilen kimlik o çalıştırıcı için geçerliyse değiştirilir; aksi hâlde kullanıcının onaylı modeli korunur.
- Admin anahtarı, `/api/quota`, gerçek sağlayıcı/model çıkarımı ve gerçek model çağrısı doğrulamaya dahil edilmedi. Testler yerel fake Gateway verisi kullanır.
- PAKET 0/1/2/3 kabul kayıtları, mevcut testler ve kullanıcı verisi korundu; hiçbir test silinmedi, atlanmadı veya zayıflatılmadı.

---

## 2. `electron/model-router.ts`

### 2.1 Görev profilleri

Sekiz görev türü tanımlanır: `simple-text`, `small-code`, `architecture`, `long-instruction`, `error-repair`, `roadmap-audit`, `test-analysis`, `general`.

Her profil yalnızca gereksinimleri tutar:

- minimum girdi/çıktı kapasitesi,
- araç çağrısı, görsel girdi ve akıl yürütme ihtiyacı,
- geniş bağlam veya küçük ayak izi tercihi,
- hata onarımında Big Pickle tercihi (yalnızca yetenekli adaylar arasında).

`inferTaskKind()` metinden tür çıkarır; model kimliğine bakmaz.

### 2.2 Dinamik seçim

`routeModel()`:

- önce `inferenceApproved` ve yetenek eşleşmesini kontrol eder,
- bilinmeyen (`null`) yetenekleri uydurma red saymaz,
- gerçek Gateway katalog/profil kaynağını ve rezervasyon/bekletme başlıklarını puana yansıtır,
- aynı görev için birden fazla adayı `capabilityGaps`, `quotaWarnings`, `strengths` ile döndürür,
- katalog boşsa veya hiçbir aday yetenekleri karşılamıyorsa `selected:null`, `acceptable:false` döner.

`routeView()` seçim sonucunu kalıcı, UI’ya aktarılabilir bir görünüme çevirir.

### 2.3 Hata sınıflandırma ve yeniden yönlendirme

`classifyFailure()` yedi sınıfı ayırır:

| Sınıf | Örnek gerçek kanıt | İlk davranış |
|---|---|---|
| `daily-quota` | `rpd`, `tpd`, günlük kota, uzun `retryAt` | uygun alternatife geçiş |
| `minute-quota` | `rpm`, dakikalık kota, kısa `retryAt`, `Retry-After` | uygun alternatife geçiş |
| `token-limit` | `context_length`, `max_tokens`, `413` | isteği/onarımı onarma, model değiştirme |
| `model-access` | `403`, `401`, `model_not_found`, `unauthorized` | model değiştirme |
| `gateway-connection` | `GATEWAY_TIMEOUT`, `0`, ağ/abort | bekleme; model değiştirmek işe yaramaz |
| `wrong-output` | bozuk JSON, kesik/şema hatası | çıktıyı onarma |
| `task-failure` | gerçek test/kontrol başarısızlığı | düzeltme turu |

Kanıt yoksa `unknown` döner ve `block` davranır; tahmin üretilmez.

`rerouteAfterFailure()` başarısız modeli dışlar, `RoutingRequest` nesnesini değiştirmeden yeni aday hesaplar ve `switch`/`wait`/`repair`/`block` kararı verir. Alternatif yoksa aynı isteği tekrar göndermez.

---

## 3. Üretim yolu entegrasyonu

- `electron/main.ts`, Gateway kataloğunu ve sohbet kanalını `ProjectOne`’a enjekte eder; çalıştırıcı için geçerli model kimlikleri de ayrıca sağlanır.
- `prepareAutomatic()` her aşamayı yerel olarak yönlendirir ve `stage.routing` raporunu kalıcı hâle getirir. Bu adım model çağrısı yapmaz.
- `analyzeAutomatic()` ve `runDirector()` her Director çağrısından önce rotayı hesaplar; Gateway seçimi kabul edilebilirse çağrı seçilen modelle yapılır.
- `continueFlow()` geliştirme görevi için rotayı hesaplar; seçilen kimlik çalıştırıcı için geçerliyse `task.model` güncellenir, değilse kullanıcı onaylı model korunur.
- Hata yakalama yolları `classifyFailure()` + `rerouteAfterFailure()` sonucunu `task.routing.failure`, `action` ve `alternativeModelId` olarak kaydeder.
- `store.ts` şeması `routing` alanını **opsiyonel** olarak kabul eder; eski kayıtlar korunur.
- Arayüz, mevcut aşamanın seçilen modelini ve hata sınıfını gösterir.

---

## 4. Yeni testler

Toplam **15 yeni test** eklendi; mevcut testler korundu.

- `tests/model-router.test.ts` — 12 test: görev türü çıkarımı, küçük/büyük model tercihi, araç çağrısı ve bağlam kısıtları, Big Pickle tercihinin yetenekli adaylarla sınırlılığı, Gateway başlıkları, boş katalog, yedi hata sınıfı, model dışlama, bekleme/onarım kararları.
- `tests/package4-model-routing.test.ts` — 3 test: aşama rotalarının Gateway verisiyle yerel olarak oluşturulması, Director analizinin seçilen modelle Gateway üzerinden çağrılması, günlük kota hatasının sınıflandırılıp alternatifin kaydedilmesi ve aynı isteğin tekrar gönderilmemesi.

Tüm testler yerel fake veri kullanır; **gerçek sağlayıcı veya model çağrısı yoktur**.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **68 dosya / 572 test PASS** (PAKET 3: 66 / 557; +2 dosya, +15 test) |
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

**PAKET 4 kabul edildi.**

Model seçimi rastgele değildir: görev gereksinimi, Gateway’in gerçek yetenek/erişim/kapasite verisi ve anlık rezervasyon bilgisi birlikte değerlendirilir. Günlük/dakikalık kota, token sınırı, erişim, bağlantı, bozuk çıktı ve görev başarısızlığı birbirinden ayrılır; her sınıf kendi güvenli davranışına yönlendirilir. Başarısız model dışlanır, görev bağlamı korunur ve aynı istek tekrar gönderilmez.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
