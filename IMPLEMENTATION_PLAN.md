# SPTM uygulama geliştirme iş bölümü

İlk plan 21 Aralık 2026 tarihinde `b554ef3` üzerinden hazırlandı. Son iş bölümü 29 Aralık 2026 tarihinde güncellendi.

**Dört kişilik ekip onayına sunulan dağılım** Abdullah’ın mevcut 15 maddesine FR-12–FR-17 ve FR-82 eklendi. Akif’in kalan kapsamı FR-18–FR-35, FR-78 ve FR-79. 83 gereksinimin her biri bir kişiye atanmıştır. Dağılım, teslim veya onay kaydı sayılmaz.

| Geliştirici | Must | Should | Could | Toplam |
|---|---:|---:|---:|---:|
| Abdullah Sağlam | 14 | 1 | 7 | 22 |
| Mehmet Akif Çavuş | 13 | 3 | 4 | 20 |
| Yusuf Eren Nalbant | 16 | 4 | 4 | 24 |
| Yunus Emre Manav | 9 | 3 | 5 | 17 |
| Toplam | 52 | 11 | 20 | 83 |

**Devir önerisi** Dört kişi PR üzerinde kapsamı ve son teslim sorumlusunu teyit eder. Onaydan sonra kalan üç geliştirici kendi entegrasyonlarını, birleştirmeyi, son cihaz testini ve teslim paketini birlikte yürütür. Son teslimi koordine edecek kişinin adı PR’da kaydedilene kadar önceki koordinasyon sorumluluğu devam eder. Bu değişiklik, RAD ve SDD’deki gereksinimleri veya NFR doğrulama sorumlularını kendiliğinden değiştirmez.

Tasarım dayanakları: [SDD servis sözleşmeleri](Deliverable2_SDD/sections/04_subsystem_services.md), [gereksinim eşleştirmeleri](Deliverable2_SDD/sections/06_traceability.md), [kalıcılık kuralları](Deliverable2_SDD/sections/03_4_persistent_data.md) ve [kontrol akışları](Deliverable2_SDD/sections/03_6_global_control.md). SDD'deki React web, React Native/Expo Android, Express backend, PostgreSQL/Prisma ve tek backend süreci korunur. Ortak veri sözleşmeleri için TypeScript kullanılır. Uygulamaya özel yeni bir ödev yönergesi paylaşılırsa bu plan onunla karşılaştırılır.

## Sıra ve sorumlular

| Sıra | Kişi | Ana kapsam | SDD alt sistemleri |
|---|---|---|---|
| 1 | Abdullah Sağlam | Altyapı, hesap ve ayarlar, zamanlayıcı, vizyon, hedefler, ilerleme, başarı günlüğü, görev ekranında misyon metni, Inbox | SS-1/SS-2, SS-3, SS-4, SS-5, SS-6 yakalama ve dönüşüm, SS-14–SS-16 |
| 2 | Mehmet Akif Çavuş | Görev yönetimi, durum değişiklikleri ve görev verisini kullanan modüllerle entegrasyon | SS-6 TaskManagement |
| 3 | Yusuf Eren Nalbant | Günlük plan, gün devri, alışkanlıklar, haftalık plan/değerlendirme | SS-7 DailyPlanning, SS-10 HabitTracking, SS-11 WeeklyReview |
| 4 | Yunus Emre Manav | Randevular, Google Calendar senkronizasyonu, bildirimler, raporlar/öneriler | SS-8 AppointmentManagement, SS-9 CalendarIntegration, SS-12 Notification, SS-13 Insight |

Her kişi kendi işlevlerinin backend servislerini, repository uygulamalarını, web ve Android ekranlarını ve davranış testlerini birlikte teslim eder. SS-1/SS-2'nin tüm ekranları Abdullah'a bırakılmaz; Abdullah ortak giriş, gezinme, tema ve oturum altyapısını kurar. Storage altyapısını Abdullah, modüle özel repository'leri ilgili modül sahibi geliştirir.

Bu sıra birleştirme önceliğidir. Abdullah'ın aşağıdaki A0 tesliminden sonra diğer üç kişi ayrı dallarda paralel çalışabilir. Yusuf'un gerçek görevlerle testleri Akif'in TaskService'ini; Yunus'un bazı rapor/bildirim testleri Akif ve Yusuf'un servislerini bekler. Bu sırada modül testlerinde sözleşmeye uygun test doubles kullanılabilir; tamamlanma kabulü gerçek servislerle entegrasyon testi gerektirir.

## 1. Abdullah Sağlam — ortak temel, hesap işlemleri ve vizyon panosu

### A0 — önce tamamlanacak başlangıç teslimi

- TypeScript çalışma alanını kur: Express API, React web, Expo Android ve ortak sözleşme/istemci paketleri. Kurulum komutlarını ve kilit dosyasını repoya ekle.
- PostgreSQL bağlantısını, SDD şemasına uygun ilk Prisma şemasını/migration'ı, geliştirme verisini ve repository/transaction arayüzlerini oluştur. Başlangıç geliştirme verisi gerçek kişisel veri içermez.
- ApiClient, AuthGuard, giriş ekranları ve tek Owner hesabının Google kimliğini doğrulayan oturum akışını kur. Geçersiz ve başka hesaba ait kimlikler reddedilir; oturum ve owner bilgisi istemci girdisine güvenilerek alınmaz.
- Ortak doğrulama/hata biçimini, owner filtrelemesini, `updatedAt` sürüm kontrolünü, kimlik tekrarlarında çift kayıt önlemeyi ve commit sonrası başarı cevabını uygula.
- Ortak tarih/saat sözleşmesini kur: anlar UTC, günlük tarihler Owner saat diliminde; testlerde saat bağımlılığı değiştirilebilir olsun.
- Web ve Android gezinmesini, ortak ekran bileşenlerini ve modül ekranlarının bağlanacağı noktaları oluştur. Alan modüllerinin route'ları kendi klasörlerinden kaydedilebilsin.
- SchedulerService/ClockGateway yaşam döngüsünü kur: bir dakikalık tick, çakışan tick/poll koruması ve uygulama başlangıcında catch-up çağrısı. Gün devri iş kuralı Yusuf'un, takvim ve bildirim iş kuralları Yunus'un servisinde kalır; bunlar uygulama başlangıcında Scheduler'a bağlanır.
- SDD Bölüm 4'teki facade/listener/provider sözleşmelerini ortak türler ve API dokümanına aktar. Somut HTTP yollarını, istek/cevapları ve sürüm/transaction bilgisini sabitle; henüz geliştirilmemiş uçlar başarı döndürmesin.
- Yerel çalıştırma için Docker Compose, `.env.example` ve kurulum adımlarını ekle. Gerçek anahtar/token repoya girmez. Tip, derleme ve uygulama testlerini çalıştırabilecek CI başlangıcını kur.

**A0 çıkış ölçütü:** Temiz kurulumdan veritabanı ve API başlar; web ve Android aynı API'ye bağlanır; gerçek giriş/oturum akışı çalışır; korumalı çağrıların owner ve sürüm kontrolleri doğrulanır; ortak sözleşmeler ve ilk migration `main` üzerinde bulunur. Diğer kişilerin modül geliştirmesine başlamak için Abdullah'ın bütün A1 işlerini beklemek gerekmez.

### A1 — diğer kişiler çalışırken tamamlanacak işler

- Ayarlar ekranları ve AccountService: saat dilimi, bildirim saatleri/ön süreleri ve özellik anahtarları. Yalnız desteklenen özellikler açılabilir; ilgili modül sahibinin servisleriyle ayar değişikliği etkileri bağlanır.
- SDD'deki korunan alanlar için repository şifreleme yardımcıları ve anahtar yapılandırması. Modül sahipleri kendi hassas alanlarında bu yardımcıları kullanır.
- Owner verisini JSON olarak dışa aktarma ve onaylı hesap/veri silme. OAuth sırları, oturum sırları ve cihaz tokenları dışa aktarıma girmez. Sağlayıcıya erişilememe yerel silmeyi engellemez.
- Web ve mobilin yenileme sonrası aynı kayıtları görmesi, ortak hata/oturum yenileme davranışı. Çevrimdışı kuyruk seçilirse kalıcı sıralı replay, tekrar/sürüm kontrolleri ve kullanıcıya bekleme/çatışma bildirimi.
- Uygulama build/deploy yönergeleri, HTTPS yapılandırması, Android APK üretim adımları, bağımlılık envanteri ve seçilen yedekleme kapsamı için geri yükleme denemesi.
- Bütün modüller geldiğinde başlangıç bileşimini, migration sırasını ve son entegrasyon/release akışını birleştir. Her modülün hatasını ve test düzeltmesini o modülün sahibi yapar.

**A1 kabulü:** İki istemcide ayarlar kalıcıdır; dışa aktarma hassas kimlik bilgisi sızdırmaz; onaylı silme Owner içeriğini kaldırır; kurulum başka bir temiz ortamda belgelenen adımlarla çalışır. Çevrimdışı kuyruk gibi seçilmeyen Could işler açıkça ertelenmiş görünür.

### A2 — Vizyon panosu ve misyon sihirbazı (FR-1–FR-11)

- FR-1 ve FR-2 kapsamında güncel vizyonu kaydet, kişisel değerleri ekle, düzenle ve sil.
- FR-3–FR-6 kapsamında üç sorudan düzenlenebilir taslak oluştur. Kullanıcı onayladığında misyonu kaydet. Önceki metni özgün kayıt tarihiyle şifreli sakla ve geçmişi en yeni sürümden itibaren göster.
- FR-7 ve FR-8 kapsamında alt misyonlarla yaşam rollerini yönet. Döngüleri ve bağlı kayıt kaybını önle.
- FR-9 ve FR-10 kapsamında hedefi bir misyona bağla. İsteğe bağlı rol ve aynı misyona ait üst hedef seçimini destekle.
- FR-11 kapsamında web ve Android’de vizyon, değerler, ana ve alt misyonlar, roller ve hedefleri tek panoda göster.

**Kabul ölçütleri** Web ve Android aynı hesaptaki kayıtları yenilemeyle gösterir. Taslak iptal edilirse kayıt değişmez. Eşzamanlı değişiklikler eski sürümle ezilemez. Geçmiş, roller ve hedef ağacı yeniden açıldığında korunur.

### A3 — İlerleme, başarı günlüğü ve Inbox

- FR-12 kapsamında görev oluşturma formu, görev listesi ve günlük planda ana misyon metnini göster. Akif görev ekranlarını genişletirken bu alanı korur.
- FR-13 kapsamında misyon ve hedefe doğrudan bağlı görevlerden tamamlanma yüzdesini hesapla. İlerleme okuması tamamlanma tarihini değiştirmez. FR-14 ve FR-82 kapsamında tamamlanan hedefi onayla arşivle, başarı günlüğünde özgün tamamlanma gününü göster.
- FR-15 ve FR-16 kapsamında yazılı ve desteklenen cihazlarda sesli yakalamayı sağla. FR-17 kapsamında göreve, randevuya veya günlük nota dönüştürme ve vazgeçme seçeneklerini sun. Mevcut notu açık onay olmadan değiştirme.
- Web ve Android’de aynı görev oluşturma servisini kullan. Eşzamanlı iki dönüşümden yalnızca biri başarılı olmalı. Hata olursa Inbox kaydı korunmalı.

## 2. Mehmet Akif Çavuş — görev yönetimi

- Mevcut görev oluşturma ve aktif görev listeleme işlevlerini genişlet. Görev ekranlarının yeni sürümünde güncel misyonu ve Inbox bağlantısını koru.
- `apps/api/src/modules/task/create.ts` içindeki `createTask(scope, input)` arayüzünü koru. Inbox bu servisi mevcut veritabanı işlemi içinde çağırır. Yeni bir işlem veya ikinci bir `POST /tasks` yolu açma.
- Görev/alt görev oluşturma-düzenleme, zorunlu misyon ilişkisi, uygun hedef ilişkisi, durum geçişleri, önem/aciliyet, quadrant ve filtreleri geliştir.
- Görev notları, erteleme, tamamlama, arşivleme ve onaylı kalıcı silmeyi geliştir. Master listeden tamamlanan görevin tamamlanma günündeki DailyTaskEntry kaydı aynı transaction içinde oluşur.
- Seçilen ek kapsam için checklist, bağlam etiketleri, Next Action ve süre kayıtlarını geliştir.
- TaskListener bildirimlerini transaction içinde üret; bildirim modülünü doğrudan çağırarak döngüsel bağımlılık oluşturma.

Görev ekranları TaskForm, TaskListView ve QuadrantView bileşenlerini kapsar. FR-12’deki görünümü koru.

**Kabul:** Misyon → hedef → Inbox → görev → tamamlama akışı web ve Android'de kalıcı çalışır. Eksik misyon, çapraz misyon-hedef bağı ve hiyerarşi döngüsü reddedilir. Tamamlama tekrarı tarihi değiştirmez; arşivleme veriyi korur; onaylı silme alt görevlerle birlikte tutarlı davranır.

## 3. Yusuf Eren Nalbant: günlük ve haftalık planlama

- Günlük görev listesini, A/B/C sınıfını, sınıf içi sırayı, manuel düzenlemeyi, günlük notu ve geçmiş tarih görünümünü geliştir.
- DayRolloverControl'u uygula: önceki günün uygun bitmemiş/arşivlenmemiş görevleri ile önceki listede bulunmasa da ertelemesi biten görevlerin birleşimini seç. Vadesi gelen ertelemeyi Not Started yap; mevcut günün önceliklerini ve geçmiş kayıtları koru.
- Bir transaction/gün, satır kilidi/yeniden kontrol, tekil günlük giriş ve tarih sırasıyla catch-up kurallarını uygula. Scheduler yalnız tetikler; bu iş kuralının sahibi Yusuf'tur.
- Gün cevabını randevularla API katmanında birleştir. DailyPlanning doğrudan CalendarIntegration'ın iç sınıflarına erişmez.
- Alışkanlık oluşturma/düzenleme/silme, günlük işaretleme, aylık görünüm ve seçilen kapsamda başarı oranlarını geliştir.
- Roller bazında haftalık ana görevler, görevi güne yerleştirme, haftalık özet, üç değerlendirme cevabı ve geçmiş hafta görünümünü geliştir.
- Haftalık değerlendirmeden Abdullah'ın misyon düzenleyicisine geçişi bağla. Yunus'un önerilerini kullanıcı kabulünden sonra kaydet; manuel öncelik öneri kabulü olmadan değişmez.
- Günlük liste, alışkanlık ve haftalık değerlendirme ekranlarının bildirim/öneri bağlantılarını ilgili servis arayüzleri üzerinden tamamla.

**Ekranlar:** DailyPlanView, HabitTrackerView, WeeklyPlanView, WeeklyReviewView. Geçmiş günler günlük üyelik/öncelik/not bilgisini saklar; görevler için değişmez bir denetim arşivi vaat edilmez.

**Kabul:** Üç kaçırılmış gün sırasıyla işlenir; aynı rollover tekrarlandığında kopya kayıt oluşmaz. Önceki gün listesinde olmayan vadesi gelmiş erteleme yeniden görünür; arşivli/tamamlanmış görev taşınmaz; mevcut kullanıcı sırası ezilmez. İşaretleme tekrarı ve haftalık görev ekleme tekrarında veri bozulmaz. Günlük sıralama ve gün devri için otomatik iş kuralı testleri bulunur.

## 4. Yunus Emre Manav: takvim, bildirim ve içgörü

- Randevu oluşturma/düzenleme/onaylı silme, günlük/haftalık/aylık takvim, randevu notu ve seçilen kapsamda tekrar/follow-up akışını geliştir.
- Google Calendar yetkilendirmesini kimlik girişinden ayrı tut; CalendarProvider/GoogleCalendarAdapter üzerinden ilk import, artımlı poll ve kaynak takvim etiketlerini uygula.
- İki yönlü değişikliklerde önce uzak sürümü oku ve çatışmayı karşılaştır; güncelleme/silmeyi revizyon koşuluyla yap. 412 sonucunda yeniden oku/değerlendir, koşulsuz üzerine yazma. Değiştirilen sürüm hakkında kullanıcıya bilgi ver.
- SyncRecord kuyruğunu uygula: hiç gönderilmemiş create yerelde iptal edilir; belirsiz create sabit kimlik ve ilk payload ile çözülür; yerel silme sonrası DELETE bilgisi korunur. Daha yeni yerel işlemi önceki isteğin cevabıyla temizleme.
- Beş dakikalık ve manuel yenileme poll'unu Abdullah'ın Scheduler altyapısına bağla. Sağlayıcı kesintilerinde yerel kayıtlar ve retry durumu kalır.
- NotificationService, ReminderControl, TaskListener/AppointmentListener bağlantıları ve FCM üzerinden mobil/web bildirim adaptörlerini geliştir. Görev/randevu hatırlatmaları ile sabah planlama ve haftalık değerlendirme bildirimlerini uygula; alışkanlık hatırlatmasını seçilirse ekle.
- Cihaz kaydı/izinleri, eski hatırlatma iptali, geçersiz cihaz tokenı ve gecikmiş gönderim kurallarını uygula. Ayarları Abdullah'tan, görev/alışkanlık durumunu ilgili facade'lardan oku.
- Raporları ve öncelik/gelecek hafta önerilerini geliştir. Veri kaynağı Akif/Yusuf'un facade ve repository sözleşmeleridir; başka modülün iç controller'ına bağımlılık ekleme. Öneriler başlangıçta kapalıdır ve kullanıcı kabulü olmadan kayıt değiştirmez.
- Outlook/cihaz takvimi yalnız ek kapsam seçilirse aynı arayüz arkasında geliştirilir.

**Ekranlar:** AppointmentForm, CalendarView, ReportView; takvim bağlantısı, bildirim izni ve öneri bileşenleri. Diğer ekran sahipleri bu bileşenleri kendi ekranlarına yerleştirir.

**Kabul:** Gerçek Google hesabında import/yenileme ve seçilen iki yönlü işlemler gösterilir; tekrar poll/import çift kayıt üretmez; belirsiz create ve yerel silme vakaları otomatik adaptör testleriyle doğrulanır. Demo Android cihazında ve web tarayıcısında gerçek bildirim görülür. Rapor, kaynak verilerle aynı sonucu verir; öneri reddi kalıcı veriyi değiştirmez.

## FR sahiplik matrisi

Bu tabloda 83 FR'nin her birinin tek bir ana sorumlusu vardır. Ana sorumlu, başka kişinin servisine bağlı uçtan uca akışın tamamlandığını da takip eder. Aralıklar iki uç dahil okunur. Önceliklerin kaynağı RAD'dır.

| Ana sorumlu | FR kümesi | Adet |
|---|---|---|
| Abdullah Sağlam | FR-1–FR-17, FR-75, FR-76, FR-77, FR-81, FR-82 | 22 |
| Mehmet Akif Çavuş | FR-18–FR-35, FR-78, FR-79 | 20 |
| Yusuf Eren Nalbant | FR-36–FR-46, FR-59–FR-71 | 24 |
| Yunus Emre Manav | FR-47–FR-58, FR-72–FR-74, FR-80, FR-83 | 17 |

Özellikle ortak akışlarda iş bölümü:

| Akış | Ana sorumlu | Diğer kişinin katkısı |
|---|---|---|
| Görev formunda ve listede misyon metni (FR-12) | Abdullah | Akif genişletilmiş görev ekranlarında ana misyon metnini korur. |
| Inbox dönüşümleri (FR-17) | Abdullah | Akif görev, Yunus randevu, Yusuf günlük not servisinin sözleşmesini korur. |
| Görevin tamamlanma gününe yazılması (FR-30) | Akif | Yusuf DailyTaskEntry sözleşmesini kullanır; TaskService bu kaydı Storage üzerinden aynı transaction'da yazar. |
| Gün cevabı / geçmiş gündeki randevular (FR-36, FR-46) | Yusuf | Yunus AppointmentService'i; Abdullah API bileşim ve ortak cevap altyapısını sağlar. |
| Gün devri (FR-37) | Yusuf | Akif TaskService'i; Abdullah Scheduler ve transaction altyapısını sağlar. |
| Öncelik önerileri (FR-43) ve haftalık öneriler (FR-70) | Yusuf | Yunus InsightService algoritması ve öneri bileşenlerini sağlar; Yusuf gösterim/kabul/kaydı tamamlar. |
| Alışkanlık hatırlatması (FR-63), haftalık bildirim (FR-66) | Yusuf | Yunus NotificationService teslimini; Abdullah zamanlayıcı ve ayar altyapısını sağlar. |
| Haftalık değerlendirmede misyonu yeniden açma (FR-69) | Yusuf | Abdullah'ın mevcut misyon düzenleyicisine yönlendirir. |
| Rapor ve hedef ilerlemesi (FR-13, FR-74) | Abdullah (FR-13), Yunus (FR-74) | Akif görev durumu ve bağlantı güncellemelerini sağlar. Rapor ile pano aynı görev oranını gösterir. |
| Ayar değişikliği sonrası bildirimlerin yenilenmesi (FR-75) | Abdullah | Yunus eski reminder'ları iptal eder/yeniden planlar. |

Önce 52 Must FR ve Must NFR'ler tamamlanır; ardından Should işler, sonra seçilen Could işler ele alınır. FR-77 ve FR-81 RAD'da Could olsa da SDD'nin 18 Aralık kararı nedeniyle ilk sürümdedir. FR-43 ve FR-70 Should'dur; koşullu açılır ve varsayılan kapalıdır. Sesli yakalama, Outlook/cihaz takvimi, checklist, bağlam/Next Action, süre kaydı, başarı günlüğü ve çevrimdışı kuyruk gibi Could işlerde sahip atanmış olması ilk çalışan sürümde hepsinin hazır olduğu anlamına gelmez; ertelenenler açıkça kaydedilir.

## NFR doğrulama sorumluları

Bu tablo 33 NFR için doğrulama koordinatörünü gösterir. Her geliştirici kendi ekran ve servislerinde ilgili ortak kuralı uygular; koordinatör ortak kabul kanıtını toplar. Koşullu/Could maddeler kapsam seçilmediyse gerekçeli olarak ertelenir.

| Gereksinim | Koordinatör | Kabul kanıtı |
|---|---|---|
| NFR-U1 | Akif | Ana ekranlardan en çok iki etkileşimle Inbox yakalama. |
| NFR-U2 | Akif | Abdullah ve Yusuf ile ilk misyon ve ilk gün öncelik akışı. |
| NFR-U3 | Abdullah | Ayarlar ile öneri/alışkanlık hatırlatması anahtarlarının varsayılan kapalı olması. |
| NFR-U4 | Abdullah | Her ekran sahibinin metin etiketleri, ekran okuyucu ve 4.5:1 kontrast kontrolü. |
| NFR-U5 | Abdullah | Türkçe/İngilizce karakterlerin istemci–JSON–veritabanı gidiş dönüşü. |
| NFR-U6 | Abdullah | Her modül sahibinin masaüstü ve telefon görünümü. |
| NFR-R1 | Abdullah | Transaction commit olmadan kaydedildi cevabı verilmemesi. |
| NFR-R2 | Yusuf | Kapalı kalınan günler için tarih sıralı, tekrarda etkisiz rollover testleri. |
| NFR-R3 | Abdullah | Seçilirse haftalık sunucu dışı yedek ve geri yükleme denemesi. |
| NFR-R4 | Abdullah | Seçilirse mobil kalıcı kuyruk, tekrar gönderim ve çatışma senaryoları. |
| NFR-P1 | Yusuf | Temsili Android cihazında 200 girişli günlük listenin 3 saniye hedefiyle ölçümü. |
| NFR-P2 | Akif | Sesli yakalama seçilirse konuşma bitiminden sonra 5 saniye hedefiyle ölçüm. |
| NFR-P3 | Abdullah | Bir istemcideki commit'in diğer istemci yenilenince görünmesi. |
| NFR-P4 | Yunus | Sağlıklı sağlayıcıda 15 dakika hedefi ve manuel takvim yenileme denemesi. |
| NFR-S1 | Yunus | Sağlayıcı adaptör sözleşmesi; planlama modülü değişmeden başka test adaptörü bağlama. |
| NFR-S2 | Yusuf | Herkesin kodu/testleri repoda; günlük sıralama ve rollover için otomatik testler. |
| NFR-S3 | Abdullah | Her modül sahibinin değiştirdiği UML metni ile çıktıyı birlikte güncellemesi. |
| NFR-I1 | Abdullah | Web + kurulabilir Android istemci + ortak backend/veritabanı çalıştırma. |
| NFR-I2 | Abdullah | Masaüstünde tarayıcı üzerinden kullanım. |
| NFR-I3 | Abdullah | Her sahibin kendi AI destekli tasarım/analiz çıktısını inceleme ve düzeltme kaydı. |
| NFR-IF1 | Yunus | Gerçek Google Calendar OAuth/API akışı; Outlook seçilirse Microsoft Graph. |
| NFR-IF2 | Yunus | Cihaz takvimleri seçilirse RAD'daki platform koşullarının ayrıca doğrulanması. |
| NFR-IF3 | Akif | Ses seçilirse tarayıcı/cihazın yerleşik konuşma tanıması. |
| NFR-IF4 | Yunus | Android ve web üzerinde gerçek bildirim teslimi. |
| NFR-IF5 | Abdullah | Belgelenmiş HTTPS API ve ortak istemci entegrasyonu. |
| NFR-PK1 | Abdullah | Sürüm anındaki son iki Chrome/Firefox/Safari/Edge sürümü kontrolü. |
| NFR-PK2 | Abdullah | APK'nın gösterim Android cihazına kurulması; herkesin ekranlarının çalışması. |
| NFR-PK3 | Abdullah | Temiz ortamdan backend/web build-start ve migration yönergeleri. |
| NFR-L1 | Abdullah | NFR'nin teknik gizlilik davranışları: amaçla sınırlı veri, export ve onaylı silme. |
| NFR-L2 | Abdullah | HTTPS, takvim sırlarının korunan depolanması ve yanıtlarda sır bulunmaması; Yunus adaptör kanıtını sağlar. |
| NFR-L3 | Yunus | Kimlik/takvim izinlerinin ayrılması ve gerekli en dar takvim izinleri. |
| NFR-L4 | Abdullah | Gerçekte kullanılan bağımlılıkların lisans envanteri. |
| NFR-L5 | Abdullah | Seçilen SDD kapsamındaki misyon/not alanlarının depoda şifreli olması. |

## Önerilen dosya alanları

Aşağıdaki dizinler A0 sırasında oluşturulacak yapıdır; şu anda mevcut uygulama dosyaları değildir.

| Alan | Sahiplik |
|---|---|
| `apps/api/src/core/`, `apps/api/src/modules/account/`, `apps/api/src/modules/scheduler/` | Abdullah |
| `apps/api/src/modules/mission/`, `packages/client-core/mission.ts`, web ve Android `MissionScreen.tsx` | Abdullah |
| `apps/api/src/modules/inbox/`, `packages/client-core/inbox.ts`, `InboxScreen.tsx`, `apps/mobile/modules/sptm-speech/` | Abdullah |
| `apps/api/src/modules/task/` | Akif mevcut oluşturma ve listeleme temelini genişletir. |
| `apps/api/src/modules/planning/`, `apps/api/src/modules/habit/`, `apps/api/src/modules/review/` | Yusuf |
| `apps/api/src/modules/appointment/`, `apps/api/src/modules/calendar/`, `apps/api/src/modules/notification/`, `apps/api/src/modules/insight/` | Yunus |
| `apps/web/src/features/<modul>/`, `apps/mobile/src/features/<modul>/` | İlgili modülün sahibi |
| `packages/contracts/`, `packages/client-core/`, ortak arayüz bileşenleri, başlangıç bağlama dosyaları | İlk kurulum Abdullah; sonrasında ilgili değişiklik PR'da koordine edilir. |
| `prisma/schema.prisma`, `prisma/migrations/`, `compose.yaml`, CI ve ortam örnekleri | İlk kurulum Abdullah; modül migration'ını modül sahibi hazırlar, sıra/çatışma entegrasyonda çözülür. |

Ortak dosyalar tek kişinin kalıcı darboğazı olmaz. Başka modülün iç dosyasını değiştirerek çözüm üretmek yerine facade/sözleşme kullanılır. Ortak sözleşme veya şema değişikliğinde önce tüketiciler belirlenir; tüketici değişiklikleri aynı PR'da veya geriye uyumlu bir geçişle gelir. Bunun hiç değişiklik gerekmeyeceği garanti edilmez.

## Çalışma ve birleştirme akışı

1. Abdullah `feature/abdullah-foundation` dalında A0'ı geliştirip `main`e birleştirir. Bu, ilk uygulama kodu teslimidir.
2. Akif `feature/akif-mission-tasks`, Yusuf `feature/yusuf-planning-review`, Yunus `feature/yunus-calendar-notifications` dallarını bu temelden açar. Abdullah A1'i ayrı küçük PR'larla sürdürür ve A2 için `feature/abdullah-vision-mission` dalını kullanır.
3. Entegrasyon testlerinde önce Abdullah'ın misyon ve hedef oluşturma servisleri, ardından Akif'in görev servisleri, sonra Yusuf'un bunları tüketen planlama akışları, sonra Yunus'un bunları tüketen rapor/bildirim entegrasyonları tamamlanır. Yunus'un yerel randevu/takvim adaptörü ve Yusuf'un alışkanlıkları uygun bağımsız sözleşmelerle daha erken birleştirilebilir.
4. Her PR kısa kapsam/FR listesi, çalıştırılan davranış testleri ve arayüz değiştiyse görüntü içerir. Hata veren entegrasyonun düzeltmesini ilgili modül sahibi üstlenir; Abdullah ortak entegrasyonu koordine eder.
5. Son uçtan uca gösterim: giriş → misyon → Inbox/görev → günlük sıralama → görev tamamlama/gün devri → randevu/takvim → alışkanlık/haftalık değerlendirme → bildirim → export/silme. Kapsama alınan Should/Could işler ayrıca gösterilir.

Bir iş ancak ilgili web ve mobil davranışı, backend kalıcılığı ve gerçek servislerle gerekli entegrasyonları çalıştığında tamamlandı sayılır. Mock veri gösterimi, yalnız API'nin açılması veya SDD belge doğrulayıcısının geçmesi uygulama kabul testi yerine geçmez. Performans, Google Calendar ve cihaz bildirimi sonuçları ölçülmeden başarılı yazılmaz. Henüz paylaşılmamış uygulama teslim tarihi için bu belgede takvim tarihi uydurulmaz.
