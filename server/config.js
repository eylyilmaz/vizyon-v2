"use strict";

// Ayarlar .env dosyasından (yerel) veya ortam değişkenlerinden (Render vb.) okunur; kod içinde parola/anahtar bulunmaz.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const envPath = path.join(ROOT, ".env");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const env = (name, fallback = "") => (process.env[name] ?? fallback).toString().trim();
const flag = (name, fallback = "false") => env(name, fallback).toLowerCase() === "true";

// Bulut MySQL (Aiven, TiDB Cloud vb.) için TLS. DB_SSL_CA: sağlayıcının CA sertifikası (PEM metni;
// tek satıra yazılırsa "\n" kaçışları gerçek satır sonuna çevrilir). CA verilmezse sistem sertifikaları kullanılır.
function dbSsl() {
  if (!flag("DB_SSL")) return undefined;
  const ca = env("DB_SSL_CA").replace(/\\n/g, "\n");
  return { minVersion: "TLSv1.2", rejectUnauthorized: true, ...(ca ? { ca } : {}) };
}

// Ters vekil (Render, Railway vb.) arkasında gerçek istemci IP'si için TRUST_PROXY=1 (bir vekil atlaması).
// Varsayılan "loopback": yalnızca aynı makinedeki vekile güvenilir (yerel çalışma).
function trustProxy() {
  const v = env("TRUST_PROXY", "loopback");
  if (v === "true") return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

const host = env("DB_HOST", "127.0.0.1");

module.exports = {
  root: ROOT,
  port: Number(env("PORT", "3000")) || 3000,
  trustProxy: trustProxy(),
  autoInitDb: flag("DB_AUTO_INIT"), // true: sunucu açılırken schema.sql uygulanır (tablolar yoksa oluşturulur)
  cookieSecure: flag("COOKIE_SECURE"),
  sessionDays: Math.max(1, Number(env("SESSION_DAYS", "30")) || 30),
  tmdbKey: env("TMDB_API_KEY"),
  hasEnvFile: fs.existsSync(envPath),
  db: {
    host,
    port: Number(env("DB_PORT", "3306")) || 3306,
    user: env("DB_USER", "root"),
    password: process.env.DB_PASSWORD ?? "", // parolanın başındaki/sonundaki boşluklar korunur
    database: env("DB_NAME", "vizyon"),
    // MySQL 8 (caching_sha2_password) TLS'siz bağlantıda sunucunun RSA anahtarını ister.
    // Bu yalnızca aynı bilgisayardaki sunucuya bağlanırken açılır; uzak sunucularda kapalı kalır.
    allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(host),
    ssl: dbSsl(),
  },
};
