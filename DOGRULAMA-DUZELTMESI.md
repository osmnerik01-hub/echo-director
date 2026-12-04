# Doğrulama akışı — 1 Kasım 2026

Çalışan 0.3.1 paketinin gerçek görev kaydı incelendi. İlk hata üç kontrolde de `EPERM: lstat D:\` idi. İzolasyon ön kontrolü `node -e` kullandığı için dosyadan modül yükleme hatasını yakalamıyordu.

Kaynak düzeltmeleri:
- Sandbox komutlarına NODE_OPTIONS ile preserve-symlinks ve preserve-symlinks-main aktarılıyor; Node alt süreçleri de devralıyor.
- İzolasyon ön kontrolü artık diskteki bir Node giriş dosyasını çalıştırıyor.
- Vite için çalışma kopyasında preserveSymlinks ve native config loader kullanılıyor. Projede PostCSS ayarı yoksa üst dizinlerde ayar araması engelleniyor.
- TypeScript ayarı olmayan projelerde Playwright için izole boş tsconfig sağlanıyor.
- Kurulu Chromium dosyaları izole kopyaya kopyalanıyor ve PLAYWRIGHT_BROWSERS_PATH açıkça ayarlanıyor.
- Üretilen yardımcı dosyalar değişiklik/uygulama kapsamına girmiyor.

Gerçek sandbox sınaması: kaynak oyuna yazmadan başarısız görevin izole çalışma kopyasında 81/81 Node testi ve production build geçti. Sandbox dışına yazma engeli doğrulandı.

Kalan engel: Chromium, Windows MXC sandbox içinde başlatıldıktan hemen sonra 2147483651 koduyla kapanıyor. Hem headless shell hem tam Chromium ile gözlendi. Chromium güvenlik ayarları gevşetilmedi. Bu nedenle tarayıcı testi ve istenen önce/sonra görsel kanıt henüz doğrulanamadı; uçtan uca sorun tamamen çözülmüş değildir.

Değişiklikler kaynak ve dist-electron çıktısındadır. Kullanıcının açık 0.3.1 paketi ve görev durumu değiştirilmedi; başarısız görev başarılı olarak işaretlenmedi.
