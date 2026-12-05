"use strict";

// TMDB istemcisi: API anahtarı yalnızca sunucuda kalır, yanıtlar kısa süre önbelleğe alınır.
const config = require("./config");

const BASE = "https://api.themoviedb.org/3";
const TTL = 10 * 60 * 1000;
const MAX_ENTRIES = 1500;
const cache = new Map();

class TmdbError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function tmdb(pathname, params = {}) {
  if (!config.tmdbKey) throw new TmdbError("missing-key", 503);

  const url = new URL(BASE + pathname);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "" && k !== "api_key") url.searchParams.set(k, v);
  }
  if (!url.searchParams.has("language")) url.searchParams.set("language", "tr-TR");
  url.searchParams.sort();
  const cacheKey = url.pathname + "?" + url.searchParams.toString();

  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.data;

  url.searchParams.set("api_key", config.tmdbKey);
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      break;
    } catch (err) {
      // Geçici ağ kopmalarında bir kez daha dene
      if (attempt >= 1) throw new TmdbError("tmdb-unreachable", 502);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (res.status === 401) throw new TmdbError("invalid-key", 502);
  if (res.status === 404) throw new TmdbError("not-found", 404);
  if (!res.ok) throw new TmdbError("tmdb-error", 502);

  const data = await res.json();
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value); // en eskisini at
  cache.set(cacheKey, { data, expires: Date.now() + TTL });
  return data;
}

// Tarayıcıdan gelen /api/tmdb/... isteklerinde izin verilen yollar
const ALLOWED = /^\/(movie|tv|search|discover|genre|collection|trending)(\/[A-Za-z0-9_/-]*)?$/;

function proxyRoute(req, res) {
  const pathname = req.path;
  if (!ALLOWED.test(pathname) || pathname.includes("..")) {
    return res.status(400).json({ error: "Geçersiz TMDB yolu", code: "bad-path" });
  }
  const params = {};
  for (const [k, v] of Object.entries(req.query)) if (typeof v === "string") params[k] = v;

  tmdb(pathname, params)
    .then((data) => {
      res.set("Cache-Control", "private, max-age=300");
      res.json(data);
    })
    .catch((err) => {
      res.status(err.status || 502).json({ error: "TMDB isteği başarısız", code: err.code || "tmdb-error" });
    });
}

module.exports = { tmdb, proxyRoute, TmdbError };
