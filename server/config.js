"use strict";

// Ayarlar .env dosyasından okunur; kod içinde parola/anahtar bulunmaz.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const envPath = path.join(ROOT, ".env");
if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const env = (name, fallback = "") => (process.env[name] ?? fallback).toString().trim();

module.exports = {
  root: ROOT,
  port: Number(env("PORT", "3000")) || 3000,
  cookieSecure: env("COOKIE_SECURE", "false").toLowerCase() === "true",
  sessionDays: Math.max(1, Number(env("SESSION_DAYS", "30")) || 30),
  tmdbKey: env("TMDB_API_KEY"),
  hasEnvFile: fs.existsSync(envPath),
  db: {
    host: env("DB_HOST", "127.0.0.1"),
    port: Number(env("DB_PORT", "3306")) || 3306,
    user: env("DB_USER", "root"),
    password: process.env.DB_PASSWORD ?? "", // parolanın başındaki/sonundaki boşluklar korunur
    database: env("DB_NAME", "vizyon"),
    // MySQL 8 (caching_sha2_password) TLS'siz bağlantıda sunucunun RSA anahtarını ister.
    // Bu yalnızca aynı bilgisayardaki sunucuya bağlanırken açılır; uzak sunucularda kapalı kalır.
    allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(env("DB_HOST", "127.0.0.1")),
  },
};
