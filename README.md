# Vizyon v2

Kullanıcı girişli, MySQL destekli film ve dizi takip/keşif uygulaması.
Node.js (Express) backend, frontend'i (`public/`) ve TMDB vekilini aynı adresten sunar.

**Canlı site:** Bu sürüm Node.js sunucusu ve MySQL veritabanı gerektirdiği için GitHub Pages'te yayınlanamaz; aşağıdaki adımlarla yerelde çalıştırılır (http://localhost:3000).
Girişsiz statik sürümü tarayıcıda hemen deneyebilirsiniz: https://eylyilmaz.github.io/vizyon/ ([kaynak kodu](https://github.com/eylyilmaz/vizyon))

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

3. **Veritabanı:** aşağıdakilerden biri
   - `npm run db:init` (`.env` bilgileriyle `schema.sql` dosyasını çalıştırır)
   - veya komut satırından:
     `"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p < schema.sql`
   - veya MySQL Workbench: File → Open SQL Script → `schema.sql` → ⚡ Execute
4. **Kontrol:** `npm run db:check` (MySQL bağlantısı, tablolar, TMDB anahtarı)
5. **Çalıştır:** `npm start` (geliştirirken `npm run dev`) → http://localhost:3000

Not: Sayfayı `index.html` dosyasına çift tıklayarak açmayın; giriş ve veriler için sunucu üzerinden açılmalıdır.

## Güvenlik
- Parolalar bcrypt (12 tur) ile hash'lenir; düz metin saklanmaz.
- Oturum çerezi `HttpOnly` + `SameSite=Lax`; veritabanında yalnızca anahtarın SHA-256 özeti tutulur, çıkışta silinir.
- Veri değiştiren istekler JSON ve aynı kaynak (Origin) zorunludur; girişte deneme sınırı vardır.
- TMDB anahtarı tarayıcıya gönderilmez; `.env` Git'e eklenmez.

## Tablolar
`users`, `sessions`, `watchlist`, `user_ratings`, `watched_movies`, `tracked_shows`, `episode_progress`, `custom_lists`, `custom_list_items`, `user_notes`, `watch_status`
