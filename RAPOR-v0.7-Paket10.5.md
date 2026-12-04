# RAPOR — v0.7 PAKET 10.5: Proje oturumlarını ve hafızasını tam sıfırlama

## 1. Kapsam

Kullanıcı talebi: `oturumları silip komple hafızasını silebilmek gerekiyor projenin. bazen kısır döngüye giriyor`.

PAKET 10.4 tekrar eden sağlayıcı isteklerini durdurdu ve canlı `matchmasters` çalışması başarıyla tamamlandı. Ancak bir proje hâlâ kendi geçmiş planları, hatalı kanıtları ve uzun OpenCode oturumu nedeniyle tekrar aynı yere dönebilir. Bu paket, kullanıcıya seçili proje için **tek adımda, onaylı ve kapsamı sınırlı bir temiz başlangıç** sağlar.

Başlangıç durumu: HEAD ve `origin/main` = `f7b2528f493aa2f12a642a224ee9c1a790c0449a`, son etiket `v0.7-package10.4-accepted`, yayın kapısı `pushed` (8/8).

## 2. Neden ayrı bir sıfırlama gerekiyor

- “Yeni sohbet başlat” yalnızca yerel aktif oturum kaydını sıfırlıyordu; OpenCode CLI'daki gerçek `ses_...` oturumları, görev/plan geçmişi, onaylı kararlar, hafıza ve zamanlayıcı işleri kalıyordu.
- Seçili proje değiştirilip geri dönüldüğünde iş akışı `projectWork` altında park edilmiş olabiliyordu; yalnızca aktif `workflow`/`automatic` alanlarını temizlemek yetmiyordu.
- Kalıcı proje kaydı (`data/projects/<sha256>`) silinmediği için hafıza sıfırlansa da boş proje dosyası ve eski sohbet kayıtları yeniden okunabiliyordu.
- Kullanıcıya yönetilen yollar dışındaki dosyalara dokunmadan, geri alınamaz olduğunu açıkça belirten bir onay akışı gerekiyordu.

## 3. Yapılan değişiklikler

- `electron/project-reset.ts` (yeni): saf, proje kapsamlı durum/file temizleyicisi. Hedef projenin görevlerini, iş akışı/otomatik geliştirme/orchestration durumunu, park edilmiş `projectWork` kaydını, hafızasını, OpenCode oturum kaydını, sohbet oturumunu/mesajlarını, zamanlayıcı işlerini ve kredi beklemesini kaldırır. Yönetilen çalışma kopyalarını (`<app>/.echo-director/runs/<taskId>`), görsel kanıtları (`<app>/.echo-director/evidence/<taskId>` ve proje yerel `.echo-director/evidence/<taskId>`) ve ek dosyalarını (`<app>/.echo-director/attachments/<uuid>…`) yalnızca doğrudan bu köklerin altındaysa ve sembolik bağlantı değilse siler.
- `electron/opencode.ts`: `deleteOpenCodeSession()`, `removeOpenCodeSessions()` ve `deleteOpenCodeSessions()` eklendi. Oturumlar tek tek silinir; bir oturumun hatası diğerlerini durdurmaz. Aktif `ses_...` kimliği liste dışında kalsa da silinmeye çalışılır.
- `electron/project-one.ts`: `resetProjectMemory()` eklendi. `assertIdle()` ve otomatik geliştirme korumasıyla yalnızca boşta çalışır; CLI oturumlarını silmeyi dener, `planChat.reset()` çağırır, durumu temizler, kalıcı kaydı kaldırır ve publish/save yapar. CLI hatasında Director hafızası yine temizlenir, kullanıcıya uyarı döner.
- `electron/store.ts`: `forgetProject(directory)` yöntemiyle `data/projects/<sha256>` klasörü ve `savedProjects` girdisi kaldırılır; sonraki `save()` kaydı yeniden oluşturmaz.
- `electron/main.ts`: `reset-project-memory` IPC kanalı, geri alınamaz işlemi açıkça anlatan onay penceresi ve iptal kontrolü.
- `electron/preload.cts`, `src/shared.ts`: `resetProjectMemory()` köprüsü ve `ProjectResetView` sonuç tipi (silen görev/oturum/kanıt sayıları + opsiyonel uyarı).
- `src/opencode-settings.tsx`, `src/dashboard.css`: OpenCode sohbet panelinde **“Oturumları ve hafızayı sıfırla”** düğmesi, danger stili ve sonuç bildirimi. Çalışma sürerken düğme kapalıdır.
- `KULLANIM-v0.6.md`: yeni davranış ve korunan sınırlar belgelendi.
- `tests/project-reset.test.ts` (yeni): hedef projeye özel temizlik, diğer projenin verilerinin korunması, yönetilen yol dışına dokunulmama, kalıcı kaydın silinmesi ve kısmi CLI hatasında devam etme senaryoları (3 test).

Korunan sınırlar: proje kaynak dosyaları, Git deposu/geçmişi, sağlayıcı anahtarları, tam erişim izinleri, diğer projeler ve çalışan oturumlar değiştirilmez. Yönetilen kök dışındaki bir `runPath` veya ek dosyası silinmez. Test zayıflatılmadı, hata gizlenmedi, force push kullanılmaz. E2E ek tanıdır; 8 adımlı yayın kapısı sırası değişmemiştir.

## 4. Doğrulama zinciri

| Kontrol | Sonuç |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm test` | 78 dosya / 648 test PASS |
| `npm run build` | PASS |
| Yeni `tests/project-reset.test.ts` | 3/3 PASS |
| `git diff --check` | temiz |
| Yayın kapısı `typecheck` / `unit` / `integration` / `build` / `electron` / `user-flow` / `visual` / `git-review` | Bu raporla birlikte çalıştırılır; kayıt `.git/echo-director-release-gate.json` ve `.git/release-gate/` altında tutulur. |

Yerel doğrulamada gerçek provider/model çağrısı yapılmadı. Geçici canlı çalışma günlükleri (`.echo-director/drive-matchmasters.mjs`, `.echo-director/matchmasters-drive.log`) temizlendi; `matchmasters` kaynakları bu pakette değiştirilmedi.

## 5. Gizlilik ve yayın güvenliği

Rapor ve commit mesajı kişisel e-posta, anahtar veya yerel kullanıcı yolu içermez; yazar `local@echo.director` korunur. Onay penceresinde silinecek veri sınıfları açıkça listelenir; işlem geri alınamaz uyarısı verilir. Kapı push koruması zayıflatılmadı; force push kullanılmaz.

Bu rapor onaylandıktan sonra paket bazlı commit, `main` → `origin/main` push ve `v0.7-package10.5-accepted` etiketi uygulanır; ardından çalışma durulur.
