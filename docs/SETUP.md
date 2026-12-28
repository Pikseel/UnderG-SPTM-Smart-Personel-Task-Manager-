# SPTM geliştirme ortamı

## İlk kurulum

Git ve Docker Compose v2 içeren Docker Desktop yeterli. Windows'ta Linux konteynerlerini kullanın ve Docker motorunun açılmasını bekleyin. Depoyu zaten klonladıysanız Docker dosyalarını içeren dalın kök klasöründe yalnızca son komutu çalıştırın.

```sh
git clone --branch main https://github.com/Pikseel/UnderG-SPTM-Smart-Personel-Task-Manager-.git sptm
cd sptm
docker compose up --build -d --wait
```

Tarayıcıda [http://localhost:5173](http://localhost:5173) adresini açın. İlk çalıştırma internet gerektirir. Docker bağımlılıkları kurar, PostgreSQL'i başlatır ve Prisma migration'larını uygular. API hazır olunca web başlar. Her ekip üyesi kendi veritabanında çalışır. Bilgisayarlar arasında kayıtlar paylaşılmaz.

| Servis | Yerel adres | Kontrol |
|---|---|---|
| Web | http://localhost:5173 | Giriş ekranı |
| Express | http://localhost:3000/api/session | Oturumsuz istek 401 döner |
| PostgreSQL 16 | 127.0.0.1, port 55432 | Veritabanı ve kullanıcı adı `sptm` |

Tüm portlar yalnızca bu bilgisayara açılır. Web, `/api` isteklerini Docker ağındaki Express servisine iletir. API ile veritabanı aynı ağda `db:5432` üzerinden haberleşir.

## Google ile oturum açma

Servisleri başlatmak için `.env` gerekmez. Gerçek giriş için ekipten Google **Web OAuth istemci kimliğini** alın. Bu kimlik tek başına Google hesabına erişim vermez. OAuth yapılandırmasında izin verilen JavaScript kaynağına `http://localhost:5173` eklenmelidir.

1. Proje kökünde `.env` yoksa `.env.example` dosyasını `.env` adıyla kopyalayın. Mevcut dosyanızı koruyun.
2. `GOOGLE_CLIENT_ID` alanına Web istemci kimliğini, `OWNER_EMAIL` alanına kendi Google e-posta adresinizi yazın. Oturum açma için OAuth istemci sırrı gerekmez.
3. `docker compose up -d --wait` çalıştırıp sayfayı yenileyin. İlk yetkili Google hesabı yerel veritabanının sahibi olur. Sonradan `OWNER_EMAIL` alanını değiştirmek mevcut sahibin kimliğini değiştirmez.
4. İsterseniz girişten sonra `docker compose exec api npm run db:seed` ile Ev ve Okul bağlamlarını oluşturabilirsiniz.

Boş `SESSION_SECRET` için API konteyneri her başlangıçta rastgele bir anahtar üretir. Yeniden başlatmada oturumu korumak için `docker compose exec api openssl rand -hex 48` çıktısını yalnızca kendi `.env` dosyanızdaki `SESSION_SECRET` alanına yazın. Gerçek anahtarları ve `.env` dosyanızı paylaşmayın.

## Takvim ve bildirim anahtarları (isteğe bağlı)

Bu alanlar boşken uygulama normal çalışır. Takvim ekranı ilgili bölümün yapılandırılmadığını söyler. Değerleri yalnızca kendi `.env` dosyanıza yazın, sonra `docker compose up -d --wait` çalıştırın.

| Alan | Kaynak | Ne sağlar |
|---|---|---|
| `GOOGLE_CLIENT_SECRET` | Aynı Web OAuth istemcisinin sırrı | Google Calendar bağlantısı |
| `FCM_SERVICE_ACCOUNT` | Firebase servis hesabı JSON'u, tek satır base64 | Sunucudan bildirim gönderimi |
| `FIREBASE_WEB_CONFIG` | Firebase web uygulamasının yapılandırması, tek tırnak içinde tek satır JSON | Tarayıcıda bildirim izni |
| `FIREBASE_VAPID_KEY` | Firebase Cloud Messaging web push sertifikası (ortak anahtar) | Tarayıcıda bildirim izni |

Google Cloud projesinde Calendar API açık olmalı, OAuth izin ekranına `calendar.events` kapsamı ve test kullanıcısı olarak hesap sahibi eklenmelidir. Android bildirimleri için Firebase'den indirilen `google-services.json` dosyasını `apps/mobile/` klasörüne koyup uygulamayı yeniden derleyin. Bu dosya Git'e girmez.

## Ekip çalışması

Yeni geliştirme dalınızı güncel `main` üzerinden açın. Dal adları ve sorumluluklar [uygulama planında](../IMPLEMENTATION_PLAN.md) yer alır. Kendi dalınıza geçtikten sonra takım arkadaşlarınızın farklı dallardaki değişikliklerini almak için o dalı ayrıca birleştirmeniz gerekir. `git pull --ff-only` yalnızca takip ettiğiniz dalı günceller.

```sh
git switch main
git pull --ff-only
docker compose up --build -d --wait
docker compose ps
```

API ve web kaynakları ile ortak paketlerdeki değişiklikler geliştirme konteynerlerine bağlanır. Docker Desktop dosya değişikliğini iletmezse `docker compose restart api web` kullanın. Bağımlılık, Dockerfile, Prisma şeması veya migration değişince yeniden `--build` çalıştırın. Şema değişikliğine ilgili migration dosyasını da ekleyin.

| İşlem | Komut |
|---|---|
| Logları izle | `docker compose logs -f api web` |
| API testlerini çalıştır | `docker compose exec -e SPTM_TEST_DB=1 api npm test` |
| Migration durumunu kontrol et | `docker compose exec api npx prisma migrate status` |
| Verileri koruyarak durdur | `docker compose down` |
| Tekrar aç | `docker compose up -d --wait` |

PostgreSQL testleri geçici bir şema oluşturur ve iş bitince yalnızca bu şemayı kaldırır. Uygulama verisi `pgdata` biriminde kalır. **`docker compose down -v` yerel verilerinizi siler.** Proje klasörünün adı değişirse Compose farklı bir birim kullanabilir.

Bir port doluysa `.env` içinde `WEB_PORT`, `PORT` veya `POSTGRES_PORT` değerini değiştirin. Web portu değişirse Google izinlerine yeni yerel adresi de ekleyin. Docker dışından Prisma çalıştırıyorsanız `DATABASE_URL` ve `DIRECT_URL` yerel veritabanı portuyla aynı olmalıdır. Compose bu iki adresi kendi ağına göre otomatik ayarlar.

## Android ve Docker dışı araçlar

Android istemcisi bilgisayardaki API'yi kullanır. Uygulama emülatörde veya cihazda çalışır. Bu adımlar web geliştirmesi için gerekmez.

- Node.js 22, Android SDK ve JDK ile proje kökünde `npm ci` çalıştırın. `apps/mobile/.env.example` dosyasını aynı klasöre `.env` adıyla kopyalayın. Emülatör için `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api` kullanın. USB ile bağlı cihaz için `adb reverse tcp:3000 tcp:3000` çalıştırıp `http://127.0.0.1:3000/api` kullanabilirsiniz.
- Google Android istemcisi için `com.underg.sptm` paketini ve imza SHA-1'ini kaydedin. `EXPO_PUBLIC_GOOGLE_CLIENT_ID` alanına Web istemci kimliğini yazın. `npm run android -w @sptm/mobile` çalıştırın. Google Sign-In yerel modül gerektirdiğinden Expo Go yeterli değildir.
- Tüm çalışma alanını kontrol etmek için `npm run db:generate`, `npm run typecheck`, `npm test`, `npm run build` ve `npm run bundle:android` çalıştırın. Android paketleme komutu JavaScript çıktısını üretir. Cihazda gerçek giriş ayrıca sınanır.

## Hesap ve uygulama güvenliği

Ayarlar ekranı iki istemcide aynı API'yi kullanır. Başka bir cihaz ayarları kaydettiğinde "Yenile" son sürümü alır. Kayıt çakışmasında önce yeni sürümü okuyun. Ayrı bir çevrimdışı yazma kuyruğu bu sürüme dahil değildir.

Docker, `DATA_KEY` verilmezse ilk açılışta 32 baytlık rastgele bir anahtarı `fieldkeys` biriminde oluşturur. Bu anahtar `SESSION_SECRET` değerinden bağımsızdır. Docker dışındaki API için 64 onaltılık karakterden oluşan `DATA_KEY` veya anahtar dosyasının yolunu belirten `DATA_KEY_FILE` gereklidir. Bu değeri istemcilere veya Git'e koymayın. Anahtarı kaybetmek şifrelenmiş alanları okunamaz hale getirir. Mevcut veriler yeniden şifrelenmeden anahtarı değiştirmeyin.

Alan modülleri `apps/api/src/core/encryption.ts` içindeki `FieldCipher.seal(ownerId, "TaskNote.textEnc", text)` ve `open` yöntemlerini ilgili repository içinde kullanır. Her alan sahibine ve sütun adına bağlıdır. Bildirim modülü `createApp` yapılandırmasına `reschedule` işlevini bağlar. Bu işlev aynı transaction içinde çalışır, dış servise çağrı yapmaz.

### Modülleri bağlama

- API kayıtlarını `apps/api/src/server.ts` içindeki `modules` dizisine ekleyin. Yusuf günlük devir için `jobs.rollover`, Yunus bildirim ve takvim için `jobs.dispatchDue` ve `jobs.pollChanges` işlevlerini bağlar.
- Bir özellik çalışır hale gelince `createApp` yapılandırmasındaki `supportedFeatures` listesine ilgili anahtarı ekleyin. Web ve Android aynı listeyi kullanır. [API sözleşmesi](API.md) istek ve yanıtları açıklar.
- Birleştirmeden önce iki istemcide aynı hesapla ayar kaydetme ve yenileme akışını, her yeni modülün migration sırasını ve zamanlanmış işlerin etkilerini kontrol edin. Çevrimdışı işlem kuyruğu bu sürümün kapsamı dışındadır.

[Yedekleme, HTTPS ve APK](OPERATIONS.md) · [Bağımlılıklar](dependencies.tsv) · [HTTP sözleşmesi](API.md) · [İş bölümü](../IMPLEMENTATION_PLAN.md)
