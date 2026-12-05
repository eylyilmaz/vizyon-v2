"use strict";

// schema.sql dosyasını .env içindeki MySQL bilgileriyle çalıştırır: npm run db:init
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const config = require("./config");

(async () => {
  const name = config.db.database;
  if (!/^[A-Za-z0-9_]{1,64}$/.test(name)) {
    console.error("DB_NAME yalnızca harf, rakam ve _ içermeli.");
    process.exit(1);
  }
  let sql = fs.readFileSync(path.join(config.root, "schema.sql"), "utf8");
  // schema.sql "vizyon" adını kullanır; .env'de farklı bir ad verildiyse onunla değiştir
  sql = sql
    .replace(/CREATE DATABASE IF NOT EXISTS vizyon\b/, `CREATE DATABASE IF NOT EXISTS \`${name}\``)
    .replace(/^USE vizyon;/m, `USE \`${name}\`;`);

  let conn;
  try {
    conn = await mysql.createConnection({
      host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password,
      allowPublicKeyRetrieval: config.db.allowPublicKeyRetrieval,
      multipleStatements: true,
    });
    await conn.query(sql);
    const [tables] = await conn.query(`SHOW TABLES FROM \`${name}\``);
    console.log(`Şema hazır: "${name}" veritabanında ${tables.length} tablo var →`, tables.map((t) => Object.values(t)[0]).join(", "));
  } catch (err) {
    console.error("Şema oluşturulamadı:", err.code || "", err.message);
    if (err.code === "ER_ACCESS_DENIED_ERROR") console.error("→ .env içindeki DB_USER / DB_PASSWORD değerlerini kontrol edin.");
    if (err.code === "ECONNREFUSED") console.error("→ MySQL servisi çalışıyor mu? DB_HOST / DB_PORT doğru mu?");
    process.exitCode = 1;
  } finally {
    if (conn) await conn.end();
  }
})();
