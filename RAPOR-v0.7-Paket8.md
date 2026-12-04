# ECHO DIRECTOR v0.7 — PAKET 8 Kabul Raporu

**Paket:** 8 — Gerçek Uygulama Doğrulaması ve Git Yayın Kapısı  
**Tarih:** 23.11.2026  
**Başlangıç:** `e5c5fe7` (PAKET 7 kabulü, temiz çalışma ağacı)  
**Kapsam:** Zorunlu sekiz adımlı doğrulama zincirinin uygulanması ve paket tabanlı, test sonucuna bağlı Git commit/push kapısının devreye alınması.

---

## 1. Karar ve sınır

- Yeni ana modül `electron/release-gate.ts` ve yerel CLI `scripts/release-gate.mjs` eklendi. Kapı; mevcut `git.ts`, `repository-hub.ts`, `publication-privacy.ts`, `privacy-context.ts` ve smoke sistemlerini yeniden kullanıyor; yayın/privacy motorları yeniden yazılmadı.
- Kapı bir test motoru veya model çağırıcısı değildir. Yalnızca allowlist'e alınmış yerel komutları (`npm`, `npx`, `node`) çalıştırır, gerçek çıktıyı kaydeder ve hiçbir sağlayıcı/model çağrısı yapmaz.
- Director anahtarı dışında anahtar kullanılmadı; `/api/quota`, admin anahtarı, statik kota tablosu ve `src/model-rate-limits.ts` kapasite kaynağı olarak kullanılmadı. RPM/TPM/RPD/TPD/eşzamanlılık değerleri bilinmiyor olarak kaldı.
- Kullanıcı verisi, izole çalışma kopyası, değişmez test sözleşmeleri, aktivasyon/geri alma ve bekleme semantiği korundu. Mevcut testler silinmedi, atlanmadı veya zayıflatılmadı.
- Salt okunur ana hedef dosyası, diğer projeler ve `trashprojects` içerikleri değiştirilmedi.

---

## 2. 8.1 — Zorunlu gerçek uygulama doğrulama zinciri

`ReleaseGate.verify()` aşağıdaki sekiz adımı sırayla çalıştırır; her adımın gerçek çıkışı kaydedilir ve bir adım başarısız olursa zincir durur:

| # | Adım | Komut / kaynak | Sonuç |
|---|---|---|---|
| 1 | TypeScript kontrolü | `npx tsc --noEmit` | PASS |
| 2 | Unit testler | `npm run test:unit` | 72 dosya / 611 test PASS |
| 3 | Integration testler | `npm run test:integration` | 1 dosya / 3 test PASS |
| 4 | Production build | `npm run build` | PASS |
| 5 | Electron uygulamasının açılması ve ekran doğrulaması | `node scripts/smoke-dashboard.mjs` | PASS |
| 6 | Gerçek kullanıcı akışı | `node scripts/smoke-runner.mjs` | PASS |
| 7 | Görsel ve işlev doğrulaması | `node scripts/smoke-preview-layout.mjs` | PASS |
| 8 | Git diff ve gizlilik incelemesi | `git diff --check` + privacy taraması | 13 onaylı dosya, 0 dışlanan öğe |

Doğrulama; kök, paket kimliği, commit mesajı, HEAD, dal, uzak depo ve gerçek kaynak parmak izini tek bir token'a bağlar. Kaynak değişirse veya HEAD ilerleyerse token geçersiz kalır ve commit kapısı kapanır. Makine tarafından okunabilir rapor `.git/release-gate/` altına yazıldı; durum `.git/echo-director-release-gate.json` içinde saklanır ve yeniden açılışta aynı token ile geri yüklenir.

Bilinmeyen/smoke scripts `smoke-project-tools.mjs` ve `chrome-visual-smoke.mjs` kullanılmadı; biri sabitlenmiş yabancı depoya ve GitHub API'sine, diğeri eski sürüm yoluna bağlıdır.

---

## 3. 8.2 — Paket tabanlı Git yayın kapısı

`ReleaseGate.commit()` yalnızca aşağıdakiler doğrulandıktan sonra izin verir:

- Durum `verified`, tüm sekiz adım `ok` ve token mevcut.
- HEAD ve kaynak parmak izi doğrulamayla birebir aynı (değişiklik varsa yeniden doğrulama zorunlu).
-commit mesajı privacy taramasından geçer; seçilen her dosya doğrulanmış aday listesinin alt kümesidir ve kişisel veri/anahtar belirtisi taşımaz.
- Seçilen dosyalar için `git diff --check` temizdir.

`ReleaseGate.push()` yalnızca doğrulanmış commit hâlâ HEAD iken, depo geride değilken ve dal/uzak depo mevcutken çalışır. Force push yoktur. Push başarısız olursa yerel commit korunur ve hata raporlanır; test başarısızlığı commit ve push'u engeller.

CLI: `node scripts/release-gate.mjs verify <id> <mesaj> | commit <mesaj> <dosyalar> | push | status`. Uygulama arayüzünde aynı kapı **Yayın kapısı** panelinden durum/aksiyon olarak sunulur; canlı onarım koruması yeni IPC kanallarını da kapsar.

---

## 4. Yeni ve güncellenen testler

- `tests/release-gate.test.ts` — 7 birim testi: sekiz adımın çalışması, kaynak parmak izi/rapor, başarısız testte commit kapanması, kaynak değişiminde reddetme, kişisel veri çıkarımı, çakışma yakalama, yeniden açılışta token geri yükleme ve yayımlanmış uygulama yolunun korunması.
- `tests/release-gate.integration.test.ts` — 3 entegrasyon testi: geçici Git deposu + bare remote üzerinden doğrulama→commit→push akışı, CRLF satır sonlarında commit reddedilmemesi ve push korumaları.

Toplam test sayısı PAKET 7'de 604 iken **614**'e çıktı (73 dosya). Mevcut PAKET 0-7 sözleşmeleri aynen geçiyor.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **73 dosya / 614 test PASS** |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; renderer hatası yok, auth/model çağrısı yok |
| `node scripts/release-gate.mjs verify ...` | **8/8 adım PASS**, 13 onaylı dosya, 0 dışlanan öğe |
| `powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş uygulama uyumluluk smoke'u | PASS — aynı denetim v0.6 paketi üzerinde yeniden çalıştırıldı; v0.5 paketi güncel sürüm ağacında mevcut değil |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (PAKET 6/7 ile aynı) |
| `git diff --check` | PASS |

Paketleme tek seferde seri olarak çalıştırıldı. Smoke koşularının oluşturduğu geçici `LOG.old` dosyaları ve durum mutasyonları PAKET 7 kabul anlık görüntüsünden geri yüklendi; nihai paket yukarıdaki 83 dosya/9.226.269 bayt ve sabit SHA256 değeriyle doğrulandı.

Salt okunur ana hedef dosyası değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı.

---

## 6. Kabul kararı

**PAKET 8 kabul edildi.**

Gerçek uygulama doğrulama zinciri artık tek bir kapıda zorunlu ve zincirin sonucuna bağlı: TypeScript, unit, integration, production build, Electron açılışı, gerçek kullanıcı akışı, ekran/işlev doğrulaması ve Git diff/privacy incelemesi başarılı olmadan commit açılmıyor; doğrulama sonrası kaynak veya HEAD değişirse kapı kapanıyor; push yalnızca doğrulanmış commit HEAD iken ve uzak depo geride değilken yapılıyor, force push kullanılmıyor.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
