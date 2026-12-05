"use strict";

// schema.sql dosyasını MySQL bilgileriyle çalıştırır.
//   Komutla: npm run db:init
//   Otomatik: DB_AUTO_INIT=true iken sunucu açılışında (server/index.js)
// Şema yalnızca "IF NOT EXISTS" ile oluşturur; tekrar çalıştırmak güvenlidir, veri silinmez.
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const config = require("./config");

async function initSchema() {
  const name = config.db.database;
  if (!/^[A-Za-z0-9_]{1,64}$/.test(name)) throw Object.assign(new Error("DB_NAME yalnızca harf, rakam ve _ içermeli."), { code: "BAD_DB_NAME" });
  let sql = fs.readFileSync(path.join(config.root, "schema.sql"), "utf8");
  // schema.sql "vizyon" adını kullanır; farklı bir ad verildiyse onunla değiştir
  sql = sql
    .replace(/CREATE DATABASE IF NOT EXISTS vizyon\b/, `CREATE DATABASE IF NOT EXISTS \`${name}\``)
    .replace(/^USE vizyon;/m, `USE \`${name}\`;`);

  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password,
    allowPublicKeyRetrieval: config.db.allowPublicKeyRetrieval,
    ssl: config.db.ssl,
    multipleStatements: true,
  });
  try {
    await conn.query(sql);
    const [tables] = await conn.query(`SHOW TABLES FROM \`${name}\``);
    return { name, tables: tables.map((t) => Object.values(t)[0]) };
  } finally {
    await conn.end();
  }
}

module.exports = { initSchema };

if (require.main === module) {
  initSchema()
    .then(({ name, tables }) => console.log(`Şema hazır: "${name}" veritabanında ${tables.length} tablo var →`, tables.join(", ")))
    .catch((err) => {
      console.error("Şema oluşturulamadı:", err.code || "", err.message);
      if (err.code === "ER_ACCESS_DENIED_ERROR") console.error("→ DB_USER / DB_PASSWORD değerlerini kontrol edin.");
      if (err.code === "ECONNREFUSED") console.error("→ MySQL servisi çalışıyor mu? DB_HOST / DB_PORT doğru mu?");
      if (/certificate|SSL|TLS/i.test(err.message)) console.error("→ Bulut MySQL için DB_SSL=true ve gerekirse DB_SSL_CA (sağlayıcının CA sertifikası) verin.");
      process.exitCode = 1;
    });
}
