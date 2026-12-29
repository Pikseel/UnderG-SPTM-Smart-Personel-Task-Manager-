# SPTM HTTP sözleşmesi

Tüm yolların önüne `/api` eklenir. Aşağıdaki tabloda etkin işlemler işaretlenmiştir. Henüz uygulanmayan işlemler geçerli bir oturumla 501 döner. Zamanlayıcı ve sağlayıcı işlemleri HTTP'ye açılmaz.

- İstek ve yanıt türlerinin alanları [services.ts](../packages/contracts/services.ts) ve [index.ts](../packages/contracts/index.ts) içinde tanımlıdır. GET girdisi sorgu parametresi, diğer girdiler JSON gövdesidir. `void` için 204, diğer başarılı yanıtlar için 200 ve doğrudan JSON kullanılır.
- `id` ve `itemId` UUID, `date` ve `week` (haftanın ilk günü) YYYY-MM-DD, `month` YYYY-MM biçimindedir. Anlar UTC ISO 8601 ve milisaniye hassasiyetindedir. Gün ve saatler Owner saat dilimindedir.
- `POST /auth/google` gövdesi `{"client":"web","googleIdToken":"…"}`. Web aynı origin üzerinden HttpOnly çerez alır. Android `client` alanında `android` gönderir ve yanıttaki tokenı Bearer olarak kullanır. Owner kimliği yalnızca oturumdan gelir.
- Güncelleme ve silme için son okunan `updatedAt` gönderilir. Oluşturma da yapabilen PUT için ilk sürüm null olur. Yeni nesnelerde istemci aynı UUID'yi tekrar kullanır. Çift oluşturma ve eski sürüm 409 döner. Aynı alışkanlık kontrolünün tekrarı tersine çevrilmez, hedef `done` gönderilir.
- Yazma işlemleri aynı transaction içinde yapılır. Modüller `await res.locals.run(scope => ...)` ile commit sonrasında yanıt verir. Sağlayıcı çağrıları transaction dışındadır. Alan doğrulaması 400, oturum 401, yetki 403, bulunamayan veya başka hesaba ait kayıt 404 döner. Hata biçimi `{"error":{"code":"CONFLICT","message":"…"}}`.
- Haftalar pazartesi başlar; başka gün 400 döner. `GET /days/:date` ve `GET /weeks/:week` kayıt yoksa boş planı oluşturup sürümüyle döner. Geçmiş günlere görev eklenemez ve öncelik değiştirilemez (400 `PAST_DAY`). Kayıtlı değerlendirme yoksa `GET /weeks/:week/review` 404 döner. Gün devri her kaçırılan gün için ayrı transaction ile tarih sırasında çalışır ve tekrarında etkisi yoktur.
- `GET /appointments?from=…&to=…` iki gün dahil en fazla 370 günü okur ve tekrarları açar. `start`/`end` gösterilen tekrarın, `seriesStart`/`seriesEnd` kaydın saatleridir. Düzenlemede kaydın saatleri gönderilir ve değişiklik bütün seriye uygulanır. `recurrence` gönderilmezse kural korunur, null kuralı kaldırır. Haftalık kural başlangıç gününü içermelidir (günler 1 pazartesi – 7 pazar). Tekrarlar Owner saat dilimindeki yerel saati korur. Takvime bağlanmış randevunun `calendarAccountId` alanı değiştirilemez.
- Google Calendar'ın birincil takvimi `calendar.events` izniyle bağlanır. İlk okuma 30 gün geriyi ve 365 gün ileriyi kapsar, sonraki okumalar yalnızca değişiklikleri alır. Google'daki tekrarlı etkinliklerin her günü ayrı randevu olur. SPTM'de oluşturulan serinin Google'da yalnızca bir günü değiştirilirse bu değişiklik SPTM'ye yansımaz. Bağlı randevu oluşturma, güncelleme ve silme işlemleri yerel veritabanına kaydedilince sunucu hemen arka planda eşitleme başlatır. Devam eden bir eşitleme varsa yeni değişiklikler bir sonraki turda birlikte işlenir. Hata halinde kuyruk korunur ve beş dakikalık taramada tekrar denenir. Web ve Android bekleyen kayıtların durumunu otomatik yeniler. Çakışmada son değişiklik kalır, değiştirilen sürüm `SyncNotice` olarak bildirilir. `UNRESOLVED` bildirimi için `choice` gerekir. `GOOGLE_CLIENT_SECRET` yoksa `POST /calendars` 503 döner. Eşitleme hatası 502 döner, kuyruk korunur.
- Öneriler yalnızca okunur ve ayarlardaki anahtar kapalıyken boş liste döner. En çok 5 öneri verilir, kayıt ancak kullanıcı kabul edince günlük ve haftalık plan uçlarıyla değişir. Rapor aralığı en fazla 370 gündür.
- Hatırlatmalar kaynak kaydın değiştiği transaction içinde planlanır. SS-6, görev değişikliklerinde aynı `scope` ile `reminders.taskListener(scope).taskChanged(task)` çağırmalıdır. Gönderilemeyen hatırlatma 30 dakika boyunca yeniden denenir. `FCM_SERVICE_ACCOUNT` yoksa planlama sürer, gönderim yapılmaz ve `habitReminders` desteklenen özelliklerde görünmez.
- Takvim için manuel yenileme ve periyodik poll aynı SchedulerService.poll çağrısını paylaşır. Rollover, dispatchDue, applyExternalChange, scheduleReminder, listener ve provider arayüzleri yalnızca sunucudadır.

## Hesap verileri

- `GET /account/export` tek bir JSON dosyası döner. `formatVersion` değeri 1, `exportedAt` UTC, `records` ise tablo adıyla erişilen 31 dizidir. Kişisel metinler açık biçimdedir. Kimlik doğrulama verileri, eşitleme tokenları ve cihaz tokenları dosyaya eklenmez.
- `DELETE /account` gövdesi `{"confirmed":true,"updatedAt":"…"}` biçimindedir. Zaman damgası son `GET /settings` sonucundan alınır. Yanlış onay 400, eski sürüm 409 döner. Başarılı işlemden sonra cihaz kayıtları ve sahip verileri silinir, mevcut oturumlar kullanılamaz. Yerel işlem tamamlandıktan sonra kayıtlı Google takvim erişimleri iptal edilmeye çalışılır. Sağlayıcıya erişim hatası yerel silmeyi engellemez.
- Ayarların GET ve PUT yanıtında isteğe bağlı `supportedFeatures` listesi, sunucunun etkinleştirdiği anahtarları bildirir. Web ve Android yalnızca bunları gösterir. Liste PUT gövdesine eklenmez. Bildirilmeyen bir özelliği açma isteği 400 döner. `habitReminders` yalnızca bildirim kanalı yapılandırılmışsa sunulur. Saat dilimi, bildirim ön süreleri ve planlama saatleri kalıcıdır.

## Vizyon, misyon ve hedefler

- `GET /vision-board` vizyonu ve değerlerini, misyon ağacını, rolleri ve arşivlenmemiş hedefleri tek yanıtta döndürür. Vizyon henüz oluşturulmamışsa `vision` alanı ve `GET /vision` yanıtı `null` olur. Değer için mevcut vizyonun kimliği gerekir.
- `POST /missions/draft` değerler, hedefler ve uzun vadeli beklentiler sırasıyla üç dolu yanıt alır. En fazla 1500 karakterlik her yanıt yalnızca taslak üretiminde kullanılır. Onaydan sonra istemci `PUT /missions/main` çağırır. Vizyon ve misyon metinleri en fazla 6000 karakterdir.
- Ana misyon tektir. Bir misyonun metni değişince önceki şifreli sürümü özgün kayıt tarihiyle saklanır. Geçmiş en yeniden eskiye sıralanır. Alt misyon kendisine veya bir alt dalına bağlanamaz. Ana misyon, bağımlılıkları olan alt misyon ve kullanımda olan rol silinemez (409). Alt misyon silinirse kendi geçmişi de silinir.
- Hedef için başlık, açıklama, tarih ve misyon zorunludur. Rol ve aynı misyona bağlı üst hedef isteğe bağlıdır. Görev bağlantıları, ilerleme, tamamlama ve arşivleme ayrı işlemlerdir. Takvimde takip görevi oluşturma için `GET /integrations` yanıtında `tasks` açık olmalıdır.

## İlerleme ve başarı günlüğü

`GET /vision-board` içindeki `progress.goals` ve `progress.missions` kimlik bazında tam sayı yüzdeleri içerir. Listede olmayan kimlik için oran sıfırdır. Her oran doğrudan bağlı tamamlanmış görev sayısının bağlı görev sayısına bölümünden hesaplanır. Hedefi elle tamamlama oranı değiştirmez. `complete` işlemine gelecekte bir tarih verilemez. Yeniden tamamlama ilk günü korur. `reopen` bu tarihi temizler. Arşiv için tamamlanmış hedef ve açık onay gerekir. Başarı günlüğü `completedOn` tarihine göre azalan sıradadır.

## Gelen kutusu ve görev bağlantıları

- Yazılı ve sesli yakalama aynı `POST /inbox` işlemini kullanır. Metin 1–200 karakterdir. SPTM sunucusu ses kaydı almaz.
- Dönüşümler son `updatedAt` değerini ve hedef alanlarını alır. Kaynak satırı kilitlenir. Hedef yazımı ile kaynak öğenin kaldırılması tek işlemde gerçekleşir. Aynı kaydı tekrar işleme 409 döner. Randevu yerel ve tekrarsızdır.
- Günlük notu önce `GET /days/:date` ile okuyun. `noteVersion` alanına not yoksa null, varsa notun `updatedAt` değerini gönderin. Var olan metni gösterip `confirmed: true` alın. Not sonradan değiştiyse dönüşüm reddedilir. Vazgeçme işlemi de açık onay gerektirir.
- Görev oluşturma ve aktif liste okuma bu sürümde Inbox, görev formu, planlama ve takvim için sağlanır. Oluşturma yeni, başlamamış görevleri kabul eder. Liste varsayılan olarak veya `archived=false` ile açık görevleri getirir. İleri filtreler, alt görevler ve durum geçişleri FR-18–FR-35 kapsamında genişletilecektir.

## İşlem listesi

| İşlem | Yöntem ve yol | Girdi | Yanıt | Durum |
|---|---|---|---|---|
| getVisionBoard | `GET /vision-board` | - | VisionBoard | Etkin |
| getVision | `GET /vision` | - | Vision veya null | Etkin |
| saveVision | `PUT /vision` | TextEdit | Vision | Etkin |
| saveValue | `PUT /values/:id` | ValueData | Value | Etkin |
| deleteValue | `DELETE /values/:id` | Version | void | Etkin |
| draftMission | `POST /missions/draft` | MissionAnswers | string | Etkin |
| saveMission | `PUT /missions/main` | TextEdit | Mission | Etkin |
| getMissionTree | `GET /missions` | - | Mission[] | Etkin |
| getRoles | `GET /roles` | - | Role[] | Etkin |
| getGoals | `GET /missions/:id/goals` | - | Goal[] | Etkin |
| getMissionHistory | `GET /missions/:id/history` | - | MissionVersion[] | Etkin |
| saveSubMission | `PUT /missions/:id` | MissionData | Mission | Etkin |
| deleteSubMission | `DELETE /missions/:id` | Version | void | Etkin |
| saveRole | `PUT /roles/:id` | RoleData | Role | Etkin |
| deleteRole | `DELETE /roles/:id` | Version | void | Etkin |
| createGoal | `POST /goals` | GoalData | Goal | Etkin |
| getGoalProgress | `GET /goals/:id/progress` | - | number | Etkin |
| getMissionProgress | `GET /missions/:id/progress` | - | number | Etkin |
| completeGoal | `POST /goals/:id/complete` | Completion | Goal | Etkin |
| reopenGoal | `POST /goals/:id/reopen` | Version | Goal | Etkin |
| archiveGoal | `POST /goals/:id/archive` | Confirm | Goal | Etkin |
| getAchievements | `GET /achievements` | - | Goal[] | Etkin |
| capture | `POST /inbox` | NewText | InboxItem | Etkin |
| getInbox | `GET /inbox` | - | InboxItem[] | Etkin |
| processItem | `POST /inbox/:id/process` | ProcessItem | Task | Etkin |
| inboxAppointment | `POST /inbox/:id/appointment` | Version ve appointment | Appointment | Etkin |
| inboxNote | `POST /inbox/:id/note` | Version, date, noteVersion ve confirmed | Note | Etkin |
| discardInboxItem | `DELETE /inbox/:id` | Confirm | void | Etkin |
| createTask | `POST /tasks` | TaskData | Task | Etkin |
| updateTask | `PUT /tasks/:id` | TaskEdit | Task | 501 |
| completeTask | `POST /tasks/:id/complete` | Completion | Task | 501 |
| findTasks | `GET /tasks` | TaskFilter | Task[] | Etkin (aktif liste) |
| saveChecklistItem | `PUT /tasks/:id/checklist/:itemId` | ChecklistData | ChecklistItem | 501 |
| addTaskNote | `POST /tasks/:id/notes` | NewText | Note | 501 |
| getTaskNotes | `GET /tasks/:id/notes` | - | Note[] | 501 |
| recordTime | `POST /tasks/:id/time` | TimeData | TimeEntry | 501 |
| archiveTask | `POST /tasks/:id/archive` | Confirm | Task | 501 |
| deleteTask | `DELETE /tasks/:id` | Confirm | void | Etkin |
| getDailyPlan | `GET /days/:date` | - | DailyPlan | Etkin |
| addTask | `POST /days/:date/tasks` | TaskRef | DailyEntry | Etkin |
| prioritize | `PUT /entries/:id/priority` | Priority | DailyEntry | Etkin |
| saveDailyNote | `PUT /days/:date/note` | TextEdit | Note | Etkin |
| hasUnfinishedA | `GET /days/:date/unfinished-a` | - | boolean | Etkin |
| createAppointment | `POST /appointments` | AppointmentData | Appointment | Etkin |
| updateAppointment | `PUT /appointments/:id` | AppointmentEdit | Appointment | Etkin |
| deleteAppointment | `DELETE /appointments/:id` | Version | void | Etkin |
| getAppointments | `GET /appointments` | Range | Appointment[] | Etkin |
| addAppointmentNote | `POST /appointments/:id/notes` | NewText | Note | Etkin |
| connectAccount | `POST /calendars` | Connect | CalendarAccount | Etkin |
| disconnectAccount | `DELETE /calendars/:id` | Version | void | Etkin |
| pollChanges | `POST /calendars/refresh` | - | void | Etkin |
| getAccounts | `GET /calendars` | - | CalendarAccount[] | Etkin |
| getSyncNotices | `GET /calendars/notices` | - | SyncNotice[] | Etkin |
| resolveSyncNotice | `POST /calendars/notices/:id` | SyncChoice | void | Etkin |
| dismissSyncNotice | `DELETE /calendars/notices/:id` | - | void | Etkin |
| getIntegrations | `GET /integrations` | - | Integrations | Etkin |
| saveHabit | `PUT /habits/:id` | HabitData | Habit | Etkin |
| deleteHabit | `DELETE /habits/:id` | Version | void | Etkin |
| toggleCheck | `PUT /habits/:id/checks/:date` | HabitCheck | HabitCheck | Etkin |
| getMonth | `GET /habits/month/:month` | - | HabitGrid | Etkin |
| getWeekSummary | `GET /weeks/:week/summary` | - | WeekSummary | Etkin |
| saveRetrospective | `PUT /weeks/:week/review` | RetroData | WeeklyReview | Etkin |
| saveWeeklyPlan | `PUT /weeks/:week` | PlanData | WeeklyPlan | Etkin |
| getWeeklyPlan | `GET /weeks/:week` | - | WeeklyPlan | Etkin |
| getRetrospective | `GET /weeks/:week/review` | - | WeeklyReview | Etkin |
| registerDevice | `POST /devices` | DeviceData | void | Etkin |
| unregisterDevice | `DELETE /devices` | token | void | Etkin |
| getReport | `GET /reports` | Range | Report | Etkin |
| suggestPriorities | `GET /days/:date/suggestions` | - | Suggestion[] | Etkin |
| suggestNextWeek | `GET /weeks/:week/suggestions` | - | Suggestion[] | Etkin |
| signIn | `POST /auth/google` | Login | LoginResponse | Etkin |
| session | `GET /session` | - | Session | Etkin |
| signOut | `POST /auth/logout` | - | void | Etkin |
| getSettings | `GET /settings` | - | Settings | Etkin |
| saveSettings | `PUT /settings` | Settings | Settings | Etkin |
| exportData | `GET /account/export` | - | ExportFile | Etkin |
| deleteAllData | `DELETE /account` | Confirm | void | Etkin |
