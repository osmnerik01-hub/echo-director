# Çalıştır & debug

Sol menüdeki **Çalıştır & debug**, seçili kaynak projeyi çalıştırır. GitHub yayın klasörünü kullanmaz ve AI/model çağrısı başlatmaz.

- **Profil:** manifestlerden başlangıç komutu keşfedilir. Flask + Next.js gibi yapılarda API ve ön yüz aynı oturumda ayrı süreçlerdir. Ön yüzün `FLASK_URL`, `API_URL`, `VITE_API_URL` değerleri API'nin gerçek yerel adresine bağlanır.
- **Çalıştır / durdur / yeniden başlat:** yalnızca Director'ın bu oturumda başlattığı süreçler yönetilir. Başka uygulamanın kullandığı sabit port kapatılmaz. Değişen dinamik portlar ve PID'ler panelde görünür.
- **Hazır durumu:** web adresinin yanıtı ayrıca kontrol edilir. Sürecin başlaması tek başına web uygulamasının hazır olduğu anlamına gelmez. Masaüstü uygulamalarında işletim sistemi süreci izlenir; pencere içeriği veya işlevsel doğruluk otomatik kabul edilmiş sayılmaz.
- **Konsol:** stdout/stderr ve ayrı önizleme penceresinin tarayıcı konsolu izlenir. `stderr` her zaman uygulamanın çöktüğü anlamına gelmez; süreç çıkışı ve HTTP durumu ayrı gösterilir. Tam günlük `.echo-director/run-logs` altında, son 160 kayıt canlı panelde tutulur.
- **Tarayıcı / ayrı önizleme:** web uygulamaları Director’a ait ayrı Chrome test oturumunda açılır; kişisel sekmeler ve çerezler kullanılmaz. Konsol (React hydration uyarıları dahil), yakalanmamış JavaScript hataları, başarısız istekler ve HTTP 4xx/5xx yanıtları canlı konsola kaydedilir. Chrome bulunamazsa izlenen ayrı Chromium önizlemesi açılır. Web hata ayıklayıcı, bu önizlemenin Chromium DevTools'udur; dışarıdan açılmış Chrome sekmesinin konsolunu devralmaz.
- **Node:** desteklenen doğrudan Node girişlerinde veya özel `debugArgv` ile Inspector açılır. **Node hata ayıklayıcı**, çalışan backend'e bağlanır. Normal başlangıç duraklatılmaz; başlangıçta beklemek için özel `debugArgv` ile `--inspect-brk` kullanılabilir.
- **Python:** seçili sanal ortamda `debugpy` kuruluysa debug portu açılır. Editörden Python attach ile paneldeki `127.0.0.1:port` adresine bağlanılır. Paket yoksa bu açıkça konsola yazılır ve uygulama normal çalışır; gizlice paket yüklenmez.
- **Diğer masaüstü uygulamaları:** kendi pencerelerinde çalışır. Native kesme noktaları için kendi editörü/debug adaptörü gerekir; bu panel tam bir native IDE adaptörü sunduğunu iddia etmez.
- **Hataları geliştirmeye ekle:** algılanan tarayıcı/süreç hataları geliştirme fikrine dönüştürülür ve **Geliştirmeye eklenen fikirler** bölümüne eklenir. Model kendiliğinden çalışmaz; geliştirme mevcut plan/onay akışından devam eder.

Otomatik profiller Node paket betikleri, Next/Vite, Flask/Django/FastAPI, Electron, Flutter Windows, Godot, Rust, Go ve .NET girişlerini destekler. Gerekli SDK, paketler, uygulama veritabanı ve proje ayarları yine çalıştırılan projenin gereksinimleridir. Çalıştırma, gerçek uygulama veritabanını test veritabanıyla değiştirmez.

## Özel komut ve birden fazla servis

**Özel çalıştırma profili** ile EXE seçilebilir veya `npm run dev`, `python main.py`, `"D:\Uygulama\app.exe" --argument` gibi bir komut kaydedilebilir. Profiller Director'ın özel verilerinde proje başına tutulur; kaynak dosyaları değiştirilmez. Kabuk zinciri (`&&`, pipe vb.) yorumlanmaz. Komut, program ve argümanlarına ayrılır. Windows batch araçları için tırnak/ortam genişletmesi kısıtları konsolda açıklanır; karmaşık komutlar projedeki bir betik üzerinden çalıştırılmalıdır.

Proje kökündeki `.echo-director.json`, test `commands` alanıyla birlikte veya yalnızca `launch` alanıyla kullanılabilir:

```json
{
  "launch": [{
    "id": "local-app",
    "name": "Yerel uygulama",
    "kind": "web",
    "description": "API ve arayüz",
    "services": [
      {"id":"api", "name":"API", "cwd":".", "kind":"web", "argv":["node","server.js"], "env":{"PORT":"{port}"}, "url":"http://127.0.0.1:{port}"},
      {"id":"ui", "name":"Arayüz", "cwd":"frontend", "kind":"web", "argv":["npm","run","dev","--","--host","127.0.0.1","--port","{port}"], "env":{"VITE_API_URL":"{url:api}"}, "url":"http://127.0.0.1:{port}"}
    ]
  }]
}
```

`{project}`, `{node}`, `{port}`, `{debugPort}` ve `{url:servis-kimliği}` yer tutucuları desteklenir. Yerel web adresleri localhost/127.0.0.1 üzerinde olmalıdır. Ortam değişkenlerine sır eklemek yerine projenin mevcut yerel ayar mekanizmasını kullanın.

**Hataları geliştirmeye ekle:** son hata kayıtlarını proje/oturum bilgisiyle seçili geliştirme fikri olarak saklar. Bu adım model çağırmaz. Fikirler bölümünden plan oluşturulur; mevcut kod değişikliği onayı korunur. HTTP 200 yanıtı tarayıcı hatası olmadığı anlamına gelmez. Tespit, açılan sayfalar ve gerçekleştirilen etkileşimlerle sınırlıdır; uygulamanın bütün akışlarını kendiliğinden gezmez.

## .NET çözümleri

`.sln` ve `.slnx` içindeki derin proje yolları okunur; çözüm dosyası yoksa alt klasörler sınırlı olarak taranır. `bin`, `obj`, paketler ve üretilen çıktılar taranmaz. SDK Web, konsol, WPF ve WinForms girişleri listelenir; testler ve kütüphaneler çalıştırılabilir uygulama olarak sunulmaz. Her giriş kendi proje klasöründe `dotnet run --project ... --no-launch-profile` ile başlar. `launchSettings.json` içindeki Project profilinin ortam değişkenleri korunur; HTTP portunu Director belirler. Kaynakta bulunan canlılık adresi, kök rotası olmayan API için ayrı HTTP kontrolünde kullanılabilir. Bu, veritabanının veya tüm iş akışlarının doğrulandığı anlamına gelmez.

Projede `scripts/start-local.ps1` varsa ayrıca projenin kendi başlangıç betiği sunulur. Çok servisli uygulamada kendi derleme ve servis sırasını kullanır; PostgreSQL/RabbitMQ gibi bağımlılıklar ve bağlantı ayarları betiğin/projenin gereksinimleridir. Profil keşfi hiçbir betiği çalıştırmaz ve veri tabanını değiştirmez.
