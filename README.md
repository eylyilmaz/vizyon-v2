# Vizyon v2

Kullanıcı girişli, MySQL destekli film ve dizi takip/keşif uygulaması.
Node.js (Express) backend, frontend'i (`public/`) ve TMDB vekilini aynı adresten sunar.

**Canlı site:** https://vizyon-v2.onrender.com

> Ücretsiz sunucu bir süre ziyaret edilmezse uyku moduna geçer; ilk açılış 30-60 saniye sürebilir.

Bu sürüm Node.js sunucusu ve MySQL veritabanı gerektirdiği için GitHub Pages'te değil, [Render](https://render.com) (sunucu) ve [TiDB Cloud](https://tidbcloud.com) (MySQL uyumlu veritabanı) üzerinde yayınlanır (aşağıda **Yayınlama**). Girişsiz statik sürüm: https://eylyilmaz.github.io/vizyon/ ([kaynak kodu](https://github.com/eylyilmaz/vizyon))

## Özellikler

**Hesap ve kişisel alan**
- Kayıt, giriş, çıkış; profil adı ve avatar rengi düzenleme
- Girişten önce tarayıcıda tutulan liste, giriş yapınca hesaba otomatik aktarılır
- **Profil sayfası:** izlenen bölüm, biten dizi, izlenen film, puan ortalaması gibi istatistikler; devam edilen ve bitirilen diziler, en yüksek puanlananlar
- **Kişisel ana sayfa:** “İzlemeye Devam Et” (tek tıkla **+1 Bölüm**), “Listenden Başla” ve izlediklerine/puanlarına göre öneriler

**Keşif**
- Popüler Filmler, En Çok Oy Alanlar, Yakında Gelecekler, Popüler Diziler
- Tür filtresi; Anime ve Asya (Güney Kore, Japonya, Çin, Tayland) seçenekleri; “Sadece Tamamlanmış Diziler”
- Film ve dizilerde birlikte arama
- **Seriler & Evrenler:** Marvel, Star Wars, Orta Dünya, Harry Potter ve diğerleri; yayın ya da kronolojik sıra
- **Ne İzlesem?** sihirbazı: tür, format ve puan tercihine göre öneri

**Detay ekranı**
- Özet, yönetmen/yaratıcı, oyuncular, fragman, IMDb bağlantısı, benzer ve önerilen yapımlar
- 1-10 arası puan verme ve yalnızca kullanıcının gördüğü kişisel not
- Dizilerde sezon sezon bölüm takibi: tek bölüm, “Buraya kadar” veya “Tümünü işaretle”; ilerleme çubuğu

**Listeler ve izleme durumu**
- **Listem** (♥) ve kullanıcının adlandırdığı **Özel Listeler:** oluşturma, düzenleme, silme, yapım ekleme/çıkarma
- **Kişisel izleme durumu:** İzlenmedi / Devam Ediliyor / İzlendi. Bölüm ilerlemesine göre otomatik hesaplanır; karttaki rozete ya da detay ekranına tıklayarak elle de seçilebilir ve seçim veritabanında saklanır
- Liste ekranlarında **duruma** (Tümü, İzlemediklerim, Devam Ediliyor, İzlediklerim) ve **türe** göre birlikte filtreleme

## Teknolojiler

| Katman | Kullanılan |
|---|---|
| Sunucu | Node.js, Express |
| Veritabanı | MySQL 8 (yerel) / TiDB Cloud (canlı), `mysql2` |
| Güvenlik | bcryptjs, HttpOnly oturum çerezi, CSP ve güvenlik başlıkları |
| Ön yüz | HTML, CSS ve JavaScript (çerçeve yok) |
| Veri kaynağı | TMDB API (sunucu üzerinden, önbellekli) |
| Yayın | Render (sunucu) + TiDB Cloud (veritabanı) |

## Proje yapısı

```
server/
  index.js        Express uygulaması, güvenlik başlıkları, yönlendirmeler
  config.js       .env / ortam değişkenlerinden ayarlar
  db.js           MySQL bağlantı havuzu ve transaction yardımcısı
  auth.js         kayıt, giriş, oturum, deneme sınırı
  library.js      izleme listesi, puan, izlenen filmler, bölüm ilerlemesi, izleme durumu, ana sayfa
  collections.js  özel listeler, notlar, kart durum özeti, profil
  tmdb.js         TMDB vekili ve önbellek
  init-db.js      şemayı uygular (npm run db:init)
  check-db.js     kurulum kontrolü (npm run db:check)
public/
  index.html, style.css
  app.js          keşif, arama, seriler, Ne İzlesem?
  account.js      hesap, detay ekranı, bölüm takibi, ana sayfa
  collections.js  özel listeler, durum rozetleri ve filtreler, profil
schema.sql        MySQL şeması
render.yaml       Render yayın ayarları
```

## Gereksinimler
- Node.js 20.12 veya üstü
- MySQL 8 (yerelde çalışan servis)
- TMDB API anahtarı (v3)

## Kurulum

1. **Bağımlılıklar:** `npm install`
2. **Ayarlar:** `.env.example` dosyasını `.env` adıyla kopyalayın ve doldurun:

   | Değişken | Açıklama |
   |---|---|
   | `DB_HOST`, `DB_PORT` | MySQL adresi (varsayılan `127.0.0.1`, `3306`) |
   | `DB_USER`, `DB_PASSWORD` | MySQL kullanıcı adı ve parolası |
   | `DB_NAME` | Veritabanı adı (varsayılan `vizyon`) |
   | `TMDB_API_KEY` | TMDB v3 API anahtarı |
   | `PORT` | Uygulama portu (varsayılan `3000`) |
   | `SESSION_DAYS` | Oturum süresi, gün |
   | `COOKIE_SECURE` | HTTPS arkasında yayınlıyorsanız `true` |
   | `TRUST_PROXY` | Ters vekil (Render vb.) arkasında `1`; yerelde `loopback` |
   | `DB_SSL`, `DB_SSL_CA` | Bulut MySQL için şifreli bağlantı ve sağlayıcının CA sertifikası |
   | `DB_AUTO_INIT` | `true` ise sunucu açılışında tablolar yoksa oluşturulur |

3. **Veritabanı:** aşağıdakilerden biri
   - `npm run db:init` (`.env` bilgileriyle `schema.sql` dosyasını çalıştırır)
   - veya komut satırından:
     `"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p < schema.sql`
   - veya MySQL Workbench: File → Open SQL Script → `schema.sql` → ⚡ Execute
4. **Kontrol:** `npm run db:check` (MySQL bağlantısı, tablolar, TMDB anahtarı)
5. **Çalıştır:** `npm start` (geliştirirken `npm run dev`) → http://localhost:3000

Not: Sayfayı `index.html` dosyasına çift tıklayarak açmayın; giriş ve veriler için sunucu üzerinden açılmalıdır.

## Yayınlama (Render + TiDB Cloud)

Canlı site ücretsiz olarak **Render** (Node.js sunucusu) ve **TiDB Cloud Starter** (MySQL uyumlu veritabanı) ile çalışır. Veritabanı Render'ın geçici diskinde değil, ayrı bir hizmette durduğu için yeniden dağıtımlarda veri kaybolmaz. Repodaki `render.yaml` Render ayarlarını hazır içerir.

1. **Veritabanı (TiDB Cloud):** [tidbcloud.com](https://tidbcloud.com) hesabı açın → ücretsiz **Starter** kümesi → *Connect* → *Generate Password* → **Host, Port, User, Password** değerlerini alın.
2. **Sunucu (Render):** [render.com](https://render.com) hesabını GitHub ile açın → *New* → **Blueprint** → bu repoyu seçin. Render, `render.yaml` dosyasındaki ayarları okur ve gizli değerleri sorar:

   | Değişken | Değer |
   |---|---|
   | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` | TiDB Cloud bağlantı bilgileri |
   | `DB_SSL_CA` | TiDB Cloud için boş bırakın (sertifika sistemce doğrulanır). Kendi CA'sını veren sağlayıcılarda (ör. Aiven) sertifika metni |
   | `TMDB_API_KEY` | TMDB v3 API anahtarı |

   `DB_NAME=vizyon`, `DB_SSL=true`, `DB_AUTO_INIT=true`, `COOKIE_SECURE=true`, `TRUST_PROXY=1` dosyada hazır gelir.
3. *Apply* → ilk derleme bitince site `https://<servis-adı>.onrender.com` adresinde açılır. Tablolar ilk açılışta otomatik oluşturulur (`DB_AUTO_INIT`); `/api/health` adresi `{"server":"ok","db":"ok",...}` döndürmelidir.

Notlar:
- Render'ın ücretsiz planında site bir süre ziyaret edilmezse uyku moduna geçer; ilk açılış 30-60 saniye sürebilir.
- Aiven'ın ücretsiz MySQL planı kaldırıldığı için TiDB Cloud kullanılır; başka bir MySQL 8 / uyumlu servis de aynı değişkenlerle çalışır.
- Gizli değerler yalnızca Render panelinde tutulur; repoya yazılmaz.

## Güvenlik
- Parolalar bcrypt (12 tur) ile hash'lenir; düz metin saklanmaz.
- Oturum çerezi `HttpOnly` + `SameSite=Lax`; veritabanında yalnızca anahtarın SHA-256 özeti tutulur, çıkışta silinir.
- Veri değiştiren istekler JSON ve aynı kaynak (Origin) zorunludur; girişte deneme sınırı vardır.
- TMDB anahtarı tarayıcıya gönderilmez; `.env` Git'e eklenmez.
- Bulut veritabanı bağlantısı TLS ile şifrelenir ve sertifika doğrulanır (`DB_SSL`, `DB_SSL_CA`).

## Tablolar

| Tablo | İçerik |
|---|---|
| `users` | Kullanıcılar (parola yalnızca bcrypt özeti) |
| `sessions` | Oturumlar (çerez anahtarının SHA-256 özeti) |
| `watchlist` | Listem (♥) |
| `user_ratings` | 1-10 arası puanlar |
| `watched_movies` | İzlenen filmler |
| `tracked_shows` | Takip edilen diziler ve toplam bölüm sayısı |
| `episode_progress` | İzlenen bölümler |
| `watch_status` | Elle seçilen izleme durumu |
| `custom_lists`, `custom_list_items` | Özel listeler ve içerikleri |
| `user_notes` | Kişisel notlar |

Tüm kullanıcı verisi `users` tablosuna yabancı anahtarla bağlıdır; hesap silinince bağlı kayıtlar da silinir (`ON DELETE CASCADE`).

---

Hazırlayan: **Eylül Yılmaz** · İçerik ve puanlar [TMDB](https://www.themoviedb.org/) üzerinden sağlanır. Bu ürün TMDB API'sini kullanmaktadır ancak TMDB tarafından onaylanmamış veya sertifikalandırılmamıştır.
