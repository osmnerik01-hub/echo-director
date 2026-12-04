# ECHO DIRECTOR v0.7 — PAKET 3 Kabul Raporu

**Paket:** 3 — Akıllı Yol Haritası ve Gereksinim Denetimi  
**Tarih:** 22.11.2026  
**Başlangıç:** `7dcbfac` (PAKET 2 kabulü, temiz çalışma ağacı)  
**Kapsam:** Orijinal istekten gereksinim çıkarma; her aşamayı gereksinimle eşleştirme; planı üreten modelden bağımsız yerel denetim; kapsam dışı görev tespiti; geliştirme sonunda üç durumlu tamamlanma denetimi.

---

## 1. Karar ve sınır

- Planı üreten model **tek denetçi değildir**. Yeni denetim, plan üretiminden bağımsız, yerel ve deterministik modüllerde çalışır.
- Önce düşük maliyetli yapısal kontroller yapılır; **ek model çağrısı eklenmedi**. “Mümkünse farklı model” maddesi, gereksiz ikinci model çağrısı yapmamak için yerel denetimle karşılandı.
- Gereksinim çıkarma, PAKET 2’deki deterministik ayrıştırıcıyı tek kaynak olarak kullanır; model çağrısı yapmaz ve orijinal metni değiştirmez.
- Kimlikler `REQ-001…` biçiminde ve kararlıdır; aynı istek her zaman aynı kimlikleri üretir.
- Yol haritası **otomatik geliştirme başlamadan önce** düzeltilir. Eksik kapsam varsa çalışma `awaiting` aşamasına geçmez.
- `roadmapSchema`, `planSchema`, `assessmentSchema`, `AutomaticRun.phase` ve `AutomaticStage.status` sıralı sabitleri değiştirilmedi. Store’a eklenen `coverage` / `completionAudit` alanları **opsiyoneldir**; eski kayıtlar korunur.
- Admin anahtarı, `/api/quota`, statik kota verisi ve gerçek sağlayıcı/model çıkarımı çağrısı doğrulamaya dahil edilmedi.
- Mevcut `auto`, `focused`, `roadmap` ve PAKET 2 `intelligent` yollarının kabul edilmiş davranışı korundu; hiçbir mevcut test silinmedi, atlanmadı veya zayıflatılmadı.

---

## 2. Yeni modüller

### 2.1 `electron/requirements-extractor.ts`

- Kullanıcının orijinal isteğindeki cümle, liste, `ve` bağlacı ve kod bloklarını PAKET 2 ayrıştırıcısıyla çıkarır.
- Her gereksinime benzersiz `REQ-###` kimliği, sıra numarası ve kararlı parmak izi verir.
- Yinelenen parmak izlerini reddeder; boş isteği kabul etmez.
- `requirementSetFingerprint()` ile gereksinim listesinin hangi hedefe ait olduğu doğrulanabilir.

### 2.2 `electron/roadmap-coverage.ts`

- `auditRoadmapCoverage()`: her gereksinimi aşama başlığı/amacı/kabul kriterleriyle eşleştirir; `covered`, `missing`, `ambiguous` durumlarını üretir.
- Açık `requirementIds` eşleşmesi kesin kabul edilir. Metin eşleşmesinde tam tümce üstünlüğü vardır. Tek bir ortak sözcük (ör. yalnızca “paneli”) farklı gereksinimleri kapsama sayılmaz.
- `reviseRoadmapCoverage()`: eksik veya belirsiz gereksinimler için **yerel telafi aşaması** ekler; kapsam dışı aşamaları yalnızca başka bir aşamanın bağımlılığı değilse kaldırır. Bağımlılık engelliyse planı kabul edilemez olarak bırakır.
- `goalOverlap()` ile kullanıcı hedefiyle ilgisi olmayan aşamalar `outOfScope` işaretlenir (ör. “kayıt sistemi” isteğine “çevrimiçi hesap sistemi” eklenmesi).
- `advisoryCoverage()`: tek/iki gereksinimli küçük hedeflerde v0.6 planını korur; raporu yine üretir ve tüm gereksinimleri mevcut aşamalara bağlar. Çoklu gereksinimlerde bağımsız denetim zorunludur.
- `auditRequirementCompletion()`: üç durumlu denetim yapar — `verified`, `applied-unverified`, `not-started`.
- Kabul kriteri metnini olduğu gibi kopyalayan kanıt **doğrulama kanıtı sayılmaz**; gerçek dosya/test göndergesi aranır.
- `verified` yalnızca aşama `completed`, görev `Completed + applied + ACCEPT` ve çıktı doğrulaması/geçerli kanıt varsa oluşur.

---

## 3. Üretim yolu entegrasyonu

- `prepareAutomatic()` içinde üç strateji dalında da (`intelligent`, `focused`, `roadmap`) aşamalar oluşturulduktan sonra kapsam denetimi çalışır.
- Denetim sonucu aşamalara `requirementIds` olarak yazılır; `run.coverage` raporu kalıcıdır ve arayüzde gösterilir.
- Telafi aşamaları `KAYNAK GEREKSİNİM REQ-###` ifadesiyle oluşturulur; kapsamı yalnızca ilgili gereksinimdir.
- `driveAutomatic()` sonuç aşamasında, son hedef incelemesi model çağrısından **önce** tamamlanma denetimini çalıştırır. Doğrulanmamış veya tamamlanmamış gereksinim varsa çalışma `blocked` olur ve ek model çağrısı yapılmaz.
- Web teslimi ve odaklı görev tamamlanma yolları da aynı denetimden geçer; “tüm aşamalar bitti” tek başına yeterli sayılmaz.
- `run.completionAudit` üç durumun sayılarını ve gereksinim kimliklerini saklar; arayüzde doğrulandı / doğrulanmadı / tamamlanmadı olarak gösterilir.
- Kurtarma ve yeniden doğrulama yollarında aşama ilerleme kuralı (`Completed + applied + ACCEPT`) değiştirilmedi.

---

## 4. Yeni testler

Toplam **14 yeni test** eklendi; mevcut testler korundu.

- `tests/requirements-extractor.test.ts` — 4 test: 40 ayrı özelliğin benzersiz kimliklerle çıkarılması, kod bloğu bütünlüğü, kararlı parmak izi, boş istek reddi.
- `tests/roadmap-coverage.test.ts` — 6 test: eşleştirme, telafi aşaması, kapsam dışı aşama, bağımlılık güvenliği, üç durumlu tamamlanma, tam doğrulama.
- `tests/package3-automatic.test.ts` — 4 test: 40 gereksinimli hedefte 8 aşamalı eksik planın başlamadan düzeltilmesi, kapsam dışı aşamanın kaldırılması, kopya kanıtla son model incelemesine geçilmemesi, gerçek kanıtla tamamlanma.

Tüm testler yerel fake `ProjectOne` ve yerel yol haritası verileri kullanır; **gerçek sağlayıcı veya model çağrısı yoktur**.

---

## 5. Doğrulama kanıtları

| Kontrol | Sonuç |
|---|---|
| `npx.cmd tsc --noEmit` | PASS |
| `npm.cmd test` | **66 dosya / 557 test PASS** (PAKET 2: 63 / 543; +3 dosya, +14 test) |
| `npm.cmd run build` | PASS (`tsc --noEmit`, Vite, Electron TypeScript) |
| `npm.cmd run smoke:v06` | 4/4 PASS; model çağrısı yok (ilk tarayıcı oturumu beklenmedik kapandı; aynı komut temiz ortamda yeniden çalıştırıldı ve 4/4 PASS aldı) |
| `powershell -File scripts/build-release.ps1 -Version 0.6.0` | Paketleme + kullanıcı verisi/onarma kayıtları koruma PASS |
| Paketlenmiş v0.6 smoke | PASS — panel, Gelişmiş ayarlar, Sağlayıcılar, secret-safe snapshot, renderer hatası yok; auth/model çağrısı yok |
| Paketlenmiş v0.5 smoke | PASS — güncel panel, Gelişmiş ayarlar ve secret-safe snapshot; auth/model çağrısı yok |
| Paketlenmiş `resources/app/.echo-director` koruma | **83 dosya / 9.226.269 bayt** |
| Paketlenmiş `data/state.json` SHA256 | `4EEE5182FB9464E9AA27FD0980572DFE064B8BF80A00A1D972B31B1C163D8876` (sabit) |

`PRIVATE_LOCAL_PATH\echo director v0.7 ana hedef.txt` değiştirilmedi. Diğer projelere ve `trashprojects` içeriklerine dokunulmadı. PAKET 0 veri tabanı ve PAKET 1/2 kabul kayıtları korundu.

---

## 6. Kabul kararı

**PAKET 3 kabul edildi.**

Kullanıcının 40 farklı özellik istediği bir hedefte, 8 aşamalı ve yalnızca 32 özelliği kapsayan bir plan artık başlamadan önce tespit ediliyor; eksik gereksinimler için yerel telafi aşamaları ekleniyor. Planı üreten model kendi planını tek başına doğrulayamıyor. Kapsam dışı görevler belirlenip kaldırılıyor, bağımlılık ilişkisi bozulmuyorsa korunuyor. Geliştirme sonunda her gereksinim üç durumdan birine sınıflanıyor; kopya kanıt ve yalnızca model onayı tamamlanma sayılmıyor.

Sonraki pakete yalnızca kullanıcının tam `devam et` komutuyla geçilecektir.
