## Ne yapıldı + değişen dosyalar
- Son kapsam düzeltmesi: ek Apple/Google makbuz API doğrulaması ve sunucu indirme izinleri geri alındı. Mevcut uygulama Premium kontrolü kullanılır: normal kullanıcı İndir'e basınca mevcut üyelik ekranı açılır; iptalde iş/aktarım başlamaz. Aktif Premium/GodMode indirir. Yeni mağaza hesabı veya anahtar kurulumu gerekmez. `public/app.js`, `reader-bridge.js`, `server.mjs`, uygulamanın `premium.dart` / `remote_search_page.dart` önceki akışına döndü; JS sürümü yenilendi.
- Kaynak A/B araması herkese açık; uygulamada A/B indirmesi mevcut Premium ekranıyla korunur. Native onay gelmeden indirme işi başlamaz; kütüphaneye aktarmadan önce üyelik tekrar kontrol edilir. İptalde iki kaynakta da sıfır iş oluştu (`public/app.js`, `reader-bridge.js` ve testleri; uygulamada `premium.dart`, `remote_search_page.dart`).
- `catalog-access.mjs`, `godmode-discovery.mjs`, `publish-godmode.mjs`, `server.mjs`: normal cihazlar ayrı katalog yetkisiyle otomatik bağlanır; aile uçları sunucuda 403 verir, başkalarının indirme geçmişi listelenmez. Tam aile anahtarı yayımlanmaz. Premium mevcut native mekanizmayla kontrol edilir; sunucuda mağaza makbuzu doğrulaması eklenmedi.
- `swarm.mjs`, `swarm_bridge.py`, `setup-swarm-download.py`: Kaynak B gerçek indirmesi eklendi. Gutenberg HTTPS; eşleştirilmiş arşiv EPUB/PDF kayıtları BitTorrent üzerinden, upstream bütünlük kontrolü korunarak iner. Desteklenmeyen kayıtta açıklama gösterilir. Boyut/imza/yol ve disk alanı denetlenir; mevcut farklı dosya ezilmez.
- Çıktı masaüstündeki mevcut ebook klasörü + Leader Reader kütüphanesi. Hedef seçimi veya ayrıca Safari/Dosyalar indirmesi yok; uygulamanın mevcut dosya depolama/paylaşım ayarları değişmedi. Bağımsız tarayıcı indirme düğmesi kapalıdır.
- Kurulum hazır: `D:/EbookRemote/bin/aria2c.exe`, `D:/EbookRemote/swarmholler/releases.db`; 126 arşiv / 5.998.794 eşleştirme. Python `D:/EbookRemote/python`. Upstream manifest Windows CRLF normalizasyonu yapar; hash kontrolü kaldırılmadı. Motor aktarımda parça paylaşabilir; tamamlanınca seed-time=0 ile durur.
- `public/appearance.js`, `index.html`: normal kullanıcı markası Leader Reader, aile modunda GodMode; açık/koyu tema ve aynı yazar listeleri korunur. Kaynak başlıkları Kaynak A/B.
- 16 Node + 7 Python testi geçti. İki gerçek kamu malı EPUB (HTTPS ve torrent) yalnız geçici doğrulama klasörüne indirildi; masaüstüne örnek kitap eklenmedi. Üretim servisi yeni kodla yeniden başlatıldı, tünel korundu. Canlı katalog yetkisiyle aile reddi doğrulandı.

## Yarım kalan
- Bu kontrol uygulama akışındadır; doğrudan katalog API çağrısına karşı mağaza makbuzu doğrulaması bu kapsamda yoktur. Bunu sunucuda doğrulanmış Premium diye sunma veya ayrı talep olmadan tekrar mağaza API kurulumuna girme.
- Apple'da bu deneme sırasında oluşturulan kullanılmayan IAP anahtarı uygulamaya/servise bağlanmadı. İndirildiği görüldü; yerel dosya yolu doğrulanmadı. Anahtar/kimlikleri devir notuna yazma.
- Yeni native Premium/bağlantı akışı sonraki uygulama sürümüne dahil edilmeli; gerçek iPhone/Android satın alma ve aktarım akışı cihazda doğrulanmalı. Mağaza/test yayını yapılmadı.
- Her Kaynak B kaydı indirilebilir değildir: eşleştirme ve erişilebilir eşler gerekir. Bilgisayar açık/uyanık olmalıdır; otomatik başlangıç yok.
- Sunucuda mağaza makbuzu doğrulaması yok; uygulama dışı API çağrılarına karşı Premium yetkilendirmesi ayrıca kurulmalıdır. Katalog API anahtarı Premium kanıtı değildir.

## Denenip olmayan ve nedeni
- Windows aria2 manifest çıktısındaki CRLF infohash kontrolünü bozuyordu; yalnız satır sonları normalize edilerek çözüldü.
- İlk Pages yayını ayar açılmadan başarısızdı; açılınca düzeldi. Katalog C: yerine yeterli alan olan D: üzerinde tutulur.

## Sıradaki adım
- GitHub Pages yayını ve normal cihaz keşif kaydını doğrula; sonraki uygulama sürümünde gerçek cihaz/satın alma testlerini tamamla. Kullanıcı istemeden mağaza yayını başlatma.
- `start.ps1` servis/tünel/keşif kaydını başlatır; `stop.ps1` sahip olunan süreçleri durdurur. Yerel durum/aile verisi `%LOCALAPPDATA%/EbookRemote` içinde; anahtarları depoya/devir notuna yazma.
