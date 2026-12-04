# ECHO DIRECTOR v0.7 — PAKET 2 Kabul Raporu

**Paket:** 2 — Akıllı Görev Parçalama ve Bağlam Yönetimi  
**Tarih:** 22.11.2026  
**Başlangıç:** `1839f4c` (PAKET 1 kabulü, temiz çalışma ağacı)  
**Kapsam:** Yerel, deterministik istek analizi; dört seviyeli hiyerarşi; Gateway kapasitesine göre mantıksal parçalama; görev başına bağlam hafızası; gereksinim kapsama ve kesik/bozuk çıktı denetimi.

---

## 1. Karar ve sınır

- Planner ve context manager **model çağrısı yapmaz**; tamamen yerel ve deterministiktir.
- `intelligent` stratejisi **isteğe bağlıdır**. Mevcut `auto`, `focused` ve `roadmap` yollarının davranışı korundu.
- Gateway kapasitesi yalnızca kullanıcının **Director anahtarıyla** okunan gerçek katalog/profil verisinden gelir.
- Model seçilmezse, Gateway bağlı değilse veya gerçek `contextWindow` / `maxOutput` okunamazsa kapasite `source:'unknown'`, değerler `null` döner; **statik veya uydurma sınır üretilmez**.
- `src/model-rate-limits.ts` yalnızca v0.6 Codex hız/kullanım arayüzü içindir; Gateway kapasite karar kaynağı olarak kullanılmadı.
- Admin anahtarı, `/api/quota` ve gerçek sağlayıcı/model çıkarımı çağrısı doğrulamaya dahil edilmedi.
- `roadmapSchema`, `planSchema`, `assessmentSchema`, `AutomaticRun.phase` ve `AutomaticStage.status` sıralı sabitleri değiştirilmedi. Store şemasına eklenen alanlar **opsiyoneldir**; eski kayıtlar korunur.
- Başlangıç kurtarması çalışan durumları `Paused` / `paused` yapar; kendiliğinden devam etmez.

---

## 2. Yeni modüller

### 2.1 `electron/intelligent-task-planner.ts`

- Orijinal kullanıcı isteğini `originalGoal` olarak **değiştirmeden** saklar.
- İsteği cümle, liste, `ve` bağlacı ve kod bloklarına ayırarak benzersiz `REQ-xxx` gereksinimleri çıkarır.
- Kategori kurallarıyla **ANA HEDEF → ALT HEDEF → GÖREV → PARÇA** hiyerarşisini kurar.
- Kategori bağımlılıklarından görev `dependsOn` listelerini üretir; topolojik sıra ve döngü denetimi yapar.
- Gateway'den gelen gerçek bağlam/çıktı kapasitesiyle bütçe hesaplar; prompt bütçesinden sabit aşama koruma payı ayırır.
- Kod bloklarını üç veya dört backtick ile **bütün** algılar; kendi kapanış fence'i ve diliyle korur.
- Kod gövdesini yalnızca süslü parantez/köşeli parantez/parantez dengesi **sıfır** olan satırlarda bölür; her parça yeniden fence ile sarılır. Dengeli sınır bulunamazsa plan `acceptable=false` olur.
- Uzun hedefte özeti hedef yerine koymaz; yalnızca orijinal metnin başlangıcını “kısa yönlendirme” olarak gösterir. Tam metin planda, görevlerde ve bağlam kaydındadır.
- `verifyTaskOutput()`: kapsama, kesik kod/fence/JSON, fazla kapanış ve bozuk JSON denetimi yapar. Parçalanmış görevde yalnızca o görevin parçaları beklenir.
- `coverageReport()` her orijinal gereksinimin parçalarda tam olarak geri üretilip üretilmediğini raporlar.
- `acceptable` yalnızca döngü yoksa, tüm gereksinimler kapsanmışsa ve kapasite uyarısı yoksa `true` olur.

### 2.2 `electron/task-context-manager.ts`

- Her görev için plan kimliği, orijinal hedef hash'i, görev tanımı, kaynak gereksinim kimlikleri, bağımlılıklar ve durum kaydı tutar.
- Yeni göreve **yalnızca bağımlılık kapanışındaki tamamlanmış işler** taşınır; tüm proje geçmişi gönderilmez.
- Teknik kararlar, değiştirilen dosyalar, test sonuçları, bilinen hatalar ve sonraki görev notları **kırpılmaz**; sabit liste sınırı yoktur.
- Bütçe aşılarsa isteğe bağlı bölümler **bütün olarak** çıkarılır ve model-visible uyarı eklenir; zorunlu görev/kabul/gereksinim satırları korunur.
- `complete()` yalnızca çıktı denetimi geçtiğinde görevi `completed` yapar; aksi halde `failed` kaydeder.
- `snapshot()` / `restore()` plan kimliği, orijinal hedef hash'i ve görev tanımıyla çelişen kayıtları reddeder. `completed` kaydı için sonuç ve geçen denetim zorunludur.
- Doğrulanmış parça kimlikleri (`coveredFragmentIds`) ile gereksinim metnini çıktıya kopyalamaya gerek kalmadan kapsama kanıtı verilebilir.

### 2.3 Gateway kapasite adaptörü

- `GatewayManager.plannerCapacity()` yalnızca seçili modelin gerçek katalog kapasitesini döndürür.
- Hesap UUID'si varsa Director erişimli `/v1/opencode/profile` okunur; profil başarısız olursa gerçek katalog değeri korunur.
- Bağlantı kopuksa yalnızca yerel Gateway meta verisi yeniden okunur; başarısızlıkta `unknown` döner.
- Model kimliği, kapasite kaynağı ve değerler çalışma kaydına yazılır; gizli anahtar snapshot'ta yer almaz.

### 2.4 Üretim yolu entegrasyonu

- `prepareAutomatic(..., 'intelligent')` önce planı oluşturur, `acceptable=false` ise **hiç aşama oluşturmadan** çalışmayı `blocked` yapar.
- Topolojik sıra yeniden doğrulanır; tekrar eden görev imzası, döngü veya kapasiteye sığmayan aşama planı reddedilir.
- Aşamalar `plannedTaskId`, `requirementIds` ve `dependsOn` alanlarıyla ilişkilendirilir.
- `installAutomaticStage()` ilgili görev için bağımlılık bağlamını hazırlar, aşama koruma metnini ayırır ve talimatı gerçek prompt bütçesine sığdırır. Sığmazsa hata verip çalışmayı engeller; sessizce kırpmaz.
- `driveAutomatic()` her aşamada bağımlılıkların tamamlandığını ve bağlam kaydının `completed` olduğunu denetler; eksikse sonraki aşamayı başlatmaz.
- Director `ACCEPT` kaydı, gerçek değişiklik yolları ve test sonuçlarıyla birlikte bağlam kaydına işlenir. Kriter metnini olduğu gibi kopyalayan “kanıt” kapsama kanıtı sayılmaz.
- Kurtarma/yeniden doğrulama yollarında akıllı bağlam kaydı senkronize edilir; model değişiminde ilgili görev kaydı sıfırlanır, tamamlanmış işler korunur.
- Mevcut duraklatma, kredi, onay ve `Completed + applied + ACCEPT` ilerleme kuralları değiştirilmedi.

### 2.5 Arayüz ve kalıcılık

- `Görev yaklaşımı` seçicisine **“Akıllı parçalama · yerel plan”** seçeneği eklendi.
- Gateway ayarlarına seçili parçalama modeli ve gerçek kapasite bilgisi eklendi.
- Çalışma özetinde kapasite kaynağı (`Gateway` / `bilinmiyor`) ve ilk uyarı gösterilir.
- Store şemasına `automatic.intelligent` ve aşama alanları opsiyonel olarak eklendi; eski state dosyaları değiştirilmeden okunur.

---

## 3. Denetim bulgularının giderilmesi

| Bulgü | Çözüm |
|---|---|
| Kod parçaları satır bazında bölünüp dengesiz fence/brace bırakıyordu | Fence bütün algılanıyor; gövde yalnızca denge sıfır olan sınırlarda bölünüyor; dengelenemezse plan kabul edilemez |
| Dört backtickli fence bozuluyordu | `\`{3,}` desteği extraction, logical unit, json candidate ve split yollarına eklendi |
| Uzun `ANA HEDEF` özetle değiştiriliyordu | Özet yerine orijinal metnin başlangıcı gösteriliyor; tam metin her yerde saklanıyor |
| Bağlam listelerinde sabit kırpma vardı | Kırpma kaldırıldı; yalnızca bütçe aşımında tüm isteğe bağlı bölüm çıkarılıp uyarı veriliyor |
| Küçük Gateway kapasitesinde aşama kurulumu hata atabiliyordu | Sabit aşama payı bütçeden ayrıldı; sığmayan plan aşama oluşmadan engelleniyor |
| Kriter metnini kopyalayan kanıt yanlış kapsama sayılabiliyordu | Kopya kanıt reddedildi; kabul kanıtı gerçek dosya/test göndergeleriyle eşleştiriliyor |

---

## 4. Yeni testler

Toplam **39 yeni test** eklendi; mevcut testler silinmedi, atlanmadı veya zayıflatılmadı.

- `tests/intelligent-task-planner.test.ts` — 18 test: gereksinim çıkarma, hiyerarşi, bağımlılık, kapasite, kod/fence bütünlüğü, kapsama, kesik/bozuk çıktı, uzun hedef, kabul edilemez plan.
- `tests/task-context-manager.test.ts` — 6 test: bağımlılık kapanışı, tüm teknik bağlamın korunması, durum geçişleri, checkpoint, orijinal hedef.
- `tests/intelligent-automatic.test.ts` — 11 test: gerçek üretim yolu, yerel plan, Gateway kapasitesi, bağlam taşıma, kabul kanıtı, döngü, küçük kapasite, kurtarma.
- `tests/gateway-manager.test.ts` — 4 test: yalnızca seçili gerçek Gateway modelinden kapasite, profil önceliği, `unknown` davranışı, bağlantı yenileme.

Tüm testler yerel fake Gateway ve yerel `ProjectOne` örnekleri kullanır; **gerçek sağlayıcı veya model çağrısı yoktur**.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **63 dosya / 543 test PASS** (PAKET 1: 60 / 504; +3 dosya, +39 test) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; model çağrısı yok |
| `powershell -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot, renderer hatası yok; auth/model çağrısı yok |
| Paketlenmiş v0.5 smoke | PASS — güncel panel, Gelişmiş ayarlar ve secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (sabit) |

`PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı. PAKET 0 kullanıcı veri tabanı ve PAKET 1 kabul kayıtları korundu.

---

## 6. Kabul kararı

**PAKET 2 kabul edildi.**

Büyük bir geliştirme isteği, gerçek Gateway kapasitesine göre yerel olarak parçalanıyor; orijinal kullanıcı metni, mantıksal kod bütünlüğü, bağımlılık sırası ve gereksinim kapsaması korunuyor. Bağlam yalnızca ilgili görevlere taşınıyor; kesik, eksik veya doğrulanamayan çıktı başarı olarak raporlanmıyor. Gateway kapasitesi bilinmediğinde sistem uydurma veri üretmek yerine bunu açıkça bildiriyor ve muhafazakâr yerel bütçeyle çalışıyor.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
