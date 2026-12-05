"use strict";

// Kurulum kontrolü: npm run db:check
const config = require("./config");
const { pool } = require("./db");
const { tmdb } = require("./tmdb");

const EXPECTED = ["users", "sessions", "watchlist", "user_ratings", "watched_movies", "tracked_shows", "episode_progress", "custom_lists", "custom_list_items", "user_notes", "watch_status"];

(async () => {
  console.log(config.hasEnvFile ? "✔ .env bulundu" : "✘ .env yok (.env.example dosyasını .env olarak kopyalayın)");
  try {
    const [rows] = await pool.query("SHOW TABLES");
    const names = rows.map((r) => Object.values(r)[0]);
    const missing = EXPECTED.filter((t) => !names.includes(t));
    console.log(`✔ MySQL bağlantısı: ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`);
    console.log(missing.length ? `✘ Eksik tablolar: ${missing.join(", ")} → npm run db:init` : "✔ Tüm tablolar mevcut");
  } catch (err) {
    console.log(`✘ MySQL: ${err.code || ""} ${err.message}`);
  }
  try {
    await tmdb("/configuration", {});
    console.log("✔ TMDB API anahtarı geçerli");
  } catch (err) {
    console.log(`✘ TMDB: ${err.code}`);
  }
  await pool.end();
})();
