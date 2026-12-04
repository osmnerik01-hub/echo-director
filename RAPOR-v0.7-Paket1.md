# ECHO DIRECTOR v0.7 — PAKET 1 Kabul Raporu

**Paket:** 1 — Echo Manipulator Gateway Entegrasyonu  
**Tarih:** 22.11.2026  
**Başlangıç:** `7de07ee` (PAKET 0 kabulü, temiz çalışma ağacı)  
**Kapsam:** Merkezi Gateway bağlantısı, gerçek model listesi/kapasite okuma, kota verisi sözleşmesi, istek kimliği, idempotency, zaman aşımı ve bağlantı kesilmesinde durum koruma.

---

## 1. Karar ve sınır

Kullanıcı, Director anahtarıyla erişilemeyen kota uç noktası için **“Director key only (Önerilen)”** seçeneğini onayladı.

Bu nedenle:

- Ürün kodu ve kabul testleri **yalnızca Director anahtarı** kullanır.
- Admin anahtarı ürüne eklenmedi; `/api/quota` ürün tarafından çağrılmıyor.
- Gerçek Gateway sözleşmesinde Director'a açılmayan RPM/TPM/RPD/TPD/concurrent alanları **sahte veya statik değerlerle doldurulmadı**; `null` / `bilinmiyor` bırakıldı.
- `src/model-rate-limits.ts` sabitleri Gateway karar kaynağı olarak kullanılmıyor.

Keşif aşamasında admin uç noktasının varlığı sözleşme doğrulaması için incelendi; bu, ürün davranışı veya kabul testi değildir.

---

## 2. Gerçek Gateway sözleşmesi denetimi

Kaynaklar:

- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\docs\DIRECTOR.md`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\docs\GATEWAY.md`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\docs\JOBS.md`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\docs\OPENCODE.md`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\dist\apps\gateway\src\app.js`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\dist\packages\providers\src\gateway.js`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\dist\packages\providers\src\opencode.js`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\dist\packages\providers\src\contracts.js`
- `PRIVATE_LOCAL_PATH\EchoManipulator-1.0.0-rc.1\dist\packages\quota-engine\src\routes.js`

Doğrulananlar:

| Uç nokta | Director erişimi | İçerik |
|---|---:|---|
| `GET /v1/client` | Evet | `{"client":"director"}` |
| `GET /v1/models` | Evet | Katalog UUID, upstream model, protokol, `inference_approved`, `capabilities`, `compatibility: "unverified"` |
| `GET /v1/opencode/profile?modelId=…&accountId=…` | Evet | `config.providers.echo.models[id].limit.context/output`; katalog kaynaklı kapasite; provider/model çağrısı yok |
| `POST /v1/chat/completions` | Evet | Gerçek çıkarım; yerel kota ayırma başlıkları ve 429 `constraints` |
| `POST /v1/jobs` | Evet | 202 yeni / 200 yeniden kullanılan iş, `Location`, idempotency |
| `GET /v1/jobs/:id`, `/result`, `POST /cancel` | Evet | İş durumu, sonuç ve iptal |
| `GET /api/quota` | **Hayır** | `app.js:64-65` gereği Director için 403; gerçek kota snapshot'ı admin rolünde |

`Capabilities` şeması yalnızca `contextWindow`, `maxOutput`, `toolCalling`, `vision`, `reasoning`, `streaming`, `batch` alanlarını içerir. RPM/TPM/RPD/TPD/concurrent bu şemada yoktur.

`X-Echo-Input-Reservation`, `X-Echo-Output-Reservation` ve `X-Echo-Quota-Wait-Ms` başlıkları Gateway'in yerel kota motorundan gelir; sağlayıcıya model çağrısı yapılmadan üretilir. 429 `QUOTA_EXCEEDED` gövdesindeki `retry_at` ve `constraints` de gerçek Gateway verisidir.

---

## 3. Gerçek yerel Gateway okuması

Yerel Gateway ayakta idi:

- `GET /health` → `200 {"status":"ok","version":"1.0.0-rc.1"}`
- Director anahtarı `runtime/node.exe dist/scripts/credentials.js director` ile okundu; arayüzde veya snapshot'ta tutulmadı.
- `GET /v1/client` → `{"client":"director"}`
- `GET /v1/models` → **92 model**
- Profil koşullarını sağlayan model sayısı: **52**
- Örnek modeller:
  - `4574cc1a-…` · `google/gemini-2.5-flash` · bağlam `1048576`, çıktı `65536`
  - `c92f7da0-…` · `models/gemini-2.5-pro` · bağlam `1048576`, çıktı `65536`
  - `d232a6dc-…` · `models/gemma-4-26b-a4b-it` · bağlam `262144`, çıktı `32768`
- `GET /v1/opencode/profile` Director anahtarıyla okundu:
  - `target: opencode-v2`
  - `compatibility: unverified`
  - `limit: {"context":1048576,"output":65536}`

Bu çağrılar yalnızca yerel Gateway yapılandırma/katalog uç noktalarıdır. **Gerçek sağlayıcı veya model çıkarımı çağrısı yapılmadı.**

---

## 4. Uygulanan değişiklikler

### 4.1 `electron/gateway-manager.ts` (yeni)

- `GatewayManager`: yapılandırılabilir yerel adres, Bearer anahtarı, isteğe bağlı hesap UUID, zaman aşımı.
- `normalizeGatewayBaseUrl`: yalnız `http/https`, yalnız `127.0.0.1` / `localhost` / IPv6 loopback, kullanıcı bilgisi/query/fragment yok, kök veya `/v1`.
- `refresh()`: `/v1/client` + `/v1/models`; gerçek model listesi ve yetenekleri snapshot'a taşınır.
- `profile(modelId)`: Director erişimli `/v1/opencode/profile` sınırlarını okur ve model kotasına uygular.
- `chat()`: her isteğe `X-Request-ID`, `X-Echo-Session-ID`, `X-Echo-Client: director`; aynı payload'ın eşzamanlı tekrarı tek isteğe indirgenir.
- `submitJob()`: `idempotencyKey` korunur, 200 yanıtı `reused: true` olarak bildirilir; hesap UUID hem başlıkta hem payload'da iletilir.
- `job()`, `jobResult()`, `cancelJob()`: iş durumu/sonucu/iptali için sözleşme uç noktaları.
- Zaman aşımı `AbortController` ile yönetilir; 429 yanıtındaki `retry_at`, `constraints` ve `Retry-After` kaydedilir.
- Bağlantı kesintisinde `setDisconnected()` son bilinen modelleri korur, yeni istekleri engeller.
- Snapshot anahtar içermez; `lastIncident` yalnız Gateway kodu/mesajı/request ID/kısıtları taşır.

### 4.2 Kota ve yetenek modeli

Her model için:

- Gerçek katalogdan: `contextWindow`, `maxOutput`, araç/görsel/akıl yürütme/streaming/batch, `inferenceApproved`, protokol, uyumluluk.
- Gerçek profilden: `inputTokens`, `outputTokens`, `contextWindow` ve `source: 'opencode-profile'`.
- Gerçek yanıt başlıklarından: `inputReservation`, `outputReservation`, `quotaWaitMs`, `reservationSource: 'gateway-headers'`, `observedAt`.
- Bilinmeyen/sözleşme dışı: `rpm`, `tpm`, `rpd`, `tpd`, `concurrent` → `null`.
- Gateway `compatibility: "unverified"` olduğu için `jsonReliability`, `coding`, `longText` doğrulanmamış/bilinmiyor bırakıldı.

### 4.3 Main / preload / arayüz

- `electron/main.ts`: `gateway.json` şifreli yapılandırma; `safeStorage` DPAPI; başlangıçta etkinse sessiz refresh; IPC `gateway-configure`, `gateway-refresh`, `gateway-models`, `gateway-profile`.
- `electron/preload.cts`: ilgili dört bridge metodu.
- `src/shared.ts`: Gateway görünüm tipleri, kota/profil tipleri, `Snapshot.gateway`, `Bridge` genişletmeleri.
- `src/opencode-settings.tsx`: Gelişmiş ayarlar altında Gateway kartı; adres, hesap UUID, Director anahtarı, durum, hata/olay, model listesi, profil okuma düğmesi.
- `src/simple-app.tsx`: Gateway kartı Gelişmiş ayarlar paneline bağlandı.

Anahtar yalnız `safeStorage.encryptString` ile diske yazılır; renderer'a gönderilen snapshot'ta yer almaz.

### 4.4 Yeni testler

`tests/gateway-manager.test.ts` — 13 test:

1. Yerel olmayan/yanlış path adreslerin reddi.
2. Devre dışıyken ağ çağrısı yapmama ve gizli anahtarın dışarı çıkmaması.
3. Gerçek `/v1/client` + `/v1/models` sözleşmesiyle bağlantı, model listesi, yetenekler ve request ID.
4. Director erişimli `/v1/opencode/profile` sınırlarının uygulanması.
5. Hesap UUID yokken profil hatası.
6. Gateway ayırma başlıklarının gerçek değerlerinin kaydedilmesi.
7. Yetkilendirme hatasının açık mesaj ve olay kaydı.
8. Aynı sohbet isteğinin eşzamanlı tekrarında tek Gateway çağrısı.
9. `/v1/jobs` idempotency ve yeniden kullanım bildirimi.
10. 429 `retry_at` + `constraints` kaydı.
11. Zaman aşımı.
12. Bağlantı kesilmesinde model/task durumunun korunması ve yeni isteğin engellenmesi.
13. `GatewayError` gizli anahtar taşımıyor.

Tüm testler yerel fake Gateway kullanır; gerçek sağlayıcı/model çağrısı yoktur.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npm.cmd test` | **60 dosya / 504 test PASS** (önce 491; +13 yeni Gateway testi) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; model çağrısı yok |
| `powershell -File scripts/build-release.ps1` | Paketleme + v06/v05 packaged smoke PASS; model/auth çağrısı yok |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot, renderer hatası yok |
| Paketlenmiş v0.5 smoke | PASS |
| `.echo-director` koruma | 83 dosya / 9.226.269 bayt |
| `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (574 bayt, sabit) |

Mevcut testler değiştirilmedi; yalnızca yeni test dosyası eklendi. `PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projeler ve `trashprojects` içeriklerine dokunulmadı.

---

## 6. Kabul kararı

**PAKET 1 kabul edildi — Director-key-only kapsamıyla.**

Gerçek model listesi, gerçek model yetenekleri, gerçek OpenCode profili limitleri ve gerçek Gateway kota/ayırma verileri okunabiliyor. Gateway sözleşmesinin Director rolüne açmadığı RPM/TPM/RPD/TPD/concurrent alanları için uydurma veri üretilmedi; arayüz ve snapshot bunları açıkça “bilinmiyor” gösteriyor.

Bu sınır, kullanıcının onayladığı Director-key-only seçeneğinin doğrudan sonucudur ve raporda açıkça kaydedilmiştir. Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
