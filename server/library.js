"use strict";

// Giriş yapan kullanıcının kişisel verileri: izleme listesi, puanlar, izlenen filmler,
// dizi bölüm ilerlemesi ve kişisel ana sayfa akışı.
const express = require("express");
const { query, transaction } = require("./db");
const { tmdb } = require("./tmdb");
const { requireAuth } = require("./auth");

const router = express.Router();
router.use(requireAuth);

/* ---------- Doğrulama yardımcıları ---------- */

const isType = (t) => t === "movie" || t === "tv";
const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : null;
};
const str = (v, max) => (v == null ? null : String(v).slice(0, max) || null);
const dateStr = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const score = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 10) / 10 : null;
};

function bad(res, msg) {
  return res.status(400).json({ error: msg });
}

// Bir yapımın listede/puanlarda saklanan özet bilgisi
function snapshot(body) {
  return {
    title: str(body.title, 255) || "Başlıksız",
    poster: str(body.poster_path, 255),
    backdrop: str(body.backdrop_path, 255),
    date: dateStr(body.release_date),
    vote: score(body.vote_average),
  };
}

/* ---------- Kişisel izleme durumu: İzlenmedi / Devam Ediliyor / İzlendi ---------- */

const STATUSES = ["unwatched", "watching", "watched"];

// Bölüm sayısından otomatik durum (dizinin yayın durumundan bağımsız; yalnızca kullanıcının ilerlemesi)
const statusFromCount = (watched, total) => (watched <= 0 ? "unwatched" : total > 0 && watched >= total ? "watched" : "watching");

// Otomatik durum + (varsa) elle seçilen durum. conn verilirse işlem (transaction) içinde okunur.
async function statusInfo(uid, type, id, conn) {
  const run = async (sql, params) => (conn ? (await conn.execute(sql, params))[0] : query(sql, params));
  const manualRows = await run("SELECT status FROM watch_status WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [uid, type, id]);
  let auto;
  if (type === "movie") {
    const w = await run("SELECT 1 FROM watched_movies WHERE user_id = ? AND tmdb_id = ?", [uid, id]);
    auto = w.length ? "watched" : "unwatched";
  } else {
    const [row] = await run(
      `SELECT (SELECT COUNT(*) FROM episode_progress p WHERE p.user_id = ? AND p.tv_id = ? AND p.season_number > 0) AS watched,
              (SELECT total_episodes FROM tracked_shows t WHERE t.user_id = ? AND t.tv_id = ?) AS total`,
      [uid, id, uid, id]
    );
    auto = statusFromCount(Number(row.watched), Number(row.total || 0));
  }
  const manual = manualRows[0] ? manualRows[0].status : null;
  return { status: manual || auto, auto, manual };
}

// Elle durum seçimi. Filmde "İzlendi"/"İzlenmedi" mevcut watched_movies kaydıyla tutulur (İzledim düğmesiyle uyumlu);
// filmde "Devam Ediliyor" ve dizide her seçim watch_status tablosunda saklanır.
router.put("/status/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  const status = req.body.status;
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  if (!STATUSES.includes(status)) return bad(res, "Geçersiz durum.");
  const uid = req.user.id;
  const s = snapshot(req.body);
  try {
    const info = await transaction(async (conn) => {
      if (type === "movie") {
        if (status === "watched") {
          await conn.execute(
            `INSERT INTO watched_movies (user_id, tmdb_id, title, poster_path) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE title = VALUES(title), poster_path = VALUES(poster_path)`,
            [uid, id, s.title, s.poster]
          );
        } else {
          await conn.execute("DELETE FROM watched_movies WHERE user_id = ? AND tmdb_id = ?", [uid, id]);
        }
      }
      if (type === "movie" && status !== "watching") {
        await conn.execute("DELETE FROM watch_status WHERE user_id = ? AND media_type = 'movie' AND tmdb_id = ?", [uid, id]);
      } else {
        await conn.execute(
          `INSERT INTO watch_status (user_id, media_type, tmdb_id, status, title, poster_path) VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), title = VALUES(title), poster_path = VALUES(poster_path)`,
          [uid, type, id, status, s.title, s.poster]
        );
      }
      return statusInfo(uid, type, id, conn);
    });
    res.json(info);
  } catch (err) {
    next(err);
  }
});

// Elle seçimi kaldırır: durum yeniden bölüm ilerlemesine göre otomatik hesaplanır
router.delete("/status/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  try {
    await query("DELETE FROM watch_status WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [req.user.id, type, id]);
    res.json(await statusInfo(req.user.id, type, id));
  } catch (err) {
    next(err);
  }
});

/* ---------- Kullanıcı durumu (detay modalı için) ---------- */

router.get("/state/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  const uid = req.user.id;
  try {
    const [wl, rating, watched, episodes, note, lists, watchStatus] = await Promise.all([
      query("SELECT 1 FROM watchlist WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [uid, type, id]),
      query("SELECT rating FROM user_ratings WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [uid, type, id]),
      type === "movie" ? query("SELECT watched_at FROM watched_movies WHERE user_id = ? AND tmdb_id = ?", [uid, id]) : [],
      type === "tv"
        ? query("SELECT season_number AS s, episode_number AS e FROM episode_progress WHERE user_id = ? AND tv_id = ?", [uid, id])
        : [],
      query("SELECT note FROM user_notes WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [uid, type, id]),
      query(
        `SELECT l.id FROM custom_lists l JOIN custom_list_items i ON i.list_id = l.id
          WHERE l.user_id = ? AND i.media_type = ? AND i.tmdb_id = ?`,
        [uid, type, id]
      ),
      statusInfo(uid, type, id),
    ]);
    res.json({
      watchStatus,
      note: note[0] ? note[0].note : "",
      lists: lists.map((l) => l.id),
      inWatchlist: wl.length > 0,
      rating: rating[0] ? rating[0].rating : null,
      watched: watched.length > 0,
      watchedAt: watched[0] ? watched[0].watched_at : null,
      episodes: episodes.map((r) => [r.s, r.e]),
    });
  } catch (err) {
    next(err);
  }
});

/* ---------- İzleme listesi ---------- */

function watchlistRow(r) {
  const item = {
    id: r.tmdb_id, media_type: r.media_type, poster_path: r.poster_path, backdrop_path: r.backdrop_path,
    vote_average: r.vote_average == null ? 0 : Number(r.vote_average), added_at: r.added_at,
  };
  if (r.media_type === "tv") { item.name = r.title; item.first_air_date = r.release_date || ""; }
  else { item.title = r.title; item.release_date = r.release_date || ""; }
  return item;
}

router.get("/watchlist", async (req, res, next) => {
  try {
    const rows = await query("SELECT * FROM watchlist WHERE user_id = ? ORDER BY added_at DESC", [req.user.id]);
    res.json({ items: rows.map(watchlistRow) });
  } catch (err) {
    next(err);
  }
});

async function addToWatchlist(uid, type, id, body, conn) {
  const s = snapshot(body);
  const sql = `INSERT INTO watchlist (user_id, media_type, tmdb_id, title, poster_path, backdrop_path, release_date, vote_average)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE title = VALUES(title), poster_path = VALUES(poster_path),
                 backdrop_path = VALUES(backdrop_path), release_date = VALUES(release_date), vote_average = VALUES(vote_average)`;
  const params = [uid, type, id, s.title, s.poster, s.backdrop, s.date, s.vote];
  return conn ? conn.execute(sql, params) : query(sql, params);
}

router.put("/watchlist/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  try {
    await addToWatchlist(req.user.id, type, id, req.body);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/watchlist/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  try {
    await query("DELETE FROM watchlist WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [req.user.id, type, id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Girişten önce tarayıcıda (localStorage) tutulan listeyi hesaba aktarır
router.post("/watchlist/import", async (req, res, next) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 500) : [];
  try {
    let added = 0;
    await transaction(async (conn) => {
      for (const it of items) {
        const type = it && it.media_type;
        const id = toId(it && it.id);
        if (!isType(type) || !id) continue;
        await addToWatchlist(req.user.id, type, id, {
          ...it, title: it.title || it.name, release_date: it.release_date || it.first_air_date,
        }, conn);
        added++;
      }
    });
    res.json({ ok: true, added });
  } catch (err) {
    next(err);
  }
});

/* ---------- Puanlar ---------- */

router.put("/ratings/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  const rating = Number(req.body.rating);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return bad(res, "Puan 1-10 arasında olmalı.");
  const s = snapshot(req.body);
  try {
    await query(
      `INSERT INTO user_ratings (user_id, media_type, tmdb_id, rating, title, poster_path) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE rating = VALUES(rating), title = VALUES(title), poster_path = VALUES(poster_path)`,
      [req.user.id, type, id, rating, s.title, s.poster]
    );
    res.json({ ok: true, rating });
  } catch (err) {
    next(err);
  }
});

router.delete("/ratings/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  try {
    await query("DELETE FROM user_ratings WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [req.user.id, type, id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- İzlenen filmler ---------- */

router.put("/watched/:id", async (req, res, next) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, "Geçersiz film.");
  const s = snapshot(req.body);
  try {
    await query(
      `INSERT INTO watched_movies (user_id, tmdb_id, title, poster_path) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), poster_path = VALUES(poster_path)`,
      [req.user.id, id, s.title, s.poster]
    );
    // "İzledim" düğmesi elle seçilmiş "Devam Ediliyor" durumunu geçersiz kılar
    await query("DELETE FROM watch_status WHERE user_id = ? AND media_type = 'movie' AND tmdb_id = ?", [req.user.id, id]);
    res.json({ ok: true, watchStatus: await statusInfo(req.user.id, "movie", id) });
  } catch (err) {
    next(err);
  }
});

router.delete("/watched/:id", async (req, res, next) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, "Geçersiz film.");
  try {
    await query("DELETE FROM watched_movies WHERE user_id = ? AND tmdb_id = ?", [req.user.id, id]);
    await query("DELETE FROM watch_status WHERE user_id = ? AND media_type = 'movie' AND tmdb_id = ?", [req.user.id, id]);
    res.json({ ok: true, watchStatus: await statusInfo(req.user.id, "movie", id) });
  } catch (err) {
    next(err);
  }
});

/* ---------- Dizi bölüm ilerlemesi ---------- */

const todayStr = () => new Date().toISOString().slice(0, 10);

// TMDB "son yayınlanan" bilgisini gecikmeli güncelleyebilir: yayın tarihi gelmiş "sıradaki" bölüm de yayınlanmış sayılır
function lastAired(show) {
  const last = show.last_episode_to_air;
  const next = show.next_episode_to_air;
  if (next && next.air_date && next.air_date <= todayStr() && next.season_number > 0) {
    if (!last || next.season_number > last.season_number
      || (next.season_number === last.season_number && next.episode_number > last.episode_number)) return next;
  }
  return last;
}

// Henüz yayınlanmamış sıradaki bölüm (varsa)
function upcomingEpisode(show) {
  const next = show.next_episode_to_air;
  if (!next || (next.air_date && next.air_date <= todayStr())) return null;
  return { season: next.season_number, episode: next.episode_number, air_date: next.air_date || null, name: next.name || "" };
}

// Yayınlanmış bölümler: son yayınlanan bölüme kadar her sezonun bölüm sayısı (özel bölümler hariç)
function airedPlan(show) {
  const last = lastAired(show);
  return (show.seasons || [])
    .filter((s) => s.season_number > 0)
    .sort((a, b) => a.season_number - b.season_number)
    .map((s) => {
      let aired = 0;
      if (last) {
        if (s.season_number < last.season_number) aired = s.episode_count || 0;
        else if (s.season_number === last.season_number) aired = Math.min(s.episode_count || last.episode_number, last.episode_number);
      }
      return { season: s.season_number, count: s.episode_count || 0, aired };
    });
}

function progressSummary(show, watchedPairs) {
  const set = new Set(watchedPairs.map(([s, e]) => s + "-" + e));
  const plan = airedPlan(show);
  const aired = plan.reduce((n, s) => n + s.aired, 0);
  const watched = watchedPairs.filter(([s]) => s > 0).length;
  let next = null;
  outer: for (const s of plan) {
    for (let e = 1; e <= s.aired; e++) {
      if (!set.has(s.season + "-" + e)) { next = { season: s.season, episode: e }; break outer; }
    }
  }
  return {
    watched,
    aired,
    total: Math.max(show.number_of_episodes || 0, aired),
    next,
    upcoming: upcomingEpisode(show),
    ended: ["Ended", "Canceled"].includes(show.status),
  };
}

router.get("/progress/:tvId", async (req, res, next) => {
  const tvId = toId(req.params.tvId);
  if (!tvId) return bad(res, "Geçersiz dizi.");
  try {
    const rows = await query(
      "SELECT season_number AS s, episode_number AS e FROM episode_progress WHERE user_id = ? AND tv_id = ?",
      [req.user.id, tvId]
    );
    res.json({ episodes: rows.map((r) => [r.s, r.e]) });
  } catch (err) {
    next(err);
  }
});

// Bir veya birden çok bölümü izlendi / izlenmedi olarak işaretler (tek bölüm veya tüm sezon)
router.put("/progress/:tvId", async (req, res, next) => {
  const tvId = toId(req.params.tvId);
  if (!tvId) return bad(res, "Geçersiz dizi.");
  const watched = req.body.watched !== false;
  const pairs = (Array.isArray(req.body.episodes) ? req.body.episodes : [])
    .slice(0, 2000)
    .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]))
    .filter(([s, e]) => Number.isInteger(s) && Number.isInteger(e) && s >= 0 && s < 1000 && e > 0 && e < 10000);
  if (!pairs.length) return bad(res, "İşaretlenecek bölüm yok.");

  try {
    // Dizi bilgisi sunucuda TMDB'den alınır; istemciden gelen ad/sayıya güvenilmez
    const show = await tmdb(`/tv/${tvId}`);
    const uid = req.user.id;
    const result = await transaction(async (conn) => {
      await conn.execute(
        `INSERT INTO tracked_shows (user_id, tv_id, name, poster_path, backdrop_path, total_episodes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), poster_path = VALUES(poster_path),
           backdrop_path = VALUES(backdrop_path), total_episodes = VALUES(total_episodes)
           ${watched ? ", last_watched_at = CURRENT_TIMESTAMP" : ""}`,
        [uid, tvId, str(show.name, 255) || "Başlıksız", show.poster_path, show.backdrop_path, Math.min(show.number_of_episodes || 0, 65535)]
      );
      if (watched) {
        const values = pairs.map(() => "(?, ?, ?, ?)").join(", ");
        await conn.execute(
          `INSERT IGNORE INTO episode_progress (user_id, tv_id, season_number, episode_number) VALUES ${values}`,
          pairs.flatMap(([s, e]) => [uid, tvId, s, e])
        );
      } else {
        const cond = pairs.map(() => "(season_number = ? AND episode_number = ?)").join(" OR ");
        await conn.execute(
          `DELETE FROM episode_progress WHERE user_id = ? AND tv_id = ? AND (${cond})`,
          [uid, tvId, ...pairs.flat()]
        );
      }
      const [rows] = await conn.execute(
        "SELECT season_number AS s, episode_number AS e FROM episode_progress WHERE user_id = ? AND tv_id = ?",
        [uid, tvId]
      );
      // Elle seçilmiş durum bölüm işaretlemesiyle çelişiyorsa kaldırılır, durum yeniden otomatik hesaplanır:
      //  · bölüm işaretlendi → "İzlendi" seçimi korunur; "İzlenmedi"/"Devam Ediliyor" seçimi kalkar
      //  · bölüm işareti kaldırıldı → "İzlenmedi" seçimi korunur; diğerleri kalkar
      const keep = watched ? "watched" : "unwatched";
      await conn.execute(
        "DELETE FROM watch_status WHERE user_id = ? AND media_type = 'tv' AND tmdb_id = ? AND status <> ?",
        [uid, tvId, keep]
      );
      return { episodes: rows.map((r) => [r.s, r.e]), watchStatus: await statusInfo(uid, "tv", tvId, conn) };
    });
    res.json({ episodes: result.episodes, summary: progressSummary(show, result.episodes), watchStatus: result.watchStatus });
  } catch (err) {
    if (err.code === "not-found") return res.status(404).json({ error: "Dizi bulunamadı." });
    if (err.status) return res.status(err.status).json({ error: "TMDB'ye ulaşılamadı.", code: err.code });
    next(err);
  }
});

/* ---------- Kişisel ana sayfa ---------- */

async function continueWatching(uid) {
  const shows = await query(
    `SELECT t.tv_id, t.name, t.poster_path, t.backdrop_path, t.last_watched_at
       FROM tracked_shows t
      WHERE t.user_id = ? AND EXISTS (SELECT 1 FROM episode_progress p WHERE p.user_id = t.user_id AND p.tv_id = t.tv_id)
        AND NOT EXISTS (SELECT 1 FROM watch_status w WHERE w.user_id = t.user_id AND w.media_type = 'tv'
                          AND w.tmdb_id = t.tv_id AND w.status IN ('watched', 'unwatched'))
      ORDER BY t.last_watched_at DESC
      LIMIT 15`,
    [uid]
  );
  if (!shows.length) return [];
  const progress = await query(
    `SELECT tv_id, season_number AS s, episode_number AS e FROM episode_progress
      WHERE user_id = ? AND tv_id IN (${shows.map(() => "?").join(",")})`,
    [uid, ...shows.map((s) => s.tv_id)]
  );

  const items = await Promise.all(shows.map(async (row) => {
    const pairs = progress.filter((p) => p.tv_id === row.tv_id).map((p) => [p.s, p.e]);
    let show;
    try { show = await tmdb(`/tv/${row.tv_id}`); } catch (e) { return null; }
    const sum = progressSummary(show, pairs);
    // Bitmiş ve sonuna kadar izlenmiş diziler çıkar; devam eden dizilerde güncel olsan da kalır
    if (!sum.next && sum.ended) return null;
    return {
      id: row.tv_id, media_type: "tv", name: show.name || row.name,
      poster_path: show.poster_path || row.poster_path, backdrop_path: show.backdrop_path || row.backdrop_path,
      vote_average: show.vote_average, first_air_date: show.first_air_date,
      progress: sum, last_watched_at: row.last_watched_at,
    };
  }));
  // İzlenecek bölümü olanlar önce, yeni bölüm bekleyenler sonra (her grup kendi içinde son izlemeye göre)
  const list = items.filter(Boolean);
  return [...list.filter((x) => x.progress.next), ...list.filter((x) => !x.progress.next)];
}

async function startFromList(uid) {
  // İzleme listesinde olup henüz başlanmamış yapımlar
  const rows = await query(
    `SELECT w.* FROM watchlist w
      WHERE w.user_id = ?
        AND NOT (w.media_type = 'movie' AND EXISTS (SELECT 1 FROM watched_movies m WHERE m.user_id = w.user_id AND m.tmdb_id = w.tmdb_id))
        AND NOT (w.media_type = 'tv' AND EXISTS (SELECT 1 FROM episode_progress p WHERE p.user_id = w.user_id AND p.tv_id = w.tmdb_id))
        AND NOT EXISTS (SELECT 1 FROM watch_status s WHERE s.user_id = w.user_id AND s.media_type = w.media_type
                          AND s.tmdb_id = w.tmdb_id AND s.status IN ('watching', 'watched'))
      ORDER BY w.added_at DESC
      LIMIT 20`,
    [uid]
  );
  return rows.map(watchlistRow);
}

async function recommendations(uid) {
  const [rated, watched, shows, listed] = await Promise.all([
    query("SELECT media_type, tmdb_id, title FROM user_ratings WHERE user_id = ? AND rating >= 7 ORDER BY rated_at DESC LIMIT 4", [uid]),
    query("SELECT 'movie' AS media_type, tmdb_id, title FROM watched_movies WHERE user_id = ? ORDER BY watched_at DESC LIMIT 3", [uid]),
    query("SELECT 'tv' AS media_type, tv_id AS tmdb_id, name AS title FROM tracked_shows WHERE user_id = ? ORDER BY last_watched_at DESC LIMIT 3", [uid]),
    query("SELECT media_type, tmdb_id, title FROM watchlist WHERE user_id = ? ORDER BY added_at DESC LIMIT 3", [uid]),
  ]);

  const seeds = [];
  const seedKeys = new Set();
  for (const s of [...rated, ...watched, ...shows, ...listed]) {
    const k = s.media_type + "-" + s.tmdb_id;
    if (!seedKeys.has(k) && seeds.length < 8) { seedKeys.add(k); seeds.push(s); }
  }
  if (!seeds.length) return { items: [], basedOn: [] };

  // Kullanıcının zaten bildiği yapımlar önerilmez
  const known = new Set(seedKeys);
  const [k1, k2, k3, k4] = await Promise.all([
    query("SELECT media_type, tmdb_id FROM watchlist WHERE user_id = ?", [uid]),
    query("SELECT media_type, tmdb_id FROM user_ratings WHERE user_id = ?", [uid]),
    query("SELECT tmdb_id FROM watched_movies WHERE user_id = ?", [uid]),
    query("SELECT tv_id FROM tracked_shows WHERE user_id = ?", [uid]),
  ]);
  k1.concat(k2).forEach((r) => known.add(r.media_type + "-" + r.tmdb_id));
  k3.forEach((r) => known.add("movie-" + r.tmdb_id));
  k4.forEach((r) => known.add("tv-" + r.tv_id));

  const lists = await Promise.all(seeds.map((s) =>
    tmdb(`/${s.media_type}/${s.tmdb_id}/recommendations`).then((d) => ({ seed: s, results: d.results || [] })).catch(() => null)
  ));

  const scored = new Map();
  for (const entry of lists.filter(Boolean)) {
    entry.results.forEach((r, i) => {
      const type = r.media_type || entry.seed.media_type;
      if (!isType(type)) return;
      const key = type + "-" + r.id;
      if (known.has(key)) return;
      const cur = scored.get(key) || { item: { ...r, media_type: type }, score: 0, because: entry.seed.title };
      cur.score += 1 + (20 - Math.min(i, 19)) / 20 + (r.vote_average || 0) / 20;
      scored.set(key, cur);
    });
  }
  const items = [...scored.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((x) => ({ ...x.item, because: x.because }));
  return { items, basedOn: seeds.map((s) => s.title) };
}

router.get("/home", async (req, res, next) => {
  const uid = req.user.id;
  try {
    const [cont, list, recs] = await Promise.all([
      continueWatching(uid),
      startFromList(uid),
      recommendations(uid).catch(() => ({ items: [], basedOn: [] })),
    ]);
    res.json({ continueWatching: cont, startFromList: list, recommendations: recs.items, basedOn: recs.basedOn });
  } catch (err) {
    next(err);
  }
});

router.get("/stats", async (req, res, next) => {
  const uid = req.user.id;
  try {
    const [[a], [b], [c], [d]] = await Promise.all([
      query("SELECT COUNT(*) AS n FROM watched_movies WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM episode_progress WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM watchlist WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM user_ratings WHERE user_id = ?", [uid]),
    ]);
    res.json({ movies: a.n, episodes: b.n, watchlist: c.n, ratings: d.n });
  } catch (err) {
    next(err);
  }
});

module.exports = { router, progressSummary };
