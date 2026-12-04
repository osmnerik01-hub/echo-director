# Doğrulama düzeltmesi — 1 Kasım 2026

Son başarısız görev: ea4a8322-f350-4520-9eef-b9464b99f0b3.

Tam erişim profili seçilse bile Codex command/exec yolunda Vite realpath EPERM ve Chromium süreç kapanışı/zaman aşımı görüldü. Aynı kaynakta yerel Node sürecinde build başarılıydı. Direct-write görevlerin testleri artık LocalExecutor ile yerel süreçte çalışıyor. Çıktılar sonuç raporuna ve günlüğe aktarılıyor; zaman aşımı ve durdurma süreç ağacını sonlandırıyor. Eski izole görevlerin yolu değiştirilmedi.

ECHO DEPTHS renderer görevleri için kaynak yedeği ve mevcut koddan aynı seed, arena, 1280×800 kamera, MEDIUM kalite, açı ve sabit zamanda beş silahın önce/sonra görüntüleri üretiliyor. Tam sahneler, gerçek ölçekli kırpımlar ve renkli/gri karşılaştırmalar proje .echo-director/evidence altında saklanıyor. Geçiş kararması sıfırlanıyor. Bu sentetik ve deterministik render karşılaştırmasıdır; production testi ayrıca çalışır. Görsel üretmek kriterin otomatik geçtiği anlamına gelmez; Director görüntüyü incelemelidir. Görseller sonuç ekranında açılır.

Son gerçek doğrulama: 80/80 Node testi, production build ve Chromium production testi başarılı. İlk turdaki bağımsız mağaza testi aralıklı başarısız oldu; bu kayıt artifacts/local-verification-output.txt içinde korundu. Son turun tam çıktısı artifacts/local-verification-output-latest.txt, yapılandırılmış raporu artifacts/local-verification.json. Oyun kaynak kodu değiştirilmedi.

Başarısız doğrudan görev için Kontrolleri yeniden çalıştır eklendi: görev kodunu yeniden üretmeden testleri ve Director incelemesini tekrarlar. Başarı sayacı aynı görev için iki kez artmaz. Kullanıcının açık uygulamasındaki eski rapor elle başarılıya çevrilmedi; uygulama yeniden açılıp bu işlem çalıştırılmalıdır.
