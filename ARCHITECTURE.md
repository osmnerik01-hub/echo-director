# v0.3.0 — Project One

`SimpleApp` tek ekranı sunar. Ana süreçte `ProjectOne`, çalışan `Controller` motorunu genişletir. Yeni rol koordinasyonu eski çalışma kopyası, test motoru, kayıt ve izin profillerini değiştirmek yerine kullanır.

DirectorRunner, aynı yerel Codex app-server üzerinde READ_PROFILE ile planlama ve sonuç değerlendirmesi yapar. Developer WRITE_PROFILE ile izole kopyayı düzenler. `outputSchema` ve katı Zod şemaları model çıktısını sınırlar. Roller ve düzeltmeler ardışıktır; son Director kararı deterministik test/kapsam engellerini aşamaz. REVISE en fazla üç onaylı düzeltme turuna dönebilir.

ProjectOne durum makinesi kalıcıdır. Proje hafızası kaynak hash'leri ve provenans taşır; doğru bir alıntı bile model yorumunu doğrulanmış gerçeğe dönüştürmez. Simülasyon, aynı plan/karar sözleşmelerini kullanır ancak gerçek RPC, Git ve kaynak yazma işlemlerine girmez. Kayıtları ayrıca işaretlenir.

Gerçek yazma için proje kökünde HEAD ve ayrı güvenli kontrol noktası gerekir. İlk commit yalnızca kullanıcı onayıyla, sır/üretilmiş dosyalar hariç mevcut kaynaklar üzerinden oluşturulabilir; hazır kullanıcı indeksi otomatik değiştirilmez. Kod aktarımı önceki hash/çakışma/ayrı onay mekanizmasını kullanır.

Aşağıdaki bölümler önceki sürümlerin mimari kaydıdır.

---

# v0.2.0 mimari güncellemesi

Etkin tasarım: `Controller` yaşam döngüsünü, `workspace.ts` izole kopya/kapsam/diff/uygulama güvenliğini, `git.ts` depo incelemesi ve ayrı kontrol noktasını, `pipeline.ts` doğrulanmış test planı ve değerlendirmeyi yönetir. `Manager` bağlantı ve olay altyapısıdır. React yalnızca dar, göndericisi doğrulanan preload IPC arayüzünü kullanır.

Codex app-server, yalnızca alt sürecin belleğinde tanımlanan `echo_director_v2_read`, `echo_director_v2_write` ve yerel Chromium ağı için `echo_director_v2_test` adlandırılmış izin profilleriyle çalışır. Initialize experimentalApi opt-in gereklidir. Thread/turn için `permissions` ve tam bir runtimeWorkspaceRoots listesi, yerel komutlar için `permissionProfile` kullanılır; eski sandboxPolicy alanına güvenilmez. Windows MXC açıkça seçilir. Kullanıcı Codex yapılandırması diskte değiştirilmez.

Her görev başlangıcında, yalnızca uygulama test alanında, yazma ve salt okunur profillerin gerçek dosya erişimi sınanır. Başarısızlıkta model çağrısı yapılmaz. Test/build de aynı izin profili altında command/exec ile çalışır. Model/build profillerinde ağ kapalıdır. Chromium için ayrı echo_director_v2_test profili yerel döngü ağına izin verir; uzak alan adları izin listesinde değildir. Harici araçlar, hooks, goals ve alt ajanlar kapalıdır. MCP envanteri hem thread öncesinde hem thread içinde denetlenir. Ek yetki talepleri onaylanmaz.

Yazma görevi kaynak klasörde çalışmaz: açık onayla ayrılmış çalışma kopyasını düzenler. Asıl projeye aktarım ayrı onaylıdır; içerik özetleri ve kullanıcı dosyası çakışmaları yeniden doğrulanır. Silme/geniş dosya grubu için ikinci onay vardır. Baseline Git deposu ve apply-journal.json kurtarmayı destekler; otomatik geri alma yoktur.

Task.phase ilerleme aşamasını, Task.results her test/düzeltme sonucunu, Task.review yönetici değerlendirmesini, State.creditWait süreyle sınırlı geri çekilmeyi saklar. Kredi kontrolü yeni model çağrısı yapmaz. En fazla üç otomatik düzeltme ve tek görev kilidi ana süreçte uygulanır. Zamanlayıcılar kapanışta iptal edilir; süreç ağacı sonlandırılır.

Aşağıdaki bölüm v0.1 tasarımının tarihsel kaydıdır; v0.2 ayrıntıları için RAPOR-v0.2.0.md ve README.md geçerlidir.

---

# ECHO DIRECTOR — İlk sürüm mimarisi

- React + Vite: altı ekran, görev kuyruğu, canlı günlük, onay penceresi ve güvenlik ayarları.
- Electron main: doğrulanan dar IPC yüzeyi, kalıcı görev deposu, Codex süreç yaşam döngüsü. Renderer Node veya dosya sistemine erişemez; contextIsolation ve sandbox açıktır.
- Resmî `codex app-server`: stdio JSON-RPC; initialize → account/read → thread/start → turn/start; canlı bildirimler, turn/interrupt ve kullanıcıya yönlendirilen onaylar.
- Kimlik doğrulama CLI tarafından yönetilir. Uygulama auth.json veya oturum belirteçlerini okumaz; API anahtarı istemez. Gerekirse resmî account/login/start ChatGPT tarayıcı akışı kullanılır.
- Depolama: yalnızca echo-director/.echo-director/state.json, atomik dosya değiştirme ve yedek kopya. Çalışmakta olan görevler yeniden açılışta Paused olur; kendiliğinden başlamaz.
- İlk sürüm SALT OKUNURDUR: oyun dosyalarında geliştirme/değişiklik yapmaz. Yazma ve sandbox dışına çıkma onayları verilemez. Onay talebi beklerken görev Waiting for Approval olur; kullanıcı reddedebilir veya durdurabilir. Bu karar güvenli bir ilk temel sağlar; izole çalışma kopyasına kontrollü yazma sonraki sürüme bırakılır.
- Her görev için Electron'un yerel onay diyaloğu gerekir. Tek görev, otomatik döngü kapalı, otomatik tekrar kapalı; gelecekteki düzeltmeler için üst sınır 3.
- Limitler resmî account/rateLimits/read/updated ve yapılandırılmış görev hatalarından izlenir. Limit bilinmiyorsa veya doluysa başlatma kapalıdır; yenileme kullanıcı tarafından yapılır. Belirli bir kredi bakiyesi varmış gibi gösterilmez.
- MCP/eklenti araçları kalıtım yoluyla sandbox dışında çalışabileceği için proje görevleri başlamadan önce yapılandırılmış MCP araçları kontrol edilir; varsa bu ilk sürüm görevi engeller. Kullanıcı yapılandırması değiştirilmez.

Resmî belgeler (1 Kasım 2026):
- https://learn.chatgpt.com/docs/codex-sdk
- https://learn.chatgpt.com/docs/app-server
- https://learn.chatgpt.com/docs/auth

SDK incelendi; ürün içi onay istekleri ve kesme kontrolü için resmî CLI app-server protokolü seçildi. Protokol alanları ayrıca kurulu CLI'nin generate-ts çıktısıyla doğrulanır.
