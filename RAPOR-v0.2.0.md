# ECHO DIRECTOR v0.2.0 — Kontrollü Geliştirme Raporu

Tarih: **1 Kasım 2026**, Europe/Istanbul.

## Teslim

Windows uygulaması: `release/ECHO-DIRECTOR-0.2.0/ECHO DIRECTOR.exe`. EXE kendi klasörünün diğer dosyalarıyla birlikte kullanılmalıdır. Geliştirme klasöründeki `Start-Echo-Director.cmd` veya `npm start` da kullanılabilir.

**ECHO DEPTHS projesinde kod değişikliği yapılmadı. Oyun için Git init/commit yapılmadı. Gerçek Codex/model görevi başlatılmadı.** Otomatik testler uygulamanın kendi örnek projelerinde çalıştı; yerel sandbox sınaması model kullanmadı.

## Eklenen özellikler

| Alan | v0.2.0 davranışı |
|---|---|
| Çalışma modları | READ ONLY ve WRITE WITH APPROVAL; açılış varsayılanı READ ONLY |
| Görev kapsamı | Görev başına sabit proje, göreli dosya/dizin listesi, kabul kriterleri, süre ve düzeltme sınırı |
| Onaylar | Başlangıçta yerel onay; kaynak projeye uygulamada ayrı onay; silme veya 10'dan fazla dosya için ikinci onay |
| Kontrollü yazma | Asıl dosyalar yerine onaylanan izole çalışma kopyası; kaynak dizine otomatik yazma yok |
| Git kontrol noktası | Mevcut kaynak içeriği ayrı Git deposuna kopyalanır ve checkpoint commit'i oluşturulur; kullanıcı indeksi korunur |
| Test zinciri | Doğrulanmış Node testleri → Vite production build → yapılandırılmış Chromium testleri |
| Otomatik düzeltme | İsteğe bağlı; başlangıç turuna ek olarak en fazla 3 düzeltme, aynı kapsam ve toplam süre içinde |
| Değerlendirme | Test/build sonuçları, beklenmeyen yollar, değişiklik varlığı, hata ve kabul kriterleri için yapılandırılmış rapor |
| Kullanım limiti | Waiting for Credits, bağlam kaydı, yeni model çağrısı engeli, artan aralıkla yalnızca hesap kontrolü |
| Durdurma | Model kesme, test sürecini sonlandırma, Windows alt süreç ağacını kapatma; yeniden açılışta Paused |
| Arayüz | Aktif görev/ilerleme, limit, test durumu, son değişiklikler, onay bekleyen işlemler, rapor ve canlı terminal |

## ECHO DEPTHS Git güvenlik durumu

Gerçek `rev-parse`, NUL ayrılmış porcelain status ve `ls-files` sonuçları:

| Kontrol | Sonuç |
|---|---|
| Seçili dizin | `PRIVATE_LOCAL_PATH\Documents\ChatGPT\chatgptRules\echo-depths` |
| Gerçek Git kökü | `PRIVATE_LOCAL_PATH\Documents\ChatGPT\chatgptRules` |
| Projenin bağımsız deposu | Yok; üst klasörün deposu keşfediliyor |
| Branch | master |
| HEAD / ilk commit | Henüz yok |
| Proje içinde takip edilen dosya | 0 |
| Takip edilmeyen dosya | 252 |
| İndeksteki / takipli değişen / çakışan dosya | 0 / 0 / 0 |

`?? echo-depths/` gibi özet, dizinin takip edilmediğini belirtir; bu bir temiz çalışma ağacı anlamına gelmez. Eski panelin bağlamsız `?? /` gösterimi yerine gerçek depo kökü, durum açıklaması ve dosya sayıları gösterilir. Commit olmadığı için kullanıcı değişikliklerini bir geçmişe göre ayırmak mümkün değildir: mevcut 252 dosyanın tümü korunması gereken içerik kabul edilir. [Git status belgesi](https://git-scm.com/docs/git-status).

Projects ekranındaki “Bağımsız depo oluştur” düğmesi ancak ayrı yerel onayla seçili proje içine .git oluşturur. Kendiliğinden ilk commit yapılmaz. Bu teslimde oyun için düğmeye onay verilmedi. Kontrol noktaları kaynak depoyu değiştirmeden uygulamanın ayrı çalışma alanında tutulur. Reset, clean, checkout ve stash çağrıları yoktur.

## Gerçek Codex bağlantısı ve sandbox

Kurulu CLI: **codex-cli 0.166.0-alpha.5.1**. ChatGPT oturumu resmî `account/read`, kullanım izni `account/rateLimits/read` ile doğrulandı. Test anında sunucu kullanıma izin veriyordu. API anahtarı istenmedi. Oturum dosyaları ve belirteçleri okunmadı/kopyalanmadı; kimlik doğrulama CLI'nin resmî yönetiminde kaldı.

Yerel sınamada eski `sandboxPolicy` alanının tek başına beklenen Windows dosya sınırını uygulamadığı görüldü. Bunun üzerine kurulu CLI'nin resmî, adlandırılmış izin profili desteği kullanıldı: thread/turn için `permissions`, yerel komutlar için `permissionProfile`. Bu beta protokol yüzeyi için `experimentalApi` açıkça seçilir. Dönen etkin profil ve tam çalışma kökü doğrulanır. Kullanıcının kalıcı Codex ayarları değiştirilmez. [App Server](https://learn.chatgpt.com/docs/app-server), [izin profilleri](https://learn.chatgpt.com/docs/permissions).

Windows için resmî MXC sandbox açıkça seçilir. Uygulamanın dosyalarında, model çağrısı yapmadan yürütülen sınama şu sonuçları verdi:

- READ ONLY profili: yazma engellendi.
- WRITE profili: izin verilen çalışma dizinine yazıldı.
- WRITE profili: kapsam dışı yazma `EPERM` ile engellendi ve hedef dosya oluşmadı.

Aynı sınama kullanıcı onayı sonrasında, her görev başlangıcında yapılır. Başarısızlık, bilinmeyen profil veya beklenmeyen çalışma kökünde model çağrısı engellenir; kısıtlamasız yürütmeye dönüş yapılmaz. [Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox).

MCP/harici araçlar, hooks, goals ve alt ajanlar kapalıdır. Kullanıcı onayıyla bile sandbox kapsamını genişleten yükseltmeler bu sürümde verilmez. Kaynak projeye yazma yalnızca uygulamanın doğrulanmış diff aktarımıyla mümkündür.

## Test ve build sistemi

ECHO DEPTHS package.json ve Playwright yapılandırmaları yalnızca okunarak doğrulandı:

1. `node --test tests/*.test.js`: dosya listesi kabuk kullanılmadan açılır.
2. `vite build`: doğrudan kurulu Vite CLI çalıştırılır; npm lifecycle kancaları çalıştırılmaz.
3. `npm run build && playwright test --config playwright.production.config.js`: build ayrı aşamada yapılır, Playwright CLI Chromium projesiyle çalıştırılır. Yerel Vite sunucusu doğrulanmış komuttan oluşturulur; mevcut başka bir sunucu yeniden kullanılmaz.

Komutlar izole kopyada, adlandırılmış izin profiliyle `command/exec` üzerinden çalışır. Chromium profili yalnızca localhost/127.0.0.1/::1 izin listesi ve yerel bind ile çalışır; internet alan adları açılmaz. Diğer süreçlerde ağ kapalıdır. Yerel HTTP sunucu/istemci sınaması da başarılıdır. Node çalışma zamanı kurulu Node.js'ten çözülür. Test planının içerik özeti başlangıç onayına bağlanır; yapılandırma değişirse otomatik çalıştırma durur. Bilinmeyen komutlar atlanır ve değerlendirmede başarı sayılmaz. Test çıktıları canlı ve kalıcıdır.

**Oyun test/build/Chromium zinciri bu teslim sırasında çalıştırılmadı.** Onaylı gerçek görev sonrasında çalışması için motor hazırlandı. Zincirin durum ve düzeltme mantığı örnek projelerde sahte RPC ile test edildi; gerçek Windows sandbox sınırı ayrıca gerçek yerel komutla test edildi.

## Doğrulama sonuçları

- **68 otomatik test geçti.** v0.1'in 24 testi korunup yeni protokole uyarlandı; 44 yeni test eklendi.
- Üretim TypeScript/Vite/Electron build'i başarılı.
- Gerçek Electron arayüzünde altı ekran, mod/süre/düzeltme ayarları, kapsam ve kabul kriteri kaydı sınandı.
- Başlangıç onayı reddedildiğinde çalışma kopyası ve gerçek model turu oluşmadığı doğrulandı.
- Gerçek CLI ve ChatGPT hesabı bağlantısı, proje Git durumu ve beş uygulama denetimi doğrulandı.
- Gerçek Windows salt okunur/yazma kapsam sınaması geçti; model çağrısı sayısı sıfır.
- ECHO DEPTHS'in 252 kaynak dosyası için salt okunur kopya ön kontrolü geçti.
- Bağımlılık denetimi sıfır açık bildirdi; son paket açılış kaydı artifacts altındadır.

Test kapsamı: onay, salt okunur profil, tek görev ve çifte başlatma, yol traversal/junction, kontrol noktası, mevcut dosya çakışması, içerik özeti, ayrı silme onayı, bozuk kayıt/yedek kurtarma, süreç kapanışı, kredi limiti, geri çekilme aralıkları, komut değişikliği, atlanan kontroller, test durdurma ve gerçekten dört turdan (başlangıç + üç düzeltme) sonra durma.

Kanıtlar: `artifacts/smoke-report.json`, `artifacts/packaged-smoke-report.json`, `artifacts/sandbox-report.json`, dashboard ve Git ekran görüntüleri.

## Bilinen sınırlar

- Kullanıcı onayı olmadan model görevi çalıştırılmadığından gerçek modelin kod üretmesi, otomatik test zinciri ve düzeltme döngüsü tek bir canlı oyun göreviyle henüz uçtan uca sınanmadı.
- MXC ve adlandırılmış izin profillerini destekleyen güncel resmî CLI gerekir. Destek veya dosya sınırı doğrulanamazsa görev güvenli biçimde durur.
- Chromium tarayıcısı ve proje bağımlılıkları kurulu olmalıdır. Model ve build süreçlerinde ağ kapalıdır. Chromium için ayrı profil yalnızca localhost/127.0.0.1/::1 erişimini ve yerel sunucu bağlamayı açar; uygulama otomatik paket/tarayıcı kurmaz. Sandbox nedeniyle test aracı erişimi başarısız olursa hata raporlanır; kısıtlamasız tekrar yapılmaz.
- Çalışma kopyası için bağımlılıklar gerçekten kopyalanır. Bu, disk ve hazırlık süresi gerektirir. Symlink/junction içeren bağımlılıklar, aşırı büyük kaynak ağaçları veya korunan dosyalar engellenebilir.
- Kaynak kopyası en fazla 20.000 dosya, toplam 256 MB ve dosya başına 12 MB ile sınırlıdır. Üretilmiş dosyalar, bağımlılıklar ve sır/araç yapılandırma dizinleri kaynak envanterinden ayrılır.
- Yönetici değerlendirmesi yapay zekâ modeli kullanmaz. Kabul kriterlerinin anlamsal doğruluğu kullanıcı incelemesinde kalır.
- Kaynak projeye çoklu dosya aktarımı tek bir dosya sistemi işlemi olarak atomik değildir. Her dosya öncesi çakışma denetlenir, baseline ve aktarım günlüğü korunur. Ortada çökme/disk hatasında otomatik geri alma yerine kullanıcıya kurtarma bilgisi sunulur.
- Paket klasörleri kendi kalıcı veri alanlarını taşır. Aynı klasörden yeniden açılış kayıtları geri yükler; farklı paket ve geliştirme klasörlerinin kayıtları otomatik birleştirilmez. v0.1 şeması desteklenir.

## İlk gerçek geliştirme görevi nasıl başlatılır?

1. v0.2.0 EXE'sini açın. Settings'te doğru proje yolunu ve ChatGPT bağlantısını kontrol edin.
2. Projects'te yukarıdaki Git açıklamasını inceleyin. İsterseniz bağımsız depo oluşturmayı ayrı onaylayın; asıl proje deposu olmadan da ayrı çalışma kopyası kontrol noktasıyla çalışılabilir.
3. Settings'te **WRITE WITH APPROVAL** seçin. İlk görev için örneğin 5–10 dakika ve otomatik düzeltme kapalı tercih edilebilir.
4. Küçük, açık bir görev oluşturun. Yalnızca gereken dosyayı kapsama ekleyin; örneğin gerçekten değiştirilmesi istenen `src/...` dosyası. Kabul kriterlerini ayrı satırlara yazın.
5. Başlat düğmesini kullanın. Yerel penceredeki proje, kapsam, süre, komut ve kullanım uyarısını okuyup **Onayla ve başlat** seçin. Bu, ilk gerçek model çağrısına açık onayınızdır.
6. Canlı çıktıyı izleyin; gerektiğinde Duraklat/Durdur kullanın. Test/build ve yönetici raporunu inceleyin.
7. Değişiklik önizlemelerini ve kabul kriterlerini doğruladıktan sonra **İncelenen değişiklikleri uygula — onay iste** düğmesini kullanın. Geniş/silme değişikliklerini ayrıca onaylayın. Bu son onaya kadar asıl oyun kodu korunur.

Sınırsız otonom mod açılmadı. Gerçek ilk oyun görevi için bu teslim sırasında onay varsayılmadı.
