"use strict";

// Özel listeler (koleksiyonlar), kişisel notlar, kart rozetleri için durum özeti ve profil istatistikleri
const express = require("express");
const { query } = require("./db");
const { requireAuth } = require("./auth");

const router = express.Router();
router.use(requireAuth);

const LIMITS = { lists: 100, items: 1000, name: 80, desc: 500, note: 2000 };

const isType = (t) => t === "movie" || t === "tv";
const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : null;
};
const clip = (v, max) => (v == null ? null : String(v).slice(0, max) || null);
const dateStr = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const score = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 10) / 10 : null;
};
const bad = (res, msg) => res.status(400).json({ error: msg });

function itemRow(r) {
  const item = {
    id: r.tmdb_id, media_type: r.media_type, poster_path: r.poster_path, backdrop_path: r.backdrop_path,
    vote_average: r.vote_average == null ? 0 : Number(r.vote_average), added_at: r.added_at,
  };
  if (r.media_type === "tv") { item.name = r.title; item.first_air_date = r.release_date || ""; }
  else { item.title = r.title; item.release_date = r.release_date || ""; }
  return item;
}

function listInput(body) {
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  const description = String(body.description ?? "").trim();
  if (!name) return { error: "Liste adı boş olamaz." };
  if (name.length > LIMITS.name) return { error: `Liste adı en fazla ${LIMITS.name} karakter olabilir.` };
  if (description.length > LIMITS.desc) return { error: `Açıklama en fazla ${LIMITS.desc} karakter olabilir.` };
  return { name, description: description || null };
}

// Liste bu kullanıcıya mı ait? Değilse 404 (başkasının listesinin varlığı da açığa çıkmaz)
async function ownList(uid, id) {
  const rows = await query("SELECT id, name, description, created_at, updated_at FROM custom_lists WHERE id = ? AND user_id = ?", [id, uid]);
  return rows[0] || null;
}

/* ---------- Özel listeler ---------- */

router.get("/lists", async (req, res, next) => {
  try {
    const lists = await query(
      `SELECT l.id, l.name, l.description, l.created_at, l.updated_at, COUNT(i.tmdb_id) AS count
         FROM custom_lists l LEFT JOIN custom_list_items i ON i.list_id = l.id
        WHERE l.user_id = ?
        GROUP BY l.id
        ORDER BY l.updated_at DESC, l.id DESC`,
      [req.user.id]
    );
    // Her listenin kapağı için son eklenen 4 afiş
    const posters = lists.length
      ? await query(
        `SELECT list_id, poster_path FROM custom_list_items
          WHERE list_id IN (${lists.map(() => "?").join(",")}) AND poster_path IS NOT NULL
          ORDER BY added_at DESC`,
        lists.map((l) => l.id)
      )
      : [];
    res.json({
      lists: lists.map((l) => ({
        ...l, count: Number(l.count),
        posters: posters.filter((p) => p.list_id === l.id).slice(0, 4).map((p) => p.poster_path),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/lists", async (req, res, next) => {
  const input = listInput(req.body);
  if (input.error) return bad(res, input.error);
  try {
    const [{ n }] = await query("SELECT COUNT(*) AS n FROM custom_lists WHERE user_id = ?", [req.user.id]);
    if (n >= LIMITS.lists) return bad(res, `En fazla ${LIMITS.lists} liste oluşturabilirsin.`);
    const r = await query("INSERT INTO custom_lists (user_id, name, description) VALUES (?, ?, ?)", [req.user.id, input.name, input.description]);
    res.status(201).json({ list: { id: r.insertId, name: input.name, description: input.description, count: 0, posters: [] } });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Bu adla bir listen zaten var." });
    next(err);
  }
});

router.patch("/lists/:id", async (req, res, next) => {
  const id = toId(req.params.id);
  const input = listInput(req.body);
  if (!id) return bad(res, "Geçersiz liste.");
  if (input.error) return bad(res, input.error);
  try {
    const r = await query("UPDATE custom_lists SET name = ?, description = ? WHERE id = ? AND user_id = ?",
      [input.name, input.description, id, req.user.id]);
    if (!r.affectedRows) return res.status(404).json({ error: "Liste bulunamadı." });
    res.json({ list: { id, ...input } });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Bu adla bir listen zaten var." });
    next(err);
  }
});

router.delete("/lists/:id", async (req, res, next) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, "Geçersiz liste.");
  try {
    const r = await query("DELETE FROM custom_lists WHERE id = ? AND user_id = ?", [id, req.user.id]);
    if (!r.affectedRows) return res.status(404).json({ error: "Liste bulunamadı." });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get("/lists/:id", async (req, res, next) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, "Geçersiz liste.");
  try {
    const list = await ownList(req.user.id, id);
    if (!list) return res.status(404).json({ error: "Liste bulunamadı." });
    const items = await query("SELECT * FROM custom_list_items WHERE list_id = ? ORDER BY added_at DESC", [id]);
    res.json({ list: { ...list, count: items.length }, items: items.map(itemRow) });
  } catch (err) {
    next(err);
  }
});

router.put("/lists/:id/items/:type/:tmdbId", async (req, res, next) => {
  const id = toId(req.params.id);
  const tmdbId = toId(req.params.tmdbId);
  const { type } = req.params;
  if (!id || !tmdbId || !isType(type)) return bad(res, "Geçersiz istek.");
  try {
    if (!(await ownList(req.user.id, id))) return res.status(404).json({ error: "Liste bulunamadı." });
    const [{ n }] = await query("SELECT COUNT(*) AS n FROM custom_list_items WHERE list_id = ?", [id]);
    if (n >= LIMITS.items) return bad(res, `Bir listeye en fazla ${LIMITS.items} yapım eklenebilir.`);
    const b = req.body;
    await query(
      `INSERT INTO custom_list_items (list_id, media_type, tmdb_id, title, poster_path, backdrop_path, release_date, vote_average)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), poster_path = VALUES(poster_path), backdrop_path = VALUES(backdrop_path),
         release_date = VALUES(release_date), vote_average = VALUES(vote_average)`,
      [id, type, tmdbId, clip(b.title, 255) || "Başlıksız", clip(b.poster_path, 255), clip(b.backdrop_path, 255), dateStr(b.release_date), score(b.vote_average)]
    );
    await query("UPDATE custom_lists SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/lists/:id/items/:type/:tmdbId", async (req, res, next) => {
  const id = toId(req.params.id);
  const tmdbId = toId(req.params.tmdbId);
  const { type } = req.params;
  if (!id || !tmdbId || !isType(type)) return bad(res, "Geçersiz istek.");
  try {
    if (!(await ownList(req.user.id, id))) return res.status(404).json({ error: "Liste bulunamadı." });
    await query("DELETE FROM custom_list_items WHERE list_id = ? AND media_type = ? AND tmdb_id = ?", [id, type, tmdbId]);
    await query("UPDATE custom_lists SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/* ---------- Kişisel notlar ---------- */

router.put("/notes/:type/:id", async (req, res, next) => {
  const { type } = req.params;
  const id = toId(req.params.id);
  if (!isType(type) || !id) return bad(res, "Geçersiz yapım.");
  const note = String(req.body.note ?? "").trim();
  if (note.length > LIMITS.note) return bad(res, `Not en fazla ${LIMITS.note} karakter olabilir.`);
  try {
    if (!note) {
      await query("DELETE FROM user_notes WHERE user_id = ? AND media_type = ? AND tmdb_id = ?", [req.user.id, type, id]);
    } else {
      await query(
        `INSERT INTO user_notes (user_id, media_type, tmdb_id, note) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE note = VALUES(note)`,
        [req.user.id, type, id, note]
      );
    }
    res.json({ ok: true, note: note || null });
  } catch (err) {
    next(err);
  }
});

/* ---------- Kart rozetleri için durum özeti ---------- */

// İzlenen bölüm sayısı (özel bölümler / 0. sezon hariç) ve kayıtlı toplam bölüm
const SHOW_PROGRESS_SQL = `
  SELECT t.tv_id, t.name, t.poster_path, t.total_episodes, t.last_watched_at, COUNT(p.episode_number) AS watched
    FROM tracked_shows t
    JOIN episode_progress p ON p.user_id = t.user_id AND p.tv_id = t.tv_id AND p.season_number > 0
   WHERE t.user_id = ?
   GROUP BY t.tv_id, t.name, t.poster_path, t.total_episodes, t.last_watched_at`;

const isCompleted = (s) => s.total_episodes > 0 && Number(s.watched) >= s.total_episodes;

router.get("/index", async (req, res, next) => {
  const uid = req.user.id;
  try {
    const [movies, shows, lists, manual] = await Promise.all([
      query("SELECT tmdb_id FROM watched_movies WHERE user_id = ?", [uid]),
      query(SHOW_PROGRESS_SQL, [uid]),
      query("SELECT id, name FROM custom_lists WHERE user_id = ? ORDER BY name", [uid]),
      query("SELECT media_type, tmdb_id, status FROM watch_status WHERE user_id = ?", [uid]),
    ]);
    res.json({
      watchedMovies: movies.map((m) => m.tmdb_id),
      shows: shows.map((s) => [s.tv_id, Number(s.watched), s.total_episodes]),
      manualStatus: manual.map((m) => [m.media_type, m.tmdb_id, m.status]),
      lists,
    });
  } catch (err) {
    next(err);
  }
});

/* ---------- Profil ---------- */

router.get("/profile", async (req, res, next) => {
  const uid = req.user.id;
  try {
    const [shows, [movies], [wl], [ratings], [lists], [notes], recentMovies, topRated, [member], manualTv] = await Promise.all([
      query(SHOW_PROGRESS_SQL + " ORDER BY t.last_watched_at DESC", [uid]),
      query("SELECT COUNT(*) AS n FROM watched_movies WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM watchlist WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM user_ratings WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM custom_lists WHERE user_id = ?", [uid]),
      query("SELECT COUNT(*) AS n FROM user_notes WHERE user_id = ?", [uid]),
      query("SELECT tmdb_id, title, poster_path, watched_at FROM watched_movies WHERE user_id = ? ORDER BY watched_at DESC LIMIT 20", [uid]),
      query("SELECT media_type, tmdb_id, title, poster_path, rating FROM user_ratings WHERE user_id = ? ORDER BY rating DESC, rated_at DESC LIMIT 20", [uid]),
      query("SELECT created_at FROM users WHERE id = ?", [uid]),
      query("SELECT tmdb_id, status FROM watch_status WHERE user_id = ? AND media_type = 'tv'", [uid]),
    ]);

    // Elle seçilen durum otomatik (bölüm sayısına göre) durumun önüne geçer
    const manual = new Map(manualTv.map((m) => [m.tmdb_id, m.status]));
    const showStatus = (s) => manual.get(s.tv_id) || (isCompleted(s) ? "watched" : "watching");
    const completed = shows.filter((s) => showStatus(s) === "watched");
    const watching = shows.filter((s) => showStatus(s) === "watching");
    const toCard = (s) => ({ id: s.tv_id, media_type: "tv", name: s.name, poster_path: s.poster_path, watched: Number(s.watched), total: s.total_episodes });

    res.json({
      memberSince: member ? member.created_at : null,
      stats: {
        episodes: shows.reduce((n, s) => n + Number(s.watched), 0),
        showsCompleted: completed.length,
        showsWatching: watching.length,
        movies: movies.n,
        finishedTotal: completed.length + movies.n,
        watchlist: wl.n,
        ratings: ratings.n,
        avgRating: ratings.avg == null ? null : Math.round(Number(ratings.avg) * 10) / 10,
        lists: lists.n,
        notes: notes.n,
      },
      completedShows: completed.map(toCard),
      watchingShows: watching.map(toCard),
      recentMovies: recentMovies.map((m) => ({ id: m.tmdb_id, media_type: "movie", title: m.title, poster_path: m.poster_path })),
      topRated: topRated.map((r) => ({
        id: r.tmdb_id, media_type: r.media_type, poster_path: r.poster_path, userRating: r.rating,
        [r.media_type === "tv" ? "name" : "title"]: r.title,
      })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = { router };
