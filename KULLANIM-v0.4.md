# ECHO DIRECTOR 0.4 — 2 Kasım 2026

Director bu çalışma kapsamında GitHub’a yüklenmez. Uygulama diğer seçili projelerin yerel geliştirmesini, Git kayıtlarını ve gönderimlerini yönetir.

1. Proje seçin. Kaynak klasörü yerinde kalır; proje türü, çatıları ve alt projeler manifestlerden tespit edilir. Mevcut proje hafızası korunur; yeni projelere ECHO DEPTHS özellikleri eklenmez.
2. AI modeli ve düşünme düzeyini ana ekrandan seçin. Liste Codex hesabınızın model/list kataloğundan alınır. Kredi durumu bağımsız kontrol edilir; seçim kredi hakkı oluşturmaz. Sohbet, planlama, geliştirme ve değerlendirme seçilen modeli kullanır.
3. Fikirlerinizi sohbette yazın ve geliştirme planını oluşturun. Onaylanan iş doğrudan kaynakta uygulanır. Kaynak yedeği uygulama verilerindedir.
4. Git ve SourceTree panelinde gerçek Git klasörü, dal, origin ve değişiklikler görünür. Yeni dosya bir hata değildir; henüz commit’e alınmamıştır.
5. Kaynak ile yayın deposu tamamen ayrıdır. Özel kaynak `PRIVATE_LOCAL_PATH\birlikteizle`, mevcut yayın deposu `PRIVATE_LOCAL_PATH\birlikteizle` olur. Kaynağa `.git` veya worktree bağlantısı oluşturulmaz. Diğer projelerde mevcut yayın deposu seçilebilir; yoksa PRIVATE_LOCAL_PATH altında ayrı normal depo oluşturulur.
6. Arındırılmış yayın önizlemesi hazırlayın. Geçici inceleme alanı GitHub klasörü dışında, Director uygulama verilerindedir. Veritabanları, kullanıcı verileri, ortam dosyaları, anahtarlar, günlükler, yüklemeler ve çalışma çıktıları dışarıda kalır. Kaynak metinlerindeki tanınabilen e-posta, anahtar ve kişisel yollar yer tutucularla değiştirilir; kaynak dosya değişmez. Önizleme otomatik seçim yapmaz. Her dosyayı inceleyip seçtikten sonra yalnızca seçtiklerinizi yayın deposuna aktarın. Filtreler bütün kişisel veri biçimlerini tanıyamaz; içerik incelemesi gereklidir. Mevcut depolarda yeni, daha önce yayınlanmamış yollar otomatik alınmaz; dışarıda bırakılma nedeni gösterilir. Bağımsız depo değişiklikleri ezilmez.
7. Git paneli ve SourceTree yalnızca yayın deposunu gösterir. Commit ve gönderim bu depoda yapılır. GitHub hesabı osmnerik01-hub; yeni commitlerde GitHub noreply e-postası kullanılır. İçerik ve gönderilecek geçmiş kişisel bilgi belirtileri için denetlenir. Gönderim force push kullanmaz. Bu çalışma sırasında gerçek proje için commit veya GitHub gönderimi yapılmadı.
8. VS Code, SourceTree ve Chrome bulunan uygulamalar arasında listelenir. Başka .exe araçları ve {project}/{url} argümanları eklenebilir. Chrome adresinde çalışan yerel uygulama açılır; görsel adaptörler kurulu Chrome veya Chromium ile yakalama yapabilir. Her projenin kendi test tarayıcısı ayarı ayrıca geçerlidir.

GPU: yüksek performanslı GPU tercihi etkin. Gerçek Electron teşhisinde NVIDIA GeForce RTX 3050 Ti Laptop GPU ile donanımlı 2D Canvas, birleştirme ve rasterizasyon görüldü. Chrome görsel yakalamasında da aynı NVIDIA bağdaştırıcısı raporlandı. AI modeli ChatGPT/Codex üzerinde bulutta kalır. Yazılımsal çizim donanım GPU’su olarak sunulmaz.

Teknolojiler: Node.js ve çatıları, Python ve yaygın çatıları, .NET, Rust, Go, CMake, Java/Gradle/Maven, Dart/Flutter, PHP, Ruby, Swift, Unity ve Godot işaretleri algılanır. Kurulu derleyiciler ve proje test yapılandırmaları gerekir. Otomatik araç eşlemesi olmayan projelerde kaynak analizi yapılır; eksik testler başarılı sayılmaz.

Özel doğrulama için proje kökünde .echo-director.json kullanılabilir:

```json
{
  "commands": [
    {"name":"Backend test","runtime":"native","argv":["python","-m","pytest"],"cwd":"backend","kind":"test"}
  ],
  "visualEvidence":{"files":["test-results/screen.png"]}
}
```

Mevcut yayın deposu: `PRIVATE_LOCAL_PATH\birlikteizle`, main dalı; origin https://github.com/osmnerik01-hub/birlikteizle.git. Önceki yanlış kaynak bağlantısı kaldırıldı. Geri alma kayıtları GitHub dışında Director uygulamasının `.echo-director/repair-backups` klasöründedir.


Otomatik geliştirme: Ana ekranda somut hedef yazın veya sohbetten fikirleri seçin ve OTOMATİK GELİŞTİR düğmesine basın. Director kaynakları inceleyerek 1–12 bağımlılık sıralı aşama hazırlar. Yol haritasını inceleyip AŞAMALARI ONAYLA VE OTOMATİK BAŞLAT ile başlatın. Aşamalar sırayla geliştirilir, test edilir ve değerlendirilir; kabul edilen aşamadan sonraki aşamaya otomatik geçilir. Sonunda hedef ayrıca kaynaklar ve doğrulanmış raporlarla kontrol edilir. Her aşamada en çok bir otomatik düzeltme yapılır; ayar 0 ise yapılmaz. Aynı görev tekrar önerilirse, kapsam dışına çıkılırsa veya doğrulama çözülemezse açık engel gösterilir; başarısız aşamalar atlanmaz. Kredi bitince ilerleme korunur, kullanıcı Devam Et ile sürdürür. Uygulama kapanıp açılınca süreç duraklatılmış kalır. Çalışma süresi ayarı her aşamanın sınırıdır. GitHub yayını ayrı akıştadır.

Teknik günlükler: Gelişmiş ayarlardaki kayıt başlıkları gün.ay.yıl saat:dakika biçimindedir (Türkiye saati). Kayıtlar en yeni önce, 50 kayıtlık sayfalarla yüklenir. Akış çıktıları birleştirilerek yazılır; arayüz güncellemeleri gruplanır. Uzun çalışmada tam günlük geçmişi her ekran güncellemesine taşınmaz.


Pratik görsel/video doğrulama: Doğrudan geliştirme görevlerinin sonuç incelemesi yerel tam erişimle yapılır. Director uygulamayı ve yerel sunucuyu çalıştırabilir, Chrome veya diğer kurulu araçları açabilir, ekran görüntüsü alabilir, MP4 ilk karesini çıkarıp görüntüleyebilir. Geçici betikler ve kanıtlar görevin `verification-evidence` alanına yazılır. Eksik kanıt oluşturmak yeni özellik geliştirme/düzeltme turu sayılmaz. Planlama ve sohbet ayrı kalır. `test:coverage` varsa gerçek otomatik test raporuna dahil edilir. Paket Playwright ve Playwright Core araçlarını içerir; kurulu Chrome kullanılır. Engellenmiş aşamada “Eksik kanıtları topla ve bu aşamayı yeniden doğrula” düğmesi yalnızca o aşamayı kontrol eder; tamamlanan aşamalar korunur. Gerçek ürün hatası veya başarısız test başarı sayılmaz.


Model çağrısı tasarrufu: Otomatik yol haritasındaki onaylı aşamalar yerel olarak göreve dönüştürülür; her aşama için ayrı yeniden planlama modeli çağrılmaz. Aşamaların geliştirme ve kabul incelemesi devam eder. Aynı hedef, aynı seçili fikirler ve değişmeyen kaynaklarla hazırlanmış bekleyen yol haritası tekrar kullanılır. Son model analizi özeti ve SHA256 kaynak listesi özel uygulama verilerinde saklanır; sonraki analizlere yeni/değişen/silinen dosyalar ve kısa geçmiş verilir. Gömülü görüntü base64 verisi metin bağlamından çıkarılır; gerçek görüntüler inceleme araçlarıyla açılır. Değişiklik kontrolü yereldir, Git olmayan kaynaklarda da çalışır ve yayın deposunda Git oluşturmaz. Dosya hash tablosu arayüze taşınmaz. Otomatik geliştirme panelinde seçili model ve son gerçek kullanılan model; görev ayrıntılarında gerçek model/düşünme düzeyi gösterilir. Kaydedilen model oturumu sayısı kredi miktarı veya fatura tahmini değildir.


Eksik geliştirmeyi tamamlama: Kabul kriterleri ilk geliştirici turuna ayrı bir zorunlu liste olarak daima gönderilir. Otomatik düzeltme sınırı 0 ise REVISE sonucu kendiliğinden ikinci kod turu başlatmaz. Engellenen aşamada “Eksikleri tamamlamak için düzeltme planını incele” ile mevcut incelemedeki onarım talimatından yerel bir plan oluşturulur; yeni proje analizi çağrısı yapılmaz. Kullanıcı planı onaylayınca tek bir geliştirme ve değerlendirme turu çalışır. Önceki kısmi iş ve aşamalar korunur. Başarısız tüketici test dosyaları yalnızca aynı yol haritasında zaten onaylı kapsamda bulunuyorsa plana eklenir; testleri gizleme veya zayıflatma yetkisi verilmez. Sıfır olan otomatik düzeltme ayarı değiştirilmez.


Tam erişimde dosya listeleri: Doğrudan geliştirme ve otomatik geliştirmede dosya listesi yalnızca işe başlama önerisidir. Gerekli diğer proje dosyaları, tüketici testleri, şablonlar ve ayarlar listeye önceden yazılmamış olsa da düzenlenebilir. Bu nedenle kapsam dışı dosya gerekçesiyle kabul/düzeltme engellenmez. Gerçek test başarısızlıkları ve eksik kabul kriterleri denetlenmeye devam eder. Eski bir görev yalnızca dosya-listesi işareti nedeniyle engellenmişse, kaynak hashleri ve test yapılandırması aynı olduğunda kayıtlı gerçek ACCEPT kararı yerel olarak yeniden doğrulanır; uygulama açılışında tamamlanan iş korunur ve sonraki aşama için duraklatılmış halde beklenir. Bu düzeltme yeni model çağrısı gerektirmez.


Kredi sonrası devam: Otomatik Geliştirmeye Devam Et düğmesi önce sunucudan güncel kullanım iznini kontrol eder; eski dolu-kredi bilgisi düğmeyi kilitlemez. İzin varsa aynı görevin oturum, görev ve aşama süre sınırları birlikte yenilenir; başlangıç yedeği ve tamamlanan aşamalar korunur. Test/değerlendirme sırasında kredi bittiyse kodu yeniden geliştirmek yerine doğrulamaya dönülür. Sunucu hâlâ kullanım izni vermiyorsa model turu başlatılmaz.


Kendini iyileştir: Ana ekrandaki anahtarla açılır, sonraki açılışlarda tercih korunur. Arayüz çökmeleri, CLI bağlantı hataları ve on dakika ilerleme olayı üretmeyen otomatik çalışmalar izlenir. Önce yerel kurtarma uygulanır. Görsel adaptörlerde Chrome açılamazsa Chromium/Edge denenir; projenin Playwright paketi yoksa Director’ın yerel paketi kullanılır. Gerçek uygulama/test başarısızlıkları başarı sayılmaz.

Kaynak onarımı gerekiyorsa bağımsız Node gözetmeni seçili model/düşünme ayarıyla Codex CLI exec çalıştırır. Yalnızca Director kaynaklarının özel aday kopyası üzerinde çalışılır; kullanıcı projesi veya GitHub yayını bu onarımın hedefi değildir. Mevcut testler ve derleme yapılandırması korunur, yeni regresyon testi gerekir. TypeScript kontrolü, Vite üretim derlemesi, Electron derlemesi ve tam Vitest takımı geçmeden sürüm etkinleştirilmez. Bu onarım seçili modelin kullanım hakkını tüketir. Aynı hata için 30 dakikada bir, toplam saatte iki ücretli onarım sınırı vardır. Kredi bitince metadata kontrolüyle beklenir.

Başarılı adayda görev kayıtları korunarak Director otomatik yeniden açılır; ana süreç ve gerçek arayüz hazır olmazsa önceki sürüme dönülür. Kullanıcının Durdur/Duraklat komutu otomatik devam niyetini iptal eder; bilinçli kapatma uygulamayı yeniden açmaz. Tekrarlanan çökmelerde yeniden başlatma döngüsü sınırlanır. Çözülemeyen onarımlar uygulama içindeki iyileştirme günlüğünde görünür. Hiçbir sistem bütün hataları önceden engelleyemez; onarım doğrulanamıyorsa çalışan sürüm korunur.

Yerel onarım kaynakları repair-source altında; özel günlükler, adaylar, sürümler ve geri dönüş işaretleri .self-heal altında tutulur. Paketleme kaynakları ve derleme araçlarını da içerir. Başlatıcı bootstrap.cjs doğrulanmış sürüm işaretini okur. Bu dosyalar kişisel proje kaynakları veya GitHub yayın deposuyla birleştirilmez.


Büyük gerçek medya: Kaynak envanterindeki eski 12 MB/dosya ve 256 MB/toplam sınırları kaldırıldı. Gerçek video ve diğer varlıklar atlanmaz; 1 MB parçalarla SHA256 hesaplanır, başlangıç yedeğine dahil edilir ve değişiklikleri izlenir. Fark önizlemesi yalnızca ilk 16 KB okur; büyük videolar tamamıyla belleğe yüklenmez. Üretilmiş önbelleklerin ve mevcut Git ignore kurallarının davranışı korunur.

Windows heartbeat kilidi: Atomik JSON yazımı EPERM/EACCES/EBUSY için kısa ve sınırlı yeniden deneme yapar. Heartbeat hâlâ kilitliyse son geçerli kayıt korunur ve sonraki izleme turunda tekrar denenir; geçici dosyalar temizlenir. Gerçek disk hataları gizlenmez. Bilinçli kapatma ayrıca ayrı bir işaretle kaydedilir; heartbeat kilidi yanlışlıkla yeniden başlatma tetiklemez.


Donma ve ASAR düzeltmesi: Kaynak taraması, başlangıç yedeği ve geliştirme farklarının hesabı Electron ana sürecinden ayrı bir Node işçisinde yürütülür. Proje içindeki .local yerel araç/servis kurulumları envantere ve Python sözdizimi taramasına alınmaz; gerçek uygulama kaynaklarına erişim devam eder. Gerçek ASAR dosyaları Electron sanal dosya sistemi yerine özgün disk dosya sistemiyle okunur. Geçmiş görevlerin ağır fark/çıktı ayrıntıları canlı güncellemelerde tekrarlanmaz; kullanıcı geçmiş görevi açtığında ayrı yüklenir. Tam geçmiş özel durum dosyasında saklanır.

Çalışma tanılaması: .echo-director/runtime-events.jsonl ana/renderer/yardımcı süreç kapanışlarını, pencerede yanıt vermeme olaylarını, bellek kullanımını ve ana olay döngüsü gecikmesini sayısal tarihle kaydeder. Günlük 2 MB ile döndürülür; tanılama veya iyileştirme günlüğünün yazılamaması yeni bir yakalanmamış hata üretmez.


Karma proje doğrulaması: Python kökündeki frontend gibi manifestli alt uygulamaların derleme komutları, Python tarayıcı testlerinden önce keşfedilir ve çalıştırılır. Testlerin TEST_DATABASE_URL gerektirdiği ve projede PostgreSQL araçları bulunduğu durumda, doğrulama için yeni ve yalnızca localhost’a bağlı director_test kümesi hazırlanır; mevcut uygulama veritabanı kullanılmaz. Her çalıştırma kendi kümesini kapatır. Kullanıcının zaten verdiği TEST_DATABASE_URL değiştirilmez. PostgreSQL başlatıcısının Windows’ta miras bıraktığı pipe nedeniyle beklememek için araç çıktıları doğrudan özel çalışma günlüklerine yazılır. Başarısız kontroller gerçek başarısız sonuç olarak kalır; düzeltme hakkı varsa otomatik düzeltme engellenmez.


İşlem panelleri: Arayüz; proje özeti, sohbet, otomatik yol haritası, aktif işlem, sonuç merkezi, model/bağlantı, GitHub/uygulamalar ve uygulama sağlığı kutularına ayrılır. Sol menü ilgili kutuya gider ve klavye odağını taşır. Geniş pencerede kutular yan yana; dar pencerede alt alta düzenlenir. Görev tamamlandı durumu ile yol haritasının tamamı ayrı gösterilir. Başarılı kontrol sayısı her kontrolün son gerçek sonucundan hesaplanır; önceki başarısız denemeler ayrıntı geçmişinde korunur. Başlangıç pencere boyutu ekranın çalışma alanına göre ayarlanır. Onaylar uygulama içindeki ayrı onay kutusunda kalır.


Çalıştır & debug paneli: Uygun çalıştırma profilleri manifestlerden keşfedilir; süreç/PID ve HTTP hazır durumu ayrı izlenir. Başlatma, durdurma, yeniden başlatma, ayrı önizleme, web DevTools ve desteklenen Node/Python debug portları sağlanır. Standart dışı uygulamalar için özel komut veya EXE seçilebilir. Hata çıktıları sohbet kutusuna taslak olarak taşınır; bu adım model çağrısı yapmaz. Ayrıntılar: CALISTIRMA-VE-DEBUG.md.

## Kullanım göstergesi

Görev geçmişinin yanındaki Codex alanı kalan kullanım çubuklarını açar. Sunucunun bildirdiği kısa ve uzun dönem oranları, yenilenme zamanı ve varsa ek kredi bakiyesi gösterilir. Bilinmeyen değerler uydurulmaz. Görünür uygulamada kullanım metaverisi dakikada bir yenilenir; bu işlem model çağrısı yapmaz. Limit dolduğunda devam paneli açılır. Codex ve ChatGPT Work aynı kullanım havuzunu paylaşır. Normal ChatGPT sohbet hakkına CLI üzerinden otomatik geçiş desteklenmez; görev özeti düzenlenip kopyalanabilir ve ChatGPT normal tarayıcıda açılabilir. Özet otomatik gönderilmez, ChatGPT kotası gösterilemez ve bu seçenek Director’daki geliştirmeyi otomatik yürütmez.

## Fikir alışverişinde ChatGPT

Sohbet varsayılanı normal ChatGPT tarayıcı sohbetidir. Mesaj hazırlama, geçmişi saklama, yapıştırılan ChatGPT yanıtını kaydetme ve geliştirme fikrine ekleme model çağrısı yapmaz. Kopyala & ChatGPT’yi aç düğmesi mesaj ve kısa proje bağlamını panoya kopyalar; ChatGPT’ye otomatik göndermez. Yanıt kullanıcı tarafından geri yapıştırılır ve açıkça yapıştırılan yanıt olarak etiketlenir. Codex ile uygulama içinde dosya inceleyen sohbet ayrıca seçilirse Codex/Work kullanımını tüketir. Planlama, geliştirme ve kod incelemesi Codex bağlantısını kullanmaya devam eder. Normal ChatGPT sohbet kotası bu bağlantıdan okunamadığından yüzde/sayı uydurulmaz. Sign in with ChatGPT plan entegrasyonu ayrı sohbet kotası sağlamaz: https://learn.chatgpt.com/docs/sign-in-with-chatgpt

## Hızlı görev ve kredi tasarrufu

Otomatik yaklaşım, kısa ve somut ayar/dosya/hata düzeltmelerini tek görev olarak planlar. Plan yerelde hazırlanır; LLM yol haritası çağrısı yapılmaz. Hedef aynen korunur. Geliştirme onayından sonra en fazla 10 dakikalık ortak çalışma bütçesi kullanılır (kullanıcı ayarı daha kısaysa o geçerlidir). Gerekli test/build kontrolleri yürütülür. Görsel olmayan hızlı görevlerde kısa, salt okunur kaynak/sonuç incelemesi kullanılır; ek ekran görüntüsü turu açılmaz. Görsel değişikliklerde pratik inceleme korunur. Kabul edilen tek görev için ikinci hedef değerlendirme çağrısı yapılmaz. Tek seçili küçük sohbet fikri de yerelde planlanır. Büyük işler için Yol haritası seçeneği vardır; Hızlı görev seçimi tek aşamayı açıkça zorlar. Başarısız veya atlanan zorunlu kontrol başarı sayılmaz. Önceden oluşturulmuş yol haritaları ve kriterleri kendiliğinden değiştirilmez. Kesin para veya kredi tasarrufu oranı iddia edilmez.

## Kaynak incelemesi kurtarma

Kaynak okuyucusu / PowerShell başlatma hataları proje kodu kusuru olarak değerlendirilmez; iyileştirme modunda inspection olayı açılır. Yetkilendirilmiş incelemede yerel araçlar ve Node dosya okuyucusu kullanılır. Sınırlı kaynak özeti, okunan dosya/hash bilgileri ve kesilme/atlama bilgilerini taşır; eksik okuma tam tarama gibi sunulmaz. Kaynaklar ve test planı aynıysa başarılı kontroller tekrar koşturulmadan yalnız inceleme yenilenir. Kaynak sürümü değişmişse önceki sonuçlar yeni sürüm için kabul edilmez. Kredi yoksa yeni ücretli onarım başlatılmadan beklenir; kullanım açılınca aynı kurtarma türü sınırlı olarak denenir. Gerçek eksik kabul kriteri veya başarısız test başarı sayılmaz.
