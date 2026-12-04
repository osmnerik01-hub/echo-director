# Hata tespiti ve onarım: mimari değerlendirme ve aşamalar

## Mevcut yapı

Director görev/plan/onay akışı, gerçek test sonuçlarını saklayan Pipeline,
tarayıcı konsolu ve HTTP hatalarını izleyen RunBrowser, kaynak karşılaştırmaları,
kredi sonrası devam ve sınırlı düzeltme döngüsü zaten mevcut. Director'ın kendi
sürüm güncellemesi ayrı adayda test/aktivasyon/geri alma mekanizmasını kullanıyor.
Bunlar yeniden yazılmadı.

İncelemede bulunan boşluklar: ProjectRunner ve LocalExecutor kapanışta doğrudan
taskkill /T /F kullanıyordu; PID tek başına kimlik sayılıyordu. Derleme öncesi
çalışan uygulama koordine edilmiyordu. HTTP 200 yanıtının hangi sürece ait olduğu
kontrol edilmiyordu. Sağlık adresi ve kullanıcıya açılacak sayfa aynı başarı
durumunu paylaşıyordu. Başlangıç sonsuza kadar bekleyebiliyordu. stderr'deki her
satır kullanıcıya uygulama hatası gibi gösterilebiliyordu.

## Aşama 1 — Windows/.NET çalıştırma altyapısı

- ProcessSupervisor: PID + başlangıç zamanı + çalıştırılabilir dosya kimliği,
  gözlenen alt süreçler, oturum/servis/çalışma dizini, doğrulanmış port sahipliği.
- WindowsProcessAdapter: sabit PowerShell kodu, JSON veri aktarımı; kabuk metnine
  kullanıcı komutu eklenmez. Kapatmada kimlik yeniden kontrol edilir ve Windows
  süreç handle'ı tutulur. Normal pencere kapanışı veya özel konsol grubuna
  CTRL_BREAK denenir. Zorla kapatma yalnız uygulama içi açık onaydan sonra,
  onayda listelenmiş ve kimliği hâlâ aynı süreçlere uygulanır.
- ProjectRunner süreç kaydı özel çalışma klasöründe tutulur. Yeniden açılışta
  kayıtlar PID/başlangıç/dosya/komut satırı eşleşmesiyle tekrar doğrulanır.
  Doğrulanamayan bir süreç sahiplenilmez. Kalan süreçler yeni çalıştırmayı engeller.
- Pipeline öncesi aynı projeye ait yönetilen çalıştırma durdurulur; kapanış
  doğrulanamazsa derleme başlamaz. LocalExecutor da aynı kapanış politikasını
  kullanır. Zaman aşımı zorla kapatma izni sayılmaz.
- Port/Gateway modülü: profil ve yer tutucular tek port kaynağıdır; dinleyicinin
  PID ve IPv4/IPv6 adresi kontrol edilir. Sabit port meşgulse yabancı uygulama
  kapatılmaz; yapılandırma açıkça raporlanır. Dinamik port boş porttan seçilir.
- Sağlık ve sayfa hazır olma durumları ayrılır. Sayfa doğrulanmadan otomatik
  Chrome, ayrı önizleme veya DevTools açılmaz; IPC tarafında da kontrol edilir.
  Çıktının bildirdiği farklı port, bağlı servis adresleri sessizce bozularak
  benimsenmez. Varsayılan başlangıç sınırı 90 saniyedir.
- RuntimeIncidents: süreç çıkışı, port, HTTP, başlangıç ve kapanış kanıtları
  yapılandırılmış kayıtlarda birleştirilir. stderr tek başına hata kanıtı değildir.
  Tarayıcı metinleri aday hata kanıtıdır; kök nedenin doğrulandığı iddia edilmez.
  Teknik görünüm açılabilir; kullanıcıya mevcut sorun ve eylem gösterilir.

Bu aşama kaynak dosyalarını otomatik değiştirmez. DLL kilidi için güvenli
eylem, Director'ın yönettiği uygulamayı durdurup gerçek derlemeyi çalıştırmaktır.
Yabancı kilit sahiplerine dokunulmaz. Süreç kaybolmasını derleme başarısı saymaz;
gerçek komutun çıkış kodu belirleyicidir.

Sınırlar: süreç ağacı gözlemle izlenir; ilk gözlemden önce ana süreçten ayrılan
çok kısa ömürlü başlatıcıların tüm çocuklarını yakalama garantisi yoktur.
Windows Job Object entegrasyonu ayrıca ele alınmalıdır. Yerel doğrulama
süreçlerinin uygulama çökmesi sonrası kalıcı kurtarımı henüz ProjectRunner
oturumlarıyla aynı düzeyde değildir. Güvenilmeyen süreçler tahminen kapatılmaz.
Yerel adapter bu aşamada Windows içindir; ProcessAdapter arayüzü diğer işletim
sistemlerine ve çalışma ortamlarına genişletme noktasıdır.

## Aşama 2 — Genel hata analizi ve güvenli onarım planlayıcı

Derleyici/test/dosya erişimi/bağımlılık kanıtlarını ortak gözlem modeline bağla.
Hipotezleri, kanıt düzeyini, yalnız okunur tanılamayı ve başarısız strateji
parmak izini kaydet. Seviye A çözümlerini sınırlı deneme/süre bütçesiyle çalıştır;
ilerleme yoksa aynı eylemi tekrarlama. Bilinmeyen vakalarda mevcut model seçimi
ve görev onay akışını kullanan Seviye B minimal planına geç. Kaynak incelemesini
ilgili dosyalar ve değişiklik özetiyle sınırla. Bu aşama tamamlanmış sayılmaz.

## Aşama 3 — İşlem bazlı kontrol noktası ve doğrulama

Mevcut kaynak karşılaştırması ve Director sürüm geri almasını koru. Proje
onarımına özgü dosya öncesi/sonrası hash'leri ekle; yalnız işlem çıktısı hâlâ aynı
ise geri al. Eşzamanlı kullanıcı değişikliğinde otomatik üstüne yazma. Silme ve
güvenlik değişikliklerini açık onaya bağla. Build → ilgili test → çalıştırma →
sağlık → önizleme → yeni hata kontrolünü tek sonuç kaydında birleştir.
Başarılı/başarısız/doğrulanamadı ayrı kalsın. Bu aşama tamamlanmış sayılmaz.

## Doğrulama yolları

- `tests/process-supervisor.test.ts`: alt süreçler, yabancı port/PID, onay reddi,
  PID yeniden kullanımı (onay sırasında dahil), kalan çocuk, başarısız kapatma,
  kayıt kurtarma, IPv4/IPv6 ayrımı, yinelenen ve onarım sonrası yeni hata.
- `tests/project-runner.test.ts`: gerçek HTTP/PID, yeniden başlatma, port
  çakışması, gerçek çıkış hatası, Node Inspector, erken önizleme, yanlış gateway
  portu ve başlangıç zaman aşımı.
- `scripts/smoke-runtime-repair.mjs`: gerçek .NET uygulaması DLL adlı derleme
  çıktısını FileShare.None ile kilitler. Çalışırken gerçek MSBuild kopyası
  başarısız olur; yönetilen ağaç durdurulur; aynı build başarılı olur. Sağlık
  200 / ana sayfa 404 ve erken önizleme ayrıca doğrulanır. Yalnız kendi fixture
  süreçleri için açık test onayı sağlanır; kullanıcı projeleri değiştirilmez.
- Mevcut `self-healing` ve `controlled` testleri sürüm geri alması ve eşzamanlı
  kullanıcı değişikliğinin korunmasını denetler; bunlar genel proje onarımının
  işlem bazlı geri almasının tamamlandığı anlamına gelmez.

Sonuçlar çalıştırılan komutların gerçek çıktılarıyla teslimde belirtilir.
