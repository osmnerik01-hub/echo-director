# Otomatik geliştirme: talimat önce, prompt sonra

## Neden yeniden yazıldı?

Eski akışta her hedef önce bir modele gidiyor, model hedefi "yol haritası"
olarak yeniden yazıyor, geliştirici görevinin prompt'una da `intelligentGuard`
ve hedef metni ekleniyordu. Kullanıcı "şurayı düzenle" dediğinde bile cümle
model tarafından yeniden yorumlanıyor; niyet, kapsam ve hedef dosya kayboluyordu.
Ayrıca tek bir düzenleme için hem planlama hem son hedef değerlendirmesi model
çağrısı üretiliyordu.

Yeni akışta **kullanıcının cümlesi değiştirilmez**. Model, yalnızca gerçekten
bağımsız birden fazla teslimat istendiğinde planlama için çağrılır.

## Ajan modu (varsayılan ayar)

Otomatik geliştirme panelindeki **Geliştirme mantığı** seçiminde **Ajan · verdiğim görevi aynen yap**
varsayılandır. Bu modda otomatik geliştirme, sohbette bir ajana görev vermekle
aynıdır: yazdığınız cümle **olduğu gibi** geliştirici oturumunun tek talimatıdır.
Araya yol haritası modeli, hedef yeniden yazımı, dosya/sembol kural listesi,
`FOCUSED TASK` bloğu veya `intelligentGuard` girmez. Ajan projeyi kendisi okur,
anlar, uygular ve gerçek kontrollerle doğrular. Çalışma süresi genel `maxMinutes`
ayarını kullanır; 10 dakikalık "hızlı görev" sınırı bu modda yoktur.

`Yol haritası · planlı akış` seçilirse eski çok aşamalı planlama ve akıllı
parçalama mekanizmaları korunur. Ajan modundayken "Görev yaklaşımı" seçimi
gösterilmez; çünkü yaklaşım zaten tek ve doğrudandır.

Ayarın kodu `developmentMode: 'agent'|'guided'`; RPC `set-development-mode`.
Panelden bir öğe seçip görev yazdıysanız, yalnızca o öğenin sayfadan alınmış
konum/seçici verisi cümleye eklenir; kural veya yeniden yorumlama eklenmez.

## Akış

Ajan modunda aşağıdaki sınıflandırma/kanıt katmanları **devre dışıdır**; yalnızca
rehberli (guided) modda ve açık yol haritası isteklerinde çalışır:

1. `electron/change-request.ts` cümleyi sınıflandırır: `direct-edit`,
   `bounded-change` veya `multi-stage`. Dosya yolu, alıntı metin, sembol,
   seçici ve işaret zamiri kanıtları çıkarılır. Cümle yeniden yazılmaz.
2. `electron/target-resolver.ts` bu kanıtları yerel kaynak listesinde arar;
   üretilmiş/duyarlı yolları dışlar, dosya+satır+snippet içeren puanlı hedef
   listesi döndürür. Hedef bulunamazsa uydurulmaz, "aranacak" olarak işaretlenir.
3. `electron/automatic-pipeline.ts` somut istekleri **tek aşamaya** indirir.
   Geliştiriciye giden talimat kullanıcının aynen korunmuş cümlesi + yerel
   kanıtlar + dar uygulama kurallarıdır. Planlama modeli çağrılmaz.
4. `electron/project-one.ts` yol haritası modelini yalnızca `multi-stage`
   durumunda çağırır. Doğrudan aşamada ikinci hedef değerlendirmesi de yoktur;
   tek görev kendi gerçek kabul kaydıyla tamamlanır.
5. Geliştirme turu, onay, gerçek testler ve Director kabul incelemesi mevcut
   altyapıda kalır; yeniden yazılan kısım karar ve talimat katmanıdır.

## Echo Manipulator batch API

`electron/gateway-manager.ts` dört yeni uç noktası konuşur:

- `POST /v1/batches` (idempotency key ile, `independent: true`)
- `GET /v1/batches/:id`
- `GET /v1/batches/:id/results`
- `POST /v1/batches/:id/cancel`

`electron/echo-batch.ts` bu uçları 500 öğe / 4 MB sınırı, benzersiz
`customId`, durum yoklama, iptal ve sonuç shapelerine göre sarmalar. `main.ts`
 Gateway bağlıysa istemciyi `ProjectOne`'a geçirir.

`electron/batch-targets.ts` batch'i yalnızca yerel arama bir dosyayı
kesinleştiremediğinde kullanır: her aday dosya bağımsız bir öğedir, model
"bu dosya değiştirilmeli mi?" sorusunu JSON ile yanıtlar. Dönen eşleşmeler
yine gerçek dosya listesiyle doğrulanır; modelin cevabı tek başına kanıt
sayılmaz. Kodlama turu asla batch'e bölünmez. Batch sonucu yoksa yerel çözüm
geçerli kalır, hata durumunda akış engellenmez. Kullanıcı duraklatırsa aktif
batch iptal edilir. Batch durumu ve "Echo batch ile daraltıldı" bilgisi
otomatik panelinde gösterilir.

## Sınırlar

- Dosya listesi erişim sınırı değil, başlangıç kanıtıdır; aynı davranışa bağlı
  diğer kaynaklar da güncellenebilir.
- Yalnızca yerel, deterministik kontroller ve gerçek komut sonuçları başarı
  sayılır; atlanan zorunlu kontrol engeldir.
- Ajan modunda ikinci hedef değerlendirmesi model çağrısı yapılmaz; tek görev
  kendi gerçek kabul kaydıyla tamamlanır.
- Doğrulama: `tsc --noEmit` temiz; birim testleri 683/683 geçti (ajan modu
  testleri dahil). Tam derleme ve tarayıcı doğrulaması son Director geçişinde
  yapılır.
- Kullanıcı açıkça "Yol haritası" veya "Akıllı parçalama" seçerse planlama
  akışı korunur; "Hızlı görev" açıkça tek aşama zorlar.
- Doğrulama: `tsc --noEmit` temiz; birim testleri 679/679 geçti. Tam derleme
  ve tarayıcı doğrulaması son Director geçişinde yapılır.
