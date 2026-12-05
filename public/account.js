"use strict";

/* =====================================================================
   Vizyon v2 · Hesap, kişisel ana sayfa, zengin detaylar ve bölüm takibi
   (app.js'ten sonra yüklenir; ortak yardımcılar app.js'tedir)
   ===================================================================== */

const IMG_SMALL = "https://image.tmdb.org/t/p/w185";
const IMG_LOGO = "https://image.tmdb.org/t/p/w92";
const AVATAR_COLORS = ["#ff6b4a", "#f0b04a", "#4ab3ff", "#7c6cff", "#3ecf8e", "#ff5d8a", "#2ec4b6", "#e76f51"];

let currentUser = null;   // { id, username, displayName, avatarColor }
let homeDirty = false;    // detayda değişiklik olduysa ana sayfa akışı kapanışta tazelenir
let currentModal = null;  // açık detay: { item, type, token, state }
let tvProg = null;        // açık dizinin bölüm ilerlemesi

/* ---------- API ve bildirimler ---------- */

async function api(path, { method = "GET", body } = {}) {
  const opts = { method, credentials: "same-origin", headers: {} };
  if (method !== "GET") {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body || {});
  }
  let res;
  try {
    res = await fetch("/api" + path, opts);
  } catch (e) {
    const err = new Error("Sunucuya ulaşılamadı.");
    err.code = "network";
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "İstek başarısız.");
    err.status = res.status;
    err.code = data.code;
    err.fields = data.fields;
    throw err;
  }
  return data;
}

let toastTimer = null;
function toast(message, kind = "info") {
  const t = document.getElementById("toast");
  t.textContent = message;
  t.className = "toast is-" + kind;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}

function handleApiError(err, fallback) {
  if (err.status === 401 && currentUser) {
    setUser(null);
    toast("Oturumun sona erdi, lütfen tekrar giriş yap.", "error");
    openAuth("login");
    return;
  }
  if (err.code === "db-unavailable") return toast("Veritabanına ulaşılamıyor. Sunucudaki MySQL ayarlarını kontrol et.", "error");
  toast(err.status ? err.message || fallback : `${fallback} Sunucuya ulaşılamadı.`, "error");
}

// Giriş gerektiren işlemlerde çağrılır; girişsizse giriş penceresini açar
function requireLogin(reason) {
  if (currentUser) return true;
  openAuth("login", reason);
  return false;
}

/* ---------- Oturum arayüzü ---------- */

const authModal = document.getElementById("authModal");
const profileModal = document.getElementById("profileModal");
const ui = {
  guest: document.getElementById("authGuest"),
  menu: document.getElementById("userMenu"),
  chip: document.getElementById("userChip"),
  avatar: document.getElementById("userAvatar"),
  name: document.getElementById("userName"),
  dropdown: document.getElementById("userDropdown"),
  handle: document.getElementById("userHandle"),
  stats: document.getElementById("userStats"),
  loginForm: document.getElementById("loginForm"),
  registerForm: document.getElementById("registerForm"),
  authTitle: document.getElementById("authTitle"),
  authLead: document.getElementById("authLead"),
  profileForm: document.getElementById("profileForm"),
  profileAvatar: document.getElementById("profileAvatar"),
  colorPick: document.getElementById("colorPick"),
};

function fillAvatar(node, user) {
  const name = (user.displayName || user.username || "?").trim();
  node.textContent = name.charAt(0).toLocaleUpperCase("tr-TR");
  node.style.backgroundColor = user.avatarColor || AVATAR_COLORS[0];
}

function renderAuthUI() {
  ui.guest.hidden = !!currentUser;
  ui.menu.hidden = !currentUser;
  if (currentUser) {
    fillAvatar(ui.avatar, currentUser);
    ui.name.textContent = currentUser.displayName;
    ui.handle.textContent = "@" + currentUser.username;
    ui.chip.setAttribute("aria-label", `${currentUser.displayName} hesap menüsü`);
  }
  closeUserMenu();
}

async function setUser(user, { announceImport = false } = {}) {
  currentUser = user;
  serverList = null;
  renderAuthUI();
  if (user) {
    try {
      // Girişten önce tarayıcıda tutulan liste hesaba aktarılır
      const local = localFavs();
      if (local.length) {
        const r = await api("/me/watchlist/import", { method: "POST", body: { items: local } });
        saveFavs([]);
        if (announceImport && r.added) toast(`Tarayıcındaki ${r.added} yapım izleme listene aktarıldı.`, "success");
      }
      const { items } = await api("/me/watchlist");
      if (currentUser === user) serverList = items;
      await loadLibIndex();
    } catch (err) {
      if (currentUser === user) serverList = [];
      if (err.code === "db-unavailable") toast("Veritabanına ulaşılamıyor; liste yüklenemedi.", "error");
    }
  }
  if (!user) {
    resetLibIndex();
    setStatusFilter("all", true);
  }
  refreshFavUI();
  if (!state.query) updateTitle();
}

// Giriş/kayıt/çıkış sonrası açık ekranı yeni oturuma göre yeniler
function refreshAfterAuthChange() {
  if (currentModal && !els.modal.hidden) openModal(currentModal.item, currentModal.type);
  if (!state.query && !CATEGORIES[state.category].type && state.category !== "series") loadCategory(state.category);
}

/* Giriş / Kayıt penceresi */

let authFocus = null;

function setAuthMode(mode, reason) {
  const login = mode === "login";
  authModal.querySelectorAll(".auth-tab").forEach((t) => {
    const on = t.dataset.mode === mode;
    t.classList.toggle("is-active", on);
    t.setAttribute("aria-selected", String(on));
  });
  ui.loginForm.hidden = !login;
  ui.registerForm.hidden = login;
  ui.authTitle.textContent = login ? "Tekrar hoş geldin" : "Vizyon'a katıl";
  ui.authLead.textContent = reason || (login
    ? "İzleme listen, bölüm ilerlemen ve sana özel önerilerin seni bekliyor."
    : "Ücretsiz hesap oluştur; izlediğin dizileri bölüm bölüm takip et, listeni her yerden gör.");
  [ui.loginForm, ui.registerForm].forEach(clearFormErrors);
}

function openAuth(mode = "login", reason) {
  closeUserMenu();
  if (authModal.hidden) authFocus = document.activeElement;
  setAuthMode(mode, reason);
  authModal.hidden = false;
  document.body.classList.add("no-scroll");
  const form = mode === "login" ? ui.loginForm : ui.registerForm;
  form.querySelector("input").focus();
}

function closeAuth() {
  if (authModal.hidden) return;
  authModal.hidden = true;
  syncScroll();
  if (authFocus && document.contains(authFocus)) authFocus.focus();
}

function clearFormErrors(form) {
  form.querySelectorAll(".field-error").forEach((n) => { n.textContent = ""; });
  form.querySelectorAll("[aria-invalid]").forEach((n) => n.removeAttribute("aria-invalid"));
  const box = form.querySelector(".form-error");
  box.textContent = "";
  box.hidden = true;
}

function showFormError(form, message, fields) {
  const box = form.querySelector(".form-error");
  box.textContent = message || "";
  box.hidden = !message;
  Object.entries(fields || {}).forEach(([name, msg]) => {
    const slot = form.querySelector(`.field-error[data-for="${name}"]`);
    if (slot) slot.textContent = msg;
    const input = form.elements.namedItem(name);
    if (input) input.setAttribute("aria-invalid", "true");
  });
}

async function submitAuth(form, path, body) {
  const btn = form.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    const { user } = await api(path, { method: "POST", body });
    form.reset();
    closeAuth();
    await setUser(user, { announceImport: true });
    toast(path.endsWith("register") ? `Hesabın oluşturuldu. Hoş geldin, ${user.displayName}!` : `Hoş geldin, ${user.displayName}!`, "success");
    refreshAfterAuthChange();
  } catch (err) {
    const msg = err.code === "db-unavailable"
      ? "Veritabanına bağlanılamadı. Sunucudaki MySQL ayarlarını kontrol et."
      : err.status ? err.message : "Sunucuya ulaşılamadı. Backend çalışıyor mu?";
    showFormError(form, msg, err.fields);
  } finally {
    btn.disabled = false;
  }
}

ui.loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = ui.loginForm;
  clearFormErrors(f);
  const login = f.elements.namedItem("login").value.trim();
  const password = f.elements.namedItem("password").value;
  if (!login || !password) return showFormError(f, "Kullanıcı adı/e-posta ve parolanı gir.");
  submitAuth(f, "/auth/login", { login, password });
});

ui.registerForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = ui.registerForm;
  clearFormErrors(f);
  const v = (n) => f.elements.namedItem(n).value;
  const body = { username: v("username").trim(), displayName: v("displayName").trim(), email: v("email").trim(), password: v("password") };
  const fields = {};
  if (!/^[A-Za-z0-9_.]{3,32}$/.test(body.username)) fields.username = "3-32 karakter; harf, rakam, _ ve . kullanılabilir.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) fields.email = "Geçerli bir e-posta gir.";
  if (body.password.length < 8) fields.password = "Parola en az 8 karakter olmalı.";
  if (Object.keys(fields).length) return showFormError(f, "Lütfen işaretli alanları düzelt.", fields);
  submitAuth(f, "/auth/register", body);
});

authModal.querySelectorAll(".auth-tab").forEach((t) => t.addEventListener("click", () => {
  setAuthMode(t.dataset.mode);
  (t.dataset.mode === "login" ? ui.loginForm : ui.registerForm).querySelector("input").focus();
}));
document.getElementById("authClose").addEventListener("click", closeAuth);
authModal.addEventListener("click", (e) => { if (e.target === authModal) closeAuth(); });
document.getElementById("loginBtn").addEventListener("click", () => openAuth("login"));
document.getElementById("registerBtn").addEventListener("click", () => openAuth("register"));

/* Kullanıcı menüsü */

function closeUserMenu() {
  if (ui.dropdown.hidden) return false;
  ui.dropdown.hidden = true;
  ui.chip.setAttribute("aria-expanded", "false");
  return true;
}

async function loadStats() {
  ui.stats.replaceChildren(el("span", "", "…"));
  try {
    const s = await api("/me/stats");
    ui.stats.replaceChildren(
      el("span", "", `🎬 ${s.movies} film`), el("span", "", `📺 ${s.episodes} bölüm`),
      el("span", "", `♥ ${s.watchlist} liste`), el("span", "", `⭐ ${s.ratings} puan`)
    );
  } catch (err) {
    ui.stats.replaceChildren();
  }
}

ui.chip.addEventListener("click", (e) => {
  e.stopPropagation();
  const open = ui.dropdown.hidden;
  ui.dropdown.hidden = !open;
  ui.chip.setAttribute("aria-expanded", String(open));
  if (open) loadStats();
});
document.addEventListener("click", (e) => {
  if (!ui.dropdown.hidden && !ui.menu.contains(e.target)) closeUserMenu();
});
ui.dropdown.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => {
  closeUserMenu();
  clearTimeout(debounceTimer);
  els.input.value = "";
  loadCategory(b.dataset.go);
}));

document.getElementById("logoutBtn").addEventListener("click", async () => {
  closeUserMenu();
  try {
    await api("/auth/logout", { method: "POST" });
  } catch (err) { /* çerez sunucuda silinemese de istemci çıkış yapar */ }
  await setUser(null);
  toast("Çıkış yapıldı. Görüşmek üzere!", "info");
  refreshAfterAuthChange();
});

/* Profil düzenleme */

let profileColor = AVATAR_COLORS[0];
let profileFocus = null;

function renderColorPick() {
  ui.colorPick.querySelectorAll(".swatch").forEach((n) => n.remove());
  AVATAR_COLORS.forEach((c) => {
    const b = el("button", "swatch" + (c === profileColor ? " is-on" : ""));
    b.type = "button";
    b.style.backgroundColor = c;
    b.setAttribute("aria-label", "Renk " + c);
    b.setAttribute("aria-pressed", String(c === profileColor));
    b.addEventListener("click", () => { profileColor = c; renderColorPick(); updateProfilePreview(); });
    ui.colorPick.append(b);
  });
}

function updateProfilePreview() {
  fillAvatar(ui.profileAvatar, {
    displayName: ui.profileForm.elements.namedItem("displayName").value || currentUser.username,
    avatarColor: profileColor,
  });
}

function openProfile() {
  closeUserMenu();
  if (!currentUser) return;
  profileFocus = document.activeElement;
  profileColor = currentUser.avatarColor;
  ui.profileForm.elements.namedItem("displayName").value = currentUser.displayName;
  clearFormErrors(ui.profileForm);
  renderColorPick();
  updateProfilePreview();
  profileModal.hidden = false;
  document.body.classList.add("no-scroll");
  ui.profileForm.elements.namedItem("displayName").focus();
}

function closeProfile() {
  if (profileModal.hidden) return;
  profileModal.hidden = true;
  syncScroll();
  if (profileFocus && document.contains(profileFocus)) profileFocus.focus();
}

ui.profileForm.elements.namedItem("displayName").addEventListener("input", updateProfilePreview);
ui.profileForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = ui.profileForm;
  clearFormErrors(f);
  const displayName = f.elements.namedItem("displayName").value.trim();
  if (!displayName) return showFormError(f, "Profil adı boş olamaz.");
  try {
    const { user } = await api("/auth/me", { method: "PATCH", body: { displayName, avatarColor: profileColor } });
    currentUser = Object.assign({}, currentUser, user);
    renderAuthUI();
    if (!state.query) updateTitle();
    closeProfile();
    toast("Profilin güncellendi.", "success");
  } catch (err) {
    if (err.status === 401) { closeProfile(); return handleApiError(err); }
    showFormError(f, err.status ? err.message : "Sunucuya ulaşılamadı.");
  }
});
document.getElementById("profileBtn").addEventListener("click", openProfile);
document.getElementById("profileClose").addEventListener("click", closeProfile);
profileModal.addEventListener("click", (e) => { if (e.target === profileModal) closeProfile(); });

/* ---------- Kişisel ana sayfa ---------- */

const homeView = document.getElementById("homeView");

function leaveHome() {
  homeView.hidden = true;
  document.getElementById("listsView").hidden = true;
  document.getElementById("profileView").hidden = true;
  document.getElementById("filterEmpty").hidden = true;
  els.title.hidden = false;
}

function dayOffset(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function homeRow(title, sub, items, type, opts = {}) {
  if (!items || !items.length) return null;
  const sec = el("section", "home-row");
  const head = el("div", "row-head");
  const text = el("div", "row-text");
  text.append(el("h2", "row-title", title));
  if (sub) text.append(el("p", "row-sub", sub));

  const track = el("div", "row-track");
  items.forEach((it) => track.append(opts.card ? opts.card(it) : buildCard(it, it.media_type || type)));

  const nav = el("div", "row-nav");
  if (opts.action) nav.append(opts.action);
  const step = (dir) => () => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: "smooth" });
  const prev = wizBtn("‹", "row-arrow", step(-1));
  const next = wizBtn("›", "row-arrow", step(1));
  prev.setAttribute("aria-label", `${title}: geri kaydır`);
  next.setAttribute("aria-label", `${title}: ileri kaydır`);
  nav.append(prev, next);

  head.append(text, nav);
  sec.append(head, track);
  return sec;
}

function progressBar(pct, cls) {
  const bar = el("div", "progress" + (cls ? " " + cls : ""));
  const fill = el("div", "progress-fill");
  fill.style.width = pct + "%";
  bar.append(fill);
  return bar;
}

function continueCard(item) {
  const card = buildCard(item, "tv");
  card.classList.add("card-continue");
  const p = item.progress;
  const pct = p.total ? Math.min(100, Math.round((p.watched / p.total) * 100)) : 0;
  const box = el("div", "card-progress");
  const line = el("div", "card-progress-line");
  let nextText = "Güncelsin · yeni bölüm bekleniyor";
  if (p.next) nextText = `Sıradaki: S${p.next.season} · B${p.next.episode}`;
  else if (p.upcoming && p.upcoming.air_date) {
    nextText = `Yeni bölüm: ${new Date(p.upcoming.air_date).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}`;
  }
  if (!p.next) card.classList.add("is-caught-up");
  line.append(el("span", "progress-next", nextText), el("span", "progress-count", `${p.watched}/${p.total}`));
  box.append(line, progressBar(pct));

  // +1 Bölüm: detayı açmadan sıradaki bölümü izlendi yap
  if (p.next) {
    const plus = wizBtn(`+1 Bölüm`, "card-plus", (e) => { e.stopPropagation(); quickAdvance(item, card, plus); });
    plus.title = `S${p.next.season} · B${p.next.episode} bölümünü izlendi olarak işaretle`;
    plus.setAttribute("aria-label", `${getTitle(item)}: ${plus.title}`);
    box.append(plus);
  }
  card.append(box);
  return card;
}

function noticeBox(title, text, actions) {
  const box = el("section", "home-notice");
  box.append(el("h2", "", title), el("p", "", text));
  if (actions) {
    const row = el("div", "home-notice-actions");
    row.append(...actions);
    box.append(row);
  }
  return box;
}

function personalRows(mine) {
  const rows = [
    homeRow("İzlemeye Devam Et", "Yarım bıraktığın diziler ve sıradaki bölümün", mine.continueWatching, "tv", { card: continueCard }),
    homeRow("Listemden Başla", "İzleme listene ekleyip henüz başlamadıkların", mine.startFromList, "movie", {
      action: wizBtn("Tüm Liste", "link-btn row-more", () => loadCategory("my-list")),
    }),
    homeRow(
      "Sana Özel Öneriler",
      mine.basedOn && mine.basedOn.length ? `${mine.basedOn.slice(0, 3).join(", ")} ve benzerlerine göre` : "",
      mine.recommendations, "movie"
    ),
  ].filter(Boolean);
  if (!rows.length) {
    rows.push(noticeBox(
      "Akışın burada şekillenecek",
      "Bir dizinin bölümlerini “İzlendi” olarak işaretle, filmleri puanla ya da ♥ ile listene ekle. İzlemeye Devam Et, Listemden Başla ve Sana Özel Öneriler bölümleri burada belirir."
    ));
  }
  return rows;
}

async function showHome() {
  const id = ++requestId;
  homeDirty = false;
  els.grid.hidden = true;
  homeView.hidden = true;
  els.title.hidden = true;
  showLoading();

  const clean = `&without_genres=${HIDDEN_TV_GENRES.join(",")}`;
  const soft = (p) => p.catch((e) => { if (e.code === "invalid-key") throw e; return { results: [] }; });
  const general = Promise.all([
    soft(tmdb("/discover/tv", `&sort_by=popularity.desc&first_air_date.gte=${dayOffset(-90)}&first_air_date.lte=${today()}&vote_count.gte=10${clean}`)),
    soft(tmdb("/discover/tv", `&sort_by=popularity.desc&air_date.gte=${dayOffset(-7)}&air_date.lte=${dayOffset(1)}&vote_count.gte=50${clean}`)),
    soft(tmdb("/movie/now_playing", "&region=TR")),
    soft(tmdb("/trending/all/week")),
  ]);
  const personal = currentUser ? api("/me/home").catch((error) => ({ error })) : Promise.resolve(null);

  let fresh, airing, nowPlaying, trending, mine;
  try {
    [[fresh, airing, nowPlaying, trending], mine] = await Promise.all([general, personal]);
  } catch (err) {
    if (id !== requestId) return;
    if (err.code === "invalid-key") showError("TMDB API anahtarı eksik veya geçersiz", "İçerikler yüklenemedi.", true);
    else showError("Veriler alınamadı", "Sunucunun çalıştığından ve internet bağlantından emin ol.", false);
    return;
  }
  if (id !== requestId) return;

  if (mine && mine.error && mine.error.status === 401) {
    await setUser(null);
    mine = null;
  }

  const parts = [];
  const heroBox = el("section", "hero home-hero");
  const freshList = fresh.results || [];
  // Vitrin: yeni diziler ve vizyondaki filmler sırayla karışık (en fazla 6 yapım)
  const heroTv = (freshList.length ? freshList : airing.results || []).filter((r) => r.backdrop_path).map((r) => ({ ...r, media_type: "tv" }));
  const heroMovies = (nowPlaying.results || []).filter((r) => r.backdrop_path).map((r) => ({ ...r, media_type: "movie" }));
  const heroMix = [];
  for (let i = 0; heroMix.length < HERO_MAX && (i < heroTv.length || i < heroMovies.length); i++) {
    if (heroTv[i]) heroMix.push(heroTv[i]);
    if (heroMovies[i] && heroMix.length < HERO_MAX) heroMix.push(heroMovies[i]);
  }
  setHero(heroMix, "tv", heroBox);

  if (currentUser && mine && !mine.error) {
    parts.push(...personalRows(mine));
    parts.push(heroBox);
  } else if (currentUser) {
    parts.push(noticeBox(
      "Kişisel akışın yüklenemedi",
      mine && mine.error && mine.error.code === "db-unavailable"
        ? "Veritabanına ulaşılamıyor. Sunucudaki MySQL ayarlarını kontrol et."
        : "Birazdan tekrar dene."
    ));
    parts.push(heroBox);
  } else {
    parts.push(heroBox);
    parts.push(noticeBox(
      "İzlediklerini takip et, sana özel öneriler al",
      "Ücretsiz hesapla dizilerin bölümlerini tek tıkla işaretle, kaldığın yerden devam et ve zevkine göre öneriler keşfet.",
      [wizBtn("Kayıt Ol", "btn btn-primary", () => openAuth("register")), wizBtn("Giriş Yap", "btn", () => openAuth("login"))]
    ));
  }

  parts.push(
    homeRow("Son Çıkan Diziler", "Son 3 ayda yayına başlayan yeni yapımlar", freshList, "tv"),
    homeRow("Bu Hafta Yeni Bölüm", "Şu an yayında olan güncel diziler", airing.results, "tv"),
    homeRow("Vizyondaki Filmler", "Türkiye sinemalarında şimdi", nowPlaying.results, "movie"),
    homeRow("Haftanın Trendleri", "Film ve dizilerde bu hafta en çok konuşulanlar",
      (trending.results || []).filter((r) => r.media_type === "movie" || r.media_type === "tv"), "movie")
  );

  hideStatus();
  homeView.replaceChildren(...parts.filter((p) => p && !p.hidden));
  homeView.hidden = false;
  applyStatusFilter();
}

function onModalClosed() {
  currentModal = null;
  tvProg = null;
  if (homeDirty && state.category === "home" && !state.query) showHome();
}

/* ---------- Detay: kullanıcı durumu, puan, izlendi ---------- */

const mx = {
  more: document.getElementById("modalMore"),
  after: document.getElementById("modalMoreAfter"),
  original: document.getElementById("modalOriginal"),
  watched: document.getElementById("modalWatched"),
  imdb: document.getElementById("modalImdb"),
  ratingBox: document.getElementById("modalRatingBox"),
};

function resetModalExtras(item, type, token) {
  currentModal = { item, type, token, state: null };
  tvProg = null;
  mx.more.replaceChildren();
  mx.after.replaceChildren();
  mx.original.hidden = true;
  mx.imdb.hidden = true;
  mx.imdb.removeAttribute("href");
  mx.watched.hidden = type !== "movie";
  mx.watched.onclick = toggleWatched;
  setWatchedBtn(false);
  renderRating(null);
  mx.ratingBox.hidden = false;
  renderNoteBox("");
  renderStatusBox(); // collections.js: İzlenmedi / Devam Ediliyor / İzlendi
  document.getElementById("modalAddList").onclick = () => openPicker(item, type);
  if (currentUser) loadUserState(currentModal);
}

async function loadUserState(m) {
  try {
    const s = await api(`/me/state/${m.type}/${m.item.id}`);
    if (m !== currentModal) return;
    m.state = s;
    setWatchedBtn(s.watched);
    renderRating(s.rating);
    renderNoteBox(s.note || "");
    if (s.watchStatus) applyStatusInfo(m.type, m.item.id, s.watchStatus); else renderStatusBox();
    if (tvProg && tvProg.token === m.token) {
      tvProg.set = new Set(s.episodes.map(([a, b]) => a + "-" + b));
      renderProgress();
    }
  } catch (err) {
    if (err.status === 401) handleApiError(err);
  }
}

function setWatchedBtn(on) {
  mx.watched.textContent = on ? "✓ İzlendi" : "✓ İzledim";
  mx.watched.classList.toggle("is-watched", on);
  mx.watched.setAttribute("aria-pressed", String(on));
}

async function toggleWatched() {
  const m = currentModal;
  if (!m || !requireLogin("Filmi izlendi olarak işaretlemek için giriş yap.")) return;
  const on = !(m.state && m.state.watched);
  m.state = Object.assign({}, m.state, { watched: on });
  setWatchedBtn(on);
  try {
    const r = await api(`/me/watched/${m.item.id}`, on
      ? { method: "PUT", body: { title: getTitle(m.item), poster_path: m.item.poster_path } }
      : { method: "DELETE" });
    homeDirty = true;
    if (on) lib.movies.add(m.item.id); else lib.movies.delete(m.item.id);
    if (r.watchStatus) applyStatusInfo("movie", m.item.id, r.watchStatus); else refreshStatusUI();
    toast(on ? "İzlediklerine eklendi." : "İzlendi işareti kaldırıldı.", "success");
  } catch (err) {
    if (m === currentModal) { m.state.watched = !on; setWatchedBtn(!on); }
    handleApiError(err, "Kaydedilemedi.");
  }
}

function renderRating(value) {
  const box = mx.ratingBox;
  box.replaceChildren();
  box.append(el("span", "rating-label", value ? `Puanın: ${value}/10` : "Puan ver"));
  const stars = el("div", "stars");
  stars.setAttribute("role", "radiogroup");
  stars.setAttribute("aria-label", "Puanın (1-10)");
  const buttons = [];
  for (let i = 1; i <= 10; i++) {
    const b = wizBtn("★", "star" + (value && i <= value ? " is-on" : ""), () => rate(i));
    b.title = `${i}/10`;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", `${i} puan`);
    b.setAttribute("aria-checked", String(value === i));
    b.addEventListener("mouseenter", () => buttons.forEach((x, j) => x.classList.toggle("is-hover", j < i)));
    buttons.push(b);
    stars.append(b);
  }
  stars.addEventListener("mouseleave", () => buttons.forEach((x) => x.classList.remove("is-hover")));
  box.append(stars);
  if (value) box.append(wizBtn("Kaldır", "link-btn rating-clear", () => rate(value)));
}

async function rate(v) {
  const m = currentModal;
  if (!m || !requireLogin("Puan vermek için giriş yap.")) return;
  const prev = m.state ? m.state.rating : null;
  const next = v === prev ? null : v; // aynı puana tekrar tıklamak puanı kaldırır
  m.state = Object.assign({}, m.state, { rating: next });
  renderRating(next);
  try {
    const path = `/me/ratings/${m.type}/${m.item.id}`;
    if (next) await api(path, { method: "PUT", body: { rating: next, title: getTitle(m.item), poster_path: m.item.poster_path } });
    else await api(path, { method: "DELETE" });
    homeDirty = true;
  } catch (err) {
    if (m === currentModal) { m.state.rating = prev; renderRating(prev); }
    handleApiError(err, "Puan kaydedilemedi.");
  }
}

/* ---------- Detay: TMDB zengin içerik ---------- */

function enrichModal(d, item, type, token) {
  const m = currentModal;
  if (!m || m.token !== token) return;

  // Türkçe ad, özet ve TMDB puanı (language=tr-TR)
  const trTitle = d.title || d.name;
  if (trTitle) els.modalTitle.textContent = trTitle;
  const original = d.original_title || d.original_name;
  if (original && original !== trTitle) {
    mx.original.textContent = `Orijinal adı: ${original}`;
    mx.original.hidden = false;
  }
  if (d.overview) els.modalOverview.textContent = d.overview;
  if (d.vote_average) els.modalRating.textContent = "⭐ " + formatRating(d);
  if (d.vote_count) els.modalVotes.textContent = d.vote_count.toLocaleString("tr-TR");
  if (getDate(d)) els.modalDate.textContent = formatDate(getDate(d));

  const imdbId = d.imdb_id || (d.external_ids && d.external_ids.imdb_id);
  if (imdbId) {
    mx.imdb.href = `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`;
    mx.imdb.hidden = false;
  }

  mx.more.append(providersSection(d["watch/providers"]));
  if (type === "tv") mx.more.append(tvSection(d, token));

  const cast = castSection(d, type);
  if (cast) mx.after.append(cast);
  const recs = recsSection(d.recommendations, type);
  if (recs) mx.after.append(recs);
}

function providersSection(wp) {
  const tr = wp && wp.results && wp.results.TR;
  const sec = el("section", "detail-sec providers");
  sec.append(el("h3", "", "Nereden İzlenir? (Türkiye)"));
  const groups = [["flatrate", "Abonelikle"], ["free", "Ücretsiz"], ["ads", "Reklamlı"], ["rent", "Kirala"], ["buy", "Satın Al"]];
  const available = tr ? groups.filter(([k]) => tr[k] && tr[k].length) : [];

  if (!available.length) {
    sec.append(el("p", "muted-note", "Türkiye için şu an kayıtlı bir izleme platformu bulunmuyor."));
    return sec;
  }
  available.forEach(([key, label]) => {
    const group = el("div", "prov-group");
    const list = el("div", "prov-list");
    tr[key].slice().sort((a, b) => a.display_priority - b.display_priority).forEach((p) => {
      const a = el("a", "prov");
      a.href = tr.link;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = p.provider_name;
      if (p.logo_path) {
        const img = document.createElement("img");
        img.src = IMG_LOGO + p.logo_path;
        img.alt = p.provider_name;
        img.loading = "lazy";
        a.append(img);
      } else {
        a.textContent = p.provider_name;
      }
      list.append(a);
    });
    group.append(el("span", "prov-label", label), list);
    sec.append(group);
  });
  sec.append(el("p", "prov-note", "Platform verileri TMDB aracılığıyla JustWatch'tan alınır."));
  return sec;
}

function castSection(d, type) {
  const cast = ((d.credits && d.credits.cast) || []).slice(0, 14);
  const crew = (d.credits && d.credits.crew) || [];
  const leads = type === "tv"
    ? (d.created_by || []).map((c) => c.name)
    : crew.filter((c) => c.job === "Director").map((c) => c.name);
  if (!cast.length && !leads.length) return null;

  const sec = el("section", "detail-sec");
  sec.append(el("h3", "", "Oyuncu Kadrosu"));
  if (leads.length) {
    const p = el("p", "crew-line");
    p.append(el("strong", "", type === "tv" ? "Yaratıcı: " : "Yönetmen: "), [...new Set(leads)].join(", "));
    sec.append(p);
  }
  if (cast.length) {
    const list = el("div", "cast-list");
    cast.forEach((c) => {
      const fig = el("figure", "cast");
      if (c.profile_path) {
        const img = document.createElement("img");
        img.src = IMG_SMALL + c.profile_path;
        img.alt = c.name;
        img.loading = "lazy";
        fig.append(img);
      } else {
        fig.append(el("div", "cast-empty", (c.name || "?").charAt(0)));
      }
      const cap = el("figcaption");
      cap.append(el("strong", "", c.name), el("span", "", c.character || (c.roles && c.roles[0] && c.roles[0].character) || ""));
      fig.append(cap);
      list.append(fig);
    });
    sec.append(list);
  }
  return sec;
}

function recsSection(recs, type) {
  const items = ((recs && recs.results) || []).filter((r) => r.poster_path).slice(0, 12);
  if (!items.length) return null;
  const sec = el("section", "detail-sec");
  sec.append(el("h3", "", "Benzer & Önerilen Yapımlar"));
  const list = el("div", "rec-list");
  items.forEach((r) => {
    const rType = r.media_type || type;
    const b = el("button", "rec");
    b.type = "button";
    const img = document.createElement("img");
    img.src = IMG_SMALL + r.poster_path;
    img.alt = "";
    img.loading = "lazy";
    b.append(img, el("span", "rec-title", getTitle(r)), el("span", "rec-meta", [getYear(r), "⭐ " + formatRating(r)].filter(Boolean).join(" · ")));
    b.addEventListener("click", () => openModal(Object.assign({ media_type: rType }, r), rType));
    list.append(b);
  });
  sec.append(list);
  return sec;
}

/* ---------- Dizi: sezonlar, bölümler ve ilerleme ---------- */

// TMDB "son yayınlanan" bilgisini gecikmeli güncelleyebilir: yayın tarihi gelmiş "sıradaki" bölüm de yayınlanmış sayılır
function lastAired(show) {
  const last = show.last_episode_to_air;
  const next = show.next_episode_to_air;
  if (next && next.air_date && next.air_date <= today() && next.season_number > 0) {
    if (!last || next.season_number > last.season_number
      || (next.season_number === last.season_number && next.episode_number > last.episode_number)) return next;
  }
  return last;
}

// Yayınlanmış bölüm planı: son yayınlanan bölüme kadar (özel bölümler / 0. sezon hariç)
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
      return { season: s.season_number, name: s.name || `${s.season_number}. Sezon`, count: s.episode_count || 0, aired };
    });
}

const STATUS_TR = {
  "Returning Series": "Devam ediyor", "Ended": "Final yaptı", "Canceled": "İptal edildi",
  "In Production": "Yapım aşamasında", "Planned": "Planlanıyor", "Pilot": "Pilot",
};

function epLine(label, ep, upcoming) {
  const p = el("p", "ep-line");
  p.append(el("strong", "", label + ": "));
  p.append(`S${ep.season_number} · B${ep.episode_number}${ep.name ? " — " + ep.name : ""} · ${formatDate(ep.air_date)}`);
  if (upcoming && ep.air_date) {
    const days = Math.round((new Date(ep.air_date) - new Date(today())) / 86400000);
    p.append(" ", el("span", "tag tag-soon", days <= 0 ? "Bugün" : days === 1 ? "Yarın" : `${days} gün sonra`));
  }
  return p;
}

function tvSection(d, token) {
  const plan = airedPlan(d);
  const airedTotal = plan.reduce((n, s) => n + s.aired, 0);
  const total = Math.max(d.number_of_episodes || 0, airedTotal);
  const m = currentModal;
  tvProg = {
    token, tvId: d.id, plan, total, seq: 0,
    set: new Set(m && m.state ? m.state.episodes.map(([a, b]) => a + "-" + b) : []),
    seasonEls: {},
  };

  const sec = el("section", "detail-sec tv-track");
  tvProg.root = sec;
  sec.append(el("h3", "", "Sezonlar & Bölüm Takibi"));

  const facts = el("dl", "facts tv-facts");
  [["Sezon", d.number_of_seasons || plan.length], ["Toplam bölüm", d.number_of_episodes || "–"], ["Durum", STATUS_TR[d.status] || d.status || "–"]]
    .forEach(([k, v]) => {
      const box = el("div");
      box.append(el("dt", "", k), el("dd", "", String(v)));
      facts.append(box);
    });

  const airing = el("div", "tv-airing");
  if (d.last_episode_to_air) airing.append(epLine("En son yayınlanan", d.last_episode_to_air, false));
  if (d.next_episode_to_air) airing.append(epLine("Sıradaki bölüm", d.next_episode_to_air, true));
  else airing.append(el("p", "ep-line muted-note", ["Ended", "Canceled"].includes(d.status)
    ? "Dizi tamamlandı; yeni bölüm beklenmiyor."
    : "Sıradaki bölümün yayın tarihi henüz açıklanmadı."));

  // Genel ilerleme çubuğu
  const progress = el("div", "tv-progress");
  const head = el("div", "tv-progress-head");
  tvProg.label = el("span", "progress-label");
  tvProg.pct = el("span", "progress-pct");
  head.append(tvProg.label, tvProg.pct);
  tvProg.bar = el("div", "progress progress-lg");
  tvProg.bar.setAttribute("role", "progressbar");
  tvProg.bar.setAttribute("aria-label", "İzleme ilerlemesi");
  tvProg.bar.setAttribute("aria-valuemin", "0");
  tvProg.fill = el("div", "progress-fill");
  tvProg.bar.append(tvProg.fill);
  progress.append(head, tvProg.bar);
  if (currentUser) {
    tvProg.nextBtn = wizBtn("", "btn btn-primary tv-next", () => {
      const n = nextUnwatched();
      if (n) markEpisodes([[n.season, n.episode]], true);
    });
    progress.append(tvProg.nextBtn);
  } else {
    const hint = el("p", "login-hint");
    hint.append("İlerlemeni kaydetmek için ", wizBtn("giriş yap", "link-btn", () => openAuth("login", "Bölümleri işaretlemek ve ilerlemeni kaydetmek için giriş yap.")), ".");
    progress.append(hint);
  }

  const seasons = el("div", "season-list");
  plan.forEach((s) => seasons.append(seasonBlock(d.id, s)));
  if (!plan.length) seasons.append(el("p", "muted-note", "Bu dizi için sezon bilgisi bulunmuyor."));

  sec.append(facts, airing, progress, seasons);
  renderProgress();
  return sec;
}

function seasonBlock(tvId, s) {
  const block = el("div", "season");
  const top = el("div", "season-top");
  const head = el("button", "season-head");
  head.type = "button";
  head.setAttribute("aria-expanded", "false");
  const count = el("span", "season-count");
  const mini = el("div", "progress progress-sm");
  const fill = el("div", "progress-fill");
  mini.append(fill);
  head.append(el("span", "season-caret", "▸"), el("span", "season-name", s.name), count, mini);

  const markAll = wizBtn("Tümünü işaretle", "link-btn season-all", () => toggleSeason(s));
  top.append(head, markAll);

  const panel = el("div", "season-panel");
  panel.hidden = true;
  head.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    head.setAttribute("aria-expanded", String(open));
    block.classList.toggle("is-open", open);
    if (open && !panel.dataset.loaded) loadSeason(tvId, s, panel);
  });

  tvProg.seasonEls[s.season] = { count, fill, markAll, s };
  block.append(top, panel);
  return block;
}

async function loadSeason(tvId, s, panel) {
  const p = tvProg;
  panel.dataset.loaded = "1";
  panel.replaceChildren(el("div", "spinner spinner-sm"));
  try {
    const data = await tmdb(`/tv/${tvId}/season/${s.season}`);
    if (tvProg !== p) return;
    const list = el("ol", "ep-list");
    (data.episodes || []).forEach((ep) => {
      const aired = ep.episode_number <= s.aired || (!!ep.air_date && ep.air_date <= today());
      const li = el("li", "ep");
      const check = el("button", "ep-check", "✓");
      check.type = "button";
      check.dataset.s = s.season;
      check.dataset.e = ep.episode_number;
      check.disabled = !aired;
      check.setAttribute("aria-label", `${s.season}. sezon ${ep.episode_number}. bölüm izlendi`);
      check.addEventListener("click", () => {
        const on = tvProg.set.has(s.season + "-" + ep.episode_number);
        markEpisodes([[s.season, ep.episode_number]], !on);
      });

      const text = el("div", "ep-text");
      text.append(el("strong", "ep-title", `${ep.episode_number}. ${ep.name || "Bölüm " + ep.episode_number}`));
      const meta = [ep.air_date ? formatDate(ep.air_date) : "", ep.runtime ? `${ep.runtime} dk` : "", ep.vote_average ? `⭐ ${ep.vote_average.toFixed(1)}` : ""];
      text.append(el("span", "ep-meta", meta.filter(Boolean).join(" · ")));
      li.append(check, text);
      if (aired) li.append(wizBtn("Buraya kadar", "link-btn ep-upto", () => markUpTo(s.season, ep.episode_number)));
      else li.append(el("span", "tag tag-soon", "Yakında"));
      list.append(li);
    });
    if (!list.children.length) list.append(el("li", "muted-note", "Bu sezon için bölüm bilgisi yok."));
    panel.replaceChildren(list);
    renderProgress();
  } catch (err) {
    delete panel.dataset.loaded;
    panel.replaceChildren(el("p", "muted-note", "Bölümler yüklenemedi; sezonu kapatıp yeniden açmayı dene."));
  }
}

function nextUnwatched() {
  const p = tvProg;
  for (const s of p.plan) {
    for (let e = 1; e <= s.aired; e++) if (!p.set.has(s.season + "-" + e)) return { season: s.season, episode: e };
  }
  return null;
}

function toggleSeason(s) {
  if (!s.aired) return toast("Bu sezonun henüz yayınlanmış bölümü yok.", "info");
  const pairs = Array.from({ length: s.aired }, (_, i) => [s.season, i + 1]);
  const all = pairs.every(([a, b]) => tvProg.set.has(a + "-" + b));
  markEpisodes(pairs, !all);
}

// Seçilen bölüm ve öncesindeki tüm yayınlanmış bölümleri izlendi yapar
function markUpTo(season, episode) {
  const pairs = [];
  tvProg.plan.forEach((s) => {
    const max = s.season < season ? s.aired : s.season === season ? episode : 0;
    for (let e = 1; e <= max; e++) if (!tvProg.set.has(s.season + "-" + e)) pairs.push([s.season, e]);
  });
  if (pairs.length) markEpisodes(pairs, true);
}

async function markEpisodes(pairs, watched) {
  if (!requireLogin("Bölümleri işaretlemek ve ilerlemeni kaydetmek için giriş yap.")) return;
  const p = tvProg;
  if (!p || !pairs.length) return;
  const before = new Set(p.set);
  pairs.forEach(([s, e]) => (watched ? p.set.add(s + "-" + e) : p.set.delete(s + "-" + e)));
  renderProgress(); // anında güncelle, sunucu yanıtıyla doğrula
  const seq = ++p.seq;
  try {
    const r = await api(`/me/progress/${p.tvId}`, { method: "PUT", body: { episodes: pairs, watched } });
    if (tvProg === p && seq === p.seq) {
      p.set = new Set(r.episodes.map(([a, b]) => a + "-" + b));
      renderProgress();
    }
    if (currentModal && currentModal.state) currentModal.state.episodes = r.episodes;
    updateShowIndex(p.tvId, r.summary, r.watchStatus);
    homeDirty = true;
  } catch (err) {
    if (tvProg === p && seq === p.seq) {
      p.set = before;
      renderProgress();
    }
    handleApiError(err, "İlerleme kaydedilemedi.");
  }
}

function renderProgress() {
  const p = tvProg;
  if (!p || !p.label) return;
  let watched = 0;
  p.set.forEach((k) => { if (!k.startsWith("0-")) watched++; });
  const pct = p.total ? Math.min(100, Math.round((watched / p.total) * 100)) : 0;
  p.label.textContent = `${watched}/${p.total} bölüm izlendi`;
  p.pct.textContent = `%${pct}`;
  p.fill.style.width = pct + "%";
  p.bar.setAttribute("aria-valuemax", String(p.total));
  p.bar.setAttribute("aria-valuenow", String(watched));
  p.bar.setAttribute("aria-valuetext", `${watched}/${p.total} bölüm, yüzde ${pct}`);

  Object.values(p.seasonEls).forEach(({ count, fill, markAll, s }) => {
    let w = 0;
    p.set.forEach((k) => { if (k.startsWith(s.season + "-")) w++; });
    count.textContent = `${w}/${s.count}`;
    fill.style.width = (s.count ? Math.min(100, Math.round((w / s.count) * 100)) : 0) + "%";
    const all = s.aired > 0 && Array.from({ length: s.aired }, (_, i) => p.set.has(s.season + "-" + (i + 1))).every(Boolean);
    markAll.textContent = all ? "İşaretleri kaldır" : "Tümünü işaretle";
    markAll.disabled = s.aired === 0;
  });

  p.root.querySelectorAll(".ep-check").forEach((b) => {
    const on = p.set.has(b.dataset.s + "-" + b.dataset.e);
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
    b.closest(".ep").classList.toggle("is-watched", on);
  });

  if (p.nextBtn) {
    const n = nextUnwatched();
    p.nextBtn.disabled = !n;
    p.nextBtn.textContent = n ? `✓ Sıradakini izledim: S${n.season} · B${n.episode}` : "🎉 Yayınlanan tüm bölümleri izledin";
  }
}

/* ---------- Başlangıç ---------- */

async function initApp() {
  try {
    const { user } = await api("/auth/me");
    if (user) await setUser(user);
  } catch (err) {
    // Sunucu yoksa site girişsiz modda çalışmaya devam eder
  }
  renderAuthUI();
  updateBadge();
  loadCategory("home");
}
/* initApp() çağrısı collections.js dosyasının sonunda: tüm betikler yüklendikten sonra başlar */
