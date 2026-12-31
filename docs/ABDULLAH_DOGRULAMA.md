# Abdullah'ın geliştirme ve doğrulama durumu

Bu kayıt, PR #7'de önerilen iş bölümünü temel alır. İş bölümü PR'ı henüz ekip tarafından onaylanıp birleştirilmemiştir.

Vizyon, misyon, hedefler, Inbox, görev ekranında misyon ve başarı günlüğüne ilişkin geliştirmeler ayrı inceleme dalında hazırlanmıştır. Inbox dönüşümleri aynı veritabanı işleminde gerçekleştirilir. Görev oluşturma ve aktif listeleme temeli, Akif'in geliştireceği görev modülünün tamamı değildir. Görev durumu ve değişiklikleriyle uçtan uca kabul, Akif'in servisiyle entegrasyona bağlıdır.

## Abdullah'a önerilen NFR kontrolleri

| Kontrol | Kanıt veya kalan iş |
|---|---|
| NFR-U1 | Inbox ekranı ve yazılı yakalama mevcut. Uygulamanın tüm ana ekranlarından iki etkileşim sınırı ayrıca gösterilmelidir. |
| NFR-U3 | Ayarlar ve öneri varsayılanları mevcut testlerle kontrol edilir. Tüm desteklenen özellikler son sürümde yeniden değerlendirilmelidir. |
| NFR-R1 | Başarılı yanıtın işlem tamamlandıktan sonra verilmesi ve hata durumunda geri alma davranışı API testleriyle kontrol edilir. |
| NFR-P2 | Gerçek cihazda ses tanımanın bitiminden kayda kadar geçen süre ölçülmedi. |
| NFR-S3 | Son sürümde etkilenen tasarım ve UML kaynakları ekip tarafından kodla karşılaştırılmalıdır. |
| NFR-IF3 | Android için sistem konuşma tanıma modülü ve tarayıcı için desteklenen konuşma API'si hazırlanmıştır. Gerçek mikrofonla test gereklidir. |
| NFR-IF5 | HTTPS ve API sözleşmesi `docs/OPERATIONS.md` ve `docs/API.md` içinde açıklanmıştır. Son dağıtım adresinde istemciyle doğrulama gereklidir. |
| NFR-PK2 | ARM64 APK daha önce derlenmiştir. Gösterim cihazında güncel sürümün kurulması ve tüm ekranların testi henüz yapılmadı. |
| NFR-PK3 | Temiz kurulum adımları `docs/SETUP.md` ve `docs/OPERATIONS.md` içindedir. Farklı bir bilgisayarda baştan sona test henüz yapılmadı. |
| NFR-L1 | JSON dışa aktarma ve onaylı silme davranışları API testlerinde kontrol edilir. Nihai sürümde bütün modüllerin kişisel verileri yeniden gözden geçirilmelidir. |
| NFR-L2 | Yerel HTTPS kurulum adımları ve sırları koruma mekanizmaları vardır. Üretim ortamı ve son API yanıtları ayrıca doğrulanmalıdır. |
| NFR-L5 | Vizyon ve misyon şifrelemesi ile eski misyon sürümleri veritabanı testlerinde kontrol edilir. Diğer korunan alanlar için son sürüm kapsamı ayrıca gözden geçirilmelidir. |

Son entegrasyon, birleştirme ve sürüm hazırlığı PR #7'de Abdullah'a önerilmiştir. Bu işler diğer modüller ve ekip onayları geldikten sonra tamamlanabilir. Teslim paketinin sorumlusu aynı öneride Akif'tir.
