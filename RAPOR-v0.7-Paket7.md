# ECHO DIRECTOR v0.7 — PAKET 7 Kabul Raporu

**Paket:** 7 — Otomatik Geliştirme Orkestrasyonu  
**Tarih:** 23.11.2026  
**Başlangıç:** `c13894e` (PAKET 6 kabulü, temiz çalışma ağacı)  
**Kapsam:** 13 adımlı geliştirme akışının tek orkestratörde birleştirilmesi, modelden bağımsız kalıcı geliştirme hafızası ve aşama geçiş kurallarının uygulanması.

---

## 1. Karar ve sınır

- Yeni ana yönetici `electron/development-orchestrator.ts` eklendi. Mevcut `ProjectOne`, `GatewayManager`, `DevelopmentScheduler`, `roadmap-coverage`, `task-context-manager` ve Big Pickle onarım sözleşmeleri yeniden yazılmadı; orkestratör bunları tek karar/hafıza katmanında birleştiriyor.
- Orkestratör yeni bir model çağırıcısı veya kota hesaplayıcısı değildir. Model/kota seçimi yine Gateway verisi ve `DevelopmentScheduler` rezervasyonları üzerinden yapılır; bilinmeyen RPM/TPM/RPD/TPD/eşzamanlılık değerleri `null` kalır.
- `src/model-rate-limits.ts` kapasite kaynağı olarak kullanılmadı. Admin anahtarı, `/api/quota`, statik kota tablosu ve gerçek sağlayıcı/model çağrısı doğrulamaya dahil edilmedi.
- Kullanıcı onayları, izole çalışma kopyası, değişmez test/derleme sözleşmeleri, gerçek uygulama smoke kontrolü ve PAKET 6 Big Pickle onarım akışı korundu.
- PAKET 0/1/2/3/4/5/6 kabul kayıtları, mevcut testler, kullanıcı verisi ve hedef dosya değiştirilmedi. Test silinmedi, atlanmadı veya zayıflatılmadı.

---

## 2. 7.1 — 13 adımlı geliştirme akışı

Orkestratör, her adımı `state.orchestration.flow` içinde izlenebilir bir kayıt olarak tutar:

| # | Akış adımı | Kaynak / doğrulama |
|---|---|---|
| 1 | Kullanıcı hedefi | `prepare-automatic` girdisi, `AutomaticRun.goal` |
| 2 | Proje analizi | `sourceDigest` ve proje hafızası |
| 3 | Gereksinim çıkarma | `extractUserRequirements()` ile kararlı `REQ-xxx` kimlikleri |
| 4 | Yol haritası | Bağımlılık sıralı `AutomaticRun.stages` |
| 5 | Yol haritası denetimi | `RoadmapCoverageView.acceptable` ve eşleşen gereksinim kimlikleri |
| 6 | Görev parçalama | Akıllı plan kaydı veya kabul kriterleri olan aşamalar |
| 7 | Model ve kota seçimi | Gateway kaynaklı `TaskRoutingView` ve scheduler rezervasyonu |
| 8 | Geliştirme | Aşama ve görev durumları |
| 9 | Test ve doğrulama | Gerçek `Task.results`, Director kabul kriterleri ve kanıtlar |
| 10 | Otomatik onarım | Engellenen aşamada Big Pickle onarım talimatı; mevcut self-healing akışı |
| 11 | Aşama kabulü | `Completed + applied + ACCEPT + gerçek test kanıtı` |
| 12 | Sonraki aşama | Yalnızca önceki aşama doğrulanmışsa `run.current++` |
| 13 | Nihai hedef denetimi | `CompletionAuditView` ve tüm gereksinimlerin yeniden kontrolü |

`main.ts` içindeki `prepare-automatic`, `start-automatic`, `pause-automatic`, `repair-blocked-automatic`, `verify-blocked-automatic`, `retry-development-quota` ve `set-opencode-model` IPC girişleri artık orkestratör üzerinden geçiyor. `ProjectOne.onAutomaticChange` kancası, aşama durumu değiştiğinde hafızayı anında yeniden hesaplıyor; 30 saniyelik scheduler tick de hafızayı doğruluyor.

---

## 3. 7.2 — Geliştirme hafızası

`State.orchestration` alanı kalıcı duruma eklendi ve `Store` şeması tarafından doğrulanıyor. Kayıt şu alanları içeriyor:

- `PROJECT`, `REQUIREMENTS`, `COMPLETED`, `IN_PROGRESS`, `PENDING`, `CURRENT PACKAGE`, `LAST VERIFIED`, `BLOCKERS`, `NEXT` (`formatDevelopmentMemory()` ile okunabilir metin).
- `requirements.ids` ve `requirements.fingerprint`: gereksinimler benzersiz kimliklerle korunur.
- `flow`: 13 adımın durumları.
- `stages`: aşama bazlı durum, gereksinim kimlikleri, karar ve gerçek kanıtlar.
- `decisions`: model değişse bile korunan Director kararları ve kabul kanıtları.
- `updatedAt`: model bağlamından değil, kalıcı kayıttan gelir; yeniden açılışta aynı hafıza geri yüklenir.

Hafıza yalnızca gerçek görev kayıtlarından türetilir. Simülasyon sonuçları, `Simüle edilmiş sonuç` içeren test çıktıları veya eksik build/test kanıtları `LAST VERIFIED` ve `stages[].evidence` içine yazılmaz; ilgili adım `blocked` olarak işaretlenir.

Arayüzde **Otomatik geliştirme → Geliştirme hafızası** bölümü bu kaydı gösterir. Uzun metinler CSS ile sarılır; dashboard 1440/1000/800 genişliklerinde taşma yapmaz.

---

## 4. 7.3 — Aşama geçiş kuralları

- `assertNoSkippedStages()` başarısız veya tamamlanmamış bir aşamanın üzerinden geçilmesini reddeder. `orchestrator.start()` bu kontrolü uygular.
- `stageEvidence()` ACCEPT kararına rağmen eksik `Node tests`, `Production build`, `Chromium tests` (veya onaylı plandaki geçerli komutlar), boş kabul kanıtı, uygulanmamış değişiklik veya simülasyon sonucu varsa aşamayı doğrulanmış saymaz.
- Nihai denetimde `notStarted` veya `appliedUnverified` olarak raporlanan gereksinimler `COMPLETED` listesinden çıkarılıp `PENDING` listesine alınır; tamamlanmamış gereksinim kaybolmaz.
- Model değişiminde `decisions` ve aşama kanıtları silinmez; yeni model yalnızca yeni deneme kaydı oluşturur.
- Kota beklemesinde `run.current`, görev kimliği, tamamlanan aşamalar ve pending gereksinimler korunur; hafızada `BLOCKERS`/`NEXT` olarak görünür.
- Uygulama yeniden açıldığında `Store` çalışan fazı güvenli `paused` duruma çeker, orkestratör aynı `runId` ve hafıza ile kaldığı paketten devam eder; otomatik başlatma yapılmaz.

---

## 5. Yeni ve güncellenen testler

`tests/development-orchestrator.test.ts` eklendi (**9 yeni test**, toplam 595 → 604):

1. 13 adımlı akış ve kalıcı hafıza alanları.
2. Test sonucu olmayan aşamanın başarılı sayılmaması.
3. Simülasyon sonuçlarının gerçek kanıt olmaması.
4. Başarısız aşama atlama reddi.
5. Kota beklemesinde ilerlemenin korunması.
6. Model değişiminde kararların korunması.
7. Yeniden açılışta aynı hafızadan devam.
8. Engellenen aşamada Big Pickle onarım adımı.
9. Nihai denetimde doğrulanmayan gereksinimin `PENDING` kalması.

Mevcut testler değiştirilmedi; yalnızca yeni modülün gerektirdiği tip/schema alanları eklendi. `tests/automatic.test.ts`, `tests/package3-automatic.test.ts`, `tests/development-scheduler.test.ts`, `tests/self-healing.test.ts` ve diğer tüm PAKET 0-6 sözleşmeleri aynen geçiyor.

---

## 6. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **71 dosya / 604 test PASS** (PAKET 6: 70 / 595; +9 test) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; renderer hatası yok, auth/model çağrısı yok |
| `powershell -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş v0.5 smoke | PASS — güncel panel, Gelişmiş ayarlar ve secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (PAKET 6 ile aynı) |
| `git diff --check` | PASS |

Paketleme tek seferde seri olarak çalıştırıldı. Kullanıcı verisi koruma kaydı PAKET 6 kabul anlık görüntüsünden alındı; nihai paket yukarıdaki 83 dosya/9.226.269 bayt ve sabit SHA256 değeriyle doğrulandı.

`PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı.

---

## 7. Kabul kararı

**PAKET 7 kabul edildi.**

Otomatik geliştirme artık tek bir karar katmanı üzerinden yürür: hedef, proje analizi, gereksinimler, yol haritası, kapsam denetimi, görev parçalama, Gateway model/kota seçimi, OpenCode geliştirme, gerçek test doğrulaması, Big Pickle onarımı, aşama kabulü, sonraki aşama ve nihai hedef denetimi tek bir akışta izlenir. Geliştirme hafızası modelden bağımsızdır; model değişse, kota beklense veya uygulama yeniden açılsa bile tamamlanan işler, kararlar ve eksik gereksinimler korunur.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
