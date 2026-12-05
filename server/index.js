"use strict";

const path = require("path");
const express = require("express");
const config = require("./config");
const { pool } = require("./db");
const { proxyRoute } = require("./tmdb");
const auth = require("./auth");
const library = require("./library");
const collections = require("./collections");
const { initSchema } = require("./init-db");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.trustProxy); // yerelde "loopback"; Render gibi vekil arkasında TRUST_PROXY=1

// Temel güvenlik başlıkları
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy": [
      "default-src 'self'",
      "img-src 'self' https://image.tmdb.org data:",
      "frame-src https://www.youtube-nocookie.com",
      "style-src 'self'",
      "script-src 'self'",
      "connect-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  });
  next();
});

app.use(express.json({ limit: "200kb" }));

// CSRF koruması: veri değiştiren API istekleri JSON olmalı ve aynı kaynaktan gelmeli
app.use("/api", (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!req.is("application/json")) return res.status(415).json({ error: "İstek JSON olmalı." });
  const origin = req.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.get("host")) return res.status(403).json({ error: "Kaynak reddedildi." });
    } catch (e) {
      return res.status(403).json({ error: "Kaynak reddedildi." });
    }
  }
  next();
});

app.use("/api", auth.loadUser);
app.use("/api/auth", auth.router);
app.use("/api/me", library.router);
app.use("/api/me", collections.router);
// Bu bağlamda req.path, /api/tmdb sonrasındaki kısımdır (ör. /movie/550)
app.use("/api/tmdb", (req, res, next) => (req.method === "GET" ? proxyRoute(req, res) : next()));
app.get("/api/health", async (req, res) => {
  let db = "ok";
  try { await pool.query("SELECT 1"); } catch (e) { db = e.code || "error"; }
  res.json({ server: "ok", db, tmdbKey: !!config.tmdbKey });
});
app.use("/api", (req, res) => res.status(404).json({ error: "Bulunamadı." }));

app.use(express.static(path.join(config.root, "public"), { extensions: ["html"] }));

// Hata yakalayıcı: ayrıntılar yalnızca sunucu günlüğüne yazılır
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Geçersiz JSON." });
  console.error("[hata]", req.method, req.originalUrl, err.code || "", err.message);
  const dbDown = ["ECONNREFUSED", "ER_ACCESS_DENIED_ERROR", "ER_BAD_DB_ERROR", "ER_NO_SUCH_TABLE", "PROTOCOL_CONNECTION_LOST"].includes(err.code);
  res.status(dbDown ? 503 : 500).json({
    error: dbDown ? "Veritabanına bağlanılamadı. Sunucu ayarlarını kontrol edin." : "Sunucu hatası.",
    code: dbDown ? "db-unavailable" : "server-error",
  });
});

app.listen(config.port, async () => {
  console.log(`Vizyon v2 çalışıyor → http://localhost:${config.port}`);
  if (!config.hasEnvFile && !process.env.DB_HOST) console.warn("Uyarı: .env dosyası bulunamadı (.env.example dosyasını kopyalayın).");
  if (!config.tmdbKey) console.warn("Uyarı: TMDB_API_KEY boş; içerikler yüklenmeyecek.");
  // Bulutta ilk açılış: tablolar yoksa oluşturulur (DB_AUTO_INIT=true). Var olan veriye dokunulmaz.
  if (config.autoInitDb) {
    try {
      const { name, tables } = await initSchema();
      console.log(`Şema kontrol edildi: "${name}" veritabanında ${tables.length} tablo.`);
    } catch (e) {
      console.warn(`Uyarı: şema uygulanamadı (${e.code || ""} ${e.message}).`);
    }
  }
  pool.query("SELECT 1 FROM users LIMIT 1")
    .then(() => console.log(`MySQL bağlantısı tamam (${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}).`))
    .catch((e) => console.warn(`Uyarı: MySQL'e bağlanılamadı (${e.code || e.message}). "npm run db:check" ile kontrol edin.`));
});
