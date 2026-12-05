# Vizyon v2

Kullanıcı girişli, MySQL destekli film ve dizi takip/keşif uygulaması.
Node.js (Express) backend, frontend'i (`public/`) ve TMDB vekilini aynı adresten sunar.

**Canlı site:** _(Render'a yayınlandıktan sonra adres buraya eklenecek: https://vizyon-v2.onrender.com)_

Bu sürüm Node.js sunucusu ve MySQL veritabanı gerektirdiği için GitHub Pages'te değil, [Render](https://render.com) üzerinde yayınlanır (aşağıda **Yayınlama**). Girişsiz statik sürüm: https://eylyilmaz.github.io/vizyon/ ([kaynak kodu](https://github.com/eylyilmaz/vizyon))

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

## Yayınlama (Render + bulut MySQL)

Uygulama ücretsiz olarak **Render** (Node.js sunucusu) ve **Aiven** (MySQL 8 veritabanı) ile yayınlanabilir. Repodaki `render.yaml` Render ayarlarını hazır içerir.

1. **Veritabanı (Aiven):** [aiven.io](https://aiven.io) hesabı açın → *Create service* → **MySQL**, *Free plan* → servis açılınca *Overview* sayfasından **Host, Port, User, Password** değerlerini ve **CA certificate** içeriğini alın.
2. **Sunucu (Render):** [render.com](https://render.com) hesabını GitHub ile açın → *New* → **Blueprint** → bu repoyu seçin. Render, `render.yaml` dosyasındaki ayarları okur ve gizli değerleri sorar:

   | Değişken | Değer |
   |---|---|
   | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` | Aiven'daki bağlantı bilgileri |
   | `DB_SSL_CA` | Aiven'daki CA sertifikasının tamamı (`-----BEGIN CERTIFICATE-----` ile başlayan metin) |
   | `TMDB_API_KEY` | TMDB v3 API anahtarı |

   `DB_NAME=vizyon`, `DB_SSL=true`, `DB_AUTO_INIT=true`, `COOKIE_SECURE=true`, `TRUST_PROXY=1` dosyada hazır gelir.
3. *Apply* → ilk derleme bitince site `https://<servis-adı>.onrender.com` adresinde açılır. Tablolar ilk açılışta otomatik oluşturulur (`DB_AUTO_INIT`); `/api/health` adresi `{"server":"ok","db":"ok",...}` döndürmelidir.

Notlar:
- Render'ın ücretsiz planında site bir süre ziyaret edilmezse uyku moduna geçer; ilk açılış 30-60 saniye sürebilir.
- TiDB Cloud gibi başka bir MySQL uyumlu servis de kullanılabilir (`DB_SSL=true`; TiDB'de `DB_SSL_CA` boş bırakılabilir).
- Gizli değerler yalnızca Render panelinde tutulur; repoya yazılmaz.

## Güvenlik
- Parolalar bcrypt (12 tur) ile hash'lenir; düz metin saklanmaz.
- Oturum çerezi `HttpOnly` + `SameSite=Lax`; veritabanında yalnızca anahtarın SHA-256 özeti tutulur, çıkışta silinir.
- Veri değiştiren istekler JSON ve aynı kaynak (Origin) zorunludur; girişte deneme sınırı vardır.
- TMDB anahtarı tarayıcıya gönderilmez; `.env` Git'e eklenmez.
- Bulut veritabanı bağlantısı TLS ile şifrelenir ve sertifika doğrulanır (`DB_SSL`, `DB_SSL_CA`).

## Tablolar
`users`, `sessions`, `watchlist`, `user_ratings`, `watched_movies`, `tracked_shows`, `episode_progress`, `custom_lists`, `custom_list_items`, `user_notes`, `watch_status`
