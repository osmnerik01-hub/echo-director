# ECHO DIRECTOR v0.6.0

Tek ekranlı, onaylı geliştirme uygulaması. Tüm yapay zekâ modelleri OpenCode üzerinden çalışır; OpenRouter dahil bağlı sağlayıcıların modelleri geliştirme modeli listesinde görünür.

## Açın

`release/ECHO-DIRECTOR-0.6.0/ECHO DIRECTOR.exe` dosyasını kendi klasörüyle birlikte kullanın. `Start-Echo-Director.cmd`, `release` altındaki en güncel sürüm klasörünü bulup onu açar; release yoksa geliştirme derlemesini başlatır. Kaynak değişikliklerini release olmadan görmek için `Start-Echo-Director.cmd --dev` (`npm run dev:package`) kullanın; mevcut kaynak derlenir, gerçek Electron uygulaması `release/ECHO-DIRECTOR-0.7.0-CANLI` içine paketlenir ve doğrudan açılır — tarayıcı linki gerekmez. Gelişmiş Vite oturumu için `Start-Echo-Director.cmd --vite` (`npm run dev:electron`) kullanın; bu modda arayüz Vite ile yenilenir, Electron main/preload değişince otomatik yeniden başlar. Geliştirme klasöründe `npm start` da kullanılabilir.

## Günlük kullanım

1. Projenizi seçin. Varsayılan ECHO DEPTHS'tir.
2. **GELİŞTİRMEYİ BAŞLAT** düğmesine basın. Director'ın salt okunur proje analizine açık onay verin; bu model kullanım hakkı harcayabilir.
3. Director'ın önerdiği küçük görevi inceleyip **DEVAM ETMEYİ ONAYLA** düğmesine basın. Yerel pencerede yalnızca incelemeyi veya izole kopyada geliştirmeyi seçin.
4. Kod geliştirme, test ve Director değerlendirmesini ana ekrandan izleyin. İsterseniz duraklatın veya durdurun.
5. Sonucu inceleyin. Director ACCEPT, otomatik kontroller ve kapsam doğrulaması uygun olsa bile asıl projeye uygulamak için ayrıca onay gerekir.

Başlangıç commit'i bulunmuyorsa yazma başlamaz. Ana ekran, mevcut dosyaların içeriğini değiştirmeden güvenli Git başlangıcı oluşturmayı ayrıca onayınıza sunar. Hazırlanmış kullanıcı değişiklikleri varsa indeks korunur ve otomatik ilk commit durdurulur. Git reset, clean, checkout veya push uygulanmaz.

Varsayılanlar: tek görev, 30 dakika, en fazla üç düzeltme, otomatik ana projeye uygulama kapalı. Çoklu görev sınırı en fazla üçtür; görevler sıralıdır ve her adım yeniden onay gerektirir. Süre bütçesi planlama, geliştirme, test, değerlendirme ve onay beklemeyi kapsar.

## Geçmiş ve gelişmiş ayarlar

Geçmişte görev, zamanlar, test durumu, dosya sayısı ve Director kararı gösterilir. Teknik günlükler yalnızca ayrıntılar açılınca görünür.

Gelişmiş ayarlarda çalışma modu, görev/süre/düzeltme sınırı, Git, test planı, bağlantı, proje hafızası, isteğe bağlı elle görev oluşturma ve **Sağlayıcılar** bölümü bulunur. Sağlayıcılar bölümünde OpenCode’a API anahtarı eklenip kaldırılabilir; bağlantı değişiminde geliştirme modeli listesi kendiliğinden yenilenir. OpenRouter dahil tüm OpenCode sağlayıcı modelleri model listesinde görünür. Normal kullanımda bu bölüme girmeniz gerekmez.

Proje hafızası kullanıcı beyanını, doğrulanmış kaynak/raporu ve model önerisini ayırır. Başlangıçtaki oyun sistemleri ve tamamlanan aşamalar kullanıcı tarafından bildirilmiştir; kendiliğinden doğrulanmış sayılmaz. Performans artışı ölçüm olmadan gerçek diye kaydedilmez.

## Simülasyon

Gelişmiş ayarlar → Simülasyon bölümünü açın. Gerçek model yerine simülasyonu seçin; başarılı akış, düzeltme, limit, kapanma, bozuk çıktı veya engellenen sonuç senaryosunu deneyin.

Simülasyon açıkça etiketlidir. Gerçek proje dosyalarına, bağımlılıklara veya Git deposuna yazmaz. Simüle testler gerçek test sonucu ve simüle onay gerçek projeye uygulama sayılmaz. Yeniden açılışta yarım işler kendiliğinden devam etmez.

## Geliştirme ve doğrulama

Node.js 24 ve güncel Codex CLI gerekir. Windows'ta MXC/adlandırılmış izin profilleri doğrulanamıyorsa görev güvenli biçimde durur; kısıtlamasız yürütmeye geçilmez.

```powershell
npm install
npm run build
npm test
npm run smoke
node scripts/sandbox-smoke.mjs
npm audit
npm run package
```

`smoke` gerçek Electron penceresini iki boyutta açıp simülasyon ve yeniden başlatma akışını sınar; gerçek model görevi başlatmaz. Normal uygulamadaki gerçek analiz başlangıcı her zaman yerel onay ister. Model için API anahtarı istenmez; CLI oturum dosyaları/belirteçleri okunmaz veya kopyalanmaz.

Veriler `.echo-director/data` altında, test verileri ayrı smoke/test alanlarında kalır. Taşınabilir paket kendi `resources/app/.echo-director` alanını kullanır; 0.6.0 paketine 0.5.0 kullanıcı verisi elle kopyalandı, eski paketler silinmedi. v0.1/v0.2 durum şemaları okunur.

Ayrıntılar: [v0.6.0 paket raporu](RAPOR-v0.6.0.md) ve [v0.5.0 özellik raporu](RAPOR-v0.5.0.md). Önceki sürüm raporları korunmuştur.

## v0.6.0

OpenCode modelleri, OpenRouter görünürlüğü, proje başına kalıcı oturum ve **Gelişmiş ayarlar → Sağlayıcılar** bölümü Windows paketine alındı. `Start-Echo-Director.cmd` artık `release` altındaki en güncel sürümü açar. Kullanım: [KULLANIM-v0.6.md](KULLANIM-v0.6.md).


## v0.3.1

Director araç kontrolündeki başlangıç hatası düzeltildi: [yama raporu](RAPOR-v0.3.1.md). Mevcut v0.3.0 paketi kayıtları korunarak güncellendi; kapatıp yeniden açın. Yeni v0.3.1 paketi ayrı bir veri dizini kullanır.
