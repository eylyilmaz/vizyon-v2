"use strict";

const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const { query } = require("./db");
const config = require("./config");

const COOKIE = "vizyon_sid";
const BCRYPT_ROUNDS = 12;
const AVATAR_COLORS = ["#ff6b4a", "#f0b04a", "#4ab3ff", "#7c6cff", "#3ecf8e", "#ff5d8a", "#2ec4b6", "#e76f51"];
// Kullanıcı bulunamadığında da bcrypt karşılaştırması yapılır (yanıt süresinden kullanıcı tahmini zorlaşır)
const DUMMY_HASH = bcrypt.hashSync("vizyon-dummy-password", BCRYPT_ROUNDS);

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function setSessionCookie(res, token, maxAgeMs) {
  const attrs = [
    `${COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (config.cookieSecure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

function clearSessionCookie(res) {
  res.append("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? "; Secure" : ""}`);
}

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const ms = config.sessionDays * 24 * 60 * 60 * 1000;
  const expires = new Date(Date.now() + ms);
  await query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)", [userId, sha256(token), expires]);
  setSessionCookie(res, token, ms);
}

function publicUser(u) {
  return { id: u.id, username: u.username, displayName: u.display_name, avatarColor: u.avatar_color, createdAt: u.created_at };
}

// Her istekte oturum çerezini çözer; geçerliyse req.user doldurulur
async function loadUser(req, res, next) {
  const token = readCookie(req, COOKIE);
  if (!token) return next();
  try {
    const rows = await query(
      `SELECT u.id, u.username, u.display_name, u.avatar_color, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > NOW()`,
      [sha256(token)]
    );
    if (rows[0]) {
      req.user = rows[0];
      req.sessionHash = sha256(token);
    }
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Bu işlem için giriş yapmalısın.", code: "auth-required" });
  next();
}

// Basit bellek içi deneme sınırı: IP başına 15 dakikada 10 başarısız giriş
const attempts = new Map();
function tooManyAttempts(ip) {
  const a = attempts.get(ip);
  if (!a || a.reset < Date.now()) return false;
  return a.count >= 10;
}
function noteFailure(ip) {
  const a = attempts.get(ip);
  if (!a || a.reset < Date.now()) attempts.set(ip, { count: 1, reset: Date.now() + 15 * 60 * 1000 });
  else a.count++;
}

const router = express.Router();

router.post("/register", async (req, res, next) => {
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const displayName = String(req.body.displayName || "").trim() || username;

  const errors = {};
  if (!/^[A-Za-z0-9_.]{3,32}$/.test(username)) errors.username = "3-32 karakter; harf, rakam, _ ve . kullanılabilir.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) errors.email = "Geçerli bir e-posta gir.";
  if (password.length < 8 || password.length > 72) errors.password = "Parola 8-72 karakter olmalı.";
  if (displayName.length > 64) errors.displayName = "Profil adı en fazla 64 karakter olabilir.";
  if (Object.keys(errors).length) return res.status(400).json({ error: "Bilgileri kontrol et.", fields: errors });

  try {
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const color = AVATAR_COLORS[crypto.randomInt(AVATAR_COLORS.length)];
    const result = await query(
      "INSERT INTO users (username, email, password_hash, display_name, avatar_color) VALUES (?, ?, ?, ?, ?)",
      [username, email, hash, displayName, color]
    );
    await createSession(res, result.insertId);
    const [user] = await query("SELECT id, username, display_name, avatar_color, created_at FROM users WHERE id = ?", [result.insertId]);
    res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      const field = /email/.test(err.message) ? "email" : "username";
      const msg = field === "email" ? "Bu e-posta zaten kayıtlı." : "Bu kullanıcı adı alınmış.";
      return res.status(409).json({ error: msg, fields: { [field]: msg } });
    }
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  const ip = req.ip;
  if (tooManyAttempts(ip)) {
    return res.status(429).json({ error: "Çok fazla hatalı deneme. 15 dakika sonra tekrar dene." });
  }
  const login = String(req.body.login || "").trim();
  const password = String(req.body.password || "");
  if (!login || !password) return res.status(400).json({ error: "Kullanıcı adı/e-posta ve parola gerekli." });

  try {
    const rows = await query(
      "SELECT id, username, display_name, avatar_color, created_at, password_hash FROM users WHERE username = ? OR email = ? LIMIT 1",
      [login, login.toLowerCase()]
    );
    const user = rows[0];
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) {
      noteFailure(ip);
      return res.status(401).json({ error: "Kullanıcı adı/e-posta veya parola hatalı." });
    }
    attempts.delete(ip);
    await createSession(res, user.id);
    // Süresi dolmuş oturumları temizle
    query("DELETE FROM sessions WHERE user_id = ? AND expires_at < NOW()", [user.id]).catch(() => {});
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    if (req.sessionHash) await query("DELETE FROM sessions WHERE token_hash = ?", [req.sessionHash]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get("/me", (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

router.patch("/me", requireAuth, async (req, res, next) => {
  const displayName = String(req.body.displayName ?? "").trim();
  const avatarColor = String(req.body.avatarColor ?? "");
  if (!displayName || displayName.length > 64) return res.status(400).json({ error: "Profil adı 1-64 karakter olmalı." });
  if (!AVATAR_COLORS.includes(avatarColor)) return res.status(400).json({ error: "Geçersiz renk." });
  try {
    await query("UPDATE users SET display_name = ?, avatar_color = ? WHERE id = ?", [displayName, avatarColor, req.user.id]);
    res.json({ user: publicUser({ ...req.user, display_name: displayName, avatar_color: avatarColor }) });
  } catch (err) {
    next(err);
  }
});

module.exports = { router, loadUser, requireAuth, AVATAR_COLORS };
