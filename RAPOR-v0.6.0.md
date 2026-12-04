# ECHO DIRECTOR v0.6.0 — Windows paketi

Sürüm raporu · **14 Kasım 2026**, Europe/Istanbul

v0.6.0, v0.5.0 raporundaki OpenCode model ve sağlayıcı özelliklerini içeren ilk Windows paketidir. Uygulama kodunda yeni bir özellik değişikliği yapılmadı; 0.5.0 kaynak kodu sürüm 0.6.0 olarak derlendi, paketlendi ve kullanıcı verisi korunarak yeni klasöre taşındı. `Start-Echo-Director.cmd` artık `release` altındaki en güncel sürüm klasörünü bulup açar.

## 1. Paket

- Paket: `release\ECHO-DIRECTOR-0.6.0\ECHO DIRECTOR.exe`
- `package.json` sürümü: `0.6.0`
- Paket içi `resources/app/package.json` sürümü: `0.6.0`
- Electron: `45.2.1`
- Paket tarihi: **14 Kasım 2026**
- Release toplamı (EXE ve Electron çalışma zamanı dahil): **607.215.361 bayt** (10.414 dosya)
- `resources/app` toplamı (kullanıcı verisi dahil): **233.113.320 bayt** (10.340 dosya)
- Uygulama paketi (`.echo-director` ve `.self-heal` hariç): **211.953.366 bayt** (10.070 dosya)
- EXE boyutu: **249.788.928 bayt**
- Kullanıcı verisi (`.echo-director`): **21.158.792 bayt** (267 dosya)
- Kendi kendini onarma kayıtları (`.self-heal`): **1.162 bayt** (3 dosya)
- Junction taraması: **0** bağlantı, **0** kırık bağlantı.

## 2. Kullanıcı verisi ve eski sürümler

- 0.5.0 paketindeki `.echo-director` ve `.self-heal` klasörleri 0.6.0 paketine **kopyalandı**; kaynak klasörler silinmedi.
- Kopyalama `robocopy /E /COPY:DAT` ile yapıldı; dosya zaman damgaları korundu.
- `.echo-director`: 267 dosya / 21.158.792 bayt; `.self-heal`: 3 dosya / 1.162 bayt. Kaynak ve hedef boyutları birebir aynı.
- `resources\app\.echo-director\data\state.json` SHA256 iki tarafta da `9E68607985EBC5DF0C9064956058450DF3B6977D5E02A38FD4A95B55E3263731`.
- `release\ECHO-DIRECTOR-0.4.0` ve `release\ECHO-DIRECTOR-0.5.0` olduğu gibi korunuyor.
- Kopyalama sonrasında 0.6.0 paketinde 267 veri dosyası ve 3 kendi kendini onarma dosyası doğrulandı.
- Kopyalanan veri geçici bir klasörde `Store` ile açıldı: **33 görev**, seçili model `google/deep-research-preview-04-2026`, `workflow.phase=Failed`, `automatic.phase=blocked` yüklendi. Gerçek paket verisi bu doğrulama sırasında değiştirilmedi.
- Paketlenmiş smoke, gerçek `.echo-director` ve `.self-heal` verisini geçici kopyaya almaz.

## 3. Başlatıcı

`Start-Echo-Director.cmd` artık sabit bir sürüm yoluna bağlı değil:

1. `scripts\find-latest-release.ps1` çalıştırılır.
2. `release\ECHO-DIRECTOR-*` klasörleri sürüm numarasına göre azalan sıralanır.
3. İçinde `ECHO DIRECTOR.exe` bulunan en güncel klasör seçilir.
4. Seçilen EXE ayrı bir pencerede başlatılır.
5. Hiç release yoksa eski davranış korunarak geliştirme derlemesi (`node_modules\electron\dist\electron.exe .`) açılır.

Doğrulama: `find-latest-release.ps1` çıktısı `PRIVATE_LOCAL_PATH\release\ECHO-DIRECTOR-0.6.0` döndü.

## 4. Derleme

```text
1593 modules transformed
dist/index.html                 0.57 kB
dist/assets/index-DVNyXIWf.css 66.23 kB (gzip 14.77 kB)
dist/assets/index-BRpVtveS.js  329.89 kB (gzip 99.92 kB)
```

Paketteki dosyalar:

- `dist/assets/index-BRpVtveS.js` SHA256: `28179A75F5316442CC1ED346E4D33DE9F94CD3B00205FAC18E59A1BBF5F8B59A`
- `dist/assets/index-DVNyXIWf.css` SHA256: `81643E7B2F36778A50D94BDD4E922E0DD5077AEBEFE853BA7D701CA5F44780D2`
- `dist-electron/electron/opencode.js` SHA256: `C4D88D625B58DFFC461B761544EC5DBDDA21B5730E96C40C27DFE276C5E18067`
- `dist-electron/electron/main.js` SHA256: `CEAFAEF5344EAD60A0CBABD4CF17182B0691EFBD5AA5D7B4AA7873B791B047E0`

`npm run build` (tsc + vite + electron tsc) temiz geçti.

## 5. Doğrulama

- `npm.cmd test`: **59 dosya / 490 test geçti**.
- `npm.cmd run smoke:v06`: dashboard, geliştirmeye eklenen fikirler, gerçek Electron çalıştırma akışı ve ChatGPT Plan yerel API arka ucu geçti.
- `npm.cmd run smoke:packaged:v06`: `release\ECHO-DIRECTOR-0.6.0\ECHO DIRECTOR.exe` geçici kopyada açıldı; dashboard yüklendi, “Fikir & sohbet” gezinmesinin bulunmadığı doğrulandı, **Gelişmiş ayarlar → Sağlayıcılar** bölümü açıldı, token alanı görünmedi, renderer hatası oluşmadı; kimlik veya model çağrısı yapılmadı.
- Paketlenmiş smoke sırasında snapshot içinde `access_token`, `refresh_token`, `id_token`, `Bearer ` veya `oaiapp_` bulunmadığı doğrulandı.
- `npx.cmd tsc -p tsconfig.json --noEmit`: temiz.

## 6. Korunanlar ve sınırlar

- Uygulama özellikleri v0.5.0 raporundaki gibidir: tüm modeller OpenCode üzerinden, sağlayıcı önekine göre süzme yok, OpenRouter görünür, sohbet arayüzü kaldırılmış, sağlayıcılar **Gelişmiş ayarlar → Sağlayıcılar** altında.
- `release\ECHO-DIRECTOR-0.4.0`, `release\ECHO-DIRECTOR-0.5.0` ve 0.5.0 kullanıcı verisi silinmedi.
- 0.6.0 paketi kullanıcı verisinin bir kopyasını taşır. 0.5.0 ayrıca açılırsa kendi verisiyle çalışmaya devam eder; iki kurulumun verisi zamanla ayrışabilir.
- `Start-Echo-Director.cmd` Windows PowerShell gerektirir. Release klasörü repo dışına taşınırsa EXE doğrudan açılmalıdır.
- Değişiklikler kullanıcı izni olmadan commit edilmedi veya yayınlanmadı.
