# ECHO DIRECTOR — İlk sürüm raporu

Tarih: **1 Kasım 2026**, Europe/Istanbul.

## Oluşturulan uygulama

`echo-director` klasöründe gerçek bir Windows masaüstü uygulaması oluşturuldu. Teknolojiler: Node.js, TypeScript, Electron, React, Vite. Koyu lacivert/turkuaz tasarımla altı ekran tamamlandı:

| Ekran | İşlev |
|---|---|
| Dashboard | Gerçek görev sayıları, aktif proje, Codex bağlantısı, görev akışı ve çıktı |
| Projects | ECHO DEPTHS dizini, erişilebilirlik ve salt okunur Git durum kontrolü |
| Tasks | Kalıcı görev oluşturma, durum filtresi ve onaylı başlatma |
| Agent Activity | Görev seçimi, canlı günlük ve durdurma |
| Test Results | Gerçek bağlantı/güvenlik kontrolleri; oyun testlerinden açıkça ayrılmış |
| Settings | ChatGPT girişi, limit kontrolü ve kilitli güvenlik ayarları |

## Codex entegrasyonu

Önce resmî SDK ve kimlik doğrulama belgeleri incelendi. Canlı bildirimler, kesme ve kullanıcı onay talepleri için **resmî Codex CLI app-server** seçildi. Kurulu CLI'nin ürettiği TypeScript protokol tanımları da incelenerek kullanılan alanlar doğrulandı.

Gerçek bağlantıda tespit edilen sürüm: **codex-cli 0.166.0-alpha.5.1**. ChatGPT oturumu resmî `account/read` çağrısıyla algılandı. Kullanım izni, sunucunun `ordinaryUsageAllowed` yanıtıyla doğrulandı. Ayrı API anahtarı istenmedi. Uygulama mevcut oturum belirteçlerini veya auth dosyalarını okumadı/kopyalamadı/dışarı aktarmadı. Kimlik doğrulama yaşam döngüsü resmî CLI tarafından yönetilir.

Başlatma akışı: yerel kullanıcı onayı → harici araç denetimi → salt okunur thread oluşturma → dönen sandbox ve insan onay politikalarını doğrulama → görev gönderme. Onay alınmadan `thread/start` veya `turn/start` çağrılmaz.

Görev başlangıcında mevcut Git değişiklikleri korunur. `turn/interrupt` ile durdurma, canlı ajan/komut çıktıları, başarılı/hatalı sonlanma ve limit hataları için işleyiciler yazıldı. Limit dolu veya kullanım izni doğrulanamıyorsa yeni görev gönderilmez. Bilinen sır biçimleri kayıtlarda maskelenir.

## Kalıcılık ve güvenlik

Yedi görev durumu desteklenir: Pending, Running, Completed, Failed, Paused, Waiting for Credits, Waiting for Approval.

Görevler atomik dosya değişimi ve doğrulanmış yedekle saklanır. Çalışan/bekleyen canlı oturumlar yeniden açılışta Paused yapılır. Kendiliğinden görev devam ettirilmez. Bozuk ana dosyada yedeğe dönülür; her ikisi de geçersizse veriler korunarak açılış durdurulur.

Tek görev modu etkindir. Sınırsız döngü ve otomatik tekrar kapalıdır. Maksimum otomatik düzeltme ayarı varsayılan 3, üst sınır 3'tür; ilk sürüm otomatik düzeltme yapmaz.

Electron renderer için Node erişimi kapalı, context isolation ve sandbox açıktır. Dar IPC yüzeyi, gönderici doğrulaması ve veri şeması denetimi kullanılır. Dış pencere açma ve sayfa yönlendirmeleri engellenir.

**ECHO DEPTHS dosyaları değiştirilmedi. Gerçek bir Codex/model görevi başlatılmadı.**

## Doğrulanan sonuçlar

- TypeScript ve Vite üretim build'i başarılı.
- Güvenlik, kayıt kurtarma, Windows geçici dosya kilitleri, limit, onay, tek görev, durdurma ve canlı çıktı davranışları için **24 otomatik testin tamamı geçti**.
- Gerçek Electron penceresi açıldı; altı ekran dolaşıldı; görev oluşturma arayüzü çalıştı.
- ChatGPT oturumu ve hesap kullanım izni gerçek app-server üzerinden doğrulandı.
- Beş bağlantı/güvenlik kontrolü geçti; renderer çalışma hatası görülmedi.
- Taşınabilir Windows EXE'si ayrıca açılıp aynı kontrollerden geçirildi. Codex'in PATH girdisi çıkarılarak masaüstü kurulumundan CLI bulma yolu da sınandı.
- `npm audit` ve üretim bağımlılık denetimi sıfır açık bildirdi.

Kanıtlar `artifacts/smoke-report.json`, `artifacts/packaged-smoke-report.json`, `artifacts/dashboard.png` ve `artifacts/packaged-dashboard.png` içindedir. Bunlar gerçek uygulama kontrolleridir; oyun testleri çalıştırılmadı.

## Kullanım ve kapsam

`Start-Echo-Director.cmd` dosyasını çift tıklayın veya `npm start` çalıştırın. Taşınabilir paket `release` altındadır; EXE dosyası klasörün diğer içeriğiyle birlikte kullanılmalıdır. Ayrıntılı komutlar README.md içindedir.

Bu sürüm **salt okunur inceleme ve kontrol temelidir**. Oyuna otomatik kod yazma, silme, yükleme, commit veya genişletilmiş izin verme kapalıdır. Harici MCP araçları tespit edilirse görev başlatılmaz. Duraklatılmış görevin yeniden başlatılması yeni bir oturum açar. Gerçek model çıktısı ve canlı durdurma protokolü sahte sunucuyla test edildi; kullanıcı onayı olmadan kredi tüketen uçtan uca model testi yapılmadı.

Sonraki geliştirme aşaması: kullanıcı tarafından onaylanan ilk salt okunur gerçek görevle uçtan uca doğrulama; ardından gerekirse ayrı çalışma kopyasında değişiklik önerilerini diff olarak sunan, insan onaylı bir uygulama akışı. Mevcut oyuna yazma bu teslimin kapsamında değildir.

## Resmî kaynaklar

- [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk)
- [Codex App Server](https://learn.chatgpt.com/docs/app-server)
- [Authentication](https://learn.chatgpt.com/docs/auth)

Mimari: ARCHITECTURE.md. Kullanım: README.md.
