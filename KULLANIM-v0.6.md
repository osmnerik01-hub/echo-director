# ECHO DIRECTOR 0.6 — 9 Kasım 2026 · 14 Kasım 2026 güncellemesi (OpenCode modelleri ve sağlayıcıları)

Bu güncellemede uygulama içindeki “Director ile sohbet” ekranı kaldırıldı. Tüm yapay zekâ modelleri yalnız OpenCode üzerinden çalışır; OpenCode’un gördüğü her sağlayıcı modeli geliştirme modeli listesinde görünür. Otomatik geliştirme, proje başına tek ve sürekli bir OpenCode oturumu olarak ilerler. OpenCode sağlayıcıları ve API anahtarları **Gelişmiş ayarlar → Sağlayıcılar** bölümünden eklenip kaldırılabilir. Projede kod değişikliği yine yalnızca onaylı geliştirme akışıyla yapılır.

## 1. Çalıştırma

Paketlenmiş uygulama:

`release\ECHO-DIRECTOR-0.6.0\ECHO DIRECTOR.exe`

Klasördeki diğer dosyalarla birlikte çalıştırılmalıdır; yalnızca EXE dosyasını başka yere taşımayın. `Start-Echo-Director.cmd`, `release` altındaki en güncel sürüm klasörünü bulup onu açar. Uygulama verileri uygulama klasörü içindeki `resources\app\.echo-director` dizininde tutulur. 0.5.0 kullanıcı verisi 0.6.0 paketine kopyalandı; 0.4.0 ve 0.5.0 kurulumları silinmedi.

Geliştirme ortamında:

```powershell
npm install
npm run build
node scripts/start.mjs
```

## 2. Geliştirme modeli ve model listesi

Modeli seçmek için **Otomatik geliştirme** panelindeki **Geliştirme modeli** listesini kullanın. Liste açılışta otomatik yüklenir; **Sağlayıcıları yenile** veya sağlayıcı bağlantısı ekleme/kaldırma sonrasında kendiliğinden güncellenir.

- `opencode models` çıktısındaki tüm modeller tek **OpenCode** grubunda, tam `sağlayıcı/model` kimliğiyle gösterilir.
- Model listesi sağlayıcı önekine göre süzülmez. **OpenRouter** bağlıysa `openrouter/...` modelleri de listede görünür ve seçilebilir.
- Google, OpenRouter ve OpenCode’a bağlanan diğer sağlayıcılar aynı listede yer alır. Anahtarlar OpenCode’da saklıdır; Echo Director anahtar istemez ve göstermez.
- “Gemini 3.1 Flash Lite” modeli listede kendi sağlayıcı kimliğiyle, `google/gemini-3.1-flash-lite` olarak görünür. Görünen ad sağlayıcıya göre değişebilir; model kimliği geliştirme turunda aynen kullanılır.
- Kayıtlı model artık geçerli bir `sağlayıcı/model` biçiminde değilse liste varsayılan **`opencode/big-pickle`** modeline döner.
- Seçilen model planlama, kodlama ve sonuç incelemesi turlarının tamamında kullanılır.

Model listesi boşsa veya yeni bağlanan sağlayıcı görünmüyorsa önce **Gelişmiş ayarlar → Sağlayıcılar** bölümünden **Sağlayıcıları yenile** düğmesini kullanın. Bağlantı eklendikten sonra model listesi ayrıca elle yenileme gerektirmeden güncellenir.

## 3. OpenCode sağlayıcıları ve API anahtarları

Sağlayıcı yönetimi **Gelişmiş ayarlar → Sağlayıcılar** bölümündedir:

1. Sağlayıcı adını veya kimliğini arama alanına yazın (örn. Google, OpenRouter, Groq).
2. **API anahtarı ekle** düğmesine basın.
3. Açılan formda anahtarı yapıştırın; isterseniz bir etiket girin (örn. Kişisel).
4. **Bağlantı ekle** düğmesine basın. Bağlantı doğrudan OpenCode’a eklenir ve geliştirme modeli listesi yenilenir.

- Bağlı kimlik bilgileri sağlayıcı satırında etiketiyle görünür; **Kaldır** ile OpenCode’dan silinir. Kaldırma sonrasında model listesi yine kendiliğinden güncellenir.
- Anahtar yalnız form alanında tutulur ve OpenCode’un yerel API’sine iletilir. Echo Director anahtarı **state dosyasına, günlüğe, ekran anlık görüntüsüne veya tarayıcı state’ine yazmaz**; gönderimden sonra alan temizlenir.
- Hata mesajları iletilmeden önce anahtar ve `Bearer`, `sk-...`, JWT gibi bilinen kalıplar `[REDACTED]` ile maskelenir.
- Yalnız API anahtarı kabul eden veya zaten bağlı sağlayıcılar listelenir; yalnız OAuth kullanan ve bağlantısı olmayan sağlayıcılar gösterilmez.
- OpenCode’da eklenip çalıştırılabilen her model Echo Director’da da seçilebilir. OpenCode Console (OAuth) bağlantısı OpenCode tarafında yönetilmeye devam eder.

## 4. Proje başına kalıcı OpenCode oturumu

Otomatik geliştirme, her proje için **tek ve sürekli bir OpenCode oturumu** gibi ilerler. Bu, uygulamada bir sohbet ekranı değildir; yalnız geliştirme turlarının bağlamını korur.

- Planlama ve geliştirme turları aynı `ses_...` oturumunu `--session` ile sürdürür. Model önceki turda okuduğu dosyaları ve yaptığı incelemeyi yeniden yüklemez; kaldığı yerden devam eder.
- Oturum **proje yoluna** bağlıdır. Yeni proje kendi oturumunu açar; projeler arasında bağlam taşınmaz.
- **Model ayarları** bölümünde aktif oturum kimliği, model, tur sayısı ve son güncelleme zamanı görünür. “Aynı sohbet sürüyor” satırı bu projede süren geliştirme oturumunu gösterir; henüz oturum yoksa ilk model turunun yeni oturum açacağı yazar.
- **Yeni sohbet başlat** yalnız seçili projenin oturum kaydını sıfırlar; diğer projelerin oturumlarına dokunmaz. Çalışma sürerken bu düğme kapalıdır.
- **Oturumları ve hafızayı sıfırla** kısır döngüye giren proje için temiz başlangıç sağlar: bu projenin OpenCode oturumlarını, Director görev/plan/hafıza/sohbet kayıtlarını, zamanlayıcı işlerini, yönetilen çalışma kopyalarını, görsel kanıtları ve ek dosyalarını siler. Proje kaynaklarına, Git deposuna, sağlayıcı anahtarlarına ve diğer projelere dokunmaz. İşlem geri alınamaz ve çalışma sürerken kapalıdır.
- İsteğe bağlı **OpenCode oturum listesi**, OpenCode CLI’nin bu projedeki oturumlarını gösterir; aktif oturum işaretlenir. CLI listesi okunamazsa yerel kayıt gösterilir ve bu durum açıkça yazılır.
- Oturum kaydı yalnız kimlik, proje yolu, model, tur sayısı ve zaman damgaları içerir; mesaj içeriği veya anahtar saklamaz.

## 5. Geliştirme turu ve izinler

Seçilen OpenCode modeli, Echo Director içinde **tek ve sınırlı bir geliştirme turu** olarak çalışır. Tur başında modele nerede çalıştığı, yalnızca onaylı görevi yapacağı, sunucu/watch/bekleme başlatmayacağı ve iş bitince hemen durup rapor yazacağı açıkça söylenir. Echo Director adımları, araç çağrılarını ve kabuk komutlarını **Aktif işlem** panelinde canlı gösterir; tur bitince proje kontrollerini kendisi devralır.

| Ajan | Kullanım | Yetki |
|---|---|---|
| `plan` | Planlama, analiz, değerlendirme | Salt okunur; `edit`, `bash`, `webfetch`, `websearch`, `task` ve `external_directory` kapalı; `--auto` verilmez |
| `build` | Onaylı geliştirme turu | Proje içinde `edit` ve `bash` açık; `webfetch` ve `websearch` açık; `--auto` ile otomatik onay |

Ek sınırlar:

- `external_directory` ve `task` her iki ajanda da reddedilir; model başka klasöre veya alt ajana erişemez.
- `*.env`, `*.env.*` ve `**/auth.json` okuma açıkça reddedilir; `*.env.example` okunabilir. Bu sınır `--auto` verildiğinde de geçerlidir ve canlı doğrulanmıştır: `.env` okuma isteği `permission.rejected — Permission denied: read` ile reddedildi.
- OpenCode oturumu `share: disabled` ile çalışır.
- Görev metni commit, push, yayınlama, gizli dosya okuma ve başka projeye erişimi yasaklar. `bash` açık olduğu için bu yasaklar izin katmanında ayrıca kilitlenmez; kullanıcı onayı olmadan yayınlama talimatı verilmemelidir.
- Testleri silmek veya zayıflatmak görev metninde açıkça yasaktır.
- Geliştirme turu en fazla **15 dakika**, planlama/inceleme turu en fazla **8 dakika** sürer. Genel görev bütçesi daha kısaysa o süre geçerlidir.
- Model **4 dakika** boyunca hiç çıktı vermezse Echo Director süreci durdurur ve Türkçe hata gösterir. Takılı kalan sunucu, watch veya yanıt bekleyen komutlar böylece kapatılır.
- Tur sırasında 30 saniyede bir **OpenCode çalışıyor · süre · son adım** bilgisi günlüğe yazılır; ilerleme çubuğu %25–55 aralığında ilerler. Kontroller başlayınca ilerleme devralınır.
- İş bitince model ek keşif yapmadan durur. Echo Director süreci kapatır, değişiklikleri özetler ve build/test aşamasına geçer.

## 6. Ücretsiz katman sınırları

Seçili modelin bilinen bir ücretsiz katman sınırı varsa **Otomatik geliştirme** panelinde model listesinin altında gösterilir:

| Model ailesi | RPM | TPM | RPD |
|---|---|---|---|
| Gemini 3.5 Flash Lite | 15 | 250.000 | 500 |
| Gemini 3.8 Flash | 5 | 250.000 | 20 |
| Gemini 4 Hydrogen | 5 | 250.000 | 20 |
| Gemini 3.1 Flash Lite | 15 | 250.000 | 500 |

- Eşleme sağlayıcı önekine bakmaz: `google/…` ve `opencode/…` aynı model ailesi sayılır ve aynı sınırlara tabidir.
- Echo Director kayan 60 saniyelik pencereyi izler. Her turun başında OpenCode’nun o turda yapacağı istekler için pencere rezervi ayrılır (build **10**, plan **6** istek). RPM veya TPM dolmak üzereyse yeni tur bekletilir; bekleme nedeni ve süresi günlüğe yazılır.
- Sağlayıcı dakikalık sınır hatası döndürürse aynı **OpenCode oturumu** (`--session`) sürdürülerek tur en çok **20 kez** denenir. Sağlayıcının bildirdiği `retryDelay`/`Retry-After` (metin içindeki “Please retry in Xs” biçimi dahil), kendi penceremizin boşalması ve en az **62 saniyelik** tam dakika penceresi birlikte beklenir. Kota nedeniyle toplam bekleme **20 dakikayı** aşarsa tur mevcut bekleme akışına bırakılır.
- Oturum sürdürüldüğü için model önceki dosya okumalarını ve incelemelerini tekrar etmez; kaldığı yerden devam eder. Görev, yapılan değişiklikler ve ilerleme kaybolmaz.
- Günlük sınır (RPD) veya sıfır kota bekleme ile düzelmez; doğrudan mevcut “Waiting for Credits” akışına geçilir.
- Jeton tahmini temkinlidir: yaklaşık **3,5 karakter = 1 jeton** ve tur başına **8.192 çıktı jetonu** rezervi. Sağlayıcı gerçek kullanımı `step_finish` olayında bildirirse pencere gerçek jetonla güncellenir. Başarısız istek de pencereye yazılır; aynı saniyelerde boşuna tekrar denenmez.
- Bekleme sırasında çalışmayı durdurursanız tur iptal edilir; o ana kadar yapılan değişiklikler korunur.

## 7. Uygulamayı durdurma ve zorla kapatma

- Onaylı bir geliştirme turu derleme öncesinde yönetilen uygulamayı durdurur. Süreçler normal kapanış bildirmezse Echo Director yalnız bu çalıştırma oturumunun kimliği doğrulanmış süreçlerini, kullanıcı penceresi beklemeden zorla kapatır; derleme aynı turda sürer. Otomatik geliştirme bu yüzden “zorla kapat” penceresinde kilitlenmez.
- Geliştirme modeli kendi başlattığı uygulamayı `project_stop` aracıyla kapatabilir. İlk çağrı normal kapanışı dener; kapanış doğrulanamazsa araç Türkçe hata döndürür ve modeli `force:true` ile yeniden denemeye yönlendirir. `force:true` yalnızca bu görevin ve bu oturumun doğrulanmış süreçlerini zorla kapatır.
- Zorla kapatma başka görev, oturum veya kullanıcı tarafından başlatılmış süreçlere genişlemez. Otomatik geliştirme sürerken, doğrulama komutlarının bıraktığı alt süreçlerde ve Director’ün kendi temizliğinde onay penceresi açılmaz; model veya Director süreci kendisi kapatır. **Durdur** yalnız uygulama boştayken normal onay penceresini gösterir.
- Derleme/test komutları zaman aşımına uğradığında veya komut kapanışında alt süreç bıraktığında bu süreçler Director tarafından başlatılmış sayılır ve kullanıcıya sorulmadan kapatılır. Onay penceresi bu yüzden model turunu kilitlemez.
- PID yeniden kullanımı ve onaydan sonra bulunan yeni alt süreçler kapsam dışıdır; PID, başlangıç zamanı ve çalıştırılabilir yol yeniden doğrulanmadan hiçbir süreç kapatılmaz.

Doğrulanan davranış:

- Echo Director’ın kendi `runOpenCode` çağrısıyla Big Pickle build ajanı `target.txt` dosyasını okudu, kabuk komutu çalıştırdı ve içeriği `ALPHA` → `ALPHA BETA` yaptı.
- Aynı model plan ajanında yalnızca okuma yaptı ve dosyayı değiştirmedi.
- OpenCode CLI bulunamazsa geliştirme turu açık hata verir; uygulama sessizce başka sağlayıcıya geçmez.
- OpenCode Console bakiyesi bittiğinde gelen `402 Insufficient balance` yanıtı ham JSON olarak gösterilmez. Echo Director Türkçe “OpenCode bakiyesi yetersiz…” mesajıyla OpenCode Console’dan bakiye yüklemeyi veya farklı bir OpenCode modeli seçmeyi önerir.
- OpenCode testleri; build ajanı sözleşmesini, adım/kabuk komutu günlüklerini, 30 saniyelik ilerleme bildirimini, 4 dakikalık sessizlik watchdog’unu, 15/8 dakikalık tur sınırını, 402 bakiye mesajını, Echo Director anahtarı olmadan OpenCode kimliğinin kullanılmasını, `--session` ile oturum sürdürmeyi ve sağlayıcı yeniden denemelerinin Türkçe günlüğe yazılmasını doğrular.
- OpenCode oturumu testleri; aynı projede oturum sürdürme ve tur sayacını, yeni projede ayrı oturum açılmasını, **Yeni sohbet başlat** ile yalnız hedef projenin sıfırlanmasını, farklı oturum kimliğinde yeni kayıt başlatılmasını ve eşleşmeyen tur kimliğinin sayılmamasını doğrular.
- Sağlayıcı anahtarı testleri; katalog süzmesini, yalnız OAuth sağlayıcısının gizlenmesini, katalogdaki ek alanların ve olası anahtar değerlerinin renderer’a taşınmamasını, hata metnindeki anahtarın maskelenmesini, geçersiz sağlayıcı/kimlik biçimlerinin ve boş/aşırı uzun anahtarların reddedilmesini doğrular.
- Model listesi testleri; OpenRouter dahil her `sağlayıcı/model` kimliğinin listede kalmasını, sağlayıcı öneki süzmesinin kaldırılmasını ve geçersiz kayıtlı modelin `opencode/big-pickle` varsayılanına dönmesini doğrular.
- Ücretsiz katman testleri; model ailesi eşlemesini, RPM/TPM beklemesini, tur başına istek rezervini, günlük/dakikalık kota sınıflandırmasını, sağlayıcı `retryDelay` ve “Please retry in Xs” değerini, gerçek jeton bildirimini ve tamamlanan turun kota olayına rağmen korunmasını doğrular.
- Zorla kapatma testleri; `force:true` onayının yalnız bu görev ve oturumun süreçlerine verildiğini, başka görev/oturum süreçlerinin reddedildiğini, oturum onayının kullanıcı penceresi yerine kullanılabildiğini, derleme öncesi durdurmanın onaylı görev süreçlerini kapatabildiğini, doğrulama alt süreçlerinin ve otomatik geliştirme sırasındaki yönetilen süreçlerin onay penceresi açılmadan kapatıldığını doğrular.
- Tam otomatik takım 59 dosyada 490/490 test ile geçti.

## 8. Geliştirmeye eklenen fikirler

Uygulama içi sohbet ekranı kaldırıldığında fikirlerin geliştirmeye aktarılması iki yoldan sürer:

1. **Çalıştırma hatalarından:** **Çalıştır & debug** sırasında tarayıcı veya süreç hatası algılanırsa **Hataları geliştirmeye ekle** düğmesine basın. Toplanan sorunlar geliştirme fikrine dönüşür.
2. **Kayıtlı fikirlerden:** Daha önce geliştirmeye eklenmiş fikirler **Geliştirmeye eklenen fikirler** bölümünde görünür.

Ardından **Seçili fikirlerden geliştirme planı oluştur** düğmesine basın. Plan, fikirleri ve gerçek proje kaynaklarını kullanır; planlama seçili OpenCode geliştirme modeliyle yapılır. Planı inceleyip ayrı onay akışıyla uygularsınız. Onay olmadan hiçbir dosya değişmez.

## 9. Kota ve ücret

- Tüm yapay zekâ modelleri OpenCode üzerinden çalışır; model kullanım hakkı OpenCode hesabına ve bağlı sağlayıcı kotasına bağlıdır.
- OpenCode ücretsiz katman modellerinde RPM/TPM/RPD sınırlarına uyulur; dakikalık sınırda tur otomatik bekletilir ve sürdürülür (bkz. bölüm 6). Günlük sınırda beklemeden “Waiting for Credits” durumuna geçilir.
- Bu bağlantıdan kesin kalan kota okunamaz; yüzde veya sayı uydurulmaz.
- Limit dolduğunda uygulama otomatik olarak ücretli bir yola veya başka sağlayıcıya geçmez.
- Codex ve ChatGPT Work aynı kullanım havuzunu paylaşabilir; bu havuzun kullanımı OpenAI tarafındaki plan koşullarına bağlıdır.

## 10. Gizlilik ve veri konumları

- OpenCode API anahtarları Echo Director’da saklanmaz; yalnız form alanından OpenCode’un yerel API’sine iletilir ve OpenCode’un kendi kimlik deposunda tutulur.
- Varsa ChatGPT/Codex erişim, yenileme ve kimlik tokenları yalnızca Electron ana sürecinde tutulur. Windows’ta kullanılabilirse `safeStorage` (DPAPI) ile şifrelenmiş `credentials.bin` dosyasına yazılır.
- Kalıcı `ext_agent_host_id` `host.json` içinde tutulur. Bu değer gizli anahtar değildir; ajan kimliğini sürdürmek için kullanılır.
- Tokenlar renderer’a, ekran anlık görüntüsüne, günlüklere, Git deposuna veya destek raporlarına yazılmaz.
- Geliştirmeye eklenen fikirler ve görev geçmişi uygulama durum dosyasında tutulur; token veya sağlayıcı anahtarı içermez.
- OpenCode oturum kaydı yalnız kimlik, proje yolu, model, tur sayısı ve zaman damgaları içerir.

## 11. Sorun giderme

| Belirti | Kontrol |
|---|---|
| OpenRouter modelleri listede yok | **Gelişmiş ayarlar → Sağlayıcılar** bölümünde OpenRouter bağlantısının göründüğünü kontrol edin. Yoksa API anahtarı ekleyin; ardından model listesi kendiliğinden yenilenir. |
| Model listesi boş | **Sağlayıcıları yenile**; OpenCode CLI’nin bulunabildiğini ve en az bir sağlayıcının bağlı olduğunu kontrol edin. |
| Sağlayıcı listesi okunamıyor | OpenCode CLI’nin kurulu ve çalışır olduğunu kontrol edin; pencereyi kapatıp yeniden açın. |
| Yeni eklenen sağlayıcı modeli görünmüyor | Bağlantı etiketinin sağlayıcı satırında göründüğünü doğrulayın; **Sağlayıcıları yenile** düğmesine basın. |
| Model turu hemen hata veriyor | Seçili model kimliğinin listede olduğunu ve sağlayıcı anahtarının geçerli olduğunu kontrol edin. Anahtar geçerliliği yalnız model turunda doğrulanır. |
| “OpenCode bakiyesi yetersiz” | OpenCode Console bakiyesini yükleyin veya farklı bir OpenCode modeli seçin. Echo Director bakiye yükleyemez. |
| “Waiting for Credits” | Günlük kota veya sıfır bakiye bekleme ile düzelmez. Kotanın sıfırlanmasını bekleyin veya model değiştirin. |
| “Önce süren yanıtı durdurun” | Aynı anda ikinci tur başlatılamaz. Süren çalışmayı durdurun veya bitmesini bekleyin. |
| “Proje hafızası farklı bir klasöre ait” | 0.5.0 öncesi paketlerde, proje seçilmeden oluşmuş boş yollu eski bir hafıza kaydı bu hataya yol açabiliyordu. Güncel v0.6.0 paketi bu kaydı silmeden kabul eder. Eski paketteyseniz güncel paketi kullanın. |
| Eski `.echo-director` verisi | Yeni sürüm eski görevleri ve fikirleri korur. Bozuk ana dosya varsa yedekten kurtarma denenir; iki dosya da bozuksa hiçbiri silinmez ve uygulama açık hata verir. |

## 12. Geliştirici doğrulaması

Güncel smoke paketi:

```powershell
npx vitest run tests/opencode.test.ts tests/automatic-model.test.ts tests/model-rate-limits.test.ts tests/project-stop-approval.test.ts tests/opencode-session.test.ts tests/opencode-providers.test.ts tests/store-migration-v05.test.ts
npm run smoke:v06
npm run smoke:packaged:v06
```

`smoke:v06` sırasıyla dashboard düzenini, geliştirmeye eklenen fikirler panelini, gerçek Electron çalıştırma akışını ve ChatGPT Plan yerel API arka ucunu sınar. `smoke:packaged:v06` yalnız güncel kodla yeniden paketlenmiş bir sürümde anlamlıdır; `release\ECHO-DIRECTOR-0.6.0` paketini geçici bir kopyada açar, sohbet gezinmesinin kaldırıldığını ve **Gelişmiş ayarlar → Sağlayıcılar** bölümünün bulunduğunu doğrular.

Eski `npm run smoke` komutu hâlâ `scripts/smoke-v03.mjs` dosyasını çağırır. Bu betik 0.3 sürümünün tek ekran düzenini hedefler ve güncel arayüzde başarısız olur; v0.6 doğrulamasının parçası değildir. Ayrıntı ve bilinen sınırlar `RAPOR-v0.6.0.md` içindedir.

## 13. Bilinen sınırlar

- Bu güncellemede uygulama içi “Director ile sohbet” ekranı kaldırıldı. ChatGPT Plan arka uç kodu ve mevcut kayıtlar korunur, ancak yeni sohbet arayüzü yoktur.
- OpenCode geliştirme erişimi için yerel OpenCode CLI ve OpenCode’da bağlı bir sağlayıcı gerekir. CLI veya sağlayıcı yoksa geliştirme turu açık hata verir.
- OpenCode model kullanım hakkı OpenCode hesabına/sağlayıcı kotasına bağlıdır; uygulama kalan kotayı okuyamaz ve garanti etmez. RPM/TPM/RPD tablosu yalnızca bilinen ücretsiz katman modellerini kapsar; gerçek kota sağlayıcı tarafında değişebilir.
- OpenCode oturum kaydı proje yoluna bağlıdır. Proje klasörü taşınırsa veya yolu değişirse yeni oturum açılır; eski kayıt silinmez, yalnız o eski yolda kalır.
- Sağlayıcı anahtarı Echo Director’da saklanmaz; OpenCode’un kendi kimlik deposunda tutulur. Anahtarın geçerliliği ancak model turu çalıştığında doğrulanır; Echo Director anahtarı okuyamaz veya test edemez.
- OpenCode Console bakiyesi yetersizse 402 hatası Türkçe yönlendirmeye çevrilir; bakiye Echo Director tarafından yüklenemez.
- Build ajanında `bash` açıktır. Commit/push ve yayınlama yalnızca görev talimatıyla engellenir; bu, sert bir izin sınırı değildir.
