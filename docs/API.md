# SPTM HTTP sözleşmesi

Tüm yolların önüne `/api` eklenir. Oturum, ayarlar, JSON dışa aktarma ve onaylı hesap silme etkindir. Kalan işlemler geçerli bir oturumla 501 döner. Zamanlayıcı ve sağlayıcı işlemleri HTTP'ye açılmaz.

- İstek ve yanıt türlerinin alanları [services.ts](../packages/contracts/services.ts) ve [index.ts](../packages/contracts/index.ts) içinde tanımlıdır. GET girdisi sorgu parametresi, diğer girdiler JSON gövdesidir. `void` için 204, diğer başarılı yanıtlar için 200 ve doğrudan JSON kullanılır.
- `id` ve `itemId` UUID, `date` ve `week` (haftanın ilk günü) YYYY-MM-DD, `month` YYYY-MM biçimindedir. Anlar UTC ISO 8601 ve milisaniye hassasiyetindedir. Gün ve saatler Owner saat dilimindedir.
- `POST /auth/google` gövdesi `{"client":"web","googleIdToken":"…"}`. Web aynı origin üzerinden HttpOnly çerez alır. Android `client` alanında `android` gönderir ve yanıttaki tokenı Bearer olarak kullanır. Owner kimliği yalnızca oturumdan gelir.
- Güncelleme ve silme için son okunan `updatedAt` gönderilir. Oluşturma da yapabilen PUT için ilk sürüm null olur. Yeni nesnelerde istemci aynı UUID'yi tekrar kullanır. Çift oluşturma ve eski sürüm 409 döner. Aynı alışkanlık kontrolünün tekrarı tersine çevrilmez, hedef `done` gönderilir.
- Yazma işlemleri aynı transaction içinde yapılır. Modüller `await res.locals.run(scope => ...)` ile commit sonrasında yanıt verir. Sağlayıcı çağrıları transaction dışındadır. Alan doğrulaması 400, oturum 401, yetki 403, bulunamayan veya başka hesaba ait kayıt 404 döner. Hata biçimi `{"error":{"code":"CONFLICT","message":"…"}}`.
- Haftalar pazartesi başlar; başka gün 400 döner. `GET /days/:date` ve `GET /weeks/:week` kayıt yoksa boş planı oluşturup sürümüyle döner. Geçmiş günlere görev eklenemez ve öncelik değiştirilemez (400 `PAST_DAY`). Kayıtlı değerlendirme yoksa `GET /weeks/:week/review` 404 döner. Gün devri her kaçırılan gün için ayrı transaction ile tarih sırasında çalışır ve tekrarında etkisi yoktur.
- `GET /appointments?from=…&to=…` iki gün dahil en fazla 370 günü okur ve tekrarları açar. `start`/`end` gösterilen tekrarın, `seriesStart`/`seriesEnd` kaydın saatleridir. Düzenlemede kaydın saatleri gönderilir ve değişiklik bütün seriye uygulanır. `recurrence` gönderilmezse kural korunur, null kuralı kaldırır. Haftalık kural başlangıç gününü içermelidir (günler 1 pazartesi – 7 pazar). Tekrarlar Owner saat dilimindeki yerel saati korur. Takvime bağlanmış randevunun `calendarAccountId` alanı değiştirilemez.
- Google Calendar'ın birincil takvimi `calendar.events` izniyle bağlanır. İlk okuma 30 gün geriyi ve 365 gün ileriyi kapsar, sonraki okumalar yalnızca değişiklikleri alır. Google'daki tekrarlı etkinliklerin her günü ayrı randevu olur. SPTM'de oluşturulan serinin Google'da yalnızca bir günü değiştirilirse bu değişiklik SPTM'ye yansımaz. Yerel değişiklikler kuyruğa yazılır ve bir sonraki eşitlemede gönderilir. Çakışmada son değişiklik kalır, değiştirilen sürüm `SyncNotice` olarak bildirilir. `UNRESOLVED` bildirimi için `choice` gerekir. `GOOGLE_CLIENT_SECRET` yoksa `POST /calendars` 503 döner. Eşitleme hatası 502 döner, kuyruk korunur.
- Öneriler yalnızca okunur ve ayarlardaki anahtar kapalıyken boş liste döner. En çok 5 öneri verilir, kayıt ancak kullanıcı kabul edince günlük ve haftalık plan uçlarıyla değişir. Rapor aralığı en fazla 370 gündür.
- Hatırlatmalar kaynak kaydın değiştiği transaction içinde planlanır. SS-6, görev değişikliklerinde aynı `scope` ile `reminders.taskListener(scope).taskChanged(task)` çağırmalıdır. Gönderilemeyen hatırlatma 30 dakika boyunca yeniden denenir. `FCM_SERVICE_ACCOUNT` yoksa planlama sürer, gönderim yapılmaz ve `habitReminders` desteklenen özelliklerde görünmez.
- `GET /tasks` filtresiz çağrıldığında tamamlanmamış ve arşivlenmemiş görevleri döner. `status`, `parentTaskId` veya `archived=true` verilirse tamamlananlar da gelebilir. `dueFrom` ve `dueTo` Owner saat dilimindeki günlerdir ve sınırlar dahildir. Misyon filtresi alt misyonları kapsamaz.
- `PUT /tasks/:id` için `missionId` ve `title` zorunludur, gönderilmeyen diğer alanlar korunur. Misyon değişir ve `goalId` gönderilmezse hedef kaldırılır. Yalnızca `DEFERRED` durumunda `deferredUntil` bulunur ve yeni tarih bugünden sonra olmalıdır. Ertelenen görev, bugünden o tarihe kadarki günlük listelerden çıkar. `COMPLETED` durumu bugünün tarihini yazar.
- `POST /tasks/:id/complete` görevi verilen günün listesinde tek kayıtla tutar ve tekrarında ilk tarihi korur. Gelecek tarih 400 döner. Arşivleme ve silme `confirmed: true` ister ve bütün alt görevlere uygulanır. Arşivlenen görev değiştirilemez, geçmiş günlerde ve raporlarda kalır.
- Takvim için manuel yenileme ve periyodik poll aynı SchedulerService.poll çağrısını paylaşır. Rollover, dispatchDue, applyExternalChange, scheduleReminder, listener ve provider arayüzleri yalnızca sunucudadır.

## Hesap verileri

- `GET /account/export` tek bir JSON dosyası döner. `formatVersion` değeri 1, `exportedAt` UTC, `records` ise tablo adıyla erişilen 31 dizidir. Kişisel metinler açık biçimdedir. Kimlik doğrulama verileri, eşitleme tokenları ve cihaz tokenları dosyaya eklenmez.
- `DELETE /account` gövdesi `{"confirmed":true,"updatedAt":"…"}` biçimindedir. Zaman damgası son `GET /settings` sonucundan alınır. Yanlış onay 400, eski sürüm 409 döner. Başarılı işlemden sonra cihaz kayıtları ve sahip verileri silinir, mevcut oturumlar kullanılamaz. Yerel işlem tamamlandıktan sonra kayıtlı Google takvim erişimleri iptal edilmeye çalışılır. Sağlayıcıya erişim hatası yerel silmeyi engellemez.
- Ayarların GET ve PUT yanıtında isteğe bağlı `supportedFeatures` listesi, sunucunun etkinleştirdiği anahtarları bildirir. Web ve Android yalnızca bunları gösterir. Liste PUT gövdesine eklenmez. Bildirilmeyen bir özelliği açma isteği 400 döner. `habitReminders` yalnızca bildirim kanalı yapılandırılmışsa sunulur. Saat dilimi, bildirim ön süreleri ve planlama saatleri kalıcıdır.

| İşlem | Yöntem ve yol | Girdi | Yanıt | Durum |
|---|---|---|---|---|
| getVision | `GET /vision` | - | Vision | 501 |
| saveVision | `PUT /vision` | TextEdit | Vision | 501 |
| saveValue | `PUT /values/:id` | ValueData | Value | 501 |
| deleteValue | `DELETE /values/:id` | Version | void | 501 |
| draftMission | `POST /missions/draft` | MissionAnswers | string | 501 |
| saveMission | `PUT /missions/main` | TextEdit | Mission | 501 |
| getMissionTree | `GET /missions` | - | Mission[] | 501 |
| getRoles | `GET /roles` | - | Role[] | 501 |
| getGoals | `GET /missions/:id/goals` | - | Goal[] | 501 |
| getMissionHistory | `GET /missions/:id/history` | - | MissionVersion[] | 501 |
| saveSubMission | `PUT /missions/:id` | MissionData | Mission | 501 |
| deleteSubMission | `DELETE /missions/:id` | Version | void | 501 |
| saveRole | `PUT /roles/:id` | RoleData | Role | 501 |
| deleteRole | `DELETE /roles/:id` | Version | void | 501 |
| createGoal | `POST /goals` | GoalData | Goal | 501 |
| getGoalProgress | `GET /goals/:id/progress` | - | number | 501 |
| getMissionProgress | `GET /missions/:id/progress` | - | number | 501 |
| completeGoal | `POST /goals/:id/complete` | Completion | Goal | 501 |
| reopenGoal | `POST /goals/:id/reopen` | Version | Goal | 501 |
| archiveGoal | `POST /goals/:id/archive` | Confirm | Goal | 501 |
| getAchievements | `GET /achievements` | - | Goal[] | 501 |
| capture | `POST /inbox` | NewText | InboxItem | 501 |
| getInbox | `GET /inbox` | - | InboxItem[] | 501 |
| processItem | `POST /inbox/:id/process` | ProcessItem | Task | 501 |
| discardInboxItem | `DELETE /inbox/:id` | Confirm | void | Etkin |
| createTask | `POST /tasks` | TaskData | Task | Etkin |
| updateTask | `PUT /tasks/:id` | TaskEdit | Task | Etkin |
| completeTask | `POST /tasks/:id/complete` | Completion | Task | Etkin |
| findTasks | `GET /tasks` | TaskFilter | Task[] | Etkin |
| getContexts | `GET /contexts` | - | Context[] | Etkin |
| createContext | `POST /contexts` | ContextData | Context | Etkin |
| getChecklist | `GET /tasks/:id/checklist` | - | ChecklistItem[] | Etkin |
| saveChecklistItem | `PUT /tasks/:id/checklist/:itemId` | ChecklistData | ChecklistItem | Etkin |
| deleteChecklistItem | `DELETE /tasks/:id/checklist/:itemId` | Version | void | Etkin |
| addTaskNote | `POST /tasks/:id/notes` | NewText | Note | Etkin |
| getTaskNotes | `GET /tasks/:id/notes` | - | Note[] | Etkin |
| getTimeEntries | `GET /tasks/:id/time` | - | TimeEntry[] | Etkin |
| recordTime | `POST /tasks/:id/time` | TimeData | TimeEntry | Etkin |
| archiveTask | `POST /tasks/:id/archive` | Confirm | Task | Etkin |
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
