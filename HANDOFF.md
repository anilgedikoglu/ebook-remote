## Ne yapıldı + değişen dosyalar
- Kaynak A/B araması herkese açık; uygulamada A/B indirmesi mevcut Premium ekranıyla korunur. Native onay gelmeden indirme işi başlamaz; kütüphaneye aktarmadan önce üyelik tekrar kontrol edilir. İptalde iki kaynakta da sıfır iş oluştu (`public/app.js`, `reader-bridge.js` ve testleri; uygulamada `premium.dart`, `remote_search_page.dart`).
- `catalog-access.mjs`, `godmode-discovery.mjs`, `publish-godmode.mjs`, `server.mjs`: normal cihazlar ayrı katalog yetkisiyle otomatik bağlanır; aile uçları sunucuda 403 verir, başkalarının indirme geçmişi listelenmez. Tam aile anahtarı yayımlanmaz.
- `premium-verifier.mjs`, `download-permit.mjs`, `server.mjs`: katalog yetkisi indirmeye yetmez. Apple resmî kitaplığı imza/zincir/OCSP ve App Store Server API güncel işlemini; Google resmî auth ile Play satın alma API'sini doğrular. Yalnız geçerli ürün/süre ve iade edilmemiş satın alma kitap başına en fazla 5 dakikalık izin verir. İş oluşturma, doğrudan dosya erişimi ve dosya bileti bu izni ister. Aile sahibi mevcut özel yetkiyle indirmeye devam eder; normal Premium aile açmaz.
- Eski ücretli iOS uygulama alıcısı için Apple imzalı AppTransaction ve özgün build <43 denetlenir. Native kanıt köprüsü `ios/Runner/AppDelegate.swift`, `lib/premium.dart`, `lib/remote_search_page.dart`; makbuz JS'ye veya diske yazılmaz. Web yalnız süreli izni bellekte alır; aktarımda izin yenilenir. Eksik/eski köprü katalog kullanıcısına indirme hakkı vermez.
- `swarm.mjs`, `swarm_bridge.py`, `setup-swarm-download.py`: Kaynak B gerçek indirmesi eklendi. Gutenberg HTTPS; eşleştirilmiş arşiv EPUB/PDF kayıtları BitTorrent üzerinden, upstream bütünlük kontrolü korunarak iner. Desteklenmeyen kayıtta açıklama gösterilir. Boyut/imza/yol ve disk alanı denetlenir; mevcut farklı dosya ezilmez.
- Çıktı masaüstündeki mevcut ebook klasörü + Leader Reader kütüphanesi. Hedef seçimi veya ayrıca Safari/Dosyalar indirmesi yok; uygulamanın mevcut dosya depolama/paylaşım ayarları değişmedi. Bağımsız tarayıcı indirme düğmesi kapalıdır.
- Kurulum hazır: `D:/EbookRemote/bin/aria2c.exe`, `D:/EbookRemote/swarmholler/releases.db`; 126 arşiv / 5.998.794 eşleştirme. Python `D:/EbookRemote/python`. Upstream manifest Windows CRLF normalizasyonu yapar; hash kontrolü kaldırılmadı. Motor aktarımda parça paylaşabilir; tamamlanınca seed-time=0 ile durur.
- `public/appearance.js`, `index.html`: normal kullanıcı markası Leader Reader, aile modunda GodMode; açık/koyu tema ve aynı yazar listeleri korunur. Kaynak başlıkları Kaynak A/B.
- 16 Node + 7 Python testi geçti. İki gerçek kamu malı EPUB (HTTPS ve torrent) yalnız geçici doğrulama klasörüne indirildi; masaüstüne örnek kitap eklenmedi. Üretim servisi yeni kodla yeniden başlatıldı, tünel korundu. Canlı katalog yetkisiyle aile reddi doğrulandı.

## Yarım kalan
- Güncel doğrulama: 22 Node testi ve 32 hedefli Flutter testi geçti; Play tam uygulama testleri 366 başarılı / 15 mevcut atlama. Yeni native Swift köprüsünün iOS derlemesi ve gerçek satın alma kabul testi bekliyor.
- Yeni native Premium/bağlantı akışı sonraki uygulama sürümüne dahil edilmeli; gerçek iPhone/Android satın alma ve aktarım akışı cihazda doğrulanmalı. Mağaza/test yayını yapılmadı.
- Her Kaynak B kaydı indirilebilir değildir: eşleştirme ve erişilebilir eşler gerekir. Bilgisayar açık/uyanık olmalıdır; otomatik başlangıç yok.
- Kritik kurulum: Apple In-App Purchase API anahtarı ve Google Play satın alma doğrulama hesabı mevcut değil. `%LOCALAPPDATA%/EbookRemote/premium-verification.json` bunların repo dışı dosya yollarını içermeli (`premium-verification.example.json`). `node check-premium-config.mjs` yalnız hazır/eksik gösterir. Yapılandırılana kadar normal ücretli indirmeler güvenli biçimde reddedilir; arama/aile etkilenmez. Gerçek mağaza kanıtıyla canlı kabul testi henüz yapılmadı; hazır diye sunma.

## Denenip olmayan ve nedeni
- Windows aria2 manifest çıktısındaki CRLF infohash kontrolünü bozuyordu; yalnız satır sonları normalize edilerek çözüldü.
- İlk Pages yayını ayar açılmadan başarısızdı; açılınca düzeldi. Katalog C: yerine yeterli alan olan D: üzerinde tutulur.

## Sıradaki adım
- Apple/Google satın alma API erişimlerini bağla; geçerli gerçek makbuzla kabulü doğrula. App Store Connect tarayıcısı giriş istiyor; mevcut ASC yayın anahtarı ayrı IAP anahtarı yerine kullanılamaz. Google Play geliştirici oturumu açık ama servis hesabı yok. Yeni yetki oluşturma adımında tarayıcı onayı gerekir.
- Sonraki uygulama sürümünde gerçek cihaz/satın alma testlerini tamamla. Kullanıcı istemeden mağaza yayını başlatma.
- `start.ps1` servis/tünel/keşif kaydını başlatır; `stop.ps1` sahip olunan süreçleri durdurur. Yerel durum/aile verisi `%LOCALAPPDATA%/EbookRemote` içinde; anahtarları depoya/devir notuna yazma.
