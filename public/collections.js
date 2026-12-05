"use strict";

/* =====================================================================
   Vizyon v2 · Özel listeler, durum rozetleri & filtre, kişisel not,
   +1 Bölüm ve profil sayfası (app.js ve account.js'ten sonra yüklenir)
   ===================================================================== */

/* ---------- Kullanıcının kişisel izleme durumu (kart rozetleri için) ----------
   Üç durum: İzlenmedi · Devam Ediliyor · İzlendi. Yalnızca kullanıcının izlemesini anlatır,
   dizinin yayın durumuyla (yeni sezon/bölüm) ilgisi yoktur.
   Otomatik: izlenen bölüm 0 → İzlenmedi, 0 < izlenen < toplam → Devam Ediliyor, tamamı → İzlendi
   (film: "İzledim" işareti). Kullanıcı elle seçerse (MySQL: watch_status) o seçim önce gelir. */

const lib = { movies: new Set(), shows: new Map(), manual: new Map(), lists: [] };

const STATUS_LABELS = { unwatched: "İzlenmedi", watching: "Devam Ediliyor", watched: "İzlendi" };
const STATUS_ICONS = { unwatched: "○", watching: "▶", watched: "✓" };
const statusKey = (type, id) => type + "-" + id;

function resetLibIndex() {
  lib.movies = new Set();
  lib.shows = new Map();
  lib.manual = new Map();
  lib.lists = [];
}

async function loadLibIndex() {
  if (!currentUser) return resetLibIndex();
  try {
    const d = await api("/me/index");
    lib.movies = new Set(d.watchedMovies);
    lib.shows = new Map(d.shows.map(([id, watched, total]) => [id, { watched, total }]));
    lib.manual = new Map((d.manualStatus || []).map(([type, id, status]) => [statusKey(type, id), status]));
    lib.lists = d.lists;
  } catch (err) {
    resetLibIndex();
  }
  refreshStatusUI();
}

// Bölüm işaretlemesinden dönen özetle dizinin durumunu günceller
function updateShowIndex(tvId, summary, watchStatus) {
  if (!summary) return;
  if (summary.watched > 0) lib.shows.set(tvId, { watched: summary.watched, total: summary.total });
  else lib.shows.delete(tvId);
  if (watchStatus) applyStatusInfo("tv", tvId, watchStatus);
  else refreshStatusUI();
}

// Sunucudan dönen { status, auto, manual } bilgisini yerel özete işler ve ekranı tazeler
function applyStatusInfo(type, id, info) {
  if (!info) return;
  const key = statusKey(type, id);
  if (info.manual) lib.manual.set(key, info.manual); else lib.manual.delete(key);
  if (type === "movie") {
    if (info.auto === "watched") lib.movies.add(id); else lib.movies.delete(id);
  }
  const m = currentModal;
  if (m && m.type === type && m.item.id === id) {
    m.state = Object.assign({}, m.state, { watchStatus: info });
    if (type === "movie") { m.state.watched = info.auto === "watched"; setWatchedBtn(m.state.watched); }
    renderStatusBox();
  }
  refreshStatusUI();
}

// Bir yapımın kullanıcıdaki durumu (girişsiz: null)
//   kind: unwatched | watching | watched · manual: elle mi seçildi · tracked: herhangi bir iz var mı
function itemStatus(type, id) {
  if (!currentUser) return null;
  let auto = "unwatched";
  let watched = 0;
  let total = 0;
  if (type === "movie" && lib.movies.has(id)) auto = "watched";
  if (type === "tv") {
    const s = lib.shows.get(id);
    if (s && s.watched > 0) {
      watched = s.watched;
      total = s.total;
      auto = s.total > 0 && s.watched >= s.total ? "watched" : "watching";
    }
  }
  const manual = lib.manual.get(statusKey(type, id)) || null;
  const listed = isFav({ id, media_type: type }, type);
  return { kind: manual || auto, auto, manual: !!manual, watched, total, tracked: !!manual || auto !== "unwatched" || listed };
}

const filterKind = (st) => (st ? st.kind : "");

// Liste ekranları ("Listem" ve açık bir özel liste): her kartta üç durumdan biri gösterilir
const onListScreen = () => !state.query
  && (state.category === "my-list" || (state.category === "lists" && openListId !== null));

function updateCardStatus(card) {
  const [type, id] = card.dataset.key.split("-");
  const st = itemStatus(type, Number(id));
  const badge = card.querySelector(".status-badge");
  card.dataset.status = filterKind(st);
  if (!badge) return;
  badge.className = "status-badge";
  if (!st) { badge.hidden = true; return; }
  badge.hidden = false;
  // Hiç izi olmayan yapımlarda rozet yalnızca kartın üzerine gelince (veya odaklanınca) görünür
  if (!st.tracked && !onListScreen()) badge.classList.add("is-ghost");
  badge.classList.add("is-" + st.kind);
  if (st.manual) badge.classList.add("is-manual");
  // Kısa ve kesilmeyen metin: "▶ Devam 12/62"; dar kartta "▶ 12/62" (.b-wide kısmı CSS ile gizlenir)
  const wide = (t) => el("span", "b-wide", t);
  badge.replaceChildren(STATUS_ICONS[st.kind] + " ");
  if (st.kind === "watching") {
    if (st.watched) badge.append(wide("Devam "), st.total ? `${st.watched}/${st.total}` : `${st.watched} bl.`);
    else badge.append("Devam", wide(" Ediliyor"));
  } else {
    badge.append(STATUS_LABELS[st.kind]);
  }
  badge.title = `İzleme durumun: ${STATUS_LABELS[st.kind]} (${st.manual ? "elle seçildi" : "otomatik"}) · değiştirmek için tıkla`;
  badge.setAttribute("aria-label", `${card.querySelector(".card-title").textContent}: izleme durumu ${STATUS_LABELS[st.kind]}, değiştir`);
}

// buildCard tarafından her kart için çağrılır
function decorateCard(card, item, type) {
  const poster = card.querySelector(".poster");
  const badge = el("button", "status-badge");
  badge.type = "button";
  badge.hidden = true;
  badge.setAttribute("aria-haspopup", "menu");
  badge.addEventListener("click", (e) => {
    e.stopPropagation();
    openStatusMenu(badge, item, type);
  });
  const add = el("button", "card-add", "＋");
  add.type = "button";
  add.title = "Özel listeye ekle";
  add.setAttribute("aria-label", `${getTitle(item)}: özel listeye ekle`);
  add.addEventListener("click", (e) => {
    e.stopPropagation();
    openPicker(item, type);
  });
  poster.append(badge, add);
  card._item = item;
  card._type = type;
  updateCardStatus(card);
  applyGenreToCard(card);
  if (state.statusFilter !== "all") card.classList.toggle("is-filtered", card.dataset.status !== state.statusFilter);
}

function refreshStatusUI() {
  document.querySelectorAll(".card[data-key]").forEach(updateCardStatus);
  applyStatusFilter();
}

/* ---------- Durumu elle seçme (kart rozeti menüsü + detay ekranı) ---------- */

async function setWatchStatus(item, type, status) {
  if (!requireLogin("İzleme durumunu kaydetmek için giriş yap.")) return;
  try {
    const info = await api(`/me/status/${type}/${item.id}`, { method: "PUT", body: { ...snapshotBody(item), status } });
    applyStatusInfo(type, item.id, info);
    homeDirty = true;
    toast(`“${getTitle(item)}” → ${STATUS_LABELS[info.status]}`, "success");
  } catch (err) {
    handleApiError(err, "Durum kaydedilemedi.");
  }
}

async function resetWatchStatus(item, type) {
  if (!requireLogin("İzleme durumunu kaydetmek için giriş yap.")) return;
  try {
    const info = await api(`/me/status/${type}/${item.id}`, { method: "DELETE" });
    applyStatusInfo(type, item.id, info);
    homeDirty = true;
    toast(`Otomatik duruma dönüldü: ${STATUS_LABELS[info.status]}`, "success");
  } catch (err) {
    handleApiError(err, "Durum kaydedilemedi.");
  }
}

const statusMenu = el("div", "status-menu");
statusMenu.setAttribute("role", "menu");
statusMenu.hidden = true;
document.body.append(statusMenu);
let statusMenuAnchor = null;

function openStatusMenu(anchor, item, type) {
  if (!requireLogin("İzleme durumunu seçmek için giriş yap.")) return;
  if (statusMenuAnchor === anchor && !statusMenu.hidden) return closeStatusMenu();
  const st = itemStatus(type, item.id);
  statusMenu.replaceChildren(el("p", "status-menu-head", "İzleme durumun"));
  ["unwatched", "watching", "watched"].forEach((s) => {
    const on = st.kind === s;
    const b = el("button", "status-menu-item is-" + s + (on ? " is-on" : ""), `${STATUS_ICONS[s]} ${STATUS_LABELS[s]}`);
    b.type = "button";
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", String(on));
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      closeStatusMenu();
      if (!(on && st.manual)) setWatchStatus(item, type, s);
    });
    statusMenu.append(b);
  });
  if (st.manual) {
    const auto = el("button", "status-menu-item status-menu-auto", "↺ Otomatiğe dön");
    auto.type = "button";
    auto.setAttribute("role", "menuitem");
    auto.title = type === "tv" ? "Durum izlediğin bölüm sayısına göre belirlensin" : "Durum “İzledim” işaretine göre belirlensin";
    auto.addEventListener("click", (e) => { e.stopPropagation(); closeStatusMenu(); resetWatchStatus(item, type); });
    statusMenu.append(auto);
  }
  statusMenu.append(el("p", "status-menu-hint", st.manual ? "Elle seçildi" : (type === "tv" ? "Otomatik · bölüm ilerlemene göre" : "Otomatik")));

  statusMenuAnchor = anchor;
  statusMenu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = statusMenu.offsetWidth;
  const h = statusMenu.offsetHeight;
  statusMenu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
  statusMenu.style.top = (r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + "px";
  const first = statusMenu.querySelector(".is-on") || statusMenu.querySelector("button");
  if (first) first.focus();
}

function closeStatusMenu() {
  if (statusMenu.hidden) return false;
  statusMenu.hidden = true;
  const a = statusMenuAnchor;
  statusMenuAnchor = null;
  if (a && document.contains(a) && statusMenu.contains(document.activeElement)) a.focus();
  return true;
}

document.addEventListener("click", (e) => { if (!statusMenu.contains(e.target)) closeStatusMenu(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && closeStatusMenu()) { e.stopImmediatePropagation(); e.preventDefault(); }
}, true);
window.addEventListener("resize", () => closeStatusMenu());
window.addEventListener("scroll", () => closeStatusMenu(), true);

// Detay ekranı: İzlenmedi / Devam Ediliyor / İzlendi seçici
function renderStatusBox() {
  const box = document.getElementById("modalStatusBox");
  const m = currentModal;
  box.replaceChildren();
  if (!m || !currentUser) { box.hidden = true; return; }
  box.hidden = false;
  const st = itemStatus(m.type, m.item.id);
  const group = el("div", "status-seg");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "İzleme durumun");
  ["unwatched", "watching", "watched"].forEach((s) => {
    const on = st.kind === s;
    const b = el("button", "status-seg-btn is-" + s + (on ? " is-on" : ""), `${STATUS_ICONS[s]} ${STATUS_LABELS[s]}`);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(on));
    b.addEventListener("click", () => { if (!(on && st.manual)) setWatchStatus(m.item, m.type, s); });
    group.append(b);
  });
  const hint = el("p", "status-hint");
  if (st.manual) {
    hint.append(`Elle seçildi (otomatik: ${STATUS_LABELS[st.auto]}). `,
      wizBtn("↺ Otomatiğe dön", "link-btn", () => resetWatchStatus(m.item, m.type)));
  } else {
    hint.textContent = m.type === "tv"
      ? "Otomatik: izlediğin bölüm sayısına göre güncellenir. İstersen elle seçebilirsin."
      : "Otomatik: “İzledim” işaretine göre. İstersen elle seçebilirsin.";
  }
  box.append(el("span", "status-label", "İzleme durumun"), group, hint);
}

/* ---------- Durum filtresi: Tümü / İzlemediklerim / Devam Ediliyor / İzlediklerim ---------- */

const statusBar = document.getElementById("statusFilter");
const filterEmpty = document.getElementById("filterEmpty");
const FILTER_LABELS = { unwatched: "izlemediğin", watching: "izlemeye devam ettiğin", watched: "izlediğin" };

// Filtre yalnızca giriş yapılmışken ve kart listesi olan ekranlarda görünür
function syncStatusBar() {
  const onCards = !!state.query
    || state.category === "home" || state.category === "my-list"
    || !!CATEGORIES[state.category].type
    || (state.category === "lists" && openListId !== null);
  const show = !!currentUser && onCards;
  statusBar.hidden = !show;
  if (!show && state.statusFilter !== "all") setStatusFilter("all", true);
}

function setStatusFilter(value, silent) {
  state.statusFilter = value;
  statusBar.querySelectorAll("[data-status]").forEach((b) => {
    const on = b.dataset.status === value;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  if (!silent) applyStatusFilter();
}

function applyStatusFilter() {
  const f = state.statusFilter;
  const scopes = [els.grid, homeView];
  scopes.forEach((scope) => scope.querySelectorAll(".card[data-key]").forEach((c) => {
    c.classList.toggle("is-filtered", f !== "all" && c.dataset.status !== f);
  }));

  // Ana sayfada tamamen boşalan satırlar gizlenir
  homeView.querySelectorAll(".home-row").forEach((row) => {
    const cards = row.querySelectorAll(".card[data-key]");
    row.classList.toggle("is-filtered", cards.length > 0 && f !== "all" && ![...cards].some((c) => !c.classList.contains("is-filtered")));
  });

  // Izgarada filtreye (durum ve/veya liste türü) uyan kart kalmadıysa açıklama göster
  const g = activeListGenre();
  const hiddenCard = (c) => c.classList.contains("is-filtered") || c.classList.contains("is-genre-filtered");
  const gridCards = els.grid.hidden ? [] : [...els.grid.querySelectorAll(".card[data-key]")];
  const noneVisible = (f !== "all" || !!g) && gridCards.length > 0 && gridCards.every(hiddenCard);
  const homeEmpty = f !== "all" && !homeView.hidden && ![...homeView.querySelectorAll(".home-row")].some((r) => !r.classList.contains("is-filtered"));
  filterEmpty.hidden = !(noneVisible || homeEmpty);
  if (!filterEmpty.hidden) {
    filterEmpty.textContent = g && noneVisible
      ? `Bu listede ${f !== "all" ? FILTER_LABELS[f] + " " : ""}“${g}” türünde bir yapım yok.`
      : `Bu ekranda ${FILTER_LABELS[f]} bir yapım yok.`
        + (noneVisible && !els.moreWrap.hidden ? " “Daha Fazla Yükle” ile sonraki sayfalara bakabilirsin." : "");
  }
}

statusBar.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => setStatusFilter(b.dataset.status)));

/* ---------- +1 Bölüm (İzlemeye Devam Et kartları) ---------- */

async function quickAdvance(item, card, btn) {
  const p = item.progress;
  if (!p || !p.next || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "…";
  const { season, episode } = p.next;
  try {
    const r = await api(`/me/progress/${item.id}`, { method: "PUT", body: { episodes: [[season, episode]], watched: true } });
    item.progress = r.summary;
    updateShowIndex(item.id, r.summary, r.watchStatus);
    const fresh = continueCard(item);
    card.replaceWith(fresh);
    toast(`${getTitle(item)} · S${season} B${episode} izlendi olarak işaretlendi.`, "success");
    const nextBtn = fresh.querySelector(".card-plus");
    if (nextBtn) nextBtn.focus();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "+1 Bölüm";
    handleApiError(err, "Bölüm işaretlenemedi.");
  }
}

/* ---------- Detay: kişisel not ---------- */

const NOTE_MAX = 2000;

function renderNoteBox(value) {
  const box = document.getElementById("modalNoteBox");
  box.replaceChildren();
  box.hidden = false;
  const head = el("div", "note-head");
  head.append(el("label", "note-label", "Kişisel notun"), el("span", "note-count"));
  head.firstChild.htmlFor = "noteInput";

  if (!currentUser) {
    const hint = el("p", "login-hint");
    hint.append("Kendine özel not almak için ", wizBtn("giriş yap", "link-btn", () => openAuth("login", "Not kaydetmek için giriş yap.")), ".");
    box.append(head.firstChild, hint);
    return;
  }

  const ta = document.createElement("textarea");
  ta.id = "noteInput";
  ta.className = "note-input";
  ta.maxLength = NOTE_MAX;
  ta.rows = 3;
  ta.placeholder = "Bu yapımla ilgili düşüncelerin, nerede kaldığın, kime önereceğin… (yalnızca sen görürsün)";
  ta.value = value;
  const count = head.querySelector(".note-count");
  const status = el("span", "note-status");
  const save = wizBtn("Notu Kaydet", "btn btn-small", () => saveNote(ta, save, status));
  save.disabled = true;
  let saved = value;
  const sync = () => {
    count.textContent = `${ta.value.length}/${NOTE_MAX}`;
    save.disabled = ta.value.trim() === saved.trim();
  };
  ta.addEventListener("input", () => { status.textContent = ""; sync(); });
  ta.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !save.disabled) saveNote(ta, save, status);
  });
  ta._markSaved = (v) => { saved = v; sync(); };
  sync();

  const actions = el("div", "note-actions");
  actions.append(save, status);
  box.append(head, ta, actions);
}

async function saveNote(ta, btn, status) {
  const m = currentModal;
  if (!m || !requireLogin("Not kaydetmek için giriş yap.")) return;
  const note = ta.value.trim();
  btn.disabled = true;
  status.textContent = "Kaydediliyor…";
  try {
    await api(`/me/notes/${m.type}/${m.item.id}`, { method: "PUT", body: { note } });
    if (m !== currentModal) return;
    m.state = Object.assign({}, m.state, { note });
    ta._markSaved(note);
    status.textContent = note ? "✓ Kaydedildi" : "Not silindi";
  } catch (err) {
    status.textContent = "";
    btn.disabled = false;
    handleApiError(err, "Not kaydedilemedi.");
  }
}

/* ---------- Listeye Ekle penceresi ---------- */

const listPickerModal = document.getElementById("listPickerModal");
const pickerLists = document.getElementById("pickerLists");
const pickerNew = document.getElementById("pickerNew");
const pickerError = document.getElementById("pickerError");
let picker = null;        // { item, type, member: Set(listId), lists }
let pickerFocus = null;

function snapshotBody(item) {
  return {
    title: getTitle(item), poster_path: item.poster_path || null, backdrop_path: item.backdrop_path || null,
    release_date: getDate(item) || null, vote_average: item.vote_average || 0,
  };
}

async function openPicker(item, type) {
  if (!requireLogin("Özel listelerini kullanmak için giriş yap.")) return;
  if (listPickerModal.hidden) pickerFocus = document.activeElement;
  picker = { item, type, member: new Set(), lists: [] };
  document.getElementById("pickerItem").textContent = `“${getTitle(item)}” hangi listelerde olsun?`;
  pickerError.hidden = true;
  pickerNew.reset();
  pickerLists.replaceChildren(el("div", "spinner spinner-sm"));
  listPickerModal.hidden = false;
  document.body.classList.add("no-scroll");
  document.getElementById("pickerClose").focus();

  const current = picker;
  try {
    const [{ lists }, st] = await Promise.all([api("/me/lists"), api(`/me/state/${type}/${item.id}`)]);
    if (picker !== current) return;
    current.lists = lists;
    current.member = new Set(st.lists || []);
    renderPicker();
  } catch (err) {
    if (picker !== current) return;
    pickerLists.replaceChildren(el("p", "muted-note", "Listeler yüklenemedi."));
    handleApiError(err, "Listeler yüklenemedi.");
  }
}

function renderPicker() {
  const p = picker;
  pickerLists.replaceChildren();
  if (!p.lists.length) {
    pickerLists.append(el("p", "muted-note", "Henüz özel listen yok. Aşağıdan ilk listeni oluştur."));
    pickerNew.elements.namedItem("name").focus();
    return;
  }
  p.lists.forEach((l) => {
    const on = p.member.has(l.id);
    const row = el("button", "picker-row" + (on ? " is-on" : ""));
    row.type = "button";
    row.setAttribute("role", "checkbox");
    row.setAttribute("aria-checked", String(on));
    const check = el("span", "picker-check", on ? "✓" : "");
    const text = el("span", "picker-text");
    text.append(el("strong", "", l.name), el("small", "", `${l.count} yapım`));
    row.append(check, text);
    row.addEventListener("click", () => togglePickerList(l, row));
    pickerLists.append(row);
  });
}

async function togglePickerList(list, row) {
  const p = picker;
  if (!p || row.disabled) return;
  const adding = !p.member.has(list.id);
  row.disabled = true;
  const path = `/me/lists/${list.id}/items/${p.type}/${p.item.id}`;
  try {
    if (adding) await api(path, { method: "PUT", body: snapshotBody(p.item) });
    else await api(path, { method: "DELETE" });
    if (adding) { p.member.add(list.id); list.count++; } else { p.member.delete(list.id); list.count = Math.max(0, list.count - 1); }
    if (picker === p) renderPicker();
    toast(adding ? `“${list.name}” listesine eklendi.` : `“${list.name}” listesinden çıkarıldı.`, "success");
    listsChanged(list.id);
  } catch (err) {
    row.disabled = false;
    handleApiError(err, "Liste güncellenemedi.");
  }
}

pickerNew.addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = picker;
  if (!p) return;
  const input = pickerNew.elements.namedItem("name");
  const name = input.value.trim();
  pickerError.hidden = true;
  if (!name) { pickerError.textContent = "Liste adı yaz."; pickerError.hidden = false; return input.focus(); }
  const btn = pickerNew.querySelector("button");
  btn.disabled = true;
  try {
    const { list } = await api("/me/lists", { method: "POST", body: { name } });
    await api(`/me/lists/${list.id}/items/${p.type}/${p.item.id}`, { method: "PUT", body: snapshotBody(p.item) });
    list.count = 1;
    p.lists.unshift(list);
    p.member.add(list.id);
    lib.lists.push({ id: list.id, name: list.name });
    pickerNew.reset();
    if (picker === p) renderPicker();
    toast(`“${list.name}” oluşturuldu ve yapım eklendi.`, "success");
    listsChanged(list.id);
  } catch (err) {
    if (err.status === 409 || err.status === 400) { pickerError.textContent = err.message; pickerError.hidden = false; }
    else handleApiError(err, "Liste oluşturulamadı.");
  } finally {
    btn.disabled = false;
  }
});

function closePicker() {
  if (listPickerModal.hidden) return;
  listPickerModal.hidden = true;
  picker = null;
  syncScroll();
  if (pickerFocus && document.contains(pickerFocus)) pickerFocus.focus();
  if (els.modal.hidden) refreshListsIfDirty();
}

document.getElementById("pickerClose").addEventListener("click", closePicker);
listPickerModal.addEventListener("click", (e) => { if (e.target === listPickerModal) closePicker(); });

/* ---------- Listelerim ekranı ---------- */

const listsView = document.getElementById("listsView");
let openListId = null;    // açık özel liste (null: tüm listeler)
let listsDirty = false;

// Açık liste ekranı arka planda değiştiyse (ör. detaydan ekleme) yenilenir
function listsChanged(listId) {
  if (state.category !== "lists" || state.query) return;
  if (openListId === null || openListId === listId) listsDirty = true;
  if (listPickerModal.hidden && els.modal.hidden) refreshListsIfDirty();
}

function refreshListsIfDirty() {
  if (!listsDirty || state.category !== "lists" || state.query) return;
  listsDirty = false;
  if (openListId === null) showListsHome(); else openCustomList(openListId, true);
}

function mosaic(posters) {
  const box = el("div", "list-mosaic");
  for (let i = 0; i < 4; i++) {
    const p = posters[i];
    if (p) {
      const img = document.createElement("img");
      img.src = IMG_SMALL + p;
      img.alt = "";
      img.loading = "lazy";
      box.append(img);
    } else {
      box.append(el("span", "list-mosaic-empty"));
    }
  }
  return box;
}

async function showListsHome() {
  openListId = null;
  exitListGenres();
  els.genreSelect.disabled = true; // liste kapakları ekranında tür filtresi yok
  syncStatusBar();
  const id = ++requestId;
  els.title.textContent = "Özel Listelerim";
  els.grid.replaceChildren();
  listsView.hidden = true;
  if (!currentUser) {
    showMessage("Özel listeler oluşturmak için giriş yapmalısın.");
    const btn = wizBtn("Giriş Yap", "btn btn-primary", () => openAuth("login", "Özel listelerini görmek için giriş yap."));
    els.status.append(btn);
    return;
  }
  showLoading();
  try {
    const { lists } = await api("/me/lists");
    if (id !== requestId) return;
    hideStatus();
    lib.lists = lists.map((l) => ({ id: l.id, name: l.name }));

    const bar = el("div", "lists-bar");
    bar.append(el("p", "row-sub", lists.length ? `${lists.length} özel liste` : "Kendi koleksiyonlarını oluştur: “Hafta Sonu Maratonu”, “Annemle İzlenecekler”…"),
      wizBtn("＋ Yeni Liste", "btn btn-primary", () => openListEdit(null)));

    const grid = el("div", "lists-grid");
    lists.forEach((l) => {
      const card = el("button", "list-card");
      card.type = "button";
      const body = el("div", "list-card-body");
      body.append(el("h3", "", l.name), el("p", "list-count", `${l.count} yapım`));
      if (l.description) body.append(el("p", "list-desc", l.description));
      card.append(mosaic(l.posters), body);
      card.addEventListener("click", () => openCustomList(l.id));
      grid.append(card);
    });
    if (!lists.length) {
      grid.append(noticeBox("Henüz özel listen yok",
        "“＋ Yeni Liste” ile bir liste oluştur, sonra herhangi bir kartın köşesindeki ＋ düğmesiyle veya detay ekranındaki “Listeye Ekle” ile yapım ekle."));
    }
    listsView.replaceChildren(bar, grid);
    listsView.hidden = false;
  } catch (err) {
    if (id !== requestId) return;
    showError("Listeler alınamadı", err.code === "db-unavailable" ? "Veritabanına ulaşılamıyor." : "Bağlantını kontrol edip tekrar dene.", false);
  }
}

async function openCustomList(listId, keepScroll) {
  openListId = listId;
  syncStatusBar();
  const id = ++requestId;
  listsView.hidden = true;
  els.grid.hidden = false;
  if (!keepScroll) showLoading();
  try {
    const { list, items } = await api(`/me/lists/${listId}`);
    if (id !== requestId) return;
    els.title.textContent = list.name;

    const bar = el("div", "series-bar list-detail-bar");
    const info = el("div", "list-info");
    info.append(el("p", "list-count", `${items.length} yapım`));
    if (list.description) info.append(el("p", "list-desc", list.description));
    const actions = el("div", "series-toggle");
    actions.append(
      wizBtn("✎ Düzenle", "btn", () => openListEdit(list)),
      wizBtn("🗑 Sil", "btn btn-danger", () => deleteList(list))
    );
    bar.append(wizBtn("← Tüm Listeler", "btn", showListsHome), info, actions);
    listsView.replaceChildren(bar);
    listsView.hidden = false;

    setupListGenres(items, "list-" + listId);
    if (!items.length) {
      showMessage("Bu liste boş. Kartların köşesindeki ＋ düğmesiyle ya da detay ekranındaki “Listeye Ekle” ile yapım ekleyebilirsin.");
      return;
    }
    hideStatus();
    renderCards(items, "movie", false);
    applyGenreFilter();
    // Liste içindeki kartlarda ＋ yerine "listeden çıkar" düğmesi
    els.grid.querySelectorAll(".card[data-key]").forEach((card) => {
      const [type, tmdbId] = card.dataset.key.split("-");
      const old = card.querySelector(".card-add");
      const rm = el("button", "card-add card-remove", "✕");
      rm.type = "button";
      rm.title = "Bu listeden çıkar";
      rm.setAttribute("aria-label", `${card.querySelector(".card-title").textContent}: bu listeden çıkar`);
      rm.addEventListener("click", async (e) => {
        e.stopPropagation();
        rm.disabled = true;
        try {
          await api(`/me/lists/${listId}/items/${type}/${tmdbId}`, { method: "DELETE" });
          card.remove();
          const left = els.grid.querySelectorAll(".card[data-key]").length;
          info.firstChild.textContent = `${left} yapım`;
          if (!left) showMessage("Bu liste artık boş.");
          applyStatusFilter();
          toast("Listeden çıkarıldı.", "success");
        } catch (err) {
          rm.disabled = false;
          handleApiError(err, "Çıkarılamadı.");
        }
      });
      old.replaceWith(rm);
    });
  } catch (err) {
    if (id !== requestId) return;
    if (err.status === 404) { toast("Liste bulunamadı.", "error"); return showListsHome(); }
    showError("Liste alınamadı", "Bağlantını kontrol edip tekrar dene.", false);
  }
}

async function deleteList(list) {
  if (!window.confirm(`“${list.name}” listesini silmek istediğine emin misin? İçindeki yapımlar listeden kaldırılır (yapımların kendisi silinmez).`)) return;
  try {
    await api(`/me/lists/${list.id}`, { method: "DELETE" });
    lib.lists = lib.lists.filter((l) => l.id !== list.id);
    toast(`“${list.name}” silindi.`, "success");
    showListsHome();
  } catch (err) {
    handleApiError(err, "Liste silinemedi.");
  }
}

/* Liste oluştur / düzenle penceresi */

const listEditModal = document.getElementById("listEditModal");
const listEditForm = document.getElementById("listEditForm");
let editingList = null;
let listEditFocus = null;

function openListEdit(list) {
  if (!requireLogin("Liste oluşturmak için giriş yap.")) return;
  editingList = list;
  listEditFocus = document.activeElement;
  document.getElementById("listEditTitle").textContent = list ? "Listeyi Düzenle" : "Yeni Liste";
  listEditForm.elements.namedItem("name").value = list ? list.name : "";
  listEditForm.elements.namedItem("description").value = list ? list.description || "" : "";
  clearFormErrors(listEditForm);
  listEditModal.hidden = false;
  document.body.classList.add("no-scroll");
  listEditForm.elements.namedItem("name").focus();
}

function closeListEdit() {
  if (listEditModal.hidden) return;
  listEditModal.hidden = true;
  syncScroll();
  if (listEditFocus && document.contains(listEditFocus)) listEditFocus.focus();
}

listEditForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearFormErrors(listEditForm);
  const name = listEditForm.elements.namedItem("name").value.trim();
  const description = listEditForm.elements.namedItem("description").value.trim();
  if (!name) return showFormError(listEditForm, "Liste adı boş olamaz.");
  const btn = listEditForm.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    if (editingList) {
      await api(`/me/lists/${editingList.id}`, { method: "PATCH", body: { name, description } });
      const known = lib.lists.find((l) => l.id === editingList.id);
      if (known) known.name = name.replace(/\s+/g, " ");
      toast("Liste güncellendi.", "success");
      closeListEdit();
      openCustomList(editingList.id, true);
    } else {
      const { list } = await api("/me/lists", { method: "POST", body: { name, description } });
      lib.lists.push({ id: list.id, name: list.name });
      toast(`“${list.name}” oluşturuldu.`, "success");
      closeListEdit();
      goToList(list.id);
    }
  } catch (err) {
    if (err.status === 400 || err.status === 409) showFormError(listEditForm, err.message);
    else { closeListEdit(); handleApiError(err, "Liste kaydedilemedi."); }
  } finally {
    btn.disabled = false;
  }
});

// Herhangi bir ekrandan bir özel listeyi açar (menü, profil, yeni oluşturulan liste)
function goToList(listId) {
  clearTimeout(debounceTimer);
  els.input.value = "";
  if (state.category !== "lists" || state.query) loadCategory("lists");
  openCustomList(listId);
}

/* Profil menüsü: Özel Listelerim bölümü */

const menuListItems = document.getElementById("menuListItems");
const MENU_LIST_MAX = 8;

function renderMenuLists() {
  const lists = lib.lists.slice().sort((a, b) => a.name.localeCompare(b.name, "tr"));
  menuListItems.replaceChildren();
  if (!lists.length) {
    menuListItems.append(el("p", "menu-empty", "Henüz özel listen yok."));
    return;
  }
  lists.slice(0, MENU_LIST_MAX).forEach((l) => {
    const b = el("button", "menu-item menu-list-item", "• " + l.name);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.title = l.name;
    b.addEventListener("click", () => { closeUserMenu(); goToList(l.id); });
    menuListItems.append(b);
  });
  if (lists.length > MENU_LIST_MAX) menuListItems.append(el("p", "menu-empty", `+${lists.length - MENU_LIST_MAX} liste daha`));
}

ui.chip.addEventListener("click", () => { if (!ui.dropdown.hidden) renderMenuLists(); });
document.getElementById("menuNewList").addEventListener("click", () => { closeUserMenu(); openListEdit(null); });

document.getElementById("listEditClose").addEventListener("click", closeListEdit);
listEditModal.addEventListener("click", (e) => { if (e.target === listEditModal) closeListEdit(); });

/* ---------- Profil sayfası ---------- */

const profileView = document.getElementById("profileView");

// Tüm kartlar aynı düzen: değer · etiket · (boş olsa da yer tutan) açıklama satırı
function statTile(value, label, hint) {
  const tile = el("div", "stat-tile");
  const empty = value == null;
  tile.append(el("strong", "stat-value" + (empty ? " is-empty" : ""), empty ? "—" : String(value)),
    el("span", "stat-label", label), el("small", "stat-hint", hint || ""));
  return tile;
}

function ratedCard(item) {
  const card = buildCard(item, item.media_type);
  const tag = el("span", "user-score", `Puanın ${item.userRating}`);
  card.querySelector(".poster").append(tag);
  return card;
}

function showCardWithProgress(item) {
  const card = buildCard(item, "tv");
  const pct = item.total ? Math.min(100, Math.round((item.watched / item.total) * 100)) : 0;
  const box = el("div", "card-progress");
  const line = el("div", "card-progress-line");
  line.append(el("span", "progress-next", pct >= 100 ? "Tamamlandı" : `%${pct}`), el("span", "progress-count", `${item.watched}/${item.total}`));
  box.append(line, progressBar(pct));
  card.append(box);
  return card;
}

// Profil sayfasında "Özel Listelerim" bölümü: liste kartları + Yeni Liste Oluştur
function profileListsSection(lists) {
  lib.lists = lists.map((l) => ({ id: l.id, name: l.name }));
  const sec = el("section", "profile-lists");
  const head = el("div", "row-head");
  const text = el("div", "row-text");
  text.append(el("h2", "row-title", "Özel Listelerim"),
    el("p", "row-sub", lists.length ? `${lists.length} özel liste` : "Kendi koleksiyonlarını oluştur"));
  head.append(text, wizBtn("＋ Yeni Liste Oluştur", "btn btn-primary", () => openListEdit(null)));

  const grid = el("div", "lists-grid");
  lists.forEach((l) => {
    const card = el("button", "list-card");
    card.type = "button";
    const body = el("div", "list-card-body");
    body.append(el("h3", "", l.name), el("p", "list-count", `${l.count} yapım`));
    if (l.description) body.append(el("p", "list-desc", l.description));
    card.append(mosaic(l.posters), body);
    card.addEventListener("click", () => goToList(l.id));
    grid.append(card);
  });
  if (!lists.length) {
    grid.append(noticeBox("Henüz özel listen yok",
      "“＋ Yeni Liste Oluştur” ile bir liste aç; sonra kartların köşesindeki ＋ düğmesiyle yapım ekle."));
  }
  sec.append(head, grid);
  return sec;
}

async function showProfile() {
  const id = ++requestId;
  els.grid.hidden = true;
  profileView.hidden = true;
  if (!currentUser) {
    showMessage("Profilini görmek için giriş yapmalısın.");
    els.status.append(wizBtn("Giriş Yap", "btn btn-primary", () => openAuth("login")));
    return;
  }
  els.title.hidden = true;
  showLoading();
  try {
    const [d, myLists] = await Promise.all([
      api("/me/profile"),
      api("/me/lists").then((r) => r.lists).catch(() => null),
    ]);
    if (id !== requestId) return;
    hideStatus();
    const s = d.stats;

    const head = el("section", "profile-head");
    const avatar = el("span", "avatar avatar-xl");
    fillAvatar(avatar, currentUser);
    const who = el("div", "profile-who");
    who.append(el("h1", "profile-name", currentUser.displayName), el("p", "profile-handle", "@" + currentUser.username));
    if (d.memberSince) {
      const since = new Date(d.memberSince.replace(" ", "T")).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
      who.append(el("p", "profile-since", `${since} tarihinden beri üye`));
    }
    head.append(avatar, who, wizBtn("🎨 Profili Düzenle", "btn", openProfile));

    const tiles = el("section", "stat-grid");
    tiles.setAttribute("aria-label", "İzleme istatistiklerin");
    tiles.append(
      statTile(s.episodes.toLocaleString("tr-TR"), "İzlenen bölüm", `${s.showsWatching + s.showsCompleted} dizide`),
      statTile(s.showsCompleted, "Biten dizi", s.showsWatching ? `${s.showsWatching} dizi devam ediyor` : ""),
      statTile(s.movies, "İzlenen film"),
      statTile(s.finishedTotal, "Toplam biten", `${s.showsCompleted} dizi · ${s.movies} film`),
      statTile(s.watchlist, "İzleme listesinde"),
      statTile(s.avgRating == null ? null : s.avgRating.toLocaleString("tr-TR"), "Puan ortalaman",
        s.ratings ? `${s.ratings} puan üzerinden` : "Henüz puan vermedin"),
      statTile(s.lists, "Özel liste"),
      statTile(s.notes, "Kişisel not")
    );

    const rows = [
      homeRow("İzlemeye Devam Ettiğin Diziler", "Bölüm ilerlemenle", d.watchingShows, "tv", { card: showCardWithProgress }),
      homeRow("Bitirdiğin Diziler", "Tüm bölümlerini izlediklerin", d.completedShows, "tv", { card: showCardWithProgress }),
      homeRow("İzlediğin Filmler", "En son izlediklerin önce", d.recentMovies, "movie"),
      homeRow("En Yüksek Puanladıkların", "Senin puanına göre", d.topRated, "movie", { card: ratedCard }),
    ].filter(Boolean);
    if (!rows.length) {
      rows.push(noticeBox("İstatistiklerin burada dolacak",
        "Dizilerde bölümleri işaretledikçe, filmleri “İzledim” yaptıkça ve puan verdikçe profilin şekillenir."));
    }

    const listsSection = myLists ? profileListsSection(myLists) : null;
    profileView.replaceChildren(head, tiles, ...(listsSection ? [listsSection] : []), ...rows);
    profileView.hidden = false;
  } catch (err) {
    if (id !== requestId) return;
    els.title.hidden = false;
    if (err.status === 401) return handleApiError(err);
    showError("Profil alınamadı", err.code === "db-unavailable" ? "Veritabanına ulaşılamıyor." : "Bağlantını kontrol edip tekrar dene.", false);
  }
}

/* Detay penceresi kapanınca açık liste ekranını tazele */
const _onModalClosed = onModalClosed;
onModalClosed = function () { // eslint-disable-line no-func-assign
  _onModalClosed();
  refreshListsIfDirty();
};

/* ---------- Listem & Özel Listeler: tür filtresi ----------
   Liste kayıtlarında tür saklanmaz (veritabanı değişmez); her yapımın türleri TMDB detayından
   (sunucu vekili önbellekli) bir kez alınır ve tarayıcıda önbelleğe yazılır. Filtre istemcide,
   anında uygulanır ve durum filtresiyle (Tümü / İzlemediklerim / Devam Ediliyor / İzlediklerim) birlikte çalışır. */

const GENRE_CACHE_KEY = "vizyon-item-genres-v1";
const itemGenres = new Map();   // "movie-550" → [18, 53]
try {
  Object.entries(JSON.parse(localStorage.getItem(GENRE_CACHE_KEY)) || {}).forEach(([k, v]) => itemGenres.set(k, v));
} catch (e) { /* önbellek okunamazsa boş başla */ }

function saveItemGenres() {
  try {
    localStorage.setItem(GENRE_CACHE_KEY, JSON.stringify(Object.fromEntries([...itemGenres].slice(-2000))));
  } catch (e) { /* depolama dolu/kapalı */ }
}

let listGenre = "";            // seçili tür adı ("" = Tüm Türler)
let listGenreScope = null;     // "my-list" | "list-<id>"; null → liste ekranında değiliz
let listGenreSeq = 0;

const itemTypeOf = (item, fallback) => item.media_type || fallback || "movie";

async function genreList(type) {
  if (!genreCache[type]) genreCache[type] = (await tmdb(`/genre/${type}/list`)).genres || [];
  return genreCache[type];
}

// Türü bilinmeyen yapımların detayını (en fazla 6 eşzamanlı istek) alır
async function loadItemGenres(items) {
  const todo = items.filter((it) => {
    const key = statusKey(itemTypeOf(it), it.id);
    if (itemGenres.has(key)) return false;
    if (Array.isArray(it.genre_ids) && it.genre_ids.length) { itemGenres.set(key, it.genre_ids); return false; }
    return true;
  });
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const it = todo[i++];
      const type = itemTypeOf(it);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const d = await tmdb(`/${type}/${it.id}`);
          itemGenres.set(statusKey(type, it.id), (d.genres || []).map((g) => g.id));
          break;
        } catch (e) {
          // geçici hata: bir kez daha dene; yine olmazsa yalnızca "Tüm Türler"de görünür, sonraki açılışta yeniden denenir
          if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, worker));
  if (todo.length) saveItemGenres();
}

function genreNamesOf(item, type) {
  const t = itemTypeOf(item, type);
  const ids = itemGenres.get(statusKey(t, item.id)) || item.genre_ids || [];
  const all = genreCache[t] || [];
  return ids.map((id) => (all.find((g) => g.id === id) || {}).name).filter(Boolean);
}

// Tür filtresi şu an etkin mi? (yalnızca Listem / açık özel liste ekranında)
function activeListGenre() {
  return listGenreScope && onListScreen() ? listGenre : "";
}

function applyGenreToCard(card) {
  const g = activeListGenre();
  card.classList.toggle("is-genre-filtered", !!g && !!card._item && !genreNamesOf(card._item, card._type).includes(g));
}

function applyGenreFilter() {
  els.grid.querySelectorAll(".card[data-key]").forEach(applyGenreToCard);
  applyStatusFilter();
}

// Liste ekranı açıldığında / yenilendiğinde: tür kutusunu etkinleştir, listedeki türlerle doldur
async function setupListGenres(items, scope) {
  const seq = ++listGenreSeq;
  if (scope !== listGenreScope) listGenre = "";   // başka listeye geçildi → seçim sıfırlanır
  listGenreScope = scope;
  genreType = "list";                             // liste dışı bir sekmeye dönünce TMDB türleri yeniden yüklensin
  state.genre = "";
  const sel = els.genreSelect;
  sel.disabled = !items.length;
  sel.replaceChildren(new Option("Tüm Türler", ""));
  if (!items.length) { listGenre = ""; applyGenreFilter(); return; }
  if (!items.every((it) => itemGenres.has(statusKey(itemTypeOf(it), it.id)))) {
    const wait = new Option("Türler yükleniyor…", "__wait");
    wait.disabled = true;
    sel.append(wait);
  }
  try {
    await Promise.all([genreList("movie"), genreList("tv"), loadItemGenres(items)]);
  } catch (e) { /* tür adları alınamadı: yalnızca "Tüm Türler" */ }
  if (seq !== listGenreSeq) return;

  const counts = new Map();
  items.forEach((it) => genreNamesOf(it).forEach((n) => counts.set(n, (counts.get(n) || 0) + 1)));
  sel.replaceChildren(new Option("Tüm Türler", ""),
    ...[...counts].sort((a, b) => a[0].localeCompare(b[0], "tr")).map(([n, c]) => new Option(`${n} (${c})`, n)));
  if (listGenre && !counts.has(listGenre)) listGenre = "";
  sel.value = listGenre;
  sel.title = "Listedeki yapımları türe göre filtrele";
  applyGenreFilter();
}

// Liste ekranından çıkılınca tür seçimini temizle (kutu diğer sekmelerde kendi davranışına döner)
function exitListGenres() {
  if (listGenreScope === null) return;
  listGenreScope = null;
  listGenre = "";
  listGenreSeq++;
  els.genreSelect.removeAttribute("title");
  els.grid.querySelectorAll(".is-genre-filtered").forEach((c) => c.classList.remove("is-genre-filtered"));
  if (genreType === "list") els.genreSelect.replaceChildren(new Option("Tüm Türler", ""));
}

// Liste modunda tür değişimi: TMDB sorgusu yerine (app.js dinleyicisinden ÖNCE, yakalama aşamasında) yerel filtre
document.querySelector(".tabs-row").addEventListener("change", (e) => {
  if (e.target !== els.genreSelect || !listGenreScope) return;
  e.stopPropagation();
  listGenre = els.genreSelect.value === "__wait" ? "" : els.genreSelect.value;
  applyGenreFilter();
}, true);

// Mevcut akışlara bağlan: kategori değişimi, Listem çizimi
const _loadCategory = loadCategory;
loadCategory = function (key) { // eslint-disable-line no-func-assign
  exitListGenres();
  return _loadCategory(key);
};
const _showList = showList;
showList = function () { // eslint-disable-line no-func-assign
  _showList();
  if (state.category === "my-list" && !state.query) setupListGenres(getFavs(), "my-list");
};

/* ---------- Sekme satırı: tek satır, gerekirse yatay kaydırma + aktif sekmeyi görünür tut ---------- */

function syncTabsScroll(revealActive) {
  const t = els.tabs;
  if (revealActive) {
    const a = t.querySelector(".tab.is-active");
    if (a) {
      const pad = 28;
      if (a.offsetLeft - pad < t.scrollLeft) t.scrollLeft = a.offsetLeft - pad;
      else if (a.offsetLeft + a.offsetWidth + pad > t.scrollLeft + t.clientWidth) t.scrollLeft = a.offsetLeft + a.offsetWidth + pad - t.clientWidth;
    }
  }
  const scrollable = t.scrollWidth > t.clientWidth + 1;
  t.classList.toggle("is-scrollable", scrollable);
  t.classList.toggle("is-scrolled", scrollable && t.scrollLeft > 2);
  t.classList.toggle("is-end", scrollable && t.scrollLeft + t.clientWidth >= t.scrollWidth - 2);
}

const _setActiveTab = setActiveTab;
setActiveTab = function (key) { // eslint-disable-line no-func-assign
  _setActiveTab(key);
  requestAnimationFrame(() => syncTabsScroll(true));
};
els.tabs.addEventListener("scroll", () => syncTabsScroll(false), { passive: true });
window.addEventListener("resize", () => syncTabsScroll(true));
new MutationObserver(() => syncTabsScroll(false)).observe(document.querySelector(".tabs-row"), { attributes: true, subtree: true, attributeFilter: ["hidden"] });
requestAnimationFrame(() => syncTabsScroll(true));

/* ---------- Başlangıç ---------- */

initApp();
