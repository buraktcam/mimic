<p align="center">
  <img src="docs/img/logo.png" width="110" alt="mimic logosu">
</p>

<h1 align="center">mimic <sub>by buto</sub></h1>

<p align="center">
  Konuştukça ağzı oynayan, göz kırpan, mimik yapan ve Kick sohbetine tepki veren PNGTuber programı.<br>
  Türkçe, Kick'e özel, tek dosya, kurulum gerektirmez.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Son sürümü indir</b></a> ·
  <a href="#kurulum">Kurulum</a> ·
  <a href="#özellikler">Özellikler</a> ·
  <a href="#sık-sorulan-sorular">Sık sorulan sorular</a>
</p>

<p align="center">
  <img src="docs/img/buto-mimikler.jpg" alt="Buto karakterinin normal, konuşan, göz kırpan, tek göz kırpan, neşeli, şaşkın, kızgın ve utangaç hâlleri">
</p>

---

## mimic nedir?

mimic, yayında kendi yüzün yerine çizilmiş bir karakterin görünmesini sağlar. Sen konuştukça karakterin ağzı sesine göre şekil alır, ara sıra göz kırpar, kaşlarını oynatır, saçı sallanır. İzleyicilerin seni takip ettiğinde, abone olduğunda ya da sohbete bir komut yazdığında karakter buna tepki verir: neşelenir, şaşırır, zıplar, hatta üstüne domates yağar.

Bütün ayarlar Türkçe bir panelden yapılır. Karakter OBS'e bir tarayıcı kaynağı olarak eklenir ve bilgisayarı yormaz.

Yukarıdaki ve aşağıdaki görsellerde gördüğün karakter **Buto**; mimic'in örnek karakteri.

### Öne çıkanlar

- 🗣️ **Gerçekten konuşan ağız.** Türkçe sesli harfleri (a, e, ı, i, o, ö, u, ü) ayırt eder, heceler arasında ağzı bir an kapatır.
- 😉 **İnsan gibi göz kırpma.** Cümle bitince, duraksayınca, mimik değişirken kırpar; konuşurken daha seyrek kırpar.
- 🎭 **Mimikler ve aksiyonlar.** Neşeli, şaşkın, kızgın, utangaç ve daha fazlası; el sallama gibi kısa hareketler.
- 🤖 **Kendiliğinden canlılık.** Gülünce neşelenir, bağırınca şaşırır, uzun süre susunca sıkılır, boşta kalınca kendi kendine hareket eder.
- 💚 **Kick'e özel.** Takip, abone, hediye abone, Kicks ve host olaylarına; sohbet komutlarına tepki. Botrix'in takip mesajlarını da tanır.
- 🍅 **Fırlatma.** İzleyiciler `!fırlat domates` yazınca nesne karaktere uçar, karakter sarsılır ve mimik yapar.
- 🧩 **Kutularla karakter oluşturma.** Hangi görselin neden gerektiği tek tek anlatılır, koyduğun görsel anında kontrol edilir.
- ⌨️ **Kısayollar ve Stream Deck.** Oyun tam ekrandayken bile çalışan klavye kısayolları.
- 🔄 **Tek tıkla güncelleme.** Yeni sürüm çıkınca panelde haber verir.

---

## Özellikler

### Konuşan karakter

mimic mikrofonunu dinler ve sesine göre karakterin ağzını açıp kapatır. Sadece "açık / kapalı" değil:

- **Sesli harfe göre ağız.** Karakterinde farklı ağız şekilleri varsa (A, E, I, O, U, M/B/P, F/V, L), mimic hangi sesi çıkardığını tahmin edip uygun ağzı gösterir. "O" derken dudaklar yuvarlanır, "E" derken yana gerilir.
- **Hece araları.** Kelimelerin ve hecelerin arasında ağız bir an kapanır; konuşma "ağız hep açık" görünmez.
- **Yumuşak geçiş.** Ağız şekilleri ve mimikler arasında kısa, kayarak bir geçiş vardır. Hareketler sekmesindeki **Geçiş yumuşaklığı** ile ayarlanır, istersen tamamen kapatabilirsin.
- **Otomatik ayar.** Ayarlar sekmesindeki **Otomatik ayarla** düğmesine bas, 3 saniye sus, 5 saniye konuş; mimic eşiği kendisi bulur.

### Canlı bir yüz

<img src="docs/img/panel-hareketler.jpg" alt="Hareketler sekmesi" width="100%">

Hareketler sekmesinden her birini açıp kapatabilir, ne kadar ve ne sıklıkla olacağını ayarlayabilirsin:

| Hareket | Ne yapar |
|---|---|
| Göz kırpma | Birkaç saniyede bir, bazen arka arkaya iki kez kırpar. Tek göz kırpma karesi varsa ara sıra göz kırpar. Cümle bitince ve mimik değişirken de kırpar. |
| Kaş | Vurgulu konuşunca kaşlar kalkar, ara sıra kendiliğinden oynar. |
| Göz bebekleri | Karakterinde varsa ara sıra yana ya da sohbete bakıp geri döner. |
| Saç | Saç ayrı bir katman olarak çıkarılır; konuşurken ve zıplarken yaylı gibi sallanır. |
| Nefes ve zıplama | Sessizken hafifçe nefes alır, konuşurken istersen hafifçe zıplar. İstersen gövdeyi tamamen sabitleyip sadece yüzü oynatabilirsin. |

### Mimikler, aksiyonlar ve kendiliğinden tepkiler

- **Mimikler** yüz ifadesidir: neşeli, şaşkın, kızgın, üzgün, utangaç, şüpheci, sıkkın, endişeli ya da kendi eklediğin bir ifade. Mimik gelirken karakter önce göz kırpar, sonra yeni ifade yumuşakça belirir.
- **Aksiyonlar** birkaç karelik kısa hareketlerdir: Buto'nun gözlüğünü düzeltmesi ya da alevli geğirmesi gibi.
- **Sesten otomatik mimik:** gülünce neşeli, bağırınca şaşkın, uzun süre susunca sıkkın yüz. Hangi durumda hangi mimiğin geleceğini sen seçersin.
- **Boşta hareket:** bir süre konuşmazsan karakter kendi kendine bir aksiyon yapar, böylece ekranda donmuş görünmez.
- **Dene düğmeleri:** Hareketler sekmesinde her mimiğe ve aksiyona tek tıkla bakabilirsin.

### Kick entegrasyonu

<img src="docs/img/panel-yayin.jpg" alt="Yayın Paneli: Kick kanalı ve olaylara tepkiler" width="100%">

Yayın Paneli sekmesinde kanal adını yazıp **Bağlan**'a basman yeterli. mimic Kick sohbetini dinler ve senin belirlediğin tepkileri verir:

- **Olaylara tepkiler:** takip, abone, hediye abone, Kicks ve host/raid. Her olay için bir mimik, bir aksiyon, bir hareket (zıplama, kaş kaldırma) ve istersen bir **fırlatma yağmuru** seçebilirsin. Boş bıraktığın olaylar tepki vermez.
- **Botrix takipleri:** Kick takip bildirimini her zaman göndermediği için, Botrix'in sohbete yazdığı takip mesajlarını da takip olarak sayar.
- **Sohbet komutları:** `!zipla`, `!kiz` gibi kendi komutlarını oluşturursun. Sohbette herkes kullanabilir; komut başına ve kişi başına bekleme süresi spam'i önler. Bekleme süreleri senin için geçerli değildir.
- **Birleştirme:** Aynı türden olaylar arka arkaya gelirse (ör. 20 takip) karakter 20 kez aynı hareketi yapmaz; mimik uzar, yağmur azalır.
- **Son olaylar:** Kick'ten gelen her olay ve karakterin verdiği tepki canlı olarak listelenir. **Dene** düğmeleriyle yayına çıkmadan hepsini deneyebilirsin.
- **Bozulma uyarısı:** Kick altyapısını değiştirirse, kanal numarası yanlışsa ya da internet kesilirse panelin en üstünde nedeniyle birlikte uyarı çıkar. Karakter ve mikrofon çalışmaya devam eder, mimic kendisi yeniden bağlanmayı dener.

### Fırlatma

<p>
  <img src="docs/img/firlatma.jpg" alt="Buto'ya nesne yağmuru" width="49%">
  <img src="docs/img/panel-firlatma.jpg" alt="Fırlatma ayarları" width="49%">
</p>

İzleyiciler sohbete `!fırlat domates` yazınca domates ekranın kenarından karaktere uçar. Karakter çarptığı yöne sarsılır, nesneye bağladığın mimiği yapar ve nesne sekip düşer.

- Hazır nesneler: kalp, domates, yıldız, çiçek, kek, terlik. Her birinin çarpınca yaptıracağı mimiği sen seçersin (domates → kızgın, kalp → neşeli…).
- **Emoji ile nesne ekle** ya da **Kendi görselini ekle** ile listeyi genişletebilirsin.
- İzleyici nesne adı yazmazsa rastgele biri gelir. Yazılan ad listede yoksa hiçbir şey olmaz.
- Olaylara tepkilerde "Fırlatma" sütunuyla takip ya da abonelikte **nesne yağmuru** yaptırabilirsin.
- Komutun adı, bekleme süreleri, nesne boyutu ve sarsılma ayarlanabilir.

### Kısayollar ve Stream Deck

- Hareketler sekmesinde her mimiğin ve aksiyonun yanındaki ⌨ simgesiyle bir klavye kısayolu atarsın (ör. `Ctrl+Alt+1`). Kısayollar oyun tam ekrandayken de çalışır.
- Fırlatma nesnelerine, nesne yağmuruna ve karakter değiştirmeye de kısayol atanabilir.
- Zincir simgesi 🔗 o tepkinin Stream Deck adresini kopyalar. Stream Deck'te bir tuşa **Sistem › Web sitesi** eylemini koyup adresi yapıştırman ve "Arka planda GET isteği" kutusunu işaretlemen yeterli.

### Karakter oluşturma

<img src="docs/img/yeni-karakter.jpg" alt="Yeni karakter ekranı: her kutu bir görsel istiyor" width="100%">

mimic seni hazır bir karakterle sınırlamaz. **Karakter › Yeni karakter oluştur** ekranında her kutu tek bir görsel ister. Her kutuda şunlar yazar:

- Ne istendiği (ör. "Düz pozun aynısı, sadece iki göz de rahatça kapalı"),
- O görsel için kurallar,
- Buto'dan bir **örnek**.

Görseli kutunun üstüne sürükle ya da kutuya tıklayıp seç. mimic görseli hemen kontrol eder: arka plan şeffaf mı, boyutu yeterli mi, düz pozla aynı kadrajda mı? Sorun varsa kutunun altında yazar.

| Grup | Kutular | Gerekli mi? |
|---|---|---|
| Olmazsa olmaz | Düz poz, Gözler kapalı, Ağız açık | Evet, karakter bu üçüyle çalışır |
| Daha canlı gözler | Yarı kapalı, kısık, tek göz kırpma | İsteğe bağlı |
| Konuşma ağızları | E, I, O, U, M/B/P, F/V, L | İsteğe bağlı |
| Mimikler | 8 hazır mimik + kendi mimiklerin | İsteğe bağlı |
| Aksiyonlar | İstediğin kadar, her biri birkaç kare | İsteğe bağlı |

**Karakteri oluştur**'a basınca mimic görselleri hizalar, yüzün değişen kısımlarını (göz, ağız, mimik) ayrı parçalar olarak keser, saçı ayırır ve karakteri hazırlar. Birkaç dakika sürebilir.

- **Düzenleme:** Karakter kartındaki **Düzenle** aynı ekranı, karakterde olan parçalar dolu olarak açar. Boş kutulara ekle, dolu olanları değiştir ya da kaldır; sadece değişen parçalar yeniden işlenir. Önceki hâl yedeklenir.
- **Hazır paket:** Dosya adları düzenli bir animasyon paketin varsa klasörü toptan da yükleyebilirsin.
- **Paylaşma:** Karakter kartındaki **Paylaş** karakteri tek bir `.mimic` dosyası olarak indirir. Arkadaşın bu dosyayı paneline sürüklediğinde karakter (istersen Kick tepkileri ve kısayollarıyla birlikte) onda da çalışır.

### Dört sekmeli panel

<img src="docs/img/panel-karakter.jpg" alt="Karakter sekmesi ve canlı önizleme" width="100%">

| Sekme | İçinde ne var |
|---|---|
| **Karakter** | Karakterlerin, yeni karakter oluşturma, düzenleme, paylaşma ve canlı önizleme |
| **Hareketler** | Dene düğmeleri, göz/kaş/saç/gövde ayarları, kendiliğinden tepkiler, kısayollar ve Stream Deck, canlı önizleme |
| **Yayın Paneli** | Kick kanalı, son olaylar, olaylara tepkiler, sohbet komutları, fırlatma |
| **Ayarlar** | Kurulum listesi, mikrofon, OBS kurulumu, yayındaki görünüm, performans, güncellemeler |

<img src="docs/img/panel-ayarlar.jpg" alt="Ayarlar sekmesi: kurulum listesi ve mikrofon" width="100%">

Üstteki etiketler OBS'in bağlı olup olmadığını, mikrofonun ve Kick bağlantısının durumunu her sekmede gösterir. Ayarlar sekmesinin en üstündeki **kurulum listesi** mikrofon, OBS ve Kick adımları bitince kendiliğinden kaybolur.

### Güncellemeler ve güvenlik

- Yeni bir sürüm çıktığında üstte **Güncelleme var** yazar. **Güncelle ve yeniden başlat**'a basınca mimic yeni sürümü indirir, bozuk olmadığını kontrol eder ve birkaç saniyeliğine kapanıp yeni sürümle açılır. Ayarların ve karakterlerin silinmez.
- mimic yalnızca senin bilgisayarından ve kendi sayfalarından gelen isteklere cevap verir. Tarayıcında açık başka bir web sitesi arka planda karakterine ya da dosyalarına erişemez.
- mimic senin hakkında hiçbir bilgi toplamaz ya da göndermez. İnternete yalnızca Kick'teki herkese açık sohbetini dinlemek ve yeni sürüm olup olmadığına bakmak için bağlanır; Kick şifren ya da girişin istenmez.

---

## Kurulum

**Gerekenler:** Windows 10 veya 11, OBS Studio, bir mikrofon.

1. **İndir.** [Releases](../../releases/latest) sayfasından `mimic.exe`'yi indir. Belgeler gibi kalıcı bir klasöre koy; ayarların ve karakterlerin bu klasörde tutulur.
2. **Çalıştır.** `mimic.exe`'ye çift tıkla. Windows "Bilgisayarınız korundu" derse **Ek bilgi › Yine de çalıştır**'a bas. Panel tarayıcında açılır, program saatin yanındaki simgelerde durur.
3. **OBS'e mikrofon izni ver (bir kerelik).** OBS kısayoluna sağ tıkla › **Özellikler** › **Hedef** satırının sonuna bir boşluk bırakıp şunu ekle, sonra OBS'i bu kısayoldan aç:
   ```
   --enable-media-stream --use-fake-ui-for-media-stream
   ```
4. **Karakteri OBS'e ekle.** Sahnene **Tarayıcı** kaynağı ekle, adresine `http://localhost:7799/overlay` yaz. Genişlik ve yükseklik 800 × 800 (fırlatma için 1400 × 800 daha rahat), özel kare hızı 30.
5. **Karakter oluştur.** Panelde **Karakter › Yeni karakter oluştur**. Ya da birinin paylaştığı `.mimic` dosyasını panele sürükle.
6. **Konuş.** Üstte "OBS bağlı" yazar ve karakterin ağzı oynar. Gerekirse **Ayarlar › Mikrofon › Otomatik ayarla**.
7. **İstersen Kick'i bağla.** **Yayın Paneli**'nde kanal adını yazıp **Bağlan**'a bas, olaylara tepki seç.

> OBS mikrofona erişemezse Ayarlar › Mikrofon'da **Bu pencereden dinle**'yi seç. Bu durumda yayın boyunca panel açık kalmalı.

Daha ayrıntılı rehber: [docs/KURULUM.txt](docs/KURULUM.txt)

---

## Karakter hazırlama ipuçları

En iyi sonuç için bütün görseller:

- **Aynı karakter, aynı poz, aynı kadraj** olmalı. Her görsel düz pozun kopyası gibi; sadece kutunun istediği kısım değişir.
- **Aynı boyutta** olmalı (ör. hepsi 1024 × 1024) ve **en az 512 piksel**.
- **Şeffaf arka planlı PNG** olmalı. Düz tek renk arka plan da olur, mimic siler.
- **Yazı, çerçeve, gölge, sahne içermemeli.**

Görselleri bir çizere çizdirebilir ya da bir yapay zekâ görsel aracıyla üretebilirsin. Yapay zekâ ile üretirken her seferinde düz pozu yükleyip "aynı görsel, sadece gözler kapalı" gibi tek bir değişiklik istemek en tutarlı sonucu verir. Kutulardaki Buto örnekleri neyin istendiğini gösterir.

Elle düzenlemek isteyenler için karakter dosyası biçimi: [server/assets/KARAKTER_EKLEME.txt](server/assets/KARAKTER_EKLEME.txt)

---

## Sık sorulan sorular

**Karakterin ağzı oynamıyor.**
Üstte "OBS bağlı" ve "Mikrofon açık" yazıyor mu bak. "Mikrofon hatası" yazıyorsa OBS'i parametreli kısayoldan açtığından emin ol. Ağız hiç açılmıyorsa ya da hep açıksa **Otomatik ayarla**'yı kullan.

**Ağız sesimden biraz geride kalıyor.**
Karakter sesi işledikten sonra tepki verdiği için çok kısa bir gecikme doğaldır. 60 FPS'e geçmek (Ayarlar › Performans, OBS'te de kaynağın kare hızını 60 yap) gecikmeyi biraz daha kısaltır.

**Kick tepkileri gelmiyor.**
Panelin üstünde Kick uyarısı var mı bak, nedenini orada yazar. Yayın Paneli'ndeki **Dene** düğmeleriyle tepkinin doğru ayarlandığını kontrol et. Kanal numarası alınamazsa panel elle yapıştırmak için üç adımlık bir yol gösterir.

**Antivirüs programı uyarı veriyor.**
mimic imzasız bir programdır; bazı antivirüsler imzasız programları ihtiyaten işaretler. Sadece bu sayfanın Releases bölümünden indir.

**Karakterimi sildim, geri alabilir miyim?**
Evet. Silinen karakterler `characters\.cop` klasörüne taşınır. Klasörü `characters` içine geri taşıyıp paneldeki **Listeyi yenile**'ye bas.

**Programı başka bilgisayara taşımak istiyorum.**
`mimic.exe`, `settings.json` ve `characters` klasörünü birlikte kopyalaman yeterli.

---

## Geliştiriciler için

<details>
<summary>Klasör yapısı, derleme ve sürüm yayınlama</summary>

```
server/            Go ile yazılmış program (tek exe)
  web/             Panel, OBS sayfası, animasyon motoru, karakter işleyici
  assets/          Tepsi ve exe simgeleri, karakter rehberi
  build.sh         Derleme
  release.sh       Yeni sürüm paketi (mimic.exe + latest.json)
docs/              Kurulum rehberi, README görselleri, lisans metinleri
```

Derlemek için [Go 1.24+](https://go.dev/dl/) yeterli; dış bağımlılık yoktur.

```sh
cd server
GITHUB_REPO=kullanici/mimic ./build.sh       # build/mimic.exe
```

`GITHUB_REPO` verilirse uygulama içi güncelleme o deponun Releases sayfasındaki `latest.json` dosyasına bakar.

Yeni sürüm yayınlamak için `server/main.go` içindeki `version` değerini artır, sonra:

```sh
GITHUB_REPO=kullanici/mimic ./release.sh "Bu sürümde neler değişti"
```

`release/` klasöründe çıkan `mimic.exe` ve `latest.json`'ı GitHub'da `v<sürüm>` etiketli yeni bir Release'e yükle. Kullanıcıların programı yeni sürümü bir sonraki açılışta ya da en geç 6 saat içinde görür.

</details>

---

## Katkıda bulunmak

mimic bir yan proje. Hata bildirimleri ve öneriler için [Issues](../../issues) sayfasını kullanabilirsin; düzeltme göndermek istersen Pull Request açman yeterli. Her bildirime hemen cevap verilemeyebilir.

---

## Lisans

mimic'in **kaynak kodu** [GNU Genel Kamu Lisansı v3.0 (GPL-3.0)](LICENSE) ile açık kaynaktır. Kodu inceleyebilir, değiştirebilir ve paylaşabilirsin; değiştirilmiş bir sürümü dağıtırsan onun kaynak kodunu da aynı lisansla açık paylaşman gerekir.

**Lisansın kapsamı dışında kalanlar:** "mimic by buto" adı, mimic logosu ve **Buto** karakterinin görselleri (`server/web/ex_*.webp`, `docs/img/` içindeki Buto görselleri) buto'ya aittir. Bunlar programda yalnızca örnek ve tanıtım amacıyla yer alır; izinsiz olarak başka bir projede, kendi dağıttığın bir sürümde ya da ticari amaçla kullanılamaz. Kodun bir kopyasını dağıtacaksan kendi adını ve logonu kullan.

© 2026 buto. Programın içerdiği açık kaynak bileşenler için: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · Marka ve görseller: [NOTICE.md](NOTICE.md)
