## Ne yapıldı + değişen dosyalar
- GitHub Pages arayüzü ve yerel Windows servisi çalışıyor. Node 24; giriş yapılmış zlib MCP hesabı, cloudflared Quick Tunnel ve QR eşleştirme kullanılıyor.
- `server.mjs`, `mcp.mjs`, `public/*`: arama/ayrıntı, masaüstü ebook klasörüne kaydetme ve aynı dosyayı telefona sunma. CORS, Bearer eşleştirme, dosyaya özel süreli indirme bağlantıları mevcut.
- `swarm.mjs`, `swarm_bridge.py`, `setup-swarm.ps1`: gerçek Swarmholler başlangıç kataloğuna salt okunur erişim. Z-Library ve Swarm sonuçları ayrı bölümlerde; sayfalama ve hata durumları bağımsız.
- Swarm kaynağı yalnız arama/ayrıntı için bağlı; indirme düğmesi Z-Library sonuçlarına ait. Swarm ayrıntısından aynı başlık yeniden aranabilir. BitTorrent başlatılmaz.
- 4 Node + 3 Python testi yerelde ve GitHub CI üzerinde geçti. Swarm sürümü kurucuda sabitlenmiştir. Kaynak dışı veriler ve anahtarlar depoya eklenmez.

## Yarım kalan
- D: sürücüsündeki Swarm katalog girdileri indiriliyor; tamamlandıktan sonra gerçek çift kaynak aramasını doğrula.
- iPhone'da gerçek dosya indirme/Dosyalar'a kayıt kullanıcı tarafından henüz doğrulanmadı.
- Bilgisayar açık kalmalı. Arayüz adresi sabit; Quick Tunnel adresi yeniden başlatıldığında değişebilir. Otomatik başlangıç yok.

## Denenip olmayan ve nedeni
- İlk Pages yayını Pages ayarı açılmadan başladı; ayar açılıp deploy tekrar çalıştırılınca geçti.
- C: sürücüsünde katalog için gerekli 11 GiB boş alan yok; Swarm kaynak/verileri `D:/EbookRemote/swarmholler`, Python ortamı `D:/EbookRemote/python` altında.
- z-lib.gd girişte hata verdi; article.sk ile oturum doğrulandı.

## Sıradaki adım
- Devam eden fetch/build tamamlandıktan sonra `SwarmClient` ve canlı HTTPS üzerinden gerçek sonuçları/detayı doğrula.
- `start.ps1` servisi ve QR sayfasını açar; `stop.ps1` yalnız sahip olunan süreçleri kapatır. Ayarlar `%LOCALAPPDATA%/EbookRemote` içinde. Anahtar veya hesap bilgilerini devir notuna yazma.
