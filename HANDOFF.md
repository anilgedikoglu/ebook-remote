## Ne yapıldı + değişen dosyalar
- GodMode araması Leader Reader ile aynı siyah/beyaz görünümü kullanır; görünen kaynak adları Kaynak A/B, marka GodMode (`public/index.html`, `style.css`, `app.js`, `manifest.webmanifest`, `icon.svg`). Kaynak kimlikleri/API ve indirme davranışı korunur.
- `public/appearance.js` CSS'ten önce uygulamanın theme/embedded parametrelerini alır; `ebookReaderAppearance` canlı tema değişimini uygular. Uygulama seçimi cihaz temasından önceliklidir; bağımsız tarayıcı cihaz temasını izler. CSS eski uygulamanın beyaz inline zemin zorlamasına karşı da okunabilir kalır. Asset sürüm parametreleri eski CSS/JS önbelleğini aşar; yerel servis appearance.js sunar (`server.mjs`).
- `test/appearance.test.mjs` ilk çizim, uygulama önceliği, canlı değişim ve bağımsız tema kontrolleri. Toplam 13 Node + 3 Python testi geçti. Örnek API ile gerçek web sayfasının açık/koyu sonuç listesi ve kitap ayrıntısı tarayıcıda incelendi; örnekler üretim sayfasına eklenmedi.
- GodMode cihazları artık elle eşleştirilmeden bağlanır. `godmode-discovery.mjs`, `publish-godmode.mjs`: güncel tünel ve servis anahtarı mevcut aile paket biçiminde şifrelenip `godmode/connection.bin` olarak yayımlanır; değişiklik yoksa commit atılmaz. Aile anahtarı yalnız sahibin yerel durum klasöründe (`godmode-key.bin`), git dışında tutulur. GitHub yazma işlemi yalnız bu bilgisayarın mevcut gh oturumuyla yapılır; uygulamalara GitHub yetkisi verilmez.
- `start.ps1` dış tünel hazır olunca otomatik kaydı günceller. `public/app.js` native bağlantıyı başlangıç kontrolüyle çakıştırmaz ve hazır bildirimi gönderir; eski bağlantı kontrolü 8 saniyede sonlanır. `test/godmode-discovery.test.mjs` ile paket/yayın/yenileme doğrulandı; toplam 9 Node testi geçti.
- GodMode cihazları için `family-store.mjs` + `server.mjs`: eşleştirme korumalı, yalnız ekleme yapan şifreli kitap aktarımı. İçerik/metadata opak saklanır; anahtar servise gitmez. Aynı kimlik üzerine yazılmaz, DELETE desteklenmez, eşzamanlı eklemeler seri kaydedilir. Kalıcı dosyalar `%LOCALAPPDATA%/EbookRemote/family` içinde. `test/family-store.test.mjs`: erişim, eşzamanlı ekleme, kalıcılık ve silmeme doğrulandı.
- `public/app.js`: güvenilir uygulama kanalına mevcut bağlantıyı aktarır; yerel güvenli depodaki bağlantı WebView'a geri verilebilir. Tavsiyeler'deki sonuçtan seçilen kitabı `query`/`book` parametreleriyle doğrudan açar. `server.mjs` yerel `author-books.js` sunumunu da kapsar.
- `public/app.js`, `public/author-books.js`, `public/style.css`: arama sonuçları ve kitap ayrıntısı altında aynı yazarın diğer kitapları iki kaynakta ayrı, sayfalı listelenir. İlk eşleşmenin yazarı arama altında kullanılır; ayrıntıda seçilen kitabın yazarı kullanılır. Başka yazarlar ve aynı başlığın tekrarları süzülür. `test/author-books.test.mjs` eşleştirme testi eklendi.
- GitHub Pages arayüzü ve Windows servisi çalışıyor. Node 24, zlib MCP, cloudflared ve QR/Bearer eşleştirme kullanılıyor.
- `server.mjs`, `mcp.mjs`, `public/*`: arama/ayrıntı, masaüstü ebook klasörüne indirme ve aynı dosyayı telefona sunma; CORS ve süreli indirme bağlantıları mevcut. `public/reader-bridge.js` ve `app.js`, Leader Reader WebView kanalında dosyayı uygulama kütüphanesine aktarır; başarı yalnız yerel kayıt onayıyla bildirilir. Normal tarayıcıda Dosyalar indirmesi sürer.
- `swarm.mjs`, `swarm_bridge.py`, `setup-swarm.ps1`: gerçek Swarmholler başlangıç kataloğu. Z-Library ve Swarm sonuçları ayrı; hata ve sayfalama birbirinden bağımsız.
- Yerel Swarm kataloğu tamamlandı: 11.861.671 kayıt, 1,71 GiB indeks. Veri `D:/EbookRemote/swarmholler`, Python `D:/EbookRemote/python` içinde. Canlı HTTPS üzerinde aynı sorgu her iki kaynaktan 10 sonuç verdi; Swarm ayrıntısı doğrulandı.
- 7 Node testi geçti; 3 Python testi mevcut. Kaynak dışı veriler ve anahtarlar depoya eklenmez.

## Yarım kalan
- Uygulamanın kendi gece seçiminin kesin aktarımı için Leader Reader'daki eşleşen `remote_search_page.dart` değişikliği yeni uygulama sürümüne dahil edilmeli; gerçek iPhone/Android WebView'da ayrıca doğrulanmalı. Web bağımsız tarayıcıda da cihaz temasını destekler.
- Yeni karşılıklı aile aktarımı için her cihazda güncel uygulama, otomatik bağlantıyı içeren uygulama sürümü ve açık bilgisayar gerekir; cihazlara adres/anahtar girilmez. Yeni kodun gerçek iPhone'lar arasında aktarımı henüz denenmedi. Kitap başına mevcut 50 MiB paylaşım sınırı korunur.
- iPhone üzerinde gerçek dosya indirme/Dosyalar kaydı kullanıcı tarafından henüz doğrulanmadı.
- Swarm kaynağı yalnız arama/ayrıntı için bağlı; indirme Z-Library sonuçlarına ait. Swarm ayrıntısından aynı başlık yeniden aranabilir. BitTorrent başlatılmaz.
- Bilgisayar açık kalmalı. Arayüz adresi sabit; Quick Tunnel adresi yeniden başlatıldığında değişebilir. Otomatik başlangıç yok.

## Denenip olmayan ve nedeni
- İlk Pages yayını ayar açılmadan başladı; ayar açılıp deploy tekrar çalıştırılınca geçti.
- C: sürücüsünde gerekli 11 GiB alan yoktu; katalog D: üzerinde kuruldu.
- z-lib.gd girişte hata verdi; article.sk ile oturum doğrulandı.

## Sıradaki adım
- Kullanıcı mevcut arayüzü yenileyip iki ayrı kaynakta arama yapabilir. Swarm indirmesi ayrıca talep edilirse ayrı entegrasyon gerekir.
- `start.ps1` servisi/QR sayfasını açar; `stop.ps1` yalnız sahip olunan süreçleri kapatır. Ayarlar `%LOCALAPPDATA%/EbookRemote` içinde. Anahtar/hesap bilgisini devir notuna yazma.
