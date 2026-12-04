# ECHO DIRECTOR v0.3.0 — PROJECT ONE

Geliştirme raporu · **1 Kasım 2026**, Europe/Istanbul.

## 1. Sade arayüz

Altı sayfalı ana navigasyon kaldırıldı. Uygulama artık tek ekranda adını, Codex bağlantısını, projeyi, sıradaki aşama/görevi, büyük geliştirme düğmesini, çalışma durumunu, son özeti ve Geçmiş/Gelişmiş ayarlar bağlantılarını gösteriyor. Günlük kullanımda teknik sayfalarda dolaşmak gerekmiyor.

Koyu lacivert/turkuaz görsel kimlik korundu; dekoratif grafikler ve kalabalık kartlar kaldırıldı. Türkçe durumlar, açık onaylar ve kısa açıklamalar kullanıldı. Varsayılan pencere 1000×750; Electron'un varsayılan menüsü kaldırıldı. 1000×750 ve 1366×768 boyutlarında temel düğmelerin görünür olduğu otomatik olarak ölçüldü ve gerçek Electron ekran görüntüleri alındı.

Gelişmiş seçenekler kapalı ayrıntı bölümlerindedir: çalışma modu, görev/süre/düzeltme sınırı, Git, doğrulanan test komutları, bağlantı, dizin, hafıza, simülasyon, elle görev oluşturma ve teknik günlükler. Önceki teknik sistemler korunmuştur.

## 2. AI Director mimarisi

`ProjectOne`, mevcut v0.2 `Controller` sınıfını genişletir. İzole kopya, kontrol noktası, IPC, kayıt kurtarma, test motoru, kullanım kontrolü ve değişiklik aktarımı yeniden yazılmadı.

Director iki gerçek model işlemi yapabilecek biçimde bağlandı:

- Salt okunur proje analizi ve küçük, kapsamı belli bir görev planı.
- Gerçek kaynak/diff, test raporu ve kabul kriterleri üzerinden sonuç değerlendirmesi.

`DirectorRunner`, resmî Codex app-server thread/turn protokolünü kullanır. `outputSchema` ile JSON çıktısı istenir ve katı Zod şemasıyla doğrulanır. Markdown, bozuk JSON, eksik/ek alan, geçersiz karar ve kapsam dışı plan güvenli hata üretir. Plan geçerli aşamada kalmalıdır.

Director kararları **ACCEPT**, **REVISE**, **BLOCKED** değerleridir. Modelin ACCEPT kararı başarısız/atlanmış testleri veya kapsam ihlalini geçersiz kılamaz. Kabul kriterleri için somut kanıt beklenir. Bir model kararı tek başına projeye yazma yetkisi değildir.

## 3. Director ve Developer entegrasyonu

Her iki rol aynı mevcut ChatGPT hesabıyla çalışan yerel Codex CLI üzerinden yürür. Ayrı API anahtarı gerekmez. Roller aynı anda çalışmaz: Developer turu biter, testler çalışır, ardından salt okunur Director değerlendirmesi başlar. Model çağrısı devam ederken başka görev başlatma engellenir.

Başlangıç analizi öncesinde kaynakların resmî Codex/OpenAI hizmetine gönderilebileceği ve kullanım hakkı tüketilebileceği açıkça belirtilir. Developer için somut görev, kapsam, kriterler, test planı ve düzeltme/süre sınırı ikinci onaya sunulur. Kullanıcı yalnızca incelemeyi veya izole kopyada geliştirmeyi seçebilir.

Resmî dayanaklar: [Codex App Server](https://learn.chatgpt.com/docs/app-server), [kimlik doğrulama](https://learn.chatgpt.com/docs/auth), [izin profilleri](https://learn.chatgpt.com/docs/permissions).

## 4. Kalıcı proje hafızası

Hafıza proje yolu üzerinden ayrılır ve mevcut atomik durum deposunda saklanır. Açıklama, teknoloji, özellikler, tamamlanan aşamalar, mevcut aşama, gelecek hedefler, tasarım kararları, performans hedefi, sorunlar ve görev geçmişi bulunur.

Bilgiler dört tür taşır:

| Tür | Anlam |
|---|---|
| Kullanıcı beyanı | Bu talimatta verilen sistemler, hedefler ve tamamlanan aşamalar |
| Kaynak doğrulandı | Gerçek package.json alanları, bağımlılıklar ve içerik özeti |
| Rapor doğrulandı | Test/Director kontrolleri ve kullanıcı tarafından gerçekten uygulanmış görev |
| Model önerisi | Director'ın yorumu; doğrulanmış kaynak gerçeği değildir |

ECHO DEPTHS için verilen beş silah, altı düşman, 24 yükseltme, biyom/boss/sistem listeleri ve büyük aşamalar kullanıcı beyanı olarak kaydedildi. **PROJECT VISUAL REBIRTH** mevcut hedef aşamadır; sonraki altı aşama da saklandı. Bunların tümünün kaynak kodla ayrıca doğrulandığı iddia edilmedi.

Model gözlemlerinde yol, SHA256 ve tam alıntı denetlenebilir. Doğru alıntı bile yorumun doğruluğunu kanıtlamaz; yorum öneri olarak kalır. Korunan dosyalar okunmaz. Simülasyon çıktıları gerçek projenin doğrulanmış özelliklerine eklenmez. Performans ölçümü yapılmadığından performans artışı kaydedilmedi.

## 5. Geliştirme döngüsü

```mermaid
flowchart LR
 A[Onaylı Director analizi] --> B[Küçük plan]
 B --> C[Kullanıcı görev onayı]
 C --> D[İzole Developer]
 D --> E[Node testleri / Build / Chromium]
 E --> F[Gerçek Director değerlendirmesi]
 F -->|REVISE, en çok 3| D
 F -->|BLOCKED| G[Güvenli duruş]
 F -->|ACCEPT + kontroller| H[Kullanıcı değişiklik incelemesi]
 H --> I[Ayrı uygulama onayı]
 I --> J[Ana proje]
```

Testler önceki doğrulanmış komut planını kullanır. Plan onay sırasında değişirse tekrar onay gerekir. Director yalnızca test özetini tekrarlamak yerine kaynak kodu, değişiklikleri ve kabul kriterlerini değerlendirmek üzere yönlendirilir. Testler model görüşünün yerine geçmediği gibi model görüşü de testlerin yerine geçmez.

Varsayılan bir görevdir. İsteğe bağlı üst sınır üçe kadar ayarlanabilir; görevler sırayla ve her biri açık onayla ilerler. Aynı oturumda süre ve görev bütçesi korunur. Bütçe dolduktan sonra yeni oturum ancak kullanıcının yeni başlatma/onay eylemiyle açılır. Sınırsız otonom döngü yoktur.

## 6. Güvenlik ve Git

Varsayılanlar: aynı anda tek model görevi, 30 dakika toplam bütçe, en fazla üç düzeltme, ana projeye otomatik uygulama kapalı. Süreye planlama, test, değerlendirme ve onay bekleme de dahildir.

Windows MXC ve adlandırılmış izin profilleri korunur. Director salt okunur, Developer yalnızca izole kopyaya yazabilir. Gerçek görev öncesi sandbox davranışı dosya sınamasıyla denetlenir; başarısızlıkta model başlatılmaz. Harici araçlar, web arama, hooks, goals ve alt ajanlar kapalıdır. Chromium testi yalnızca yerel ağ profili kullanır. Bağımlılık yükleme, kapsam genişletme ve ana projeye otomatik aktarım yoktur.

v0.3'te **projenin kendi kökünde başlangıç commit'i yoksa yazma başlamaz**. Ana ekran çözüm sunar: ayrı onayla bağımsız depo ve mevcut kaynaklardan ilk commit. Hazırlanmış kullanıcı indeksi varsa otomatik işlem reddedilir. Sır/üretilmiş dosyalar kapsam dışındadır. İçerikler değiştirilmez. Reset, clean, checkout veya push uygulanmaz.

ECHO DEPTHS'in bu geliştirmedeki durumu: Git kökü üstteki `chatgptRules`, bağımsız proje deposu/başlangıç commit'i yok; **252 takip edilmeyen kaynak dosyası** mevcut. Bu kaynaklar içerik özetiyle kontrol edildi ve değişmedi. **Oyun için Git init veya commit yapılmadı.** Yazma için gerekli hazırlık kullanıcının gelecekteki açık onayına bırakıldı.

Kullanım limiti geldiğinde durum kaydedilir ve yeni model çağrısı engellenir. Bilinmeyen yeniden başlama zamanı uydurulmaz. Sunucu gelecekteki bir sıfırlama zamanını güvenilir biçimde bildirdiyse gösterilir. Beklemeyi durdurmak ilgili kontrol zamanlayıcısını da iptal eder. Model kullanımı sınırlarını aşmaya yönelik bir yöntem yoktur.

Kapanışta model/test süreçleri güvenli biçimde kesilir. Yarım işler Paused olarak korunur; açılışta kendiliğinden devam etmez.

## 7. Testler ve simülasyon

Önceki **68 test korundu**. Director, hafıza, karar kapıları, bozuk çıktı, onay, seri model kullanımı, Git hazırlığı, yeniden açılış, simülasyon ve sınırlar için **46 yeni test eklendi**. Toplam **114 otomatik test geçti**.

Model protokolü testlerinde sahte RPC kullanıldı. Gerçek model çağrısı yapılmadı. Bu testler role göre salt okunur profil/outputSchema, çağrı sırası, REVISE döngüsü, başarısız kontrolleri ACCEPT ile aşamama ve üç düzeltmede durmayı kapsar.

Simülasyonda plan, görev onayı, geliştirme, test, değerlendirme, düzeltme, uygulama onayı, limit, kapanma ve bozuk/engellenmiş sonuç canlandırılır. Her kayıt ve ekran açıkça simülasyondur. Simüle test başarıları gerçek oyun testi değildir. Gerçek projeye dosya, bağımlılık veya Git yazılmaz.

Gerçek Electron smoke testi 1000×750 ve 1366×768 boyutlarında temel kontrolleri, menünün kaldırılmasını, düzeltme/limit/kapanma senaryolarını, geçmişi ve yeniden açılışta duraklatmayı doğrular. Kaynak içerik özeti test öncesi/sonrası aynıdır; renderer çalışma hatası görülmedi. Build ve bağımlılık denetimi de teslim sırasında kontrol edildi.

Kanıtlar `artifacts/smoke-v03.json`, `artifacts/packaged-smoke-v03.json` ve v03 ekran görüntüleridir. Önceki sandbox sınaması `artifacts/sandbox-report.json` ile ayrıca yenilenebilir; bu da model kullanmayan yerel komut sınamasıdır.

## 8. Windows EXE

Paket: **`release/ECHO-DIRECTOR-0.3.0/ECHO DIRECTOR.exe`**. Klasördeki diğer dosyalarla birlikte çalıştırılır. Paketlenmiş uygulama açılarak aynı arayüz/simülasyon kontrollerinden geçirilir; kesin kayıt `artifacts/packaged-smoke-v03.json` içindedir.

Geliştirme sürümü `Start-Echo-Director.cmd` veya `npm start` ile açılabilir. Taşınabilir paket kendi `resources/app/.echo-director` veri alanını kullanır. Önceki paket verileri otomatik birleştirilmez; eski durum şeması okunabilir.

## 9. Gerçek bağlantı doğrulamasının kapsamı

Kurulu **codex-cli 0.166.0-alpha.5.1**, resmî account/read üzerinden mevcut ChatGPT oturumu ve hesap bağlantısı algılandı. Ayrı API anahtarı gerekmedi. CLI oturum dosyaları/belirteçleri uygulama tarafından okunmadı veya kopyalanmadı.

**Bu geliştirmede gerçek Codex modeline plan, geliştirme veya değerlendirme görevi çalıştırılmadı.** Gerçek hesap bağlantısı, yerel sandbox ve Electron doğrulaması; rol protokolü için sahte RPC testlerinden açıkça ayrıdır. ECHO DEPTHS'te Node/build/Chromium zinciri de çalıştırılmadı; gerçek çalışma kopyası görevi kullanıcı onayını bekler.

İlk gerçek kullanım: ana ekranda GELİŞTİRMEYİ BAŞLAT → salt okunur analizi onayla → önerilen görevi incele → izole geliştirmeyi onayla → gerekirse ana ekrandan güvenli Git başlangıcını ayrıca onayla → görev başlangıcını yeniden onayla. Sonuç tamamlanınca diff ve Director raporunu inceleyerek ana projeye uygulamayı ayrıca onaylayın.

## 10. Bilinen eksikler ve sınırlar

- Canlı bir modelin gerçek oyun kodu üretmesi ve Director değerlendirmesinin kalitesi henüz uçtan uca denenmedi; bu yalnızca açık kullanıcı onayıyla yapılabilir.
- Kendi deposu olsa da ilk commit bulunmayan mevcut ECHO DEPTHS için gerçek yazma bilerek engellenir. Onaylı ilk commit veya kullanıcı tarafından hazırlanmış başlangıç kaydı gerekir.
- Simülasyon model kalitesini, gerçek oyun test başarısını veya performans artışını kanıtlamaz.
- Director'ın anlamsal kararı model görüşüdür. Yapılandırma/kanıt kapıları ve son kullanıcı incelemesi gereklidir.
- v0.2'deki çalışma kopyası boyut, symlink/junction, mevcut bağımlılık ve Chromium kurulum sınırları geçerlidir. Otomatik kurulum veya kısıtlamasız geri dönüş yoktur.
- Çok dosyalı aktarım tek dosya sistemi işlemi olarak atomik değildir. Dosya bazında doğrulama, baseline ve aktarım günlüğü korunur; çökmede otomatik reset/geri alma yapılmaz.
- Görev ve onay bekleme süreleri toplam bütçeyi tüketir; süresi dolan çalışma için yeni açık oturum başlatmak gerekir.
- Proje hafızası bu sürümde konservatiftir: kullanıcı hedeflerini kendiliğinden tamamlandı saymaz ve model yorumlarını kaynak gerçeklerine dönüştürmez.
