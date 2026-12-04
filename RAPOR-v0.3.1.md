# ECHO DIRECTOR v0.3.1 — Başlangıç hatası düzeltmesi

`Director için harici araçlar engellendi.` hatasının nedeni, Codex masaüstüne ait MCP araçlarının genel envanterde bulunmasının tüm görevleri engellemesiydi. Bilgisayarda `codex_app`, `cua_repl` ve `node_repl` kayıtları tespit edildi. Araçların bulunması, Director'ın bunları kullanacağı anlamına gelmez.

Director, salt okunur görevler ve onaylı Developer görevleri artık yeni oturuma özel yapılandırmayla bu araçları kapatır. Eklentiden gelen sunucuların üst eklentisi, bağımsız sunucuların kendi kaydı kapatılır. Kullanıcının genel Codex yapılandırması değiştirilmez. Oturumdaki envanter yeniden doğrulanır; etkin sunucu, araç veya kaynak kalırsa model turu gönderilmez. Sayfalanmış envanter de kontrol edilir.

## Doğrulama

- 126 otomatik test başarılı.
- TypeScript ve production build başarılı.
- Resmî Codex CLI ile gerçek, geçici bir oturumda araç izolasyonu doğrulandı; `turn/start` ve model çağrısı yapılmadı. Bir denemede `thread/start` zaman aşımı görüldü; sonraki deneme başarılı oldu. Bağlantı zaman aşımında güvenlik sınırları gevşetilmez.
- v0.3.1 Windows paketi açıldı; 1000×750 ve 1366×768 arayüz kontrolleri, simülasyonlar ve yeniden başlatma kontrolü geçti. Renderer hatası yok.
- ECHO DEPTHS kaynak özeti değişmedi: `c195606cc62ebfe79992b02f003e6e4b2f6a870d975649da74ce92c436bedac2` (252 dosya).
- Gerçek geliştirme görevi başlatılmadı. Görev başlangıcı ve kod uygulama onayları korunuyor. Kimlik bilgileri okunmadı veya kopyalanmadı.

## Açılış

Mevcut `release/ECHO-DIRECTOR-0.3.0/ECHO DIRECTOR.exe` uygulamasının kod dosyaları v0.3.1'e güncellendi. Görev kayıtlarının güncelleme öncesi ve sonrası dosya özetleri aynı. Önceki uygulama kodunun yedeği `artifacts/pre-0.3.1-app-1793536201671` altında. Açık uygulamayı kapatıp aynı EXE'yi yeniden açın; ekranda v0.3.1 görünmeli. Ardından geliştirmeyi başlatıp salt okunur analiz onayını verebilirsiniz.

Yeni ve bağımsız paket: `release/ECHO-DIRECTOR-0.3.1/ECHO DIRECTOR.exe`. Bu paketin kendi veri dizini vardır; eski geçmişi otomatik taşımaz.

Protokol ve oturuma özel yapılandırma için resmî belgeler: [App server](https://learn.chatgpt.com/docs/app-server), [Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference).
