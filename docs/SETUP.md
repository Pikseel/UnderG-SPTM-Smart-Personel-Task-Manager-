# SPTM geliştirme ortamı

Node.js 22 ve npm kullanın. Uygulamayı yönetilen PostgreSQL ile çalıştırmak için bilgisayarınızda Docker gerekmez. Web ve Android yalnızca Express API'ye bağlanır.

1. Kök dizinde `npm ci` çalıştırın ve `.env.example` dosyasını `.env` olarak kopyalayın.
2. PostgreSQL sağlayıcısının bağlantı ekranından TLS kullanan bağlantı adresini alın. Uygulamanın veritabanını diğer projelerden ayırın. API için havuzlu adresi `DATABASE_URL`, Prisma migration için doğrudan adresi `DIRECT_URL` olarak tanımlayın. İki adres de aynı veritabanını ve şemayı göstermeli. Paroladaki özel karakterleri URL biçiminde kodlayın. Gerçek adresler Git'e girmez.
3. `SESSION_SECRET` için rastgele en az 32 bayt kullanın. Örneğin `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Google Web OAuth istemci kimliğini `GOOGLE_CLIENT_ID`, izinli hesabı `OWNER_EMAIL` olarak tanımlayın. Google OAuth ayarlarında `WEB_ORIGIN` adresine izin verin. İlk yetkili girişte Google subject kaydedilir. Sonraki oturumlar bu kimliğe bağlıdır.
4. `npm run db:generate` ve ardından `npm run db:migrate` çalıştırın. Paylaşılan veritabanında migration işlemini bir kişi yürütür. `npm run dev:api` ve ayrı terminalde `npm run dev:web` çalıştırın. Web adresi http://localhost:5173. Google ile ilk girişten sonra isteğe bağlı `npm run db:seed` iki örnek bağlam ekler.
5. Android için `apps/mobile/.env.example` dosyasını aynı klasörde `.env` olarak kopyalayın. API adresinin sonuna `/api` ekleyin. Google Android istemcisi için paket adı `com.underg.sptm` ve imza SHA-1'i kaydedin. EXPO_PUBLIC_GOOGLE_CLIENT_ID alanına Web istemci kimliğini yazın. Android SDK ve emülatör veya cihazla `npm run android -w @sptm/mobile` kullanın. Google Sign-In yerel modül gerektirdiği için Expo Go kullanılamaz.
6. `npm run typecheck`, `npm test`, `npm run build`, `npm run bundle:android` ile doğrulayın. Android dışa aktarımı JavaScript paketidir. APK ve gerçek cihazda Google girişi ayrıca sınanır.

## Bulut dağıtımı

Web ve Express işlevi Vercel'de aynı alan adını kullanır. Proje kökü repo köküdür. `vercel.json` web çıktısını ve API yönlendirmesini tanımlar. Önce migration'ı güvenilir bir geliştirme ortamından uygulayın. Vercel çalışma ortamına yalnızca `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `OWNER_EMAIL`, `OWNER_TIMEZONE` ve üretim HTTPS adresi olan `WEB_ORIGIN` değerlerini tanımlayın. SECRET ve DATABASE_URL değerlerini istemciye açmayın. Google OAuth ayarlarında aynı üretim adresini ekleyin. Üretim ortamında eksik kimlik bilgileriyle API istekleri 503 döner.

Dakikalık zamanlayıcı kalıcı Node sürecinde `npm start` ile çalışır. Vercel işlevi arka planda sürekli çalışan bir süreç sağlamaz. Dakikalık görevler için ayrı bir zamanlayıcı kurulmadan otomatik gün devri ve bildirim teslimi doğrulanmış sayılmaz. Takvim, bildirim ve gün devri servisleri ilgili modüller geliştirildiğinde bağlanacaktır.

[HTTP sözleşmesi](API.md) · [İş bölümü](../IMPLEMENTATION_PLAN.md)
