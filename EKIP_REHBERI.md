# SPTM ekip rehberi

Ortak altyapı `main` dalında hazır. Web ve Android’de Google ile giriş, ayarların kaydedilmesi ve değişikliklerin diğer cihazda yenilemeyle görünmesi doğrulandı. Akif, Yusuf ve Yunus kendi dallarında paralel çalışabilir. Modüller tamamlandığında son entegrasyonu ve teslim sürümünü Abdullah koordine edecek.

**İlk hedefiniz** kendi bilgisayarınızda oturum açmak, bir ayarı değiştirip sayfayı yenilediğinizde değerin korunduğunu görmek ve otomatik testleri çalıştırmak. Herkesin veritabanı kendi bilgisayarında. Abdullah’ın bilgisayarının açık olması gerekmiyor.

## 1. Projeyi alın

Git ve Docker Compose v2 içeren Docker Desktop’ı kurun. Docker Desktop’ı açıp motorun başlamasını bekleyin. Windows’ta Linux konteynerlerini kullanın. İlk kurulum internet bağlantısı gerektirir.

**İlk kez kuruyorsanız** terminalde şu komutları çalıştırın.

```sh
git clone --branch main https://github.com/Pikseel/UnderG-SPTM-Smart-Personel-Task-Manager-.git sptm
cd sptm
```

**Daha önce klonladıysanız** proje klasöründe çalışın. Kaydedilmemiş değişiklikleriniz varsa dal değiştirmeden önce bunları kendi dalınızda koruyun.

```sh
git status
git switch main
git pull --ff-only origin main
```

## 2. Google girişini ayarlayın ve servisleri başlatın

Proje kökünde `.env` yoksa [`.env.example`](.env.example) dosyasını aynı klasöre `.env` adıyla kopyalayın. Mevcut dosyanız varsa yalnızca aşağıdaki iki alanı güncelleyin. İkinci satıra giriş yapacağınız **kendi Google hesabınızın e-posta adresini** yazın.

```dotenv
GOOGLE_CLIENT_ID=121155373137-cmpjds63ounej8kqomv4kclclfa5pbrf.apps.googleusercontent.com
OWNER_EMAIL=adresiniz@example.com
```

İlk satır ekibin herkese açık Google Web OAuth istemci kimliğidir. İstemci sırrı gerekmez. `.env` dosyalarını, özel anahtarları veya oturum bilgilerini paylaşmayın ve Git’e eklemeyin.

```sh
docker compose up --build -d --wait
docker compose ps
```

Docker bağımlılıkları kurar, PostgreSQL’i açar ve veritabanı değişikliklerini uygular. `db`, `api` ve `web` servisleri sağlıklı göründüğünde [http://localhost:5173](http://localhost:5173) adresini açın.

- Google ile giriş yapın. İlk yetkili hesap yerel veritabanının sahibi olur. Daha sonra `OWNER_EMAIL` değerini değiştirmek mevcut sahibin hesabını değiştirmez.
- Google test kullanıcısı erişimini reddederse girişte kullandığınız e-posta adresini Abdullah’a özelden iletin.
- Ayarlar’da bir planlama saatini değiştirin, kaydedin ve sayfayı yenileyin. Kaydettiğiniz saat korunmalı.
- Henüz geliştirilmeyen modüllerde “Bu bölüm henüz kullanıma açılmadı” mesajı görebilirsiniz.

## 3. Kendi dalınızı açın

Güncel `main` üzerindeyken **yalnızca kendi satırınızdaki komutu** çalıştırın. Dalı daha önce yerelde oluşturduysanız `-c` seçeneğini kaldırın.

| Kişi | Kapsam | İlk kez dal açma |
|---|---|---|
| Abdullah | FR-1–FR-17 ve FR-82 kapsamında vizyon, hedef, ilerleme, başarı günlüğü ve Inbox | `git switch -c feature/abdullah-vision-mission` |
| Akif | FR-18–FR-35, FR-78, FR-79 kapsamında görev yönetimi ve entegrasyon | `git switch -c feature/akif-mission-tasks` |
| Yusuf | Günlük plan, gün devri, alışkanlıklar, haftalık plan ve değerlendirme | `git switch -c feature/yusuf-planning-review` |
| Yunus | Randevular, Google Calendar, bildirimler, raporlar ve öneriler | `git switch -c feature/yunus-calendar-notifications` |

Her geliştirici kendi modülünün API, veri erişimi, web, Android ve davranış testlerinden sorumlu. [Uygulama planında](IMPLEMENTATION_PLAN.md) kişi bazında gereksinimler, ekranlar ve kabul ölçütleri bulunuyor.

| Kişi | `apps/api/src/modules/` altındaki klasörler | İlk davranış testi örneği |
|---|---|---|
| Abdullah | `mission/`, `inbox/`, `account/`, `scheduler/` | İki cihazdan aynı Inbox öğesini dönüştürün. Tek hedef kayıt oluşmalı. |
| Akif | `task/` | Görev tamamlama ve erteleme sonrasında günlük listeyi ve hatırlatıcıları kontrol edin. |
| Yusuf | `planning/`, `habit/`, `review/` | Aynı günün devrini iki kez çalıştırın. Görevler çoğalmamalı, kullanıcının sıralaması korunmalı. |
| Yunus | `appointment/`, `calendar/`, `notification/`, `insight/` | Aynı takvimi iki kez yenileyin. Aynı randevu ikinci kez oluşmamalı. |

Ekranları `apps/web/src/features/<modul>/` ve `apps/mobile/src/features/<modul>/` altında geliştirin. Ortak sözleşmeler için [API rehberine](docs/API.md) bakın. Başka bir servis henüz hazır değilse modül testlerinde geçici test uygulaması kullanabilirsiniz. Birleştirme aşamasında akışı gerçek servislerle de doğrulayın.

### Vizyon ve hedeflerle geliştirme

Vizyon ve gelen kutusu için ek migration veya yeni bir servis anahtarı gerekmiyor. Android’de yerel konuşma tanıma modülü için güncel APK kurun veya uygulamayı yeniden derleyin.

1. Vizyonunuzu kaydedip bir değer ve bir yaşam rolü ekleyin.
2. **Misyon sihirbazı** ile taslak oluşturun. İptal edince kayıt oluşmadığını doğrulayın. Tekrar oluşturun, düzenleyin ve kaydedin.
3. Ana misyonu değiştirip **Geçmiş** üzerinden eski sürümü kontrol edin. Bir alt misyon ekleyin.
4. Bu misyona bir rol ve tarih seçerek hedef ekleyin. **Alt hedef** ile yeni bir kayıt açın. Diğer istemcide **Yenile** ile hiyerarşiyi kontrol edin.

5. **Gelen kutusu** üzerinden kısa metin ekleyin. Cihaz destekliyorsa **Konuş ve kaydet** ile deneyin. Sesli girişte cihazın veya tarayıcının tanıma hizmeti kullanılır. SPTM yalnızca sonuç metnini kaydeder.
6. Kaydı hedefe bağlı bir göreve çevirin. **Görevler** ve **Bugün** ekranlarında ana misyonu kontrol edin. Diğer öğelerle yerel randevuya dönüştürmeyi, mevcut günlük notu onayla değiştirmeyi ve vazgeçmeyi deneyin.
7. Hedefi tamamlayın, yeniden açın, tekrar tamamlayıp onayla arşivleyin. Başarı günlüğünde tamamlanma günü görünmelidir. Görevlerin ilerleme oranı hedefi elle tamamlamaktan etkilenmez.

Akif, mevcut `task/create.ts` servisini genişletir. `createTask(scope,input)` aynı işlemde kalır. Görev durumu, erteleme, filtreler, ayrıntılı görev formu ve alt görevler Akif’in kapsamındadır. Yusuf günlük not ve gün devrini, Yunus hatırlatıcıları ve raporu aynı görevlerle test eder. Nihai birleştirme ve teslim koordinasyonu için [devir önerisini](IMPLEMENTATION_PLAN.md) ekipçe PR’da teyit edin.

## 4. Değişikliklerinizi test edin

Web ve API kaynak dosyalarındaki değişiklikler geliştirme sırasında otomatik yüklenir. Test dosyalarını, bağımlılıkları, Dockerfile’ı, Prisma şemasını veya migration dosyalarını değiştirdiğinizde güncel dosyaları konteynere almak için `docker compose up --build -d --wait` çalıştırın. Şema değiştiyse ilgili migration dosyasını da ekleyin.

```sh
docker compose exec -e SPTM_TEST_DB=1 api npm test
```

Bu komut API ve PostgreSQL testlerini çalıştırır. Veritabanı testleri geçici bir şema kullanır. Ayrıca kendi akışınızı web ve Android’de deneyin. Kayıt oluşturma, yenileme, hatalı giriş ve aynı işlemi tekrarlama durumlarını kontrol edin.

### Android’de deneme

Android için ayrıca Node.js 22, Android SDK ve JDK 17 veya 21 gerekir. Proje kökünde `npm ci` ve `npm run db:generate` çalıştırın. `apps/mobile/.env.example` dosyasını aynı klasöre `.env` adıyla kopyalayın. `EXPO_PUBLIC_GOOGLE_CLIENT_ID` için 2. adımdaki Web istemci kimliğini kullanın.

| Ortam | `EXPO_PUBLIC_API_URL` | Bağlantı |
|---|---|---|
| Android emülatörü | `http://10.0.2.2:3000/api` | Emülatörü başlatın. |
| USB ile bağlı telefon | `http://127.0.0.1:3000/api` | Telefonda hata ayıklama iznini verip `adb reverse tcp:3000 tcp:3000` çalıştırın. |

`npm run android -w @sptm/mobile` ile uygulamayı kurup çalıştırın. Google girişinde `com.underg.sptm` paketi ve cihazdaki APK’nın imza SHA-1 değeri Google Cloud’da kayıtlı olmalı. Farklı bir imza kullanıyorsanız SHA-1 değerini Abdullah’a iletin. Ayrıntılar [Android derleme rehberinde](docs/OPERATIONS.md).

Abdullah’ın telefonunda denenen APK onun yerel API adresine bağlıdır. Kendi kodunuzu test etmek için yukarıdaki adımlarla kendi bilgisayarınıza bağlanın. Aynı API’yi ve hesabı kullanan web ve mobil istemcilerde bir ayarı değiştirip diğerinde **Yenile** ile kontrol edin.

## 5. Değişikliklerinizi gönderin

Doğrudan `main` dalına göndermeyin. `git status` ile dalı ve dosyaları kontrol edin. İlgili dosyaları `git add` ile seçip her bağımsız değişiklik için ayrı bir commit oluşturun. Kendi geliştirme dalınızdayken ilk gönderimi yapın.

```sh
git branch --show-current
git push -u origin HEAD
```

GitHub’da hedefi `main` olan bir pull request açın. Kapsamı, ilgili FR numaralarını, çalıştırdığınız testleri ve sonuçlarını yazın. Arayüz değiştiyse ekran görüntüsü ekleyin.

## Hızlı başvuru

| İhtiyaç | Komut |
|---|---|
| Servislerin durumunu görme | `docker compose ps` |
| API ve web günlüklerini izleme | `docker compose logs -f api web` |
| Kod değişikliği görünmüyorsa yeniden başlatma | `docker compose restart api web` |
| Migration durumunu kontrol etme | `docker compose exec api npx prisma migrate status` |
| Verileri koruyarak durdurma | `docker compose down` |
| Tekrar başlatma | `docker compose up -d --wait` |

**`docker compose down -v` yerel veritabanını ve anahtar birimini siler.** Normal kapatma için `docker compose down` kullanın. Port çakışmaları ve diğer kurulum ayrıntıları için [kurulum rehberine](docs/SETUP.md) bakın.
