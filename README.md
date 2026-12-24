# Ebook Remote

iPhone'dan Z-Library'de arama, kitap ayrıntıları ve çift kopyalı indirme. Mac veya Apple geliştirici hesabı gerekmez. Ana ekrana eklenen web uygulamasıdır; yerel WidgetKit widget'ı veya Claude uygulaması eklentisi değildir. Claude API anahtarı kullanmaz.

## GitHub Pages arayüzü

`public/` klasörü `.github/workflows/pages.yml` ile GitHub Pages'e yayımlanır. Depoda Pages kaynağını **GitHub Actions** olarak ayarla. Arayüz statiktir; kitap arama/indirme için Windows servisi gerekir. Kalıcı arayüz adresini `%LOCALAPPDATA%\EbookRemote\frontend-url.txt` içine yazıp `start.ps1` çalıştırınca QR kodu bu arayüzü bilgisayar servisinin güncel adresiyle eşleştirir. Servis yalnız o arayüzün origin'ine CORS izni verir. Adres değiştiğinde uygulamadaki Bağlan bölümünden bilgisayar bağlantısı güncellenebilir; ana ekran kısayolu aynı kalır.

GitHub Pages, sunucu tarafında Node veya zlib çalıştırmaz. Hesap bilgileri, indirilen kitaplar, eşleştirme anahtarı ve bilgisayara özgü servis adresleri depoya eklenmez.

## Başlatma

Gerekenler: Windows, Node.js 22+, giriş yapılmış zlib CLI ve dış erişim için cloudflared.

```powershell
npm ci
.\start.ps1
```

Bilgisayarda açılan eşleştirme sayfasının QR kodunu iPhone kamerasıyla okut. Safari'de Paylaş → Ana Ekrana Ekle. Kurulum bilgileri ve erişim anahtarı `%LOCALAPPDATA%\EbookRemote` içinde kalır; depoya veya sohbetlere eklenmez.

Yalnız bilgisayarda denemek için `.\start.ps1 -LocalOnly` kullanılabilir.

### Bilgisayardan servis kontrolü

```powershell
.\services.ps1 -Action Status
.\services.ps1 -Action Off
.\services.ps1 -Action On
```

Bu komutlar yalnız kitap arama sunucusunu ve dış bağlantı tünelini yönetir;
telefon uygulamasını değiştirmez. `On` tarayıcı/QR penceresi açmadan mevcut
servisleri başlatır, tünel adresi değişirse otomatik bağlantı kaydını yeniler.
`Off` devam eden arama/indirmeleri ve bu servislere ait alt süreçleri durdurur.
Dosyalar, hesap oturumu ve eşleştirme anahtarı korunur. İşlem yapmadan kontrol
etmek için `-WhatIf` kullanılabilir.

## Kullanım

Arama iki ayrı bölüm döndürür: **Z-Library’de bulunanlar** (çevrimiçi hesap) ve **Swarmholler’da bulunanlar** (bilgisayardaki yerel katalog). Her kaynağın sayfalaması ve hata durumu bağımsızdır. Swarmholler kaydı dosyanın indirilmesinin mümkün olduğunu garanti etmez. Bu entegrasyon Swarmholler için yalnız arama ve ayrıntı okur; BitTorrent başlatmaz. İndirme Z-Library sonuçları için bağlıdır. Swarm ayrıntısındaki düğme aynı başlığı Z-Library’de de arar.

1. Kitap adı, yazar veya ISBN yaz. İstersen dil, EPUB/PDF ve yıl filtrelerini kullan.
2. Sonuca dokun; mevcut başlık, yazar, dil, yayınevi, boyut ve diğer ayrıntıları incele. Kaynakta olmayan bilgiler gösterilmez.
3. “Telefona ve bilgisayara indir” düğmesine dokun. Dosya önce masaüstündeki `ebook` klasörüne kaydedilir; sonra aynı kopyanın telefon indirmesi başlatılır.
4. Safari indirme onayı gösterirse kabul et. Dosya, Safari ayarındaki İndirilenler klasörüne (iCloud Drive veya iPhone'umda) gider. Kitaplığım → Dosyalar'a indir düğmesi de kullanılabilir. Web uygulamaları kullanıcının seçtiği herhangi bir Dosyalar klasörüne sessizce yazamaz. Sayfa arka plandayken iOS indirmeyi duraklatabilir; Kitaplığım'dan devam et.

Aynı kitap için tekrar düğmeye basmak Zlib'den yeniden indirmez; kayıtlı bilgisayar kopyasını sunar. Başarısız veya kesilmiş işler otomatik yeniden denenmez. Dosyayı kontrol et; gerekirse servis durmuşken ilgili işi `%LOCALAPPDATA%\EbookRemote\jobs.json` dosyasından kaldır. İndirme hatası varsa tamamlandı olarak işaretlenmez.

## Dış erişim ve sınırlar

- Servis yalnız `127.0.0.1:8787` üzerinde dinler. Cloudflare Quick Tunnel dışarıya HTTPS adresi sağlar; modem portu veya güvenlik duvarı açılmaz. Zlib parolası/session dosyası telefona aktarılmaz.
- Quick Tunnel ücretsiz geçici bağlantıdır, yeniden başlatıldığında adresi değişebilir ve süreklilik garantisi yoktur. Adres değişince yeni QR kodunu okut ve ana ekran kısayolunu yeniden ekle. Kalıcı adres için kullanıcıya ait Cloudflare hesabı ve alan adıyla named tunnel kurulmalıdır.
- Bilgisayarın açık, internete bağlı ve uyanık kalması gerekir. Büyük dosyalarda tünel/telefon bağlantısı kesilebilir; bilgisayar kopyası korunur.
- Eşleştirme anahtarı bilgisayarda ve eşleştirilen tarayıcının yerel deposunda saklanır. Farklı origin'deki Pages arayüzü API'ye Authorization başlığıyla bağlanır; aynı origin'de HttpOnly/SameSite çerezi de desteklenir. Anahtar URL parçasından alındıktan sonra adres çubuğundan silinir. Dosya indirmelerinde yalnız o dosyaya erişen, 5 dakika geçerli imzalı bağlantı kullanılır. QR kodunu paylaşma. İptal için servisi durdur, `pairing-key.txt` dosyasını kaldır ve yeniden başlat; eski oturumlar geçersiz olur.
- Kindle, WeRead, geçmiş silme ve metadata yazma MCP araçları kapalıdır. Sunucu kitap klasörü dışındaki dosyaları sunmaz.
- Bu araç Zlib arama ve indirme işlevlerini kullanır; doğal dil anlama veya Claude sohbeti sağlamaz. Arama kutusunda iPhone klavyesinin dikte özelliği kullanılabilir.

## Swarmholler kataloğunu kurma

Python 3.11+ (SQLite FTS5), Git, curl ve yaklaşık 11 GiB boş alan gerekir. Katalog girdileri yaklaşık 4,5 GB indirilir; hazırlanan başlangıç indeksi yaklaşık 1,7 GiB'dir. Veriyi kaynak kod deposunun dışında tut:

```powershell
.\setup-swarm.ps1 -PythonExe 'C:\Python312\python.exe' -DataRoot 'D:\EbookRemote'
```

Kurucu [Swarmholler](https://github.com/emberian/swarmholler) kaynaklarını sabitlenmiş commit ile alır ve projenin kendi fetch/build adımlarını çalıştırır. Başlangıç kataloğu 2022'ye kadarki Z-Library kayıtları ile Gutenberg'i içerir; güncel ve eksiksiz tüm Anna's Archive kataloğu değildir. Eksik dil/biçim bilgisi filtreli aramada gösterilmez; ISBN alanı bu başlangıç kataloğunda yoktur. Tamamlanan veritabanı yalnız okunur açılır; sorgular proje tokenizer'ıyla hazırlanır. Kaynak ve Python yolları `%LOCALAPPDATA%\EbookRemote\swarm-path.txt` ve `swarm-python.txt` içindedir. Kurulum yoksa veya henüz bitmediyse arayüz bunu belirtir; Z-Library araması çalışmaya devam eder.

## Durdurma

`.\stop.ps1` yalnız bu uygulamanın kayıtlı ve komut satırı doğrulanan süreçlerini kapatır. Otomatik başlangıç veya Windows servisi kurulmaz. Loglar `%LOCALAPPDATA%\EbookRemote` klasöründedir. Giriş gerekiyorsa kendi terminalinde `zlib login` çalıştır.

## Test

```powershell
npm test
python -m unittest discover -s test -p 'test_*.py'
```

Testler eşleştirme, yabancı kaynaklı istek reddi, parametre kontrolü, klasör sınırı, tekrar indirmeme, dosya sunumu, HTTP Range ve yeniden başlatma sonrası kesilen işleri kapsar. Python testleri Swarm katalog kimliklerini, filtreleri, sayfalamayı ve eksik metaveriyi doğrular. Kaynaklardan biri hata verdiğinde diğerinin çalışması da test edilir. Mock dosyalar kullanılır; Zlib indirme kotası tüketilmez.
