# ECHO DIRECTOR v0.5.0 — OpenCode modelleri ve sağlayıcıları

Geliştirme raporu · **9 Kasım 2026**, Europe/Istanbul · **14 Kasım 2026** güncellemesi: proje başına kalıcı OpenCode oturumu, tüm sağlayıcı modelleri ve Echo Director içinden OpenCode sağlayıcı yönetimi.

Bu sürümde uygulama içi “Director ile sohbet” ekranı kaldırıldı. Tüm yapay zekâ modelleri yalnız OpenCode üzerinden çalışır; `opencode models` çıktısındaki her `sağlayıcı/model` kimliği — OpenRouter dahil — geliştirme modeli listesinde görünür. OpenCode sağlayıcıları **Gelişmiş ayarlar → Sağlayıcılar** bölümünden eklenip kaldırılır. Otomatik geliştirme proje başına tek ve sürekli bir OpenCode oturumu olarak ilerler. Projede kod değişikliği yine yalnızca onaylı geliştirme akışıyla yapılır.

## 1. Teslim edilenler

- ChatGPT Plan arka uç bağlantısı (OAuth 2.0 Authorization Code + PKCE) korunur; uygulama içi sohbet ekranı bu güncellemede kaldırılmıştır.
- Kaldırılan sohbet arayüzü: `src/discussion-panel.tsx`, “Fikir & sohbet” gezinme öğesi, sohbet yolu seçimi, kaynak onayı ve analiz kısayolları artık renderer’da yoktur. Arka uç `sendChat`/ChatGPT Plan kodu ve mevcut kayıtlar korunur.
- Sınırlandırılmış, salt okunur proje kaynağı okuyucusu; README’den bağımsız analiz; `yol:satır` kaynak referansları; SHA256 değişim takibi; bütçe ve eksik okuma bildirimi.
- OpenCode üzerinden tüm yapay zekâ modelleri için Codex benzeri proje içi okuma-yazma geliştirme erişimi: plan ajanı salt okunur, build ajanı `edit`/`bash` yetkili; `.env` ve `auth.json` okuma reddi. Sağlayıcı anahtarları OpenCode’un kimlik deposunda kalır; Echo Director bunları kendi deposunda saklamaz. 402 bakiye hatası Türkçe yönlendirmeye çevrilir.
- Ücretsiz katman hız sınırları: bilinen model aileleri için RPM/TPM/RPD tablosu, kayan dakika penceresi, tur başına istek rezervi, dakikalık sınırda aynı OpenCode oturumunu sürdürerek tam pencere bekleme, günlük sınırda bekleme akışına geçiş.
- Sağlayıcı önekine göre süzme kaldırıldı: her `sağlayıcı/model` kimliği geliştirme modeli listesine girer. OpenRouter modelleri `openrouter/...` kimliğiyle görünür; geçersiz kayıtlı model `opencode/big-pickle` varsayılanına döner. `gemini-3.1-flash-lite` modeli `google/gemini-3.1-flash-lite` olarak listelenir.
- Proje başına kalıcı OpenCode oturumu: planlama ve geliştirme turları aynı `ses_...` oturumunu sürdürür; her proje kendi oturumunu açar. **Model ayarları** bölümünde aktif oturum kimliği, model, tur sayısı, son güncelleme ve CLI oturum listesi görünür; **Yeni sohbet başlat** yalnız o projenin kaydını sıfırlar.
- Echo Director içinden OpenCode sağlayıcı yönetimi: **Gelişmiş ayarlar → Sağlayıcılar** bölümünde sağlayıcı arama, `type=password` API anahtarı formu, bağlantı ekleme ve bağlı kimlik bilgisini kaldırma. Anahtar yalnız OpenCode’a iletilir; Echo Director state, günlük veya dosyasına yazılmaz. Bağlantı değişiminde model listesi `providerRevision` ile yenilenir.
- Geliştirmeye aktarım: çalıştırma hatalarından `queueRunErrors()` ile fikir oluşturma ve kayıtlı fikirlerden `planChatIdeas()` ile plan hazırlama.
- Windows korumalı token depolaması (`safeStorage` / DPAPI), token içermeyen renderer durumu.
- Store şeması geçişi, yeni testler ve smoke betikleri. `release\ECHO-DIRECTOR-0.5.0` paketi bu arayüz güncellemesinden önce üretilmiştir; güncel kod için yeniden paketleme gerekir.

## 2. OAuth ve hesap yönetimi

`electron/chatgpt-auth.ts` Electron’a bağımlı olmayan bir SIWC istemcisi olarak yazıldı. Tarayıcı açma, depolama ve ağ erişimi enjekte edilir; böylece akış gerçek hesap olmadan test edilebilir.

### Kullanılan resmî akış

| Öğe | Değer |
|---|---|
| Issuer | `https://auth.openai.com` |
| Yetkilendirme | `https://auth.openai.com/api/accounts/authorize` |
| Token / yenileme | `https://auth.openai.com/api/accounts/oauth/token` |
| Keşif | `https://auth.openai.com/.well-known/openid-configuration` |
| Kaynak | `https://api.openai.com/v1` |
| Kapsamlar | `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` |
| Geri dönüş | `http://127.0.0.1:<rastgele port>/auth/callback` |
| İlk kayıt istemcisi | `dynamic_agent_client` |
| Kalıcı ajan kimliği | `ext_agent_host_id` (`urn:uuid:...`) |

- PKCE S256, `state` ve `nonce` her girişte yeniden üretilir.
- Yeni kayıtta `agent_name_hint=ECHO DIRECTOR` gönderilir; callback’in döndürdüğü `oaiapp_...` istemci kimliği kaydedilir.
- Sonraki girişlerde yalnızca kayıtlı `oaiapp_...` kimliği kullanılır. `dynamic_agent_client` asla kayıtlı istemci kimliği olarak saklanmaz.
- Callback’te `state` eşleşmesi ve yeni kayıtta istemci kimliğinin varlığı doğrulanır. Mevcut kayıtta farklı bir istemci kimliği dönerse giriş reddedilir ve kayıt değiştirilmez.
- `id_token` JWKS ile imza doğrulamasından geçer; `iss`, `aud`, `exp`, `nbf` ve `nonce` kontrol edilir. Desteklenen algoritmalar RS256/RS384/RS512/ES256/ES384’tür.
- Giriş zaman aşımı 5 dakikadır. Kullanıcı izni reddederse hesap oluşturulmaz.
- Erişim tokenı süresi dolmak üzereyse (60 saniye güvenlik payı) refresh token ile yenilenir; eşzamanlı yenileme istekleri tek isteğe birleştirilir.
- Geçersiz yenileme tokenında oturum kapatılır; hesap eşlemesi ve istemci kimliği korunur, yalnızca kullanılamaz tokenlar temizlenir.
- Çıkışta yerel tokenlar silinir ve keşif belgesindeki iptal uç noktası varsa uzak iptal denenir. Uzak iptal doğrulanamazsa durum mesajı bunu açıkça söyler.
- Model listesi `https://api.openai.com/v1/models` üzerinden alınır; `visibility=list` olmayanlar süzülür. Liste görünürlüğü kullanım yetkisi kanıtı sayılmaz.
- Hata metinleri `Bearer ...`, JWT ve token alanlarından arındırılır.
- `status()` yalnızca hesap etiketi/e-posta, plan izni, model listesi, seçili model, bağlantı durumu ve varsa sona erme zamanını döndürür. Token alanı yoktur.

### Token saklama

- `electron/main.ts`, `safeStorage.isEncryptionAvailable()` true ise DPAPI tabanlı `createFileAuthStore` kullanır.
- Dosya: `.echo-director/chatgpt-plan/credentials.bin`; atomik yazım (`.tmp` + rename).
- `host.json` yalnızca kalıcı `hostId` değerini taşır; gizli anahtar değildir.
- Şifreleme kullanılamıyorsa depolama verilmez; tokenlar yalnızca bellekte tutulur ve uygulama kapanınca kaybolur.
- Tokenlar renderer’a, snapshot’a, günlüklere, Git’e veya rapora yazılmaz.

### Codex ile ilişki

- ChatGPT Plan sohbeti ayrı bir Codex app-server sürecinde çalışır.
- Sürece `model_provider="openai_chatgpt_plan"`, `base_url="https://api.openai.com/v1"`, `env_key="ACCESS_TOKEN"`, `wire_api="responses"`, `requires_openai_auth=false`, `supports_websockets=false` ayarları verilir.
- `planEnvironment`, `OPENAI_*` ve `CODEX_*` değişkenlerini (`CODEX_HOME` hariç) temizler; yalnızca yeni `ACCESS_TOKEN` ekler.
- Uygulama kodu mevcut Codex CLI `auth.json` dosyasını okumaz, kopyalamaz veya yazmaz. Mevcut Codex kimlik doğrulaması değiştirilmez.
- `FULL_PROFILE` kullanılmaz.

## 3. Sohbet motoru (arka uç)

`electron/chatgpt-chat.ts`, `ChatPlanSession` sınıfıyla app-server akışını yönetir. Bu güncellemede renderer’daki sohbet ekranı kaldırılmıştır; motor ve IPC uçları mevcut kayıtların ve arka uç testlerinin korunması için durur:

- `thread/start` veya `chatSessions` kaydındaki `threadId` ile `thread/resume`.
- `turn/start`; `item/agentMessage/delta` olayları canlı metin olarak iletilir.
- Başarı yalnızca `turn/completed` ve `turn.status === 'completed'` ile kabul edilir. Model listesinde görünmek başarı sayılmaz.
- `item/completed` / non-commentary `agentMessage` nihai metin olarak kullanılır.
- Onay istekleri reddedilir; `READ_PROFILE` ve `approvalPolicy: 'never'` kullanılır.
- `Durdur`: `turn/interrupt` gönderir, biriken kısmi metni çağırana bırakır ve `interrupted` hatası üretir.
- `turn.status === 'interrupted'` da kesilmiş yanıt sayılır.
- `error` bildiriminde `willRetry: true` varsa (veya metin `Reconnecting...` ise) tur kesilmez; bildirim ilerleme durumuna çevrilir ve sonraki olay beklenir.
- Yeniden bağlanma ilerlemesi Türkçedir: `ChatGPT bağlantısı yeniden kuruluyor (1/5)…`.
- `willRetry: false` gelen hata turu hemen sonlandırır. Tur sonunda hata ayrıntısı yoksa son geçici hata nedeni kullanılır.
- Hata metinleri Türkçeye eşlenir: kullanım limiti, geçersiz oturum (401) ve istek sınırı (429) ayrı mesajlar alır.
- Limit dolduğunda açık **ChatGPT Plan kullanım limiti doldu** uyarısı verilir; otomatik ücretli yola veya API anahtarına geçiş yoktur.
- Hata ve ilerleme mesajları `scrubSecrets` ile tokenlardan arındırılır; ham İngilizce ayrıntı yalnızca tanınmayan hatalarda temizlenmiş halde eklenir.
- Token yenilenince süreç kapatılır ve yeni tokenla yeniden açılır; konuşma `thread/resume` ile sürdürülür.
- Konuşma thread’i kaybolmuşsa (sağlayıcı değişimi, süreç yeniden başlatma) sınırlı bağlam yeniden gönderilerek yeni thread açılır.
- Başka thread’e ait olaylar yok sayılır; aynı anda ikinci tur reddedilir.
- Yanıt tamponu 120.000 karakteri aşarsa güvenlik sınırı nedeniyle tur başarısız kapatılır.
- Varsayılan tur zaman aşımı 5 dakikadır.
- Proje yolu app-server’ın döndürdüğü `cwd` ile karşılaştırılır; beklenmeyen dizin kabul edilmez.

### Proje entegrasyonu

`electron/project-one.ts` içinde:

- `chatPlan`, kullanıcı ve asistan mesajlarını `source: 'chatgpt-plan'` ve `status` alanlarıyla kaydeder.
- İlk asistan mesajı `streaming` olarak açılır; ilerleme en fazla 800 ms’de bir diske yazılır.
- Canlı parçalar `ChatDeltaEvent` ile ayrı IPC olayı olarak yayınlanır; her parçada tüm snapshot gönderilmez.
- Yeniden bağlanma/limit durumları `type: 'status'` ve `progress` alanıyla iletilir; sohbet paneli kaldırıldığı için bu durumlar yalnız arka uç olayları olarak kalır.
- Tamamlanan yanıtta `collectReferences(analysis, finalText)` ile gerçek kaynak referansları üretilir.
- Hata durumunda kısmi metin korunur; kullanıcı durdurduysa `interrupted`, gerçek hata varsa `failed` işareti konur.
- `chatSessions` anahtarı proje hafıza anahtarıdır; farklı projelerin thread’i karışmaz.
- Tur sırasında proje değişirse yanıt eski projeye yazılmaz.
- Hesap değiştirme/çıkışta `chatSessions` temizlenir ve süreç yeniden yapılandırılır.
- Geliştirmeye eklenen fikirler (`development: true`) planlayıcıya ve otomatik yol haritasına mevcut akışla taşınır.

## 4. Salt okunur proje analizi

`electron/readonly-analysis.ts`, modelin shell’ine güvenmek yerine Electron ana sürecinde/arka plan disk işçisinde sınırlandırılmış okuma yapar. `workspace.inventory` ve proje hafızası kullanılır; `readonlyAnalysisAsync` disk işini ana olay döngüsünden ayırır.

### Bütçeler

| Mod | Dosya | Karakter |
|---|---:|---:|
| Genel sohbet | 44 | 52.000 |
| Proje analizi | 140 | 130.000 |
| Mimari | 90 | 95.000 |
| Sorunlar | 100 | 105.000 |
| Plan danışmanlığı | 100 | 105.000 |

- Dosya başına en çok 384 KB okunur; daha büyük dosya bayt sınırında kesilir ve `KIRPILDI` işaretlenir.
- Dosya ağacı ilk 320 yolla sınırlıdır.
- Bütçe dolduğunda dosyalar `omitted` listesine nedeniyle birlikte yazılır; `truncated` bayrağı isteme taşınır.
- Kaynak dosyalar satır numaralı (`1| ...`) ve SHA256 ile verilir.
- Tüm envanterin SHA256 tablosu (`hashes`) proje hafızasına yazılır; sonraki analizde eklenen/değişen/silinen dosyalar hesaplanır.
- Hassas dosyalar (`.env`, `.npmrc`, `.netrc`, kimlik/anahtar dosyaları), ikili dosyalar, `.min.*`, `.map` ve `.lock` dosyaları okunmaz.
- Sembolik bağlantılar reddedilir; `safePath` ile proje kökü dışına çıkış engellenir.
- İçinde NUL baytı bulunan dosya ikili sayılır ve gönderilmez.
- README tek başına kanıt değildir; istem talimatı kaynak ve yapılandırmayı önceler.
- Yanıt üç bölüme ayrılır: **DOĞRULANMIŞ KAYNAK BULGULARI**, **ÇIKARIM / YORUM**, **TEST GEREKTİREN İDDİALAR**.
- `collectReferences`, yalnızca gerçek envanterde bulunan yolları ve satır numaralarını referans olarak kabul eder; uydurulmuş yolları atar.

## 5. OpenCode geliştirme erişimi

`electron/opencode.ts` yeniden düzenlendi; izin profili tek yerde tanımlanıyor ve tüm OpenCode turları aynı yapılandırmayı kullanıyor.

- `OpenCodeAgent = 'plan' | 'build'`.
- `openCodePermission(agent)`, Codex’e benzer proje içi çalışmayı OpenCode izin modeline çevirir:
  - **build:** `edit=allow`, `bash=allow`, `webfetch=allow`, `websearch=allow`, `task=deny`, `external_directory=deny`.
  - **plan:** `edit`, `bash`, `webfetch`, `websearch`, `task` ve `external_directory` reddedilir; yalnızca okuma yapılır.
- `openCodeInvocation(model, agent)` ortak argümanları ve `OPENCODE_CONFIG_CONTENT` yapılandırmasını üretir. `--auto` yalnızca build ajanına eklenir; plan ajanı hiçbir zaman otomatik onay almaz.
- Korumalı okumalar: `*.env`, `*.env.*`, `**/auth.json` → `deny`; `*.env.example` → `allow`. Codex `WRITE_PROFILE` da `**/.env` ve `**/auth.json` okumayı reddeder; aynı sınır OpenCode tarafında korundu.
- OpenCode oturumu `share: 'disabled'` ile açılır.
- `runOpenCode` bu ortak yapılandırmayı kullanır. `controller.ts` onaylı geliştirme turunda `build`, `project-one.ts` planlama/değerlendirme turlarında `plan` ajanını çağırır.
- `opencode models` çıktısındaki tüm modeller tek düz listede gösterilir; sağlayıcıya özel kota veya model taşıma akışı yoktur. Kimlik doğrulama OpenCode’da kalır. Sağlayıcı yönetimi **Gelişmiş ayarlar → Sağlayıcılar** bölümündedir; anahtar Echo Director’da saklanmaz. Ayrıntı için *OpenCode sağlayıcı anahtarları*.
- Model kimliği doğrulaması sağlayıcı önekine göre süzmez; `openCodeModels` ayrıştırıcısı `+`, `@` ve `~` karakterlerini de kabul eder. Böylece OpenRouter dahil tüm `sağlayıcı/model` kimlikleri listeye girer.
- Otomatik geliştirme paneli model listesini açılışta yükler ve tüm modelleri tam kimliğiyle **OpenCode** grubunda gösterir. Echo Director yalnız OpenCode’a iletilen sağlayıcı bağlantı formunu gösterir; anahtarı kendi deposunda tutmaz.
- OpenCode Console bakiyesi bittiğinde dönen `402 Insufficient balance` yanıtı `isOpenCodeBalanceError` ile yakalanır ve ham JSON yerine Türkçe “OpenCode bakiyesi yetersiz…” mesajı gösterilir. Mesaj, OpenCode Console’dan bakiye yüklemeyi veya farklı bir OpenCode modeli seçmeyi önerir. Bu hata kota bekleme/yeniden deneme yoluna girmez; çünkü bakiye yüklemeden tekrar deneme sonucu değiştirmez.
- Plan ajanı salt okunur kalır ve build ajanı aynı 15/8 dakika tur sınırlarına, 4 dakika sessizlik watchdog’una ve görünür adım günlüklerine tabidir.
- `openCodeContract(agent, cwd, turnMs)` her turun başına **ECHO DIRECTOR · BUILD AGENT** veya **ECHO DIRECTOR · PLANNING AGENT** sözleşmesini ekler. Sözleşme; çalışma klasörünü, tur süresini, yalnızca onaylı görevi yapmayı, sunucu/watch/bekleme başlatmamayı, kullanıcıya soru sormamayı ve iş bitince hemen durup kısa rapor yazmayı söyler.
- `openCodeTurnMs(agent, deadline)` turu genel görev bütçesinden bağımsız olarak sınırlar: build en fazla **15 dakika**, plan/inceleme en fazla **8 dakika**. Genel bütçe daha kısaysa küçük olan geçerlidir.
- `runOpenCode` içinde **4 dakikalık sessizlik watchdog’u** vardır. Süreç bu süre boyunca çıktı vermezse `executor.stop()` çağrılır ve Türkçe hata üretilir; takılı sunucu/watch turları kapatılır.
- Tur sırasında 30 saniyede bir “OpenCode çalışıyor · süre · son adım” günlüğü yazılır ve `onProgress` ile görev ilerlemesi %25–55 aralığında güncellenir.
- `step_start`, `step_finish`, `tool_use` olayları görünür biçimde günlüğe yazılır. `bash` için komutun ilk satırı (en fazla 140 karakter), dosya araçları için proje içi göreli yol gösterilir; `Store.redact` token benzeri değerleri maskeler.
- `controller.ts` build turu başlarken “ECHO DIRECTOR · OpenCode geliştirme turu” kaydı atar, tur bitince “Proje kontrolleri devralıyor” kaydıyla kontrollere geçer. `src/simple-app.tsx` Aktif işlem panelinde model, ilerleme çubuğu, son adım ve seçili OpenCode modelinin proje içinde sınırlı çalıştığı bilgisini gösterir.
- `tests/opencode.test.ts` yirmi bir testle izinleri, `--auto` davranışını, süreç ortamına aktarılan yapılandırmayı, Echo Director sözleşmesini, adım/kabuk komutu günlüklerini, ilerleme bildirimini, sessizlik watchdog’unu, 15/8 dakikalık tur sınırını, 402 bakiye mesajını, süreç ortamına sağlayıcı anahtarı eklenmediğini, gerçek jeton bildirimini, dakikalık/günlük kota sınıflandırmasını, `--session` ile oturum sürdürmeyi, olaylardan oturum kimliği yakalamayı ve sağlayıcı yeniden denemelerinin Türkçe günlüğe yazılmasını doğrular.

### Ücretsiz katman hız sınırları

`src/model-rate-limits.ts` sağlayıcı önekinden bağımsız model ailesi eşlemesini, kayan dakika penceresini ve kota sınıflandırmasını tanımlar.

| Model ailesi | RPM | TPM | RPD |
|---|---|---|---|
| Gemini 3.5 Flash Lite | 15 | 250.000 | 500 |
| Gemini 3.8 Flash | 5 | 250.000 | 20 |
| Gemini 4 Hydrogen | 5 | 250.000 | 20 |
| Gemini 3.1 Flash Lite | 15 | 250.000 | 500 |

- Eşleme `google/gemini-3.8-flash` ve `opencode/gemini-3.8-flash` gibi önekleri aynı aileye indirger; tabloda olmayan modeller sınırsız sayılır.
- `rateWaitMs` kayan 60 saniyelik pencerede RPM ve TPM dolmak üzereyse yeni turun ne kadar bekleyeceğini hesaplar. Tur başına ayrılacak istek sayısı da verilir (build 10, plan 6); böylece OpenCode’nun tur içindeki çok sayıda adımı RPM’i tur ortasında doldurmaz. Tek bir tur TPM sınırından büyükse bekleme uygulanmaz; kararı sağlayıcı verir.
- `quotaPause` sağlayıcı hatasını `minute`, `day` veya `unknown` olarak sınıflandırır. `retryDelay`/`Retry-After` ve “Please retry in Xs” biçimi en az 1, en çok 120 saniye olacak şekilde okunur; günlük sınır ve sıfır kota beklemesiz durdurulur.
- `runOpenCode`, `step_finish` olayındaki `part.tokens` alanından gerçek jetonu (`input + output + reasoning + cache.read`) hesaplar ve `onUsage` ile bildirir. Tur tamamlandıysa aynı turda görülen dakikalık kota hatası sonucu ezmez.
- `runOpenCode`, olaylardaki `sessionID` alanını yakalar ve `--session` ile aynı OpenCode oturumunu sürdürür. Sürdürülen turda kısa devam istemi ve “önceden okunan dosyaları tekrar yükleme” notu gönderilir; sağlayıcının kendi yeniden denemeleri Türkçe günlüğe yazılır. Kota hatası ham sağlayıcı ayrıntısını `detail` alanında teşhis için taşır.
- `controller.ts` tur başına jetonu temkinli tahmin eder (yaklaşık 3,5 karakter/jeton + 8.192 çıktı rezervi), bekleme süresini görev süresine ekler ve dakikalık sınırda aynı oturumu sürdürerek turu en çok 20 kez dener. Her yeniden denemede sağlayıcının süresi, pencerenin boşalması ve en az 62 saniyelik tam dakika penceresi birlikte beklenir. Kota nedeniyle toplam bekleme 20 dakikayı aşarsa hata mevcut bekleme akışına bırakılır. Başarısız isteğin jetonu da pencereye yazılır.
- Otomatik geliştirme paneli seçili modelin sınırlarını “Ücretsiz katman · X RPM · Y TPM · Z RPD” satırıyla gösterir; tabloda olmayan modellerde satır çıkmaz.
- Bekleme sırasında iptal; kapanış, epoch değişimi, tur sahipliğinin kaybı ve planlama turunda `paused` durumuyla denetlenir. İlerleme ve görev korunur.

### Proje başına kalıcı OpenCode oturumu

`electron/opencode-session.ts` oturum kaydını yönetir; `controller.ts` her turda bu kaydı kullanır.

- `State.openCodeSessions` anahtarı proje yolunun `memoryKey` değeridir. Kayıt `{id, projectPath, model, title?, createdAt, updatedAt, turns}` alanlarını taşır; anahtar, mesaj içeriği veya kimlik bilgisi saklamaz.
- Aynı projede planlama (`plan`) ve geliştirme (`build`) turları aynı `ses_...` kimliğini `--session` ile sürdürür. Tur başarıyla bitince `turns` artar ve `updatedAt` yenilenir.
- İlk turda OpenCode olaylarından yakalanan oturum kimliği `onSession` ile kaydedilir. Farklı bir kimlik gelirse kayıt yeni oturum olarak başlar; böylece bozulan veya dışarıdan değiştirilen oturum sessizce karışmaz.
- Yeni proje farklı `memoryKey` kullandığı için kendi oturumunu açar; projeler arasında bağlam taşınmaz.
- **Yeni sohbet başlat** yalnız seçili projenin kaydını siler, diğer projelerin oturumlarına dokunmaz. Çalışma sürerken (`activeId` veya kilit) reddedilir.
- Panel `openCodeSession()` ile yerel kaydı ve `opencode session list --format json` çıktısını birleştirir. CLI okunamazsa yerel kayıt gösterilir; hata turu durdurmaz.
- Oturum kimliği renderer’a yalnız `OpenCodeSessionView` içinde gider; token veya anahtar içermez.

### OpenCode sağlayıcı yönetimi

`electron/opencode-providers.ts` OpenCode’un yerel API’sini kullanır; TUI açılmaz. Arayüz **Gelişmiş ayarlar → Sağlayıcılar** bölümündedir.

- `opencode api integration.list` ile entegrasyon kataloğu okunur. Yalnız API anahtarı (`key`) kabul eden veya zaten bağlı sağlayıcılar listelenir; yalnız OAuth kullanan ve bağlantısı olmayan sağlayıcılar gizlenir.
- Görünüm yalnız sağlayıcı kimliği/adı, yöntem türleri ve bağlı kimlik bilgisinin kimliği/etiketi ile sınırlıdır. Katalogdaki ek alanlar ve olası anahtar değerleri renderer’a taşınmaz; test bunu doğrular.
- Bağlantı ekleme `POST /api/integration/{integrationID}/connect/key` gövdesiyle (`{key,label?}`) yapılır. Sağlayıcı ve kimlik bilgisi kimlikleri katı bir `^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$` kalıbıyla doğrulanır.
- Anahtar yalnız istek gövdesinde OpenCode’a gider. Echo Director anahtarı state’e, günlüğe, dosyaya veya renderer state’ine yazmaz; form `useRef` ile okunur ve gönderimden sonra alan temizlenir.
- Hata metni iletilmeden önce sağlayıcı anahtarı ve `Bearer`, `sk-...`, JWT gibi bilinen kalıplar `[REDACTED]` ile temizlenir.
- Bağlı kimlik bilgisi `opencode auth logout <provider> <credentialId>` ile kaldırılır; anahtar değeri okunmaz.
- Bağlantı ekleme/kaldırma sonrası model listesi `providerRevision` ile yenilenir. Artık `google/*`, `opencode/*` ve `openrouter/*` modelleri aynı listede görünür; sağlayıcı önekine göre gizleme yoktur.

### Zorla kapatma onayı

Otomatik geliştirme turları, uygulamayı derleme öncesinde veya doğrulama sonunda durdururken bazen süreçler normal kapanış bildirmez. Önceki akışta `approveProcessForce` her zaman kullanıcı penceresi açıyordu; kullanıcı izlemediğinde model bu pencereyi tıklayamadığı için tur kilitleniyordu.

- `ProcessSupervisor.stop(approve?)` artık çağrı başına onay alabilir. Varsayılan kullanıcı penceresi korunur; verilen onay yalnız o durdurma çağrısı için geçerlidir.
- `ProjectRunner.start(...,taskId?)` başlattığı süreçlere görev kimliğini yazar; `prepareForBuild(project,approveForce?)` ve `stop(approveForce?)` bu onayı `ProcessSupervisor`’a iletir.
- `ProjectRunner` yalnız kendi yönettiği, kimliği doğrulanmış süreçleri raporlar (`ownedProcesses`). `ProcessSupervisor.stop` zorla kapatmadan önce PID, başlangıç zamanı ve çalıştırılabilir yolu yeniden doğrular; onaydan sonra beliren yeni alt süreçleri veya yeniden kullanılmış PID’leri kapatmaz.
- `electron/project-stop-approval.ts` kapsamları tanımlar: `approveManagedProcesses` yalnız süpervizörün doğrulanmış hedefleri için onay verir (derleme öncesi ve web doğrulama temizliği); `turnProcessesApproval(session,taskId)` yalnız bu görev ve oturumun süreçlerini onaylar (modelin `project_stop` aracı); `approveValidationProcesses` yalnız `validation` servisine ait derleme/test alt süreçlerini onaylar.
- `LocalExecutor` artık onay geri çağrısı verilmediğinde `approveValidationProcesses` kullanır. Zaman aşımına uğrayan veya kapanışta alt süreç bırakan build/test komutları bu yüzden kullanıcı penceresinde beklemez.
- `directorForceApproval(state,prompt)` otomatik kayıt `paused` değilken (`planning`, `running`, `awaiting`, `credits`, `completed`, `blocked` vb.) ve tüm hedefler `validation` süreçleriyse onay penceresini atlar. Otomatik kayıt yokken yalnız iş akışı `Idle`/`Paused` dışındaysa atlar. Uygulama boştayken (`paused`, `Idle`) kullanıcının gördüğü onay penceresi korunur. `main.ts` bu sarmalayıcıyı `manager.approveProcessForce` ve `ProjectRunner` varsayılan onayı olarak kullanır.
- `project_stop` aracına `force` parametresi eklendi. İlk çağrı onay vermez; normal kapanış doğrulanamazsa Türkçe hata modeli `force:true` ile yeniden çağırmaya yönlendirir. `force:true` yalnız `session` ve `taskId` eşleşen süreçleri kapatır; başka oturum veya görev süreçleri otomatik onaylanmaz.
- `web-delivery.ts` doğrulama sonrası temizlikte aynı onayı kullanır ve başlattığı oturuma görev kimliğini geçirir. Kullanıcının arayüzden yaptığı **Durdur** çağrısı uygulama boştayken normal onay penceresini korur.

### Canlı doğrulama

Gerçek OpenCode CLI (`opencode v2.2.6`) ve gerçek `opencode/big-pickle` modeliyle, Echo Director’ın kendi derlenmiş `runOpenCode` fonksiyonu üzerinden yapıldı:

- **build ajanı:** `target.txt` dosyasını okudu, kabuk komutu çalıştırdı ve dosyayı düzenledi; içerik `ALPHA` → `ALPHA BETA` oldu. Başka dosya oluşturulmadı.
- **plan ajanı:** aynı model yalnızca okuma yaptı; dosyayı değiştirmedi ve `--auto` almadı.
- **gizli dosya sınırı:** build ajanı `.env` okumayı denedi ve `permission.rejected — Permission denied: read` yanıtını aldı; içerik döndürülmedi. Bu, `--auto` açıkken de geçerliydi.
- **sınırlı tur:** aynı build ajanı `target.txt` dosyasını okudu, `ALPHA` → `ALPHA BETA` yaptı, değişen dosyayı ve doğrulamayı raporladı ve 11 saniyede durdu. Ek dosya oluşturmadı; tur sonunda süreç kendiliğinden kapandı.

Bu doğrulama ChatGPT Plan yolunu kullanmadı; ayrı bir sağlayıcıdır ve mevcut plan sohbetinin salt okunur sınırlarını değiştirmez.

## 6. Store geçişi

- `settings.chatProvider`: `chatgpt` | `codex` | `chatgpt-plan`.
- `chat` mesajlarına `source`, `status`, `refs`, `model` alanları eklendi.
- `chatSessions`: proje anahtarı → `{threadId, model?, updatedAt}`. Token içermez.
- `openCodeSessions`: proje anahtarı → `{id, projectPath, model?, title?, createdAt, updatedAt, turns}`. API anahtarı veya mesaj içermez; bozuk kayıt şema tarafından reddedilir.
- `initialState()` artık `chat: []` ve `chatSessions: {}` ile başlar.
- Eski mesajlarda yeni alanların bulunmaması geçerlidir; okuma sırasında varsayılan davranış uygulanır.
- Eksik `chatProvider` güvenli varsayılan `chatgpt` olur; şema dışı sağlayıcı değeri kabul edilmez.
- Bozuk ana `state.json` varsa `.bak` yedeğinden kurtarılır; ana dosya ancak yedek başarıyla okunduktan sonra değiştirilir.
- İki dosya da bozuksa hata verilir ve iki dosya da olduğu gibi korunur.
- Eski görevler, sohbetler, ayarlar ve seçili fikirler korunur.

## 7. Arayüz

- Uygulama içi sohbet ekranı (`src/discussion-panel.tsx`) ve “Fikir & sohbet” gezinme öğesi kaldırıldı. RunnerPanel’deki “Hatayı sohbete taşı” düğmesi ve `onDiscuss` prop’u da kaldırıldı.
- Ana dashboard’da sohbet sütununun boş bıraktığı alan kapatıldı; `.dashboard-automation` varsayılan olarak tam genişliğe alındı (`grid-column:1/-1`) ve geniş ekran grid’i sohbet sütunu olmadan yeniden düzenlendi.
- `src/opencode-settings.tsx` iki bağımsız bileşene ayrıldı:
  - **OpenCodeSessionSettings** (Otomatik geliştirme → Model ayarları): aktif oturum kimliği, model, tur sayısı, son güncelleme; “aynı sohbet sürüyor” / “ilk tur yeni oturum açar” durumu; **Yeni sohbet başlat**; isteğe bağlı CLI oturum listesi.
  - **OpenCodeProviders** (Gelişmiş ayarlar → Sağlayıcılar): sağlayıcı arama, bağlı kimlik bilgileri ve **Kaldır**, seçili sağlayıcı için parola alanlı **API anahtarı ekle** formu ve etiket.
- Sağlayıcı bağlantısı eklenince/kaldırılınca `providerRevision` artırılır; `AutomaticPanel` model listesini `[data.project.path, modelRevision]` ile yeniler.
- Anahtar formu ilk görünümde kapalıdır; parola alanı React state’ine bağlanmaz. Bağlantı ekleme/kaldırma sonrası model listesi kendiliğinden yenilenir.
- Geliştirmeye eklenen fikirler paneli korunur; çalıştırma hatalarından `queueRunErrors()` ve kayıtlı fikirlerden `planChatIdeas()` akışı sürer.
- Model listesi yüklenirken/hata/boş durumları ayrı `role=status` satırlarıyla bildirilir.

## 8. Testler

Tam takım (sohbet arayüzü kaldırıldıktan sonra):

```text
Test Files  59 passed (59)
Tests       490 passed (490)
```

- Bu güncellemeyle **13** test eklendi:
  - `tests/opencode-session.test.ts`: 5 — aynı projede oturum sürdürme ve tur sayacı, yeni projede ayrı oturum, yalnız hedef projeyi sıfırlama, farklı kimlikte yeni kayıt, eşleşmeyen tur kimliğini saymama.
  - `tests/opencode-providers.test.ts`: 6 — katalog süzme, OAuth-only gizleme, ek alan/anahtar sızdırmama, hata metni redaksiyonu, geçersiz kimlik ve boş/aşırı uzun anahtar reddi.
  - `tests/store-migration-v05.test.ts`: 2 — OpenCode oturum kaydının kalıcılığı ve bozuk kaydın reddi.
- `tests/automatic-model.test.ts` güncellenen davranışa uyarlandı: anahtar formunun ilk görünümde kapalı olması, anahtarın Echo Director’da saklanmadığı, sağlayıcı anahtarının OpenCode’a eklendiği ve **OpenRouter dahil her `sağlayıcı/model` kimliğinin model listesinde kaldığı** doğrulanıyor. Test zayıflatılmadı; yalnız değişen beklenti güncellendi.

- v0.5 kapsamında eklenen testler: **110**
  - `tests/chatgpt-auth.test.ts`: 17
  - `tests/chatgpt-chat.test.ts`: 13
  - `tests/readonly-analysis.test.ts`: 11
  - `tests/store-migration-v05.test.ts`: 12
  - `tests/chatgpt-plan-project.test.ts`: 6
  - `tests/opencode.test.ts`: 21
  - `tests/automatic-model.test.ts`: 5
  - `tests/model-rate-limits.test.ts`: 16
  - `tests/project-stop-approval.test.ts`: 6
- OpenCode testleri: build ajanının proje içi okuma-yazma izinlerini, plan ajanının salt okunur kalmasını ve `--auto` almamasını, sürece aktarılan `OPENCODE_CONFIG_CONTENT` yapılandırmasını, süreç ortamına sağlayıcı anahtarı eklenmediğini, 402 bakiyesinin Türkçe model seçimi mesajına çevrilmesini, gerçek jeton bildirimini, dakikalık/günlük kota ayrımını, `--session` ile oturum sürdürmeyi, oturum kimliği yakalamayı, sağlayıcı yeniden denemelerinin Türkçe günlüğe yazılmasını ve kota hatasının ham ayrıntıyı taşımasını doğrular.
- Hız sınırı testleri: model ailesi eşlemesini, kayan pencerede RPM/TPM beklemesini, tur başına istek rezervini, TPM'den büyük tek turun beklemesiz bırakılmasını, `retryDelay` ve “Please retry in Xs” okumasını, günlük sınırın beklemesiz durdurulmasını ve paneldeki ücretsiz katman satırını doğrular.
- Yeniden bağlanma düzeltmesiyle 4 test eklendi: `willRetry` hatasının turu kesmemesi, limit/401 mesajlarının Türkçeleşmesi, token sızdırmaması ve `willRetry: false` hatasının turu bitirmesi.
- Başlatma düzeltmesiyle 2 test eklendi: boş proje yolu taşıyan eski hafıza kaydının uygulamayı kilitlememesi/korunması ve dolu yollu yabancı bir kaydın hâlâ reddedilmesi.
- Zorla kapatma düzeltmesiyle 9 test eklendi: görev/oturum kapsamlı onayın yalnız eşleşen süreçleri kabul etmesi, eksik kimlikte onay vermemesi, süpervizörün çağrı başına onayı kullanıp kullanıcı penceresini atlaması, derleme öncesi durdurmanın görev süreçlerini kapatabilmesi, doğrulama alt süreçlerinin onay penceresi olmadan kapatılması ve otomatik geliştirme sırasında yönetilen süreçlerin onaysız kapatılıp uygulama boştayken onay penceresinin korunması.
- İlgisiz hiçbir Vitest testi silinmedi veya zayıflatılmadı. Yalnız kaldırılan “Gemini 2.5 seçimini 3.5’e çevir” özelliğinin testi (`tests/opencode-retired-model.test.ts`) kaldırıldı; `tests/chat-ideas.test.ts` dahil diğer fikir seçimi testleri geçmeye devam ediyor. Kaldırılan sohbet arayüzüne ait tek smoke dosyası `scripts/smoke-discussion.mjs` oldu; yerine kalan fikir panelini doğrulayan `scripts/smoke-chat-ideas.mjs` yeniden yazıldı.
- Testlerde gerçek ChatGPT hesabı veya gerçek model çağrısı kullanılmadı; sahte OAuth/JWKS/app-server olayları kullanıldı.

Kapsanan başlıca davranışlar:

- PKCE S256, resmî yetkilendirme parametreleri, `state`/`nonce`, dinamik kayıt ve `oaiapp_...` kalıcılığı.
- JWT imza/issuer/audience/exp/nonce doğrulaması ve hatalı token reddi.
- Token içermeyen durum çıktısı, izin reddi, istemci kimliği uyuşmazlığı.
- Refresh, geçersiz refresh’te oturum kapatma, çıkışta token temizliği.
- Model listesi süzme ve model seçimi doğrulaması.
- `planEnvironment` ile yalnızca yeni `ACCESS_TOKEN` bırakılması.
- Canlı delta, Durdur, kesilmiş/başarısız tur, token yenilemede süreç yeniden başlatma + `thread/resume`.
- `willRetry` yeniden bağlanma bildirimi, Türkçe limit/401/429 hata eşlemesi ve `willRetry: false` ile tur sonlandırma.
- Kayıp thread, yabancı thread olayları, onay isteklerinin reddi, eşzamanlı tur engeli, bağlantı kopması.
- README’siz kaynak bulma, hassas/ikili/sembolik dosya reddi, SHA256, bütçe ve kırpma, uydurulmuş referans reddi.
- Store geçişi ve bozuk dosya kurtarma.
- Proje değişiminde geçmiş/kaynak/oturum izolasyonu ve tamamlanan yanıtın fikir olarak seçilmesi.

## 9. Derleme ve smoke

Derleme:

```text
1593 modules transformed
dist/index.html                 0.57 kB
dist/assets/index-BjtbJlF0.css 66.26 kB (gzip 14.78 kB)
dist/assets/index-DJqgnXbz.js 329.89 kB (gzip 100.19 kB)
```

`npx tsc -p tsconfig.json --noEmit` ve `npm run build` (tsc + vite + electron tsc) temiz geçti. Sohbet arayüzü kaldırıldığı için JavaScript paketi önceki `1595 modül / index-CTniUnjJ.js 350.16 kB` ölçümünden küçüldü; CSS boyutu değişmedi.

Düzeltme sırasında smoke, arayüzde gerçek bir çalışma zamanı hatası yakaladı: `simple-app.tsx` içindeki `liveChanges` durumu, `data` yüklenmeden önceki erken `return` sonrasında tanımlıydı. Bu, React’in “render sırasında daha fazla hook” hatasına (#310) ve boş “Arayüz görüntülenemedi” ekranına yol açıyordu. Hook, koşullu dönüşün üstüne taşındı; derleme ve smoke yeniden geçti. Hata gizlenmedi.

### Başlatma hatası düzeltmesi

Paketlenmiş uygulama belirli bir çalışma dizininden açıldığında `Error: Proje hafızası farklı bir klasöre ait.` hatasıyla kapanıyordu. Kök neden:

- Eski bir sürüm, proje yolu henüz seçilmemişken boş `projectPath` değerine sahip varsayılan bir hafıza kaydı oluşturmuştu.
- `projectKey('')` boş yolu çalışma dizinine çevirdiği için bu kaydın klasör anahtarı, uygulamanın açıldığı klasöre göre değişiyordu.
- `readProject`, boş yollu bu kaydı sahiplik ihlali sayıp hata atıyor ve tek bir eski kayıt yüzünden tüm uygulama açılmıyordu.

Düzeltme:

- Boş `projectPath` artık sahiplik iddiası sayılmaz. Kayıt silinmez, bulunduğu klasörde olduğu gibi korunur.
- Dolu yollu bir kayıt farklı klasöre aitse katı denetim sürer; yabancı veri sessizce karıştırılmaz.
- İki regresyon testi eklendi: boş yollu kayıt başlatmayı engellemez ve korunur; dolu yollu yabancı kayıt reddedilir.

Doğrulama:

- Gerçek kullanıcı verisinin kopyasıyla `Store` açıldı: 65 görev, 4 proje hafızası ve 21 sohbet mesajı yüklendi.
- Paketlenmiş EXE, daha önce hataya yol açan `PRIVATE_LOCAL_PATH` çalışma dizininden başlatıldı; pencere açıldı ve yanıt verdi.
- `runtime-events.jsonl` içinde yeni `startup-failed` kaydı oluşmadı; `renderer-errors.log` dosyasına yeni hata yazılmadı. Dosyadaki eski React #310 kayıtları geçmiş kanıt olarak korunmuştur.
- Boş yollu eski hafıza kaydı (`fb4a0dbb…`, `updatedAt=2026-11-09T01:23:10.987Z`) ve açıklaması doğrulama sonrasında da aynen duruyor.

### Geçen smoke’lar

```text
npm run smoke:v05
PASS dashboard: full-width roadmap and work areas, 1440/1000/800 layouts, no overflow, sidebar focus/navigation, history/settings and no renderer errors. No model calls.
PASS: queued development ideas panel, persisted selection removal and no renderer errors. No AI calls or source edits.
PASS real Electron runner: HTTP/PID, byte range, private files, interactive preview, browser console, restart, error-to-development-idea, live Node Inspector attachment, real desktop window process, structured port conflict queued without stderr and owned shutdown. No model calls.
PASS ChatGPT Plan backend and local API: consent, encrypted key, chat during validation, cached analysis and invalidation after a source edit. No paid model calls.
```

- Güncel smoke zinciri `smoke-dashboard` → `smoke-chat-ideas` → `smoke-runner` → `smoke-chatgpt-plan` olarak geçti. Kaldırılan sohbet arayüzünü sınayan `smoke-discussion.mjs` silindi; onun yerine kalan “Geliştirmeye eklenen fikirler” paneli ve çalıştırma hatasından fikir oluşturma akışı doğrulanıyor.
- `npm run smoke:packaged:v05` güncel kaynakla yeniden paketleme yapılmadığı için çalıştırılmadı. `release\ECHO-DIRECTOR-0.5.0` eski derlemeyi içerir; paketlenmiş smoke ancak yeniden paketleme ve kullanıcı verisi taşıma onayından sonra anlamlıdır.
- Smoke’un geçici kopyası, yolun herhangi bir yerindeki `.echo-director` klasörünü dışlar; gerçek kullanıcı verisi ve proje bağlantıları kopyalanmaz.

- Smoke’lar gerçek ChatGPT/Codex modeli çağırmadı ve gerçek OAuth girişi yapmadı.
- Snapshot içinde `access_token`, `refresh_token`, `id_token`, `Bearer ` veya `oaiapp_` bulunmadığı doğrulandı.
- `GAME_PATH` (`D:\ChatGPT\chatgptRules\echo-depths`) envanter SHA256 değeri smoke öncesi/sonrası aynı kaldı:
  `4f3e7540704868535d4fa28dc8d3b20398bc0901da5976a3941e60e77aa64a54`

### Çalıştırma profiliyle gerçek uygulama doğrulaması

Echo Director’ın kendi **Çalıştır & debug** profili kullanıldı:

- Profil: `echo-director · masaüstü`, komut: `npm run start`.
- Durum `running`, mesaj “Uygulama çalışıyor. Süreçler ve bağlantılar doğrulandı.”, PID canlı doğrulandı; ardından profil durduruldu.
- Günlükte yalnızca Electron `safeStorage` kullanımdan kaldırma uyarıları görüldü; yeni hata oluşmadı.

### Bilinen başarısız / uyumsuz kontrol

`npm run smoke` hâlâ `scripts/smoke-v03.mjs` dosyasını çağırır. Bu betik 0.3 sürümünün tek ekran düzenini hedefler ve güncel arayüzle uyumsuzdur. Mevcut durumda ilk aşamada şu hatayla durur:

```text
locator.waitFor: Error: strict mode violation:
getByRole('button', { name: 'Gelişmiş ayarlar', exact: true }) resolved to 2 elements
```

İki düğme vardır: kenar çubuğundaki **Gelişmiş ayarlar** ve alt bilgideki **Gelişmiş ayarlar**. Betikte yalnızca seçici düzeltilse bile, 1000×750 çözünürlükte tüm temel kontrollerin tek ekranda görünmesini bekleyen ikinci kontrol güncel uzun panel düzeniyle uyuşmadığı için başarısız olur. Bu betik v0.5 doğrulamasının parçası değildir ve değiştirilmemiştir; v0.5 için yeni smoke paketi eklenmiştir. Eski betik ileride güncellenmek veya emekliye ayrılmak üzere bilinçli olarak olduğu gibi bırakılmıştır.

## 10. Windows paketi

- **Önemli:** Aşağıdaki paket, sohbet arayüzü kaldırılmadan önce üretilmiştir. `release\ECHO-DIRECTOR-0.5.0` mevcut kaynak kodu (sohbet ekranının kaldırılması, sağlayıcıların Gelişmiş ayarlar altına taşınması ve yeni build) içermez. Yeniden paketleme kullanıcı onayı ve kullanıcı verisi taşıma planı gerektirir; bu raporda yapılmadı.
- Paket: `release\ECHO-DIRECTOR-0.5.0\ECHO DIRECTOR.exe`
- `package.json` sürümü: `0.5.0`
- Paket içi `resources/app/package.json` sürümü: `0.5.0`
- Paket tarihi: **14 Kasım 2026**; proje başına OpenCode oturumu ve sağlayıcı anahtarı yönetimi dahil (sohbet arayüzü kaldırılmadan önceki derleme).
- Uygulama paketi (kullanıcı verisi ve `.self-heal` hariç; junction hedefleri izlenmeden, EXE ve `repair-source` dahil): **211.715.483 bayt** (10.063 dosya)
- Kullanıcı verisi (`.echo-director`): **21.156.250 bayt** (267 dosya)
- Kendi kendini onarma kayıtları (`.self-heal`): **1.162 bayt** (3 dosya)
- `resources/app` toplamı (kullanıcı verisi dahil): **232.872.895 bayt** (10.333 dosya)
- Release toplamı (EXE ve Electron çalışma zamanı dahil): **606.973.559 bayt** (10.407 dosya)
- EXE boyutu: 249.788.928 bayt
- Not: Önceki rapordaki 34.457 dosyalık `.echo-director` ve 6.028 dosyalık `.self-heal` sayıları junction hedeflerini de izliyordu. Bu pakette junction taraması **0** bağlantı ve **0** kırık bağlantı buldu; gerçek kullanıcı verisi yukarıdaki dosya sayılarıdır. Dış proje klasörleri pakete kopyalanmadı.
- Paketteki `dist-electron/electron/opencode-session.js` SHA256: `B1AA1197DF9E1EEF0E0B939DA3C8BBA26ABADA3CB7A724CC2FE35DEF2B8A8FA1` (proje başına oturum kaydı).
- Paketteki `dist-electron/electron/opencode-providers.js` SHA256: `85DA637297A0BCBDDA44F8C85E71AE18329D8DAA79AA98C5119D57BD4E8A1A01` (katalog süzme ve anahtar redaksiyonu).
- Paketteki `dist-electron/electron/controller.js` SHA256: `657D40084FD5916514571E3287A770F5CE3B32BEA6485620727B7E8384197AFE`; `project-one.js` `C1DFEE45C026AEB7412E0A8FB60032B833E774C7A595947257A9B83EB90A7717`.
- Paketteki `dist-electron/electron/opencode.js` SHA256: `3F9637C7B95F5247695067109FDE69B9C1E5DFD1B8633932D422CB075DA2DDA4`.
- Paketteki `dist-electron/src/model-rate-limits.js` SHA256: `9205398A41553FC9D97503228EF70DD685CAF616347BFC6AA67F79BC4B39F235`.
- Paketteki zorla kapatma dosyaları değişmedi: `project-stop-approval.js` `3E0C454642B44B66A5479F83372D1D07B225A8FD54178AB4F3C07E2A3BE5DFF9`, `local-executor.js` `8EB4ABE9371B056735C5DB63CA7063F57DDF5779D48490D630CD36E29F8B3460`, `process-supervisor.js` `8BE611C503E4B2D87AA0449B4B23C3A17CB0C41757E31E84F8F63A57E2A01367`, `project-runner.js` `5623F58F00F450768C05A5A8400A237F636D397356A762AEBBCB696D59FFAF97`, `web-delivery.js` `928299E95A76AA96885A9B2938B6801D3040345D118506DFDF33373B201C8788`. Yeni IPC yönlendirmelerini taşıyan `main.js` SHA256: `CEAFAEF5344EAD60A0CBABD4CF17182B0691EFBD5AA5D7B4AA7873B791B047E0`.
- Paketteki `dist/assets/index-CTniUnjJ.js` SHA256: `5CCE4DA803458CEBB33D9B4EB89D9D65D2C7350A803704F8B6C73D754CA233FC`; `index-BjtbJlF0.css` `14298E273923DB0BC69C88557A0FCE04160E8DB92AA2904F1C52DF6CC835787C`. Bu, paketteki eski derlemedir; güncel kaynak koddan üretilen JavaScript `index-DJqgnXbz.js` olacaktır. Eski pakette oturum bölümü ile sağlayıcı formu **Model ayarları** altındaydı; güncel kodda sağlayıcılar **Gelişmiş ayarlar → Sağlayıcılar** altındadır.
- Bu paket; proje başına kalıcı OpenCode oturumunu, aynı projede planlama/geliştirme turlarının aynı `--session` kimliğini sürdürmesini, yeni projede ayrı oturum açılmasını ve Echo Director içinden OpenCode sağlayıcı anahtarı ekleme/kaldırmayı içeriyordu. Anahtar yalnız OpenCode yerel API’sine iletilir; Echo Director state, günlük veya renderer state’inde tutulmaz. Sohbet arayüzünün kaldırıldığı güncel kodu içermez.
- Paketleme betiği mevcut klasörü ezmez; yeni klasör oluşturur.
- Bu paketleme, sohbet arayüzü kaldırılmadan önce yapıldı. Yeniden paketleme sırasında açık Echo Director oturumu kapatıldı; çalışan paket yoktu. Eski v0.5 klasörü `release\ECHO-DIRECTOR-0.5.0-previous` olarak yeniden adlandırıldı; yeni paket üretildikten sonra `.echo-director` ve `.self-heal` aynı diskte yeni klasöre taşındı, veri kopyalanmadı. Taşıma sonrası junction taraması 0 kırık bağlantı verdi. Yedek klasör, veri taşıma ve `npm run smoke:packaged:v05` doğrulamasından sonra kaldırıldı; geri dönüş gerekmedi.
- Taşınan veri, geçici bir kopya üzerinde `Store` ile açılarak doğrulandı: 33 görev, 2 proje hafızası, `google/gemini-3.1-flash-lite` seçili model ve `openCodeSessions: {}` varsayılanı yüklendi; eski görevler korundu.
- `chatgpt-plan\host.json` SHA256: `06069A9BEB40F730068B477198ACFB74F5408360786BA960CC8AFC1795E9677C`.
- `chatgpt-plan\credentials.bin` SHA256: `2735A0F17EFDD1CD73D98970615B41AB7243E82AACF2222ECCE8ECFDF99E8747`.
- `data\state.json` SHA256: `7B2FD085054FFA3051EFAA95BC8EF5D433306B8BACFC3120B0B6D81AF59F6B1A`. Bu değer kullanıcı verisinin paketleme anındaki durumudur; paketleme sırasında elle değiştirilmedi.
- `release\ECHO-DIRECTOR-0.4.0` korunuyor; silinmedi.
- Release içindeki gerçek `.echo-director` verisi kullanıcı hesabına aittir; smoke artığı değildir.
- Paketlenmiş smoke, gerçek `.echo-director` verisini geçici kopyaya almaz; böylece kimlik bilgileri ve proje bağlantıları smoke klasörüne sızmaz. Smoke kopyası, yeni paketteki gerçek `.self-heal` junction’larını da dışlar; test zayıflatılmadı, yalnızca gerçek kullanıcı verisinin geçici kopyaya taşınması engellendi.
- `npm run smoke:packaged:v05` paketleme anındaki derlemeyle geçti: ChatGPT Plan paneli açıldı, hesap/onay kapıları korundu, token alanı görünmedi, renderer hatası oluşmadı; kimlik veya model çağrısı yapılmadı. Güncel kaynak koduyla yeniden paketleme yapılmadığı için bu sonuç yeni arayüzü kapsamaz.

## 11. Gerçek hesapla doğrulama durumu

Bu doğrulamalar sohbet arayüzü kaldırılmadan önce yapılmıştır. ChatGPT Plan arka ucu ve mevcut kayıtlar korunur; güncel arayüzde yeni sohbet başlatılacak bir ekran yoktur.

Gerçek hesapla doğrulananlar:

1. “Sign in with ChatGPT” akışıyla giriş ve yerel callback tamamlandı.
2. Paket içinde `chatgpt-plan\credentials.bin` ve `host.json` oluştu; token dosyası `safeStorage`/DPAPI ile şifreli.
3. Hesap bağlı, plan izni var ve model listesi alındı.
4. Gerçek sohbet isteği sunucuya ulaştı.

Henüz doğrulanamayanlar:

1. Gerçek plan modeli yanıtı. Hesap “Subscription Sharing” kullanım limitine ulaştığı için yanıt alınamadı; limit sıfırlanınca yeniden denenmelidir.
2. Gerçek token yenileme, hesap değiştirme ve uzak iptal.
3. Uygulama yeniden açıldığında DPAPI token dosyasının okunması.
4. OpenAI uç noktalarının ileride değişmesi durumunda akışın uyumu.

Bu maddeler kullanıcı etkileşimi (tarayıcıda giriş/izin) gerektirir. Otomatik testlerde sahte sunucular kullanıldı; testler gerçek model çağrısı yapmadı.

OpenCode/Big Pickle canlı doğrulaması gerçek CLI ve gerçek model ile yapıldı; ChatGPT Plan hesabı, tokenları veya salt okunur sohbet yolu kullanılmadı. Sohbet arayüzü kaldırıldığı için Plan sohbetinin gerçek model yanıtı artık kullanıcı arayüzünden doğrulanamaz; arka uç testi sahte sunucularla sürer.

## 12. Bilinmeyenler ve sınırlar

- ChatGPT Plan kotası bu bağlantıdan kesin olarak okunamaz; uygulama yüzde/sayı uydurmaz.
- Limit dolduğunda otomatik ücretli yola geçiş yoktur.
- Plan sohbeti `CODEX_HOME` ortam değişkenini korur; uygulama kodu mevcut Codex kimlik dosyalarını okumaz/yazmaz, ancak CLI’nin kendi yerel davranışı bu raporun kapsamı dışındadır.
- Gerçek model yanıtı ve gerçek plan izni olmadan “tamamlandı” sonucu üretilmez.
- Legacy `smoke-v03.mjs` başarısızdır; yukarıda açıklandı.
- OpenCode geliştirme erişimi için yerel OpenCode CLI ve OpenCode’da bağlı bir sağlayıcı gerekir; CLI veya sağlayıcı yoksa tur açık hata verir.
- Build ajanında `bash` açıktır. `external_directory`, `task`, `*.env`, `*.env.*` ve `**/auth.json` sert izinlerle engellenir; ancak commit/push/yayınlama yalnızca görev talimatıyla yasaklanır, izin katmanında ayrıca kilitlenmez.
- OpenCode model kullanım hakkı OpenCode hesabına/sağlayıcı kotasına bağlıdır; uygulama kalan kotayı okuyamaz. Echo Director sağlayıcı anahtarını kendi deposunda saklamaz veya göstermez; **Gelişmiş ayarlar → Sağlayıcılar** formu anahtarı doğrudan OpenCode’un yerel API’sine iletir ve bağlantı OpenCode’un kendi kimlik deposunda kalır. Anahtarın geçerliliği ancak model turu çalıştığında doğrulanır.
- Uygulama içi sohbet ekranı kaldırıldı. ChatGPT Plan arka uç kodu, `sendChat`/`chatSessions` kayıtları ve mevcut fikirler korunur; renderer’dan yeni sohbet başlatılamaz.
- Değişiklikler commit edilmedi ve GitHub’a gönderilmedi.

## 13. Yeniden üretme komutları

```powershell
npx tsc -p tsconfig.json --noEmit
npx tsc -p tsconfig.electron.json --noEmit
npx vitest run tests/opencode.test.ts tests/automatic-model.test.ts tests/opencode-session.test.ts tests/opencode-providers.test.ts tests/store-migration-v05.test.ts
npm test
npm run build
npm run smoke:v05
npm run package
npm run smoke:packaged:v05
```

Not: `scripts/package.mjs` aynı ada sahip klasör varsa durur; varsayılan ad zaman damgalıdır. Yeni klasör doğrulandıktan sonra `release\ECHO-DIRECTOR-0.5.0` olarak yeniden adlandırılabilir. Yeniden paketlemeden önce yalnızca kendi ürettiğiniz v0.5 klasörünü kaldırın; eski sürüm klasörlerini silmeyin. Paket içindeki `.echo-director` gerçek kullanıcı verisi içerebilir; silmeden önce aynı diskte geçici bir klasöre taşıyın ve yeni paket üretildikten sonra geri koyun.

## 14. Değişen ve eklenen dosyalar

Eklenenler:

- `electron/chatgpt-auth.ts`
- `electron/chatgpt-chat.ts`
- `electron/readonly-analysis.ts`
- `tests/chatgpt-auth.test.ts`
- `tests/chatgpt-chat.test.ts`
- `tests/readonly-analysis.test.ts`
- `tests/store-migration-v05.test.ts`
- `tests/chatgpt-plan-project.test.ts`
- `tests/automatic-model.test.ts`
- `src/model-rate-limits.ts`
- `tests/model-rate-limits.test.ts`
- `electron/project-stop-approval.ts`
- `tests/project-stop-approval.test.ts`
- `electron/opencode-session.ts`
- `electron/opencode-providers.ts`
- `src/opencode-settings.tsx`
- `tests/opencode-session.test.ts`
- `tests/opencode-providers.test.ts`
- `tests/opencode.test.ts` yirmi bir testle izinleri, `--auto` davranışını, süreç ortamına aktarılan yapılandırmayı, Echo Director sözleşmesini, adım/kabuk komutu günlüklerini, ilerleme bildirimini, sessizlik watchdog’unu, 15/8 dakikalık tur sınırını, 402 bakiye mesajını, süreç ortamına sağlayıcı anahtarı eklenmediğini, gerçek jeton bildirimini, dakikalık/günlük kota sınıflandırmasını, `--session` ile oturum sürdürmeyi, olaylardan oturum kimliği yakalamayı ve sağlayıcı yeniden denemelerinin Türkçe günlüğe yazılmasını doğrular.
- `scripts/smoke-chatgpt-plan.mjs`
- `scripts/smoke-packaged-v05.mjs`
- `KULLANIM-v0.5.md`
- `RAPOR-v0.5.0.md`

Güncellenenler:

- `src/shared.ts`
- `src/simple-app.tsx`
- `src/automatic-panel.tsx`
- `src/runner-panel.tsx`
- `src/opencode-settings.tsx`
- `src/simple.css`
- `src/development-quota.ts`
- `src/analysis-providers.ts`
- `electron/main.ts`
- `electron/opencode.ts`
- `electron/controller.ts`
- `electron/preload.cts`
- `electron/project-one.ts`
- `electron/api-discussion.ts`
- `electron/store.ts`
- `electron/rpc.ts`
- `electron/background-work.ts`
- `electron/process-supervisor.ts`
- `electron/project-runner.ts`
- `electron/local-executor.ts`
- `electron/web-delivery.ts`
- `tests/process-supervisor.test.ts`
- `tests/project-runner.test.ts`
- `tests/local-executor.test.ts`
- `tests/automatic-model.test.ts`
- `tests/automatic.test.ts`
- `src/dashboard.css`
- `scripts/smoke-dashboard.mjs`
- `scripts/smoke-runner.mjs`
- `scripts/smoke-chat-ideas.mjs`
- `scripts/smoke-chatgpt-plan.mjs`
- `scripts/smoke-packaged-v05.mjs`
- `package.json`
- `package-lock.json`

Kaldırılanlar:

- `src/discussion-panel.tsx` — uygulama içi sohbet ekranı ve “Fikir & sohbet” gezinme öğesi kaldırıldı.
- `scripts/smoke-discussion.mjs` — tamamen kaldırılan sohbet arayüzünü test ediyordu; yerine kalan fikir panelini doğrulayan `scripts/smoke-chat-ideas.mjs` yeniden yazıldı.
- `electron/gemini-development-quota.ts` — Gemini 2.5 → 3.5 model eşlemesine bağlı eski kota köprüsü kaldırıldı; model kimlikleri artık olduğu gibi OpenCode’a iletilir.
- `tests/opencode-retired-model.test.ts` — yalnız kaldırılan Gemini 2.5 → 3.5 otomatik eşleme özelliğini sınıyordu; ilgisiz testlere dokunulmadı.
- Sağlayıcıya özel kota köprüsü ve model gruplama/taşıma yardımcısı; tüm modeller artık tek OpenCode listesinden seçilir. Sağlayıcı önekine göre model süzme kaldırıldı; OpenRouter modelleri de listelenir.

## 15. Sonuç

v0.5.0 hedefi kod, test ve derleme düzeyinde tamamlandı. Yeniden bağlanma/limit, başlatma, OpenCode/Big Pickle izinleri, 402 bakiye, oturum sürdürme ve zorla kapatma onayı düzeltildikten sonra otomatik doğrulama 59 dosyada 490/490 test ile geçti. Tüm yapay zekâ modelleri tek OpenCode model listesi üzerinden seçilir; sağlayıcıya özel kota veya model taşıma akışı yoktur. Sağlayıcı önekine göre süzme kaldırıldı: OpenRouter dahil her `sağlayıcı/model` kimliği geliştirme listesinde görünür, `gemini-3.1-flash-lite` `google/gemini-3.1-flash-lite` olarak listelenir ve geçersiz kayıtlı model `opencode/big-pickle` varsayılanına döner. Uygulama içi “Director ile sohbet” ekranı, gezinme öğesi, sohbet yolu seçimi ve analiz kısayolları kaldırıldı; çalıştırma hataları “Hataları geliştirmeye ekle” ile fikirlere, oradan da plan akışına taşınmaya devam eder. Otomatik geliştirme artık proje başına kalıcı ve sürekli bir OpenCode oturumu olarak ilerler: planlama ve geliştirme turları aynı `ses_...` oturumunu `--session` ile sürdürür, her proje kendi oturumunu açar ve **Yeni sohbet başlat** yalnız o projenin kaydını sıfırlar. Model ayarları bölümünde aktif oturum kimliği, model, tur sayısı, son güncelleme ve OpenCode CLI oturum listesi görünür. OpenCode sağlayıcı anahtarları **Gelişmiş ayarlar → Sağlayıcılar** üzerinden aranıp eklenebilir ve kaldırılabilir; anahtar yalnız OpenCode’un yerel API’sine iletilir, Echo Director’ın state, günlük veya renderer deposuna yazılmaz ve hata metinlerinde maskelenir. OpenCode Console bakiyesi bittiğinde 402 yanıtı ham JSON yerine Türkçe yönlendirme olarak gösterilir. Gerçek OpenCode CLI ve Big Pickle ile build ajanı okuma-yazma, plan ajanı salt okunur ve `.env` reddi canlı doğrulandı. Seçili OpenCode modeli her turda Echo Director içinde olduğunu ve iş bitince duracağını bildiren sözleşmeyi aldı; 15/8 dakikalık tur sınırı, 4 dakikalık sessizlik watchdog’u ve canlı adım/komut günlükleri eklendi. Gerçek Big Pickle turu `target.txt` dosyasını düzenleyip 11 saniyede durdu ve ek dosya oluşturmadı. Otomatik geliştirme artık derleme öncesinde yönetilen uygulamayı zorla kapatırken kullanıcı penceresinde kilitlenmiyor; doğrulama komutlarının bıraktığı alt süreçler ve otomatik geliştirme sırasındaki yönetilen süreçler Director tarafından onay penceresi açılmadan kapatılıyor, onay penceresi yalnız uygulama boştayken korunuyor; geliştirme modeli kendi oturumunu `project_stop` aracında `force:true` ile kapatabiliyor ve bu onay yalnız görev/oturum kimliği doğrulanmış süreçleri kapsıyor. Windows paketi bu arayüz güncellemesinden önce üretildi. Bu raporun ardından aynı kaynak kodu 0.6.0 olarak paketlendi ve 0.5.0 kullanıcı verisi korunarak yeni pakete kopyalandı; ayrıntılar `RAPOR-v0.6.0.md` içindedir. Gerçek ChatGPT hesabıyla uçtan uca yanıt doğrulaması sohbet arayüzü kaldırılmadan önce de hesabın “Subscription Sharing” kullanım limiti nedeniyle tamamlanamamıştı; güncel arayüzde sohbet ekranı bulunmadığı için bu doğrulama artık uygulama içinden yapılamaz. Başarısız legacy smoke gizlenmedi. Değişiklikler kullanıcı izni olmadan commit edilmedi veya yayınlanmadı.
