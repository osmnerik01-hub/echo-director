# ECHO DIRECTOR v0.7 — PAKET 6 Kabul Raporu

**Paket:** 6 — OpenCode Big Pickle ile Otomatik Hata Onarımı  
**Tarih:** 23.11.2026  
**Başlangıç:** `3312362` (PAKET 5 kabulü, temiz çalışma ağacı)  
**Kapsam:** Codex CLI çağrısının kaldırılması, zorunlu `opencode/big-pickle` onarımı, genişletilmiş hata tespiti, gerçek uygulama doğrulaması ve Gateway/model erişim beklemesi.

---

## 1. Karar ve sınır

- Director kaynak onarımı artık **Codex CLI** ile yapılmıyor. `electron/healing-repair.ts` içindeki Codex argv/stdin akışı kaldırıldı; `electron/self-healing.ts` artık `findCli()` kullanmıyor ve görev yapılandırmasında `cli:'opencode'` yazıyor.
- Zorunlu onarım modeli `repairModel = defaultDevelopmentModel = 'opencode/big-pickle'`. `config.cli`, `config.model`, `config.effort` ve `config.repairModel` onarım modelini seçemiyor; `prepareRepair()` yalnızca sabit `repairModel` değerini kullanıyor.
- `runOpenCode()` üzerinden `build` ajanı kullanılıyor. OpenCode izinleri (`edit`, `bash`, `external_directory`, korumalı dosya okumaları) ve tur/sessizlik sınırları değiştirilmedi.
- Gateway kapalıysa yerel OpenCode yolu geçerli kabul edilir; Gateway etkinse yalnızca gerçek bağlantı durumu `gatewayReady === true` ise onarım başlar. Durum doğrulanamadığında model çağrısı yapılmaz.
- Gateway bağlı değilse, model listesi okunamıyorsa veya `opencode/big-pickle` listede yoksa onarım `SELF_HEAL_UNAVAILABLE` ile bekler. Big Pickle kota/bakiye/erişim hatası da `SELF_HEAL_CREDITS` veya `SELF_HEAL_UNAVAILABLE` olarak bekletilir; **gerçek kaynak onarım hatası sayılmaz**, onarım defteri tüketimi geri alınır.
- RPM/TPM/RPD/TPD/eşzamanlılık `null`/bilinmez kalır. Statik kota tablosu, `src/model-rate-limits.ts` kapasite kararı, admin anahtarı veya `/api/quota` kullanılmadı.
- Doğrulamada gerçek sağlayıcı/model çağrısı yapılmadı. Yalnızca yerel fake runner/readiness, yerel dosya okumaları ve yerel Gateway durumu okuması kullanıldı.
- PAKET 0/1/2/3/4/5 kabul kayıtları, mevcut testler, kullanıcı verisi ve hedef dosya değiştirilmedi. Test silinmedi, atlanmadı veya zayıflatılmadı.

---

## 2. 6.1 — Otomatik hata tespiti

`electron/healing-policy.ts` sınıflandırması genişletildi:

| İstenen kategori | Sınıf | Örnek tetikleyici |
|---|---|---|
| TypeScript | `build` | `error TS2322`, `TypeScript` |
| Build | `build` | `vite build failed`, `production build`, `derleme hatası` |
| Test | `test` | `vitest`, `FAIL`, `1 failed` |
| Çalışma zamanı | `runtime` | `TypeError`, `ReferenceError`, diğer doğrulanamayan hatalar |
| Renderer | `renderer` | `renderer`, `react`, `unresponsive`, `ui-error` |
| Uygulama açılışı | `startup` | `main-startup`, `bootstrap`, `başlatma hatası` |
| Gerçek uygulama testi | `app-test` | `smoke...failed`, `gerçek uygulama`, `uygulama testi` |
| Beklenmeyen dosya değişikliği | `unexpected-change` | `Beklenmeyen dosya değişikliği`, `unexpected file change` |
| Aşama tamamlanamaması | `incomplete` | `Geliştirme aşaması tamamlanamadı`, `development stage incomplete` |

`electron/main.ts` hata gözlemcisi, kalıcı olarak `blocked` olan otomatik geliştirme aşamalarını da `Geliştirme aşaması tamamlanamadı:` önekiyle bildirir. Açılış hataları `fatal(..., 'main-startup')` kaynağıyla sınıflandırılır. `electron/self-healing.ts` yeni sınıfları yerel kurtarma kapsamına alır; yerel kurtarma yapılamayanlar onarım isteğine dönüşür.

---

## 3. 6.2 / 6.3 — Onarım süreci ve sınırları

### 3.1 Akış

1. Hata sınıflandırılır ve `RepairRequest` bağlamı hazırlanır.
2. Gateway/Opencode hazırlığı kontrol edilir; erişim yoksa model çağrısı yapılmaz.
3. Kaynak, geçici izole çalışma kopyasına alınır (Windows'ta `TEMP/ed-repair/<id>`, diğerlerinde `.self-heal/stages/<id>`).
4. `opencode/big-pickle`, `build` ajanıyla yalnızca bu kopyada çalışır.
5. Modelden somut kök neden analizi, en küçük kaynak düzeltmesi ve yeni bir regresyon testi istenir.
6. Modelin kendi başarısını ilan etmesi yasaklanır; nihai karar Director'ın bağımsız kontrollerine aittir.

### 3.2 Korunan sınırlar

- Mevcut tüm `tests/**` dosyaları, `package.json`, `package-lock.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts` ve `bootstrap.cjs` SHA256 ile sabitlenir. Değiştirilirse onarım reddedilir.
- Model yalnızca `electron/`, `src/` ve **yeni** bir test dosyası değiştirebilir. Somut kaynak değişikliği veya yeni `.test.ts` yoksa sürüm oluşturulmaz.
- Kullanıcı projesinin kapsamı, credentials, Git deposu, kurulu sürüm veya diğer yollar değiştirilmez. Commit/publish yapılmaz.
- İzole kopya, değişmez test sözleşmesi ve bağımsız doğrulama yaklaşımı PAKET 5'ten korundu.
- `HealingProgressLog` artık OpenCode JSONL `text`, `tool_use` ve `step_finish` olaylarını da okur; ham çıktı kırmızı düzenlemeden (redaction) geçer.

---

## 4. 6.4 — Doğrulama ve etkinleştirme

Her aday, model dönüşünden sonra sırayla şu bağımsız komutlardan geçer:

| # | Kontrol | Komut |
|---|---|---|
| 1 | TypeScript | `tsc --noEmit` |
| 2 | Production build | `vite build` |
| 3 | Electron derlemesi | `tsc -p tsconfig.electron.json` |
| 4 | Tam test takımı | `vitest run --maxWorkers=1` |
| 5 | Gerçek uygulama testi | `scripts/smoke-dashboard.mjs` |

Gerçek uygulama testi Playwright ile Electron penceresini açar; 1440/1000/800 yerleşimlerini, yatay taşmayı, roadmap/work alanı sırasını, odak/gezinmeyi, geçmiş ve gelişmiş ayarlar pencerelerini ve renderer hata olaylarını kontrol eder. Regresyon testi ilgili hatayı kapsar; smoke ise düzeltmenin gerçek uygulamada açılıp çalıştığını doğrular.

Tüm kontroller geçerse derleme çıktısı sürümlenir ve `activating` aşamasına geçilir; supervisor yeni sürümün taze renderer heartbeat'ini ölçer. Sağlıklı açılış yoksa önceki sürüme geri dönülür. `validation-0..3.log` indeksleri korundu; 5. kontrol `validation-4.log` olarak eklendi. Eski kayıtlar için progress kurtarma uyumluluğu korundu.

---

## 5. Yeni ve güncellenen testler

`tests/self-healing.test.ts` Codex argv/selected-model/danger-full-access beklentilerinden OpenCode Big Pickle sözleşmesine taşındı. **7 net yeni test** eklendi; ikisi eski Codex odaklı testin yerini aldı. Toplamda doğrulanan davranışlar:

- PAKET 6'nın dokuz hata kategorisinin sınıflandırılması.
- Gateway/Big Pickle bekleme hatalarının gerçek onarım hatasından ayrılması.
- Zorunlu model, izole kopya, yeni regresyon testi, beş bağımsız kontrol ve atomik etkinleştirme/rollback.
- Kota hatasında model çağrısı dışında hiçbir doğrulama çalışmaması.
- Gateway bağlı değilken model ve doğrulama çağrısı yapılmaması.
- Big Pickle erişilemezken kaynak onarımı sayılmaması.
- Gerçek uygulama testi başarısızlığında etkinleştirme yapılmaması.
- Modelin boş iddiasının somut değişiklik/regresyon testi olmadan reddedilmesi.
- Tamamlanamayan geliştirme aşamasının onarım isteğine yükseltilmesi.

---

## 6. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **70 dosya / 595 test PASS** (PAKET 5: 70 / 588; +7 test) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; renderer hatası yok, auth/model çağrısı yok |
| `powershell -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş v0.5 smoke | PASS — güncel panel, Gelişmiş ayarlar ve secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (PAKET 5 ile aynı) |
| `git diff --check` | PASS |

Paketleme sırasında bir önceki paketin kullanıcı verisi üç geçici `LOG.old` dosyası ve `state.json` değişimi içeriyordu. PAKET 5 kabul anlık görüntüsünden (`ECHO-DIRECTOR-0.6.0-old-cafece4c`) geri yüklenip paketleme bir kez seri olarak yeniden çalıştırıldı; nihai paket yukarıdaki 83 dosya/9.226.269 bayt ve sabit SHA256 değeriyle doğrulandı.

`PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı.

---

## 7. Kabul kararı

**PAKET 6 kabul edildi.**

Director kaynak onarımı yalnızca `opencode/big-pickle` ile yapılır; seçili Codex/OpenCode modeli onarım modelini belirleyemez. Dokuz hata kategorisi ayrıca sınıflandırılır. Big Pickle analiz, düzeltme ve regresyon testi üretir; mevcut test ve derleme sözleşmeleri değiştirilemez. Her aday TypeScript, build, tam test ve gerçek uygulama kontrolünden geçmeden etkinleştirilmez. Gateway veya Big Pickle erişilemediğinde onarım bekler, başarısız model çağrısı gerçek onarım hatası olarak kaydedilmez.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
