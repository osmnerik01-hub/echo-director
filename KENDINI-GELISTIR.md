# Kendini geliştir modu

Uygulama sağlığı panelindeki **Kendini geliştir** anahtarı kalıcıdır. Bu mod
hata iyileştirmesini de kapsar. İki anahtar da kapatıldığında gözetmen kapatılır.

Çalıştırma profilleri önce yerel manifestlerden oluşturulur; bunun için model
çağrılmaz. Node/Python/.NET ve mevcut diğer adaptörlere Spring Boot (Maven ve
Gradle), Laravel/PHP ve Rails adaptörleri eklendi. Bir komutun bulunması araçların
kurulu olduğunu veya uygulamanın gerçekten çalıştığını kanıtlamaz.

Profil bulunamazsa eksik yetenek kalıcı hafızaya kaydedilir. Geliştirme modu
açıksa, aynı proje/manifest ve aynı Director kaynak sürümü için bir kez onarım
talebi oluşturulur. Proje dosyaları değiştirilmeden Director'ın ayrı adayında
yeniden kullanılabilir bir adaptör geliştirilir. Modele dosya içerikleri veya
ortam dosyaları gönderilmez; sınırlı dosya adları ve manifest işaretleri kullanılır.
Kanıt yetersizse tamamlandığı iddia edilmez; normal özel profil alanı kullanılabilir.

Mevcut testler ve derleme sözleşmesi değiştirilemez. Aday yeni regresyon testi,
tam test takımı ve gerçek derleme ile doğrulanır. Ardından yeni Director sürümünün
arayüzü de açılmalıdır; başarısız aday önceki sürüme döndürülür. Öğrenilen profilin
gerçek süreç ve gerekli HTTP yanıtlarıyla çalıştırılması ayrı kayıttır.

Aktif otomatik proje geliştirmesi sırf yeni bir yetenek talebi var diye kesilmez.
Yeni yetenek geliştirmesi çalışma tamamlanınca ele alınır. Çökme, arayüz/RPC ve
Director altyapı hataları mevcut kurtarma akışını kullanır. Projenin işlevsel veya
veri hataları Director'ın kendi kaynaklarını rastgele değiştirme gerekçesi sayılmaz.

Kaynak geliştirmesi seçili Codex modeli ve düşünme düzeyini kullanır. Saatte
en fazla iki ücretli onarım, aynı hata için otuz dakikalık sınır ve sürüm bazlı
tekrar engeli vardır. Kredi yoksa beklenir. Bu çalışma sırasında doğrulama için
ücretli bir model çağrısı yapılmaz; model onarımı ancak çalışan uygulamanın etkin
modu gerçek bir eksik yetenek veya altyapı hatası tespit ettiğinde kullanılır.

Özel yerel kayıt: `.self-heal/improvement-memory.json`. Kullanıcı projeleri ve
özel veriler yayın deposuna taşınmaz; GitHub gönderimi yapılmaz.

Mevcut kurulum aktif görev yürütürken kaynaklar üzerine yazılmaz. Kontrollü
kurulum yardımcısı doğrulanmış dosyaları ayrı sürümde hazırlar; işlem tamamlanınca
kimliği doğrulanan Director'dan normal kapanış ister. Zorla süreç kapatmaz, canlı
durum dosyasını dışarıdan değiştirmez. Yeni mod bir sonraki açılışta etkinleştirilir.
