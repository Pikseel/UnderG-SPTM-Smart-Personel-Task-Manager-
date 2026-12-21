# SPTM çalıştırma ve doğrulama

## Yerel HTTPS

Normal Docker kurulumu için [kurulum rehberini](SETUP.md) izleyin. HTTPS denemesinde proje kökünde aşağıdaki komutu kullanın.

```sh
docker compose -f compose.yaml -f compose.https.yaml up --build -d --wait
```

Web ve API aynı `https://localhost:8443` kaynağını kullanır. Google OAuth ayarlarına bu adresi ekleyin. Caddy yerel sertifika üretir. Bu sertifika internette geçerli değildir. Sertifika doğrulamasını kapatmayın. Gerekirse bu kurulumun açık kök sertifikasını `docker compose -f compose.yaml -f compose.https.yaml cp tls:/data/caddy/pki/authorities/local/root.crt ./sptm-local.crt` ile alın ve yalnızca ilgili test istemcisine tanıtın. Özel anahtarı paylaşmayın. Sistem genelinde güven değişikliği yapılmaz.

HTTP geliştirme ortamına dönmek için önce `docker compose -f compose.yaml -f compose.https.yaml down`, ardından `docker compose up -d --wait` çalıştırın. Birimleri koruyun. Yerel geliştirme sunucusunu internete açmayın.

## Üretim derlemesi

Node.js 22 ile `npm ci`, `npm run db:generate`, `npm run typecheck`, `npm test` ve `npm run build` çalıştırın. Migration için hedef veritabanını doğruladıktan sonra `npm run db:migrate` kullanın. API'yi `npm start` ile tek kalıcı Node sürecinde çalıştırın. `apps/web/dist` statik dosyalarını ve `/api/*` için ters vekili aynı HTTPS alan adına bağlayın. `WEB_ORIGIN` ve Google'ın izinli kaynağı aynı adres olmalıdır. Üretimde `OWNER_EMAIL`, `SESSION_SECRET` ve `DATA_KEY` zorunlu kurulum değerleridir. Tarayıcı paketine yalnızca açık Google istemci kimliği girer.

## Android

Android Studio'da Android SDK 36, platform araçları, gerekli NDK ve CMake bileşenleri ile uyumlu bir JDK kurun. `JAVA_HOME` için JDK 17 veya 21, `ANDROID_HOME` için SDK dizinini kullanın. Android'de Web OAuth kimliğine ek olarak `com.underg.sptm` paket adı ve derlemeyi imzalayan sertifikanın SHA-1 parmak izi için Android OAuth istemcisi tanımlayın. Üretim derlemesinde `EXPO_PUBLIC_API_URL` HTTPS üzerinden `/api` ile bitmelidir.

Windows PowerShell ile geliştirme APK'sı için proje kökünde çalıştırın.

```powershell
npm ci
npm exec -w @sptm/mobile -- expo prebuild --platform android --no-install
.\ops\android-debug.ps1
```

Komut emülatör için `x86_64` APK üretir, imzayı, paket adını ve işlemci mimarisini denetler. Windows'taki uzun yol sorununu önlemek için boş bir sürücü harfini geçici olarak proje köküne bağlar. İşlem bitince eşlemeyi kaldırır. Önceden üretilen dosyayı denetlemek için `.\ops\android-debug.ps1 -VerifyOnly`, ARM64 telefon için derlemek üzere `.\ops\android-debug.ps1 -Architecture arm64-v8a` kullanın. İki derleme aynı çıktı dosyasına yazılır.

### Google ile Android girişi

1. [Google Cloud istemcileri](https://console.cloud.google.com/auth/clients) sayfasında Web istemcisiyle aynı projeyi seçin. Android kaydı yoksa **Create client → Android** seçin.
2. Komutun yazdırdığı paket adını ve [imza sertifikasının SHA-1 değerini](https://developers.google.com/android/guides/client-auth) kullanın. Farklı bir imza anahtarı kullanan ekip üyeleri kendi sertifikalarıyla kayıt oluşturmalıdır.
3. API'deki `GOOGLE_CLIENT_ID` ve mobildeki `EXPO_PUBLIC_GOOGLE_CLIENT_ID` alanlarında aynı **Web** istemci kimliğini koruyun. Android kaydı uygulamanın paketini ve imzasını tanımlar. Uygulamaya istemci sırrı eklemeyin.
4. Google projesi test modundaysa hesabı test kullanıcılarına ekleyin. Aynı veritabanına bağlanan Android ve web istemcilerinde aynı Google hesabını kullanın. Farklı bilgisayarlarda bağımsız veritabanlarının sahipleri ayrı olabilir.

Çıktı `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` yolundadır. Geliştirme APK'sı Metro gerektirir. USB üzerinden `adb reverse tcp:8081 tcp:8081` ve API için `adb reverse tcp:3000 tcp:3000` kullanabilirsiniz. `npm run android -w @sptm/mobile` ile bağlı cihazda çalıştırın. Teslim APK'sı için ayrı imza anahtarı ve kalıcı HTTPS adresiyle Android Studio'nun imzalı APK üretme akışını kullanın. Gizli anahtarlar repoya girmez. `npm run bundle:android` yalnız JavaScript paketini sınar.

## Şifreli yedek ve geri yükleme

Kök dizindeki `node ops/backup.mjs verify` komutu Compose veritabanının özel biçimli bir dökümünü bellekte şifreler. Tek kullanımlık anahtarla çözüp yeni bir test veritabanında geri yükler. Tabloları kontrol ettikten sonra test veritabanını kaldırır. Canlı kayıtları değiştirmez.

Kalıcı yedekler için 32 rastgele bayttan oluşan ayrı bir anahtarı 64 hex karakter olarak `BACKUP_KEY` ortam değişkenine bir gizli değer yöneticisinden sağlayın. `BACKUP_KEY` ve metin alanlarının `DATA_KEY` anahtarı farklıdır. İkisini de veritabanından ve yedek arşivinden ayrı koruyun. Docker'da otomatik üretilen veri anahtarı `fieldkeys` birimindeki `data.key` dosyasıdır. Bu anahtar korunmadan başka bir sunucuda kişisel metinler okunamaz.

- `node ops/backup.mjs save <yeni-dosya.sptmbak>` var olan dosyanın üzerine yazmaz.
- `node ops/backup.mjs restore <dosya.sptmbak>` doğrulanmış dökümü yeni, rastgele adlandırılan bir veritabanına açar. Komutun gösterdiği veritabanında kayıtları ve özgün veri anahtarıyla içerik erişimini doğrulayın. Bu işlem aktif veritabanını değiştirmez.
- Araç kişisel kullanım için bellekte çalışır. Sıkıştırılmış döküm sınırı 256 MiB'dir. Sunucuda haftalık görev için çalışma dizinini proje kökü yapın, tarihli şifreli çıktıyı sunucu dışı depoya yazın. Son dört haftalık kopyayı saklayın ve 28 gününe ulaşan kopyaları kaldırın. Harici depolama ve zamanlama bu yerel denemede kurulmadı.

## Bağımlılıklar

[Bağımlılık listesi](dependencies.tsv) npm kilit dosyasındaki sürümleri ve beyan edilen lisansları içerir. İsteğe bağlı platform paketleri dahildir. `node ops/inventory.mjs` ile yeniden üretilebilir. Yerel kurulum ayrıca Node.js 22, PostgreSQL 16, Docker Compose ve isteğe bağlı Caddy 2 kullanır. Android yerel bağımlılıklarını derleme ortamında `:app:dependencies` Gradle göreviyle kontrol edin.
