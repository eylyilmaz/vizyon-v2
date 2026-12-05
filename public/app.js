"use strict";

// TMDB istekleri sunucudaki /api/tmdb vekili üzerinden gider (API anahtarı tarayıcıya gönderilmez)
const IMG_URL = "https://image.tmdb.org/t/p/w500";
const BACKDROP_URL = "https://image.tmdb.org/t/p/w1280";
const MAX_PAGES = 500; // TMDB en fazla 500 sayfa döndürür

const CATEGORIES = {
  "home":           { title: "Ana Sayfa" },
  "popular-movies": { title: "Popüler Filmler", path: "/movie/popular", type: "movie" },
  "top-rated":      { title: "En Çok Oy Alanlar", path: "/movie/top_rated", type: "movie" },
  "upcoming":       { title: "Yakında Gelecekler", path: "/movie/upcoming", type: "movie" },
  "popular-tv":     { title: "Popüler Diziler", path: "/tv/popular", type: "tv" },
  "series":         { title: "Seriler & Evrenler" },
  "my-list":        { title: "Listem" },
  "lists":          { title: "Özel Listelerim" },
  "profile":        { title: "Profilim" },
};

const els = {
  tabs: document.getElementById("tabs"),
  form: document.getElementById("searchForm"),
  input: document.getElementById("searchInput"),
  genreSelect: document.getElementById("genreSelect"),
  title: document.getElementById("sectionTitle"),
  status: document.getElementById("status"),
  grid: document.getElementById("grid"),
  moreWrap: document.getElementById("moreWrap"),
  loadMore: document.getElementById("loadMore"),
  modal: document.getElementById("modal"),
  modalClose: document.getElementById("modalClose"),
  modalPoster: document.getElementById("modalPoster"),
  modalTitle: document.getElementById("modalTitle"),
  modalType: document.getElementById("modalType"),
  modalRating: document.getElementById("modalRating"),
  modalVotes: document.getElementById("modalVotes"),
  modalDate: document.getElementById("modalDate"),
  modalOverview: document.getElementById("modalOverview"),
  aboutBtn: document.getElementById("aboutBtn"),
  footerAbout: document.getElementById("footerAbout"),
  aboutModal: document.getElementById("aboutModal"),
  aboutClose: document.getElementById("aboutClose"),
  modalTags: document.getElementById("modalTags"),
  modalExtraBox: document.getElementById("modalExtraBox"),
  modalExtraLabel: document.getElementById("modalExtraLabel"),
  modalExtra: document.getElementById("modalExtra"),
  modalTrailer: document.getElementById("modalTrailer"),
  modalFav: document.getElementById("modalFav"),
  trailerBox: document.getElementById("trailerBox"),
  trailerModal: document.getElementById("trailerModal"),
  trailerClose: document.getElementById("trailerClose"),
  wizBtn: document.getElementById("wizBtn"),
  wizardModal: document.getElementById("wizardModal"),
  wizClose: document.getElementById("wizClose"),
  wizProgress: document.getElementById("wizProgress"),
  wizTitle: document.getElementById("wizTitle"),
  wizBody: document.getElementById("wizBody"),
  wizBack: document.getElementById("wizBack"),
  favCount: document.getElementById("favCount"),
  countrySelect: document.getElementById("countrySelect"),
  endedToggle: document.getElementById("endedToggle"),
};

/* ---------- Özel kategoriler (Anime, Asya) ---------- */

// Asya ülke seçicisindeki ülkeler; Asya seçildiğinde ilk ülke varsayılandır
const ASIA_LABELS = { KR: "Güney Kore", JP: "Japonya", CN: "Çin", TH: "Tayland" };
const DEFAULT_COUNTRY = "KR";

// Dizi menüsünden kaldırılan türler: Haber, Gerçeklik, Pembe Dizi, Talk
const HIDDEN_TV_GENRES = [10763, 10764, 10766, 10767];

// Her özel filtre, /discover sorgusuna eklenecek parametreleri üretir.
// noAnim: animasyonlar ayrı "Anime" seçeneğinde olduğu için burada hariç tutulur.
const SPECIALS = {
  tv: [
    { key: "anime", label: "Anime Dizisi", anime: true, params: () => "&with_genres=16&with_original_language=ja" },
    { key: "asia", label: "Asya Dizileri", asia: true, noAnim: true, params: (c) => `&with_origin_country=${c || DEFAULT_COUNTRY}` },
  ],
  movie: [
    { key: "anime", label: "Anime Filmi", anime: true, params: () => "&with_genres=16&with_original_language=ja" },
    { key: "asia", label: "Asya Filmleri", asia: true, noAnim: true, params: (c) => `&with_origin_country=${c || DEFAULT_COUNTRY}` },
  ],
};

function getSpecial(type, value) {
  if (!value || !String(value).startsWith("x:")) return null;
  return (SPECIALS[type] || []).find((s) => "x:" + s.key === value) || null;
}

// Özel filtre parametreleri + hariç tutulacak türler (dizilerde Haber/Gerçeklik/Talk sonuçlara karışmaz)
function specialParams(type, special, country) {
  const without = type === "tv" ? HIDDEN_TV_GENRES.slice() : [];
  if (special && special.noAnim) without.push(16);
  let params = special ? special.params(country) : "";
  if (without.length) params += `&without_genres=${without.join(",")}`;
  return params;
}

// Uygulama durumu
const state = {
  category: "home",
  country: "",    // Asya alt filtresi (Asya seçili değilken "")
  endedOnly: false,       // dizilerde yalnızca yayını tamamlanmış (Ended) yapımlar
  statusFilter: "all",    // kart durum filtresi: all | unwatched | watching | watched
  genre: "",      // seçili tür id'si ("" = Tüm Türler)
  query: "",      // aktif arama ifadesi ("" = arama yok)
  page: 1,        // yüklenen son sayfa
  totalPages: 1,
};

let requestId = 0;          // eski isteklerin yeni sonuçların üzerine yazmasını engeller
let debounceTimer = null;
let lastFocused = null;
let genreType = null;       // tür listesi şu an hangi tip için yüklü: "movie" | "tv"
const genreCache = {};
const seen = new Set();     // sayfalar arasında tekrar eden kartları engeller

/* ---------- Yardımcılar ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Anahtar artık sunucuda (.env → TMDB_API_KEY); eksikse sunucu "invalid-key" hatası döndürür
function isKeyMissing() {
  return false;
}

function getTitle(item) {
  return item.title || item.name || "Başlıksız";
}

function getDate(item) {
  return item.release_date || item.first_air_date || "";
}

function getYear(item) {
  const date = getDate(item);
  return date ? date.slice(0, 4) : ""; // tarih yoksa alan boş kalır
}

function getType(item, fallback) {
  return (item.media_type || fallback) === "tv" ? "Dizi" : "Film";
}

function formatRating(item) {
  return item.vote_average ? item.vote_average.toFixed(1) : "–";
}

function formatDate(date) {
  if (!date) return "Belirtilmemiş";
  return new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function createPoster(item) {
  const title = getTitle(item);

  const placeholder = () => {
    const box = el("div", "poster-empty");
    box.append(el("span", "", "🎬"), el("div", "", title));
    return box;
  };

  if (!item.poster_path) return placeholder();

  const img = document.createElement("img");
  img.src = IMG_URL + item.poster_path;
  img.alt = title + " afişi";
  img.loading = "lazy";
  img.addEventListener("error", () => img.replaceWith(placeholder()));
  return img;
}

/* ---------- Durum gösterimi ---------- */

function showLoading() {
  els.grid.replaceChildren();
  els.status.className = "status";
  els.status.replaceChildren(el("div", "spinner"), el("p", "", "Yükleniyor..."));
  els.status.hidden = false;
}

function showMessage(text) {
  els.grid.replaceChildren();
  els.status.className = "status";
  els.status.replaceChildren(el("p", "", text));
  els.status.hidden = false;
}

function showError(heading, detail, withCode) {
  els.grid.replaceChildren();
  els.status.className = "status is-error";
  const p = el("p", "", detail);
  els.status.replaceChildren(el("strong", "", heading), p);
  if (withCode) {
    p.append(" Sunucudaki ", el("code", "", ".env"), " dosyasında ", el("code", "", "TMDB_API_KEY"), " değerini kontrol edin.");
  }
  els.status.hidden = false;
}

function hideStatus() {
  els.status.hidden = true;
}

/* "Daha Fazla Yükle" butonu */

function hideMore() {
  els.moreWrap.hidden = true;
}

function setMoreLoading(loading) {
  els.moreWrap.hidden = false;
  els.loadMore.disabled = loading;
  els.loadMore.textContent = loading ? "Yükleniyor..." : "Daha Fazla Yükle";
}

function updateMore() {
  if (state.page >= state.totalPages) {
    hideMore();
  } else {
    setMoreLoading(false);
  }
}

/* ---------- API ---------- */

async function tmdb(path, extraParams = "") {
  const qs = extraParams.replace(/^&/, "");
  const res = await fetch(`/api/tmdb${path}${qs ? "?" + qs : ""}`, { credentials: "same-origin" });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.code || "HTTP " + res.status);
    // Anahtar eksik/geçersizse mevcut hata ekranı gösterilir
    if (data.code === "invalid-key" || data.code === "missing-key") err.code = "invalid-key";
    else err.code = data.code;
    throw err;
  }
  return res.json();
}

// Mevcut duruma (arama / kategori / tür) göre hangi endpoint'in çağrılacağını belirler
function buildRequest() {
  if (state.query) {
    return {
      path: "/search/multi",
      params: `&query=${encodeURIComponent(state.query)}&include_adult=false`,
      type: "movie",
    };
  }

  const cat = CATEGORIES[state.category];
  const endedOnly = cat.type === "tv" && state.endedOnly;
  if (!state.genre && !endedOnly) return { path: cat.path, params: "", type: cat.type };

  // Tür, özel kategori veya "Sadece Tamamlanmış" seçiliyse /discover kullanılır; sıralama kategoriye göre ayarlanır
  const special = getSpecial(cat.type, state.genre);
  let params = special
    ? specialParams(cat.type, special, special.asia ? state.country : "")
    : (state.genre ? `&with_genres=${state.genre}` : "") + specialParams(cat.type, null);
  if (endedOnly) params += "&with_status=3"; // TMDB: 3 = Ended (yayını tamamlanmış)
  if (state.category === "top-rated") {
    // Bölgesel kategorilerde oy sayısı doğal olarak daha düşük
    params += `&sort_by=vote_average.desc&vote_count.gte=${special ? 150 : 500}`;
  } else if (state.category === "upcoming") {
    params += `&sort_by=primary_release_date.asc&primary_release_date.gte=${today()}`;
  } else {
    params += "&sort_by=popularity.desc";
  }
  return { path: `/discover/${cat.type}`, params, type: cat.type };
}

// reset = true: ilk sayfadan başla ve listeyi değiştir; false: sonraki sayfayı ekle
async function fetchResults(reset) {
  if (isKeyMissing()) {
    hideMore();
    showError("API anahtarı eksik", "TMDB API anahtarınızı girmeniz gerekiyor.", true);
    return;
  }

  const id = ++requestId;
  const req = buildRequest();
  const page = reset ? 1 : state.page + 1;

  if (reset) {
    state.page = 1;
    state.totalPages = 1;
    hideMore();
    hideHero();
    showLoading();
  } else {
    setMoreLoading(true);
  }

  try {
    const data = await tmdb(req.path, `${req.params}&page=${page}`);
    if (id !== requestId) return; // daha yeni bir istek başlatıldı

    // Arama sonuçlarından kişileri ele
    const results = (data.results || []).filter(
      (r) => !r.media_type || r.media_type === "movie" || r.media_type === "tv"
    );

    state.page = page;
    state.totalPages = Math.min(data.total_pages || 1, MAX_PAGES);

    if (reset && results.length === 0) {
      showMessage("Sonuç bulunamadı");
      hideMore();
      return;
    }

    hideStatus();
    renderCards(results, req.type, !reset);
    if (reset && !state.query) setHero(results, req.type);
    updateMore();
  } catch (err) {
    if (id !== requestId) return;

    if (!reset) {
      // Liste yerinde kalsın, kullanıcı tekrar deneyebilsin
      els.loadMore.disabled = false;
      els.loadMore.textContent = "Yüklenemedi, tekrar dene";
      return;
    }

    hideMore();
    if (err.code === "invalid-key") {
      showError("API anahtarı geçersiz", "Girdiğiniz anahtar TMDB tarafından kabul edilmedi.", true);
    } else {
      showError("Veriler alınamadı", "İnternet bağlantınızı kontrol edip tekrar deneyin.", false);
    }
  }
}

/* ---------- Türler ---------- */

async function loadGenres(type) {
  els.genreSelect.replaceChildren(new Option("Tüm Türler", ""));
  if (isKeyMissing()) return;

  try {
    if (!genreCache[type]) {
      const data = await tmdb(`/genre/${type}/list`);
      genreCache[type] = data.genres || [];
    }
    if (genreType !== type) return; // bu arada tip değişti

    // Tek düz liste: önce özel seçenekler, ardından TMDB türleri
    SPECIALS[type].forEach((s) => els.genreSelect.append(new Option(s.label, "x:" + s.key)));
    genreCache[type]
      .filter((g) => type !== "tv" || !HIDDEN_TV_GENRES.includes(g.id))
      .forEach((g) => els.genreSelect.append(new Option(g.name, g.id)));

    els.genreSelect.value = state.genre;
  } catch (err) {
    genreType = null; // bir sonraki kategori değişiminde yeniden dene
  }
}

// Asya alt filtresi yalnızca "Asya Dizileri / Asya Filmleri" aktifken görünür
function syncCountry() {
  const cat = CATEGORIES[state.category];
  els.endedToggle.hidden = !(cat && cat.type === "tv") || !!state.query; // yalnızca dizi sekmelerinde
  if (!cat || !cat.type) { els.countrySelect.hidden = true; return; } // Seriler / Listem
  const special = getSpecial(cat.type, state.genre);
  const isAsia = !!(special && special.asia);
  if (!isAsia) state.country = ""; // başka seçeneğe geçince ülke sıfırlanır
  else if (!ASIA_LABELS[state.country]) state.country = DEFAULT_COUNTRY;
  els.countrySelect.hidden = !isAsia || !!state.query; // aramada gizli, seçim korunur
  els.countrySelect.value = state.country;
}

/* ---------- Seriler & Evrenler ---------- */

const seriesView = document.getElementById("seriesView");

// cols: [koleksiyon id, arama sorgusu, ad doğrulama regex'i] — id yanlışsa/uyuşmazsa ada göre aranır
// ids: sıralı film id listesi (çok koleksiyonlu evrenler); chrono: kronolojik sıra
// extra (film) / tv (dizi): [orijinal ad, ilk yıl, isteğe bağlı ad regex'i] — TMDB aramasıyla eşleştirilir,
// ad tutmazsa eklenmez (yanlış yapım gösterilmez). Koleksiyonlardaki yeni filmler TMDB'den otomatik gelir.
const SERIES = [
  { name: "Marvel Sinematik Evreni",
    ids: [1726, 1724, 10138, 10195, 1771, 24428, 68721, 76338, 100402, 118340, 99861, 102899, 271110, 284052, 283995, 315635, 284053, 284054, 299536, 363088, 299537, 299534, 429617, 497698, 566525, 524434, 634649, 453395, 616037, 505642, 640146, 447365, 609681, 533535],
    chrono: [1771, 299537, 1726, 10138, 1724, 10195, 24428, 68721, 76338, 100402, 118340, 283995, 99861, 102899, 271110, 497698, 284054, 315635, 284052, 284053, 363088, 299536, 299534, 429617, 566525, 524434, 634649, 453395, 616037, 505642, 640146, 447365, 609681, 533535],
    extra: [["Captain America: Brave New World", 2025], ["Thunderbolts*", 2025], ["The Fantastic Four: First Steps", 2025, /fantastic (four|4).*first steps/i],
      ["Spider-Man: Brand New Day", 2026], ["Avengers: Doomsday", 2026]],
    tv: [["WandaVision", 2021], ["The Falcon and the Winter Soldier", 2021], ["Loki", 2021], ["What If...?", 2021],
      ["Hawkeye", 2021], ["Moon Knight", 2022], ["Ms. Marvel", 2022], ["She-Hulk: Attorney at Law", 2022],
      ["Secret Invasion", 2023], ["Echo", 2024], ["Agatha All Along", 2024], ["Daredevil: Born Again", 2025],
      ["Ironheart", 2025], ["Wonder Man", 2026]] },
  { name: "Star Wars",
    ids: [11, 1891, 1892, 1893, 1894, 1895, 140607, 181808, 181812, 330459, 348350],
    chrono: [1893, 1894, 1895, 348350, 330459, 11, 1891, 1892, 140607, 181808, 181812],
    extra: [["The Mandalorian and Grogu", 2026, /mandalorian.*grogu/i]],
    tv: [["Star Wars: The Clone Wars", 2008], ["Star Wars Rebels", 2014], ["The Mandalorian", 2019],
      ["Star Wars: The Bad Batch", 2021], ["The Book of Boba Fett", 2021], ["Obi-Wan Kenobi", 2022], ["Andor", 2022],
      ["Ahsoka", 2023], ["The Acolyte", 2024], ["Star Wars: Skeleton Crew", 2024]] },
  { name: "Orta Dünya", cols: [[119, "The Lord of the Rings", /lord of the rings|yüzüklerin/i], [121938, "The Hobbit", /hobbit/i]],
    extra: [["The Lord of the Rings: The War of the Rohirrim", 2024]],
    tv: [["The Lord of the Rings: The Rings of Power", 2022]] },
  { name: "Harry Potter Evreni", cols: [[1241, "Harry Potter", /harry potter/i], [435259, "Fantastic Beasts", /fantastic beasts|fantastik/i]] },
  { name: "Transformers", cols: [[8650, "Transformers", /transformers/i]], extra: [["Transformers One", 2024]] },
  { name: "Hızlı ve Öfkeli", cols: [[9485, "The Fast and the Furious", /fast|hızlı/i]] },
  { name: "John Wick", cols: [[404609, "John Wick", /john wick/i]],
    extra: [["Ballerina", 2025, /ballerina/i]],
    tv: [["The Continental: From the World of John Wick", 2023, /continental/i]] },
  { name: "Görevimiz Tehlike", cols: [[87359, "Mission: Impossible", /mission|görevimiz/i]] },
  { name: "Jurassic Park & World", cols: [[328, "Jurassic Park", /jurassic park|jurassik park/i], [0, "Jurassic World", /jurassic world|jurassik dünya/i]],
    extra: [["Jurassic World Rebirth", 2025]],
    tv: [["Jurassic World: Camp Cretaceous", 2020], ["Jurassic World: Chaos Theory", 2024]] },
  { name: "Karayip Korsanları", cols: [[295, "Pirates of the Caribbean", /pirates|korsan/i]] },
  { name: "Matrix", cols: [[2344, "The Matrix", /matrix/i]] },
  { name: "Alien", cols: [[8091, "Alien", /alien/i]], extra: [["Alien: Romulus", 2024]], tv: [["Alien: Earth", 2025]] },
  { name: "Açlık Oyunları", cols: [[131635, "The Hunger Games", /hunger|açlık/i]],
    extra: [["The Hunger Games: Sunrise on the Reaping", 2026]] },
  { name: "Toy Story", cols: [[10194, "Toy Story", /toy story|oyuncak/i]], extra: [["Lightyear", 2022], ["Toy Story 5", 2026]] },
  { name: "X-Men", cols: [[748, "X-Men", /x-men|x men/i]],
    tv: [["X-Men '97", 2024, /x-?men.*97/i], ["Legion", 2017], ["The Gifted", 2017]] },
];

const seriesCache = {};
const movieCache = {};
const collectionCache = {};
const titleCache = {};
let seriesOrder = "release";
let seriesFilter = "all"; // "all" | "movie" | "tv"

function leaveSeries() {
  seriesView.hidden = true;
  els.grid.hidden = false;
  leaveHome(); // account.js
}

async function getMovie(id) {
  if (!movieCache[id]) movieCache[id] = await tmdb(`/movie/${id}`).catch((e) => { if (e.code === "invalid-key") throw e; return null; });
  return movieCache[id];
}

// Koleksiyonu id ile çeker, adı doğrulanamazsa ada göre arayıp bulur
async function getCollection([id, query, re]) {
  const key = id + query;
  if (key in collectionCache) return collectionCache[key];
  let result = null;
  try {
    const c = await tmdb(`/collection/${id}`);
    if (re.test(c.name || "")) result = c;
  } catch (e) {
    if (e.code === "invalid-key") throw e;
  }
  if (!result) {
    try {
      const r = await tmdb("/search/collection", `&query=${encodeURIComponent(query)}`);
      const hit = (r.results || []).find((x) => re.test(x.name || ""));
      if (hit) result = await tmdb(`/collection/${hit.id}`);
    } catch (e) {
      if (e.code === "invalid-key") throw e;
    }
  }
  return (collectionCache[key] = result);
}

const normName = (t) => (t || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Film/diziyi adıyla TMDB'de bulur (/search/movie veya /search/tv). Bulunamazsa null,
// bağlantı hatasında undefined döner (o durumda sonuç önbelleğe alınmaz).
async function findTitle(type, [query, year, re]) {
  const key = type + ":" + query;
  if (key in titleCache) return titleCache[key];

  const matches = (r) => {
    const names = [r.original_title, r.original_name, r.title, r.name];
    return re ? names.some((n) => re.test(n || "")) : names.some((n) => normName(n) === normName(query));
  };
  const yearParam = type === "tv" ? "first_air_date_year" : "primary_release_year";
  let hit = null;
  for (const extra of year ? [`&${yearParam}=${year}`, ""] : [""]) {
    try {
      const r = await tmdb(`/search/${type}`, `&query=${encodeURIComponent(query)}&include_adult=false${extra}`);
      hit = (r.results || []).find(matches) || null;
    } catch (e) {
      if (e.code === "invalid-key") throw e;
      return undefined;
    }
    if (hit) break;
  }
  return (titleCache[key] = hit ? Object.assign({}, hit, { media_type: type }) : null);
}

async function seriesData(s, full) {
  const c = seriesCache[s.name] || (seriesCache[s.name] = {});
  if (s.cols) {
    if (!c.movies) {
      const cols = await Promise.all(s.cols.map(getCollection));
      const seen = new Set();
      c.cover = cols[0] ? cols[0].backdrop_path || cols[0].poster_path : null;
      c.movies = cols.flatMap((x) => (x ? x.parts : [])).filter((m) => !seen.has(m.id) && seen.add(m.id));
    }
  } else if (full) {
    if (!c.movies) c.movies = (await Promise.all(s.ids.map(getMovie))).filter(Boolean);
  } else if (c.cover === undefined) {
    const m = await getMovie(s.ids[0]);
    c.cover = m ? m.backdrop_path || m.poster_path : null;
  }

  // Seri sayfası: filmler + ek yeni filmler + diziler (tek listede, tür etiketiyle)
  if (full && !c.items) {
    const [extra, shows] = await Promise.all([
      Promise.all((s.extra || []).map((e) => findTitle("movie", e))),
      Promise.all((s.tv || []).map((e) => findTitle("tv", e))),
    ]);
    const seen = new Set();
    const items = [...c.movies.map((m) => Object.assign({}, m, { media_type: "movie" })), ...extra, ...shows]
      .filter(Boolean)
      .filter((x) => { const k = x.media_type + "-" + x.id; return !seen.has(k) && seen.add(k); });
    const failed = extra.includes(undefined) || shows.includes(undefined);
    if (failed) return Object.assign({}, c, { items }); // bir dahaki açılışta eksikler tekrar denenir
    c.items = items;
  }
  return c;
}

function seriesCountText(s, c) {
  let films, shows;
  if (c.items) {
    films = c.items.filter((x) => x.media_type === "movie").length;
    shows = c.items.length - films;
  } else {
    films = (s.ids ? s.ids.length : (c.movies || []).length) + (s.extra || []).length;
    shows = (s.tv || []).length;
  }
  return shows ? `${films} film · ${shows} dizi` : `${films} film`;
}

async function showSeriesHome() {
  const id = ++requestId;
  els.grid.hidden = true;
  seriesView.hidden = true;
  showLoading();
  if (isKeyMissing()) {
    showError("API anahtarı eksik", "TMDB API anahtarınızı girmeniz gerekiyor.", true);
    return;
  }
  try {
    const infos = await Promise.all(SERIES.map((s) => seriesData(s, false)));
    if (id !== requestId) return;

    const grid = el("div", "series-grid");
    SERIES.forEach((s, i) => {
      const card = el("button", "series-card");
      card.type = "button";
      if (infos[i].cover) {
        const img = document.createElement("img");
        img.src = BACKDROP_URL.replace("w1280", "w780") + infos[i].cover;
        img.alt = "";
        img.loading = "lazy";
        card.append(img);
      }
      const label = el("div", "series-label");
      label.append(el("h3", "", s.name), el("p", "", seriesCountText(s, infos[i])));
      card.append(label);
      card.addEventListener("click", () => openSeries(s));
      grid.append(card);
    });
    hideStatus();
    seriesView.replaceChildren(grid);
    seriesView.hidden = false;
  } catch (err) {
    if (id !== requestId) return;
    if (err.code === "invalid-key") showError("API anahtarı geçersiz", "Girdiğiniz anahtar TMDB tarafından kabul edilmedi.", true);
    else showError("Seriler alınamadı", "İnternet bağlantınızı kontrol edip tekrar deneyin.", false);
  }
}

async function openSeries(s) {
  const id = ++requestId;
  seriesOrder = "release";
  seriesFilter = "all";
  seriesView.hidden = true;
  showLoading();
  try {
    const c = await seriesData(s, true);
    if (id !== requestId) return;
    hideStatus();
    renderSeries(s, c.items);
    seriesView.hidden = false;
  } catch (err) {
    if (id !== requestId) return;
    showError("Seri alınamadı", "İnternet bağlantınızı kontrol edip tekrar deneyin.", false);
  }
}

const byRelease = (a, b) => (getDate(a) || "9999").localeCompare(getDate(b) || "9999");

// Kronolojik sıra: listedeki filmler sabit sırada; listede olmayan yapımlar (diziler, yeni filmler)
// kendinden önce çıkmış son yapımın hemen arkasına yerleştirilir.
function chronoOrder(s, items) {
  const ordered = s.chrono
    .map((cid) => items.find((m) => m.media_type === "movie" && m.id === cid))
    .filter(Boolean);
  items.slice().sort(byRelease).filter((m) => !ordered.includes(m)).forEach((m) => {
    const d = getDate(m) || "9999";
    let pos = 0;
    ordered.forEach((x, i) => { if ((getDate(x) || "9999") <= d) pos = i + 1; });
    ordered.splice(pos, 0, m);
  });
  return ordered;
}

function toggleGroup(options, current, onPick) {
  const box = el("div", "series-toggle");
  options.forEach(([val, label]) => {
    const b = wizBtn(label, "chip" + (current === val ? " is-on" : ""), () => onPick(val));
    b.setAttribute("aria-pressed", String(current === val));
    box.append(b);
  });
  return box;
}

function renderSeries(s, items) {
  let ordered = s.chrono && seriesOrder === "chrono" ? chronoOrder(s, items) : items.slice().sort(byRelease);
  if (seriesFilter !== "all") ordered = ordered.filter((m) => m.media_type === seriesFilter);

  const films = items.filter((m) => m.media_type === "movie").length;
  const shows = items.length - films;

  const bar = el("div", "series-bar");
  bar.append(wizBtn("← Tüm Seriler", "btn", showSeriesHome), el("h2", "series-name", s.name));

  const controls = el("div", "series-controls");
  controls.append(toggleGroup(
    [["all", `Tümü (${items.length})`], ["movie", `Filmler (${films})`], ["tv", `Diziler (${shows})`]],
    seriesFilter, (val) => { seriesFilter = val; renderSeries(s, items); }
  ));
  if (s.chrono) {
    controls.append(toggleGroup(
      [["release", "Çıkış Sırası"], ["chrono", "Kronolojik Sıra"]],
      seriesOrder, (val) => { seriesOrder = val; renderSeries(s, items); }
    ));
  }
  bar.append(controls);

  if (!ordered.length) {
    const msg = seriesFilter === "tv" ? "Bu seride listelenmiş dizi bulunmuyor." : "Bu seride listelenmiş film bulunmuyor.";
    seriesView.replaceChildren(bar, el("p", "series-empty", msg));
    return;
  }

  const list = el("ol", "series-list");
  ordered.forEach((m, i) => {
    const isTv = m.media_type === "tv";
    const li = el("li");
    const row = el("button", "series-item");
    row.type = "button";
    const thumb = m.poster_path ? document.createElement("img") : el("div", "", isTv ? "📺" : "🎬");
    if (m.poster_path) { thumb.src = IMG_URL + m.poster_path; thumb.alt = ""; thumb.loading = "lazy"; }
    thumb.classList.add("series-thumb");
    const text = el("div", "series-text");
    const meta = el("div", "card-meta");
    const upcoming = !getDate(m) || getDate(m) > today();
    meta.append(
      el("span", "type-badge" + (isTv ? " is-tv" : ""), isTv ? "Dizi" : "Film"),
      el("span", "", getYear(m)),
      el("span", "rating", "⭐ " + formatRating(m))
    );
    if (upcoming) meta.append(el("span", "type-badge is-soon", "Yakında"));
    text.append(el("h3", "card-title", getTitle(m)), meta, el("p", "series-overview", m.overview || "Bu yapım için Türkçe özet bulunmuyor."));
    row.append(el("span", "series-num", String(i + 1)), thumb, text);
    row.addEventListener("click", () => openModal(m, m.media_type));
    li.append(row);
    list.append(li);
  });

  seriesView.replaceChildren(bar, list);
}

/* ---------- Hero vitrini ---------- */

function hideHero() {
  const hero = document.getElementById("hero");
  clearInterval(hero._timer);
  hero.hidden = true;
}

const HERO_MAX = 6;          // vitrinde gösterilecek en fazla yapım
const HERO_INTERVAL = 7000;  // otomatik geçiş süresi (ms)

// Öne çıkan vitrin: birden çok yapım, otomatik geçiş + ok/nokta ile elle geçiş
function setHero(results, defaultType, target) {
  const hero = target || document.getElementById("hero");
  clearInterval(hero._timer);
  const items = results.filter((r) => r.backdrop_path).slice(0, HERO_MAX);
  if (!items.length) { hero.hidden = true; return; }

  const slides = items.map((item, i) => {
    const type = item.media_type || defaultType;
    const slide = el("div", "hero-slide");
    slide.setAttribute("role", "group");
    slide.setAttribute("aria-roledescription", "slayt");
    slide.setAttribute("aria-label", `${i + 1} / ${items.length}: ${getTitle(item)}`);

    const img = document.createElement("img");
    img.className = "hero-img";
    img.alt = "";
    img.src = BACKDROP_URL + item.backdrop_path;
    if (i > 0) img.loading = "lazy";

    const meta = el("div", "hero-meta");
    meta.append(el("span", "hero-tag", "Öne Çıkan"), el("span", "", [getType(item, defaultType), getYear(item)].filter(Boolean).join(" · ")),
      el("span", "rating", "⭐ " + formatRating(item)));

    const actions = el("div", "hero-actions");
    actions.append(
      wizBtn("Detaylar", "btn btn-primary", () => openModal(item, type)),
      wizBtn("▶ Fragman", "btn", () => openModal(item, type, true))
    );

    const content = el("div", "hero-content");
    content.append(meta, el("h2", "hero-title", getTitle(item)));
    if (item.overview) content.append(el("p", "hero-overview", item.overview));
    content.append(actions);

    slide.append(img, el("div", "hero-shade"), content);
    return slide;
  });

  let index = 0;
  const dots = el("div", "hero-dots");
  const counter = el("span", "hero-counter");
  const show = (n) => {
    index = (n + items.length) % items.length;
    slides.forEach((s, i) => {
      const on = i === index;
      s.classList.toggle("is-active", on);
      if (on) s.removeAttribute("aria-hidden"); else s.setAttribute("aria-hidden", "true");
      s.inert = !on; // gizli slaytlardaki düğmelere klavyeyle gidilmesin
    });
    dots.querySelectorAll(".hero-dot").forEach((d, i) => d.setAttribute("aria-current", String(i === index)));
    counter.textContent = `${index + 1} / ${items.length}`;
  };

  let paused = false;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tick = () => {
    if (!document.contains(hero) || hero.hidden) return clearInterval(hero._timer);
    if (!paused && !document.hidden) show(index + 1);
  };
  const restart = () => {
    clearInterval(hero._timer);
    if (items.length > 1 && !reduce) hero._timer = setInterval(tick, HERO_INTERVAL);
  };

  const parts = [...slides];
  if (items.length > 1) {
    items.forEach((item, i) => {
      const d = wizBtn("", "hero-dot", () => { show(i); restart(); });
      d.setAttribute("aria-label", `${i + 1}. yapım: ${getTitle(item)}`);
      dots.append(d);
    });
    const prev = wizBtn("‹", "hero-arrow", () => { show(index - 1); restart(); });
    const next = wizBtn("›", "hero-arrow", () => { show(index + 1); restart(); });
    prev.setAttribute("aria-label", "Önceki yapım");
    next.setAttribute("aria-label", "Sonraki yapım");
    const nav = el("div", "hero-nav");
    nav.append(counter, dots, prev, next);
    parts.push(nav);
  }

  // Fare üzerindeyken veya klavye odağı vitrindeyken otomatik geçiş durur
  hero.onmouseenter = () => { paused = true; };
  hero.onmouseleave = () => { paused = hero.contains(document.activeElement); };
  hero.onfocusin = () => { paused = true; };
  hero.onfocusout = (e) => { if (!hero.contains(e.relatedTarget)) paused = hero.matches(":hover"); };

  hero.setAttribute("aria-roledescription", "vitrin");
  hero.replaceChildren(...parts);
  show(0);
  hero.hidden = false;
  restart();
}

/* ---------- Kartlar ---------- */

function buildCard(item, defaultType) {
  const card = el("article", "card");
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", getTitle(item) + " detaylarını aç");

  const poster = el("div", "poster");
  const meta = el("div", "card-meta");
  meta.append(el("span", "", getYear(item)), el("span", "rating", "⭐ " + formatRating(item)));
  const info = el("div", "card-info");
  info.append(el("h3", "card-title", getTitle(item)), meta);
  poster.append(createPoster(item), info, createHeart(item, defaultType));
  card.append(poster);
  card.dataset.key = (item.media_type || defaultType) + "-" + item.id;
  decorateCard(card, item, item.media_type || defaultType); // account.js: durum rozeti + listeye ekle

  const open = () => openModal(item, defaultType);
  card.addEventListener("click", open);
  card.addEventListener("keydown", (e) => {
    if (e.target !== card) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  });
  return card;
}

function renderCards(items, defaultType, append) {
  if (!append) {
    els.grid.replaceChildren();
    seen.clear();
  }
  const frag = document.createDocumentFragment();
  items.forEach((item) => {
    const key = (item.media_type || defaultType) + "-" + item.id;
    if (seen.has(key)) return;
    seen.add(key);
    frag.append(buildCard(item, defaultType));
  });
  els.grid.append(frag);
  applyStatusFilter(); // account.js
}

/* ---------- Kategori, Tür & Arama ---------- */

function setActiveTab(key) {
  els.tabs.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.category === key);
  });
}

function updateTitle() {
  if (typeof syncStatusBar === "function") syncStatusBar(); // account.js: durum filtresi görünürlüğü
  if (state.query) {
    els.title.textContent = `“${state.query}” için sonuçlar`;
    return;
  }
  let text = CATEGORIES[state.category].title;
  if (state.category === "home") {
    els.title.textContent = currentUser ? `Hoş geldin, ${currentUser.displayName}` : "Ana Sayfa";
    return;
  }
  if (CATEGORIES[state.category].type === "tv" && state.endedOnly) text += " · Tamamlanmış";
  if (state.genre && CATEGORIES[state.category].type && els.genreSelect.selectedOptions[0]) {
    let label = els.genreSelect.selectedOptions[0].textContent;
    const special = getSpecial(CATEGORIES[state.category].type, state.genre);
    if (special && special.asia) label += ` · ${ASIA_LABELS[state.country] || ASIA_LABELS[DEFAULT_COUNTRY]}`;
    text += ` (${label})`;
  }
  els.title.textContent = text;
}

function loadCategory(key) {
  state.category = key;
  state.query = "";
  leaveSeries();

  if (key === "home") {
    requestId++;
    hideHero();
    hideMore();
    els.genreSelect.disabled = true;
    syncCountry();
    setActiveTab(key);
    updateTitle();
    showHome(); // account.js
    return;
  }

  if (key === "lists" || key === "profile") {
    requestId++;
    hideHero();
    hideMore();
    els.genreSelect.disabled = true;
    syncCountry();
    setActiveTab(key);
    updateTitle();
    if (key === "lists") showListsHome(); else showProfile(); // account.js
    return;
  }

  if (key === "series") {
    requestId++;
    hideHero();
    hideMore();
    els.genreSelect.disabled = true;
    syncCountry();
    setActiveTab(key);
    updateTitle();
    showSeriesHome();
    return;
  }

  if (key === "my-list") {
    requestId++; // bekleyen istekleri iptal et
    els.genreSelect.disabled = true;
    syncCountry();
    setActiveTab(key);
    updateTitle();
    showList();
    return;
  }

  const type = CATEGORIES[key].type;

  // Film ↔ dizi geçişinde tür listesi yenilenir ve seçim sıfırlanır
  if (type !== genreType) {
    state.genre = "";
    genreType = type;
    loadGenres(type);
  }

  els.genreSelect.disabled = false;
  syncCountry();
  setActiveTab(key);
  updateTitle();
  fetchResults(true); // sayfa 1'e sıfırla
}

function runSearch(query) {
  leaveSeries();
  state.query = query;
  els.genreSelect.disabled = true; // /search/multi tür filtresini desteklemez
  syncCountry();
  setActiveTab(null);
  updateTitle();
  fetchResults(true);
}

function leaveSearch() {
  if (!CATEGORIES[state.category].type) return loadCategory(state.category);
  state.query = "";
  els.genreSelect.disabled = false;
  syncCountry();
  setActiveTab(state.category);
  updateTitle();
  fetchResults(true);
}

els.tabs.addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  clearTimeout(debounceTimer);
  els.input.value = "";
  loadCategory(tab.dataset.category);
});

els.genreSelect.addEventListener("change", () => {
  state.genre = els.genreSelect.value;
  syncCountry(); // Asya dışı seçimde ülke seçici gizlenir ve sıfırlanır
  updateTitle();
  fetchResults(true); // sayfa 1'e sıfırla
});

els.endedToggle.addEventListener("click", () => {
  state.endedOnly = !state.endedOnly;
  els.endedToggle.setAttribute("aria-pressed", String(state.endedOnly));
  els.endedToggle.classList.toggle("is-on", state.endedOnly);
  updateTitle();
  fetchResults(true); // sayfa 1'den yeni discover sorgusu
});

els.countrySelect.addEventListener("change", () => {
  state.country = els.countrySelect.value;
  updateTitle();
  fetchResults(true); // sayfa 1'den yeni discover sorgusu
});

els.loadMore.addEventListener("click", () => fetchResults(false));

els.input.addEventListener("input", () => {
  clearTimeout(debounceTimer);
  const query = els.input.value.trim();

  if (!query) {
    if (state.query) leaveSearch(); // arama temizlendi → seçili kategoriye dön
    return;
  }
  debounceTimer = setTimeout(() => runSearch(query), 450);
});

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  clearTimeout(debounceTimer);
  const query = els.input.value.trim();
  if (query) runSearch(query);
});

/* ---------- Listem: girişte MySQL izleme listesi, girişsiz tarayıcı (localStorage) ---------- */

const FAV_KEY = "vizyon:list";
let serverList = null; // giriş yapılmışsa sunucudaki izleme listesi (account.js doldurur)

function localFavs() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch (e) { return []; }
}

function saveFavs(list) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch (e) { /* depolama kapalı */ }
}

function getFavs() {
  return currentUser && serverList ? serverList : localFavs();
}

function favEntry(item, type) {
  return {
    id: item.id, media_type: type, title: item.title, name: item.name,
    poster_path: item.poster_path, backdrop_path: item.backdrop_path, vote_average: item.vote_average, vote_count: item.vote_count,
    overview: item.overview, release_date: item.release_date, first_air_date: item.first_air_date,
  };
}

// Kalp / liste düğmelerini ve rozeti tek yerden günceller
function refreshFavUI() {
  updateBadge();
  document.querySelectorAll(".heart[data-key]").forEach((h) => {
    const [t, id] = h.dataset.key.split("-");
    setHeart(h, isFav({ id: Number(id), media_type: t }, t));
  });
  if (currentModal) syncFavButton(currentModal.item, currentModal.type);
  if (state.category === "my-list" && !state.query) showList();
  refreshStatusUI(); // account.js: "Listede" rozetleri
}

function favKey(item, type) {
  return (item.media_type || type) + "-" + item.id;
}

function isFav(item, type) {
  const key = favKey(item, type);
  return getFavs().some((f) => favKey(f, type) === key);
}

function toggleFav(item, type) {
  const key = favKey(item, type);
  const favs = getFavs();
  const i = favs.findIndex((f) => favKey(f, type) === key);
  const adding = i < 0;
  const entry = adding ? favEntry(item, type) : favs[i];

  if (adding) favs.unshift(entry); else favs.splice(i, 1);

  if (currentUser && serverList) {
    // İyimser güncelleme: arayüz hemen değişir, sunucu hata verirse geri alınır
    const path = `/me/watchlist/${type}/${item.id}`;
    const req = adding
      ? api(path, { method: "PUT", body: { title: getTitle(entry), poster_path: entry.poster_path, backdrop_path: entry.backdrop_path,
          release_date: getDate(entry) || null, vote_average: entry.vote_average } })
      : api(path, { method: "DELETE" });
    req.then(() => { homeDirty = true; }).catch((err) => {
      const j = serverList.findIndex((f) => favKey(f, type) === key);
      if (adding && j >= 0) serverList.splice(j, 1);
      if (!adding && j < 0) serverList.splice(i, 0, entry);
      refreshFavUI();
      handleApiError(err, "İzleme listesi güncellenemedi.");
    });
  } else {
    saveFavs(favs);
  }
  refreshFavUI();
}

function setHeart(btn, on) {
  btn.classList.toggle("is-on", on);
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", on ? "Listeden çıkar" : "Listeme ekle");
}

function createHeart(item, defaultType) {
  const type = item.media_type || defaultType;
  const btn = el("button", "heart", "♥");
  btn.type = "button";
  btn.dataset.key = favKey(item, defaultType);
  setHeart(btn, isFav(item, defaultType));
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFav(item, type);
  });
  return btn;
}

function syncFavButton(item, type) {
  const on = isFav(item, type);
  els.modalFav.textContent = on ? "♥ Listemde" : "♡ Listeme Ekle";
  els.modalFav.classList.toggle("is-on", on);
}

function updateBadge() {
  const n = getFavs().length;
  els.favCount.textContent = n;
  els.favCount.hidden = n === 0;
}

function showList() {
  const favs = getFavs();
  hideMore();
  hideHero();
  if (!favs.length) {
    showMessage(currentUser
      ? "İzleme listen henüz boş. Kartlardaki ♥ simgesiyle ekleyebilirsin; listen hesabına kaydedilir."
      : "Listen henüz boş. Kartlardaki ♥ simgesiyle içerik ekleyebilirsin. Giriş yaparsan listen hesabına kaydedilir.");
    return;
  }
  hideStatus();
  renderCards(favs, "movie", false);
}

function syncScroll() {
  document.body.classList.toggle("no-scroll", !!document.querySelector(".modal:not([hidden])"));
}

/* ---------- Detay modalı ---------- */

const modalCollection = document.getElementById("modalCollection");
let modalToken = 0;

function openModal(item, defaultType, autoTrailer) {
  if (els.modal.hidden) lastFocused = document.activeElement; // seriden geçişte odak geri dönüşü bozulmasın
  const type = item.media_type || defaultType;
  const token = ++modalToken;

  els.modalPoster.replaceChildren(createPoster(item));
  els.modalTitle.textContent = getTitle(item);
  els.modalType.textContent = getType(item, defaultType);
  els.modalRating.textContent = "⭐ " + formatRating(item);
  els.modalVotes.textContent = (item.vote_count || 0).toLocaleString("tr-TR");
  els.modalDate.textContent = formatDate(getDate(item));
  els.modalOverview.textContent = item.overview || "Bu içerik için Türkçe özet bulunmuyor.";
  els.modalTags.replaceChildren();
  els.modalExtraBox.hidden = true;
  els.modalTrailer.hidden = true;
  closeTrailer();
  modalCollection.hidden = true;
  modalCollection.replaceChildren();
  resetModalExtras(item, type, token); // account.js: kullanıcı durumu, puan, izlendi

  syncFavButton(item, type);
  els.modalFav.onclick = () => {
    toggleFav(item, type);
    syncFavButton(item, type);
  };

  els.modal.hidden = false;
  els.modal.querySelector(".modal-box").scrollTop = 0;
  document.body.classList.add("no-scroll");
  els.modalClose.focus();

  // Tür, süre/sezon ve fragman için detay endpoint'i
  if (isKeyMissing()) return;
  tmdb(`/${type}/${item.id}`, "&append_to_response=videos,credits,watch/providers,recommendations,external_ids&include_video_language=tr,en,null")
    .then((d) => {
      if (token !== modalToken || els.modal.hidden) return;
      enrichModal(d, item, type, token); // account.js: kadro, platformlar, öneriler, IMDb, sezonlar

      (d.genres || []).forEach((g) => els.modalTags.append(el("span", "tag", g.name)));
      if (type === "movie" && d.belongs_to_collection) loadCollection(d.belongs_to_collection, item.id, token);
      if (!item.overview && d.overview) els.modalOverview.textContent = d.overview;

      const extra = type === "tv"
        ? (d.number_of_seasons ? ["Sezon", `${d.number_of_seasons}`] : null)
        : (d.runtime ? ["Süre", `${d.runtime} dk`] : null);
      if (extra) {
        els.modalExtraLabel.textContent = extra[0];
        els.modalExtra.textContent = extra[1];
        els.modalExtraBox.hidden = false;
      }

      const vids = (d.videos && d.videos.results) || [];
      const video = vids.find((v) => v.site === "YouTube" && v.type === "Trailer")
        || vids.find((v) => v.site === "YouTube");
      if (video) {
        els.modalTrailer.hidden = false;
        els.modalTrailer.onclick = () => showTrailer(video.key);
        if (autoTrailer) showTrailer(video.key);
      }
    })
    .catch(() => {});
}

// Seri / Koleksiyon: aynı koleksiyondaki diğer filmler, çıkış tarihine göre
function loadCollection(col, currentId, token) {
  tmdb(`/collection/${col.id}`)
    .then((c) => {
      if (token !== modalToken || els.modal.hidden) return;

      const parts = (c.parts || [])
        .slice()
        .sort((a, b) => (a.release_date || "9999").localeCompare(b.release_date || "9999"));
      const idx = parts.findIndex((p) => p.id === currentId);
      const others = parts.filter((p) => p.id !== currentId);
      if (!others.length) return; // tek filmlik koleksiyonda bölüm gizli kalır

      const list = el("div", "col-list");
      others.forEach((p) => {
        const row = el("button", "col-item");
        row.type = "button";

        const thumb = p.poster_path ? document.createElement("img") : el("div", "col-thumb", "🎬");
        if (p.poster_path) {
          thumb.src = IMG_URL + p.poster_path;
          thumb.alt = "";
          thumb.loading = "lazy";
        }
        thumb.classList.add("col-thumb");

        const text = el("div", "col-text");
        text.append(el("div", "col-title", getTitle(p)), el("div", "col-meta", [getYear(p), "⭐ " + formatRating(p)].filter(Boolean).join(" · ")));
        row.append(thumb, text);

        if (idx >= 0) row.append(el("span", "col-tag", parts.indexOf(p) < idx ? "Önceki" : "Sonraki"));
        row.addEventListener("click", () => openModal(p, "movie"));
        list.append(row);
      });

      modalCollection.replaceChildren(el("h3", "", `Seri / Koleksiyon: ${c.name || col.name}`), list);
      modalCollection.hidden = false;
    })
    .catch(() => {});
}

let trailerFocus = null;

function showTrailer(key) {
  const frame = document.createElement("iframe");
  frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1`;
  frame.title = "Fragman";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;

  trailerFocus = document.activeElement;
  els.trailerBox.replaceChildren(frame);
  els.trailerModal.hidden = false;
  document.body.classList.add("no-scroll");
  els.trailerClose.focus();
}

function closeTrailer() {
  if (els.trailerModal.hidden) return;
  els.trailerBox.replaceChildren(); // iframe kalkınca video durur
  els.trailerModal.hidden = true;
  syncScroll();
  const target = trailerFocus && document.contains(trailerFocus) ? trailerFocus : els.modalClose;
  if (!els.modal.hidden) target.focus();
}

els.trailerClose.addEventListener("click", closeTrailer);
els.trailerModal.addEventListener("click", (e) => {
  if (e.target === els.trailerModal) closeTrailer(); // oynatıcı dışına tıklama
});

function closeModal() {
  if (els.modal.hidden) return;
  els.modal.hidden = true;
  modalToken++; // bekleyen detay isteklerini geçersiz kıl
  closeTrailer();
  syncScroll();
  if (lastFocused) lastFocused.focus();
  onModalClosed(); // account.js: ana sayfa akışını tazele
}

els.modal.addEventListener("click", (e) => {
  if (e.target === els.modal) closeModal(); // modal dışına tıklama
});
els.modalClose.addEventListener("click", closeModal);

/* ---------- Hakkında / Teknolojiler modalı ---------- */

function openAbout() {
  lastFocused = document.activeElement;
  els.aboutModal.hidden = false;
  document.body.classList.add("no-scroll");
  els.aboutClose.focus();
}

function closeAbout() {
  if (els.aboutModal.hidden) return;
  els.aboutModal.hidden = true;
  syncScroll();
  if (lastFocused) lastFocused.focus();
}

els.aboutBtn.addEventListener("click", openAbout);
els.footerAbout.addEventListener("click", openAbout);
els.aboutClose.addEventListener("click", closeAbout);
els.aboutModal.addEventListener("click", (e) => {
  if (e.target === els.aboutModal) closeAbout(); // modal dışına tıklama
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!els.trailerModal.hidden) closeTrailer();
  else if (!authModal.hidden) closeAuth(); // account.js
  else if (!listEditModal.hidden) closeListEdit();
  else if (!listPickerModal.hidden) closePicker();
  else if (!profileModal.hidden) closeProfile();
  else if (closeUserMenu()) return;
  else if (!els.modal.hidden) closeModal();
  else if (!els.wizardModal.hidden) closeWizard();
  else closeAbout();
});

/* ---------- Ne İzlesem? sihirbazı ---------- */

// tv: null → TMDB dizi tür listesinde karşılığı yok
const WIZ_GENRES = [
  { name: "Aksiyon", movie: 28, tv: 10759 },
  { name: "Macera", movie: 12, tv: 10759 },
  { name: "Animasyon", movie: 16, tv: 16 },
  { name: "Komedi", movie: 35, tv: 35 },
  { name: "Suç", movie: 80, tv: 80 },
  { name: "Dram", movie: 18, tv: 18 },
  { name: "Aile", movie: 10751, tv: 10751 },
  { name: "Fantastik", movie: 14, tv: 10765 },
  { name: "Tarih", movie: 36, tv: null },
  { name: "Korku", movie: 27, tv: null },
  { name: "Gizem", movie: 9648, tv: 9648 },
  { name: "Romantik", movie: 10749, tv: null },
  { name: "Bilim Kurgu", movie: 878, tv: 10765 },
  { name: "Gerilim", movie: 53, tv: null },
  { name: "Savaş", movie: 10752, tv: 10768 },
  { name: "Western", movie: 37, tv: 37 },
];

// Hızlı kısayollar: ilgili türleri tek tıkla seçer
const WIZ_MODES = {
  "Kafa Dağıtmalık": ["Komedi", "Aile", "Animasyon"],
  "Gizem & Gerilim": ["Gizem", "Gerilim", "Suç"],
  "Bilim Kurgu & Fantastik": ["Bilim Kurgu", "Fantastik"],
  "Romantik & Dram": ["Romantik", "Dram"],
  "Aksiyon": ["Aksiyon", "Macera"],
};

const WIZ_STEPS = [
  { key: "type", q: "Film mi, dizi mi?", options: () => [["movie", "Film"], ["tv", "Dizi"]] },
  {
    key: "format", q: "Nasıl bir içerik?",
    options: (a) => a.type === "movie"
      ? [["single", "Tek Film"], ["series", "Film Serisi"]]
      : [["short", "Kısa Dizi (1-2 Sezon)"], ["long", "Uzun Dizi (3+ Sezon)"]],
  },
  { key: "genre", q: "Hangi türler ilgini çekiyor?" },
  { key: "rating", q: "Puan tercihin?", options: () => [["7.5", "7.5+ Yüksek Puanlı"], ["0", "Hepsi"]] },
];

// Discover bu ayrımı yapamaz; adayların detayına bakılarak süzülür
const FORMAT_TEST = {
  single: (d) => !d.belongs_to_collection,
  series: (d) => !!d.belongs_to_collection,
  short: (d) => d.number_of_seasons >= 1 && d.number_of_seasons <= 2,
  long: (d) => d.number_of_seasons >= 3,
};

const wiz = { step: 0, answers: {}, labels: {}, genres: new Set(), special: "", country: "", queue: [], page: 0, total: 99, seen: new Set() };

function openWizard() {
  lastFocused = document.activeElement;
  wiz.step = 0;
  wiz.answers = {};
  wiz.labels = {};
  wiz.genres = new Set(); wiz.special = ""; wiz.country = "";
  renderWizStep();
  els.wizardModal.hidden = false;
  document.body.classList.add("no-scroll");
  els.wizClose.focus();
}

function closeWizard() {
  if (els.wizardModal.hidden) return;
  els.wizardModal.hidden = true;
  syncScroll();
  if (lastFocused) lastFocused.focus();
}

function wizBtn(label, cls, onClick) {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function updateGenreCount() {
  const c = els.wizBody.querySelector(".wiz-count");
  if (c) c.textContent = wiz.genres.size ? `${wiz.genres.size} tür seçili` : "Tür seçilmedi (tümü aranır)";
}

function genrePicker() {
  const type = wiz.answers.type;
  const avail = WIZ_GENRES.filter((g) => g[type] != null);
  const names = new Set(avail.map((g) => g.name));
  const box = el("div");

  const modes = el("div", "wiz-chips");
  Object.entries(WIZ_MODES).forEach(([label, list]) => {
    modes.append(wizBtn(label, "chip chip-mode", () => {
      wiz.genres = new Set(list.filter((n) => names.has(n)));
      renderWizStep();
    }));
  });

  const grid = el("div", "wiz-chips");
  avail.forEach((g) => {
    const chip = wizBtn(g.name, "chip", () => {
      if (wiz.genres.has(g.name)) wiz.genres.delete(g.name); else wiz.genres.add(g.name);
      const on = wiz.genres.has(g.name);
      chip.classList.toggle("is-on", on);
      chip.setAttribute("aria-pressed", String(on));
      updateGenreCount();
    });
    const on = wiz.genres.has(g.name);
    chip.classList.toggle("is-on", on);
    chip.setAttribute("aria-pressed", String(on));
    grid.append(chip);
  });

  // Özel kategoriler: tek seçimlik (Anime / Asya), Asya için ülke alt seçimi
  const specials = el("div", "wiz-chips");
  SPECIALS[type].forEach((s) => {
    const on = wiz.special === s.key;
    const chip = wizBtn(s.label, "chip" + (on ? " is-on" : ""), () => {
      wiz.special = on ? "" : s.key;
      wiz.country = !on && s.asia ? DEFAULT_COUNTRY : "";
      renderWizStep();
    });
    chip.setAttribute("aria-pressed", String(on));
    specials.append(chip);
  });

  box.append(el("p", "wiz-sub", "Özel kategoriler (isteğe bağlı)"), specials);

  const active = getSpecial(type, "x:" + wiz.special);
  if (active && active.asia) {
    const countries = el("div", "wiz-chips");
    Object.entries(ASIA_LABELS).forEach(([code, label]) => {
      const on = wiz.country === code;
      const chip = wizBtn(label, "chip" + (on ? " is-on" : ""), () => { wiz.country = code; renderWizStep(); });
      chip.setAttribute("aria-pressed", String(on));
      countries.append(chip);
    });
    box.append(el("p", "wiz-sub", "Ülke"), countries);
  }

  box.append(el("p", "wiz-sub", "Hızlı modlar"), modes,
    el("p", "wiz-sub", "Türler (istediğin kadar seç, tekrar tıklayarak kaldır)"), grid);
  if (type === "tv") {
    box.append(el("p", "wiz-hint", "Korku, Romantik, Gerilim ve Tarih, TMDB'de dizi türü olarak bulunmadığı için burada yer almıyor."));
  }
  return box;
}

function renderWizStep() {
  const step = WIZ_STEPS[wiz.step];
  els.wizProgress.textContent = `Adım ${wiz.step + 1} / ${WIZ_STEPS.length}`;
  els.wizTitle.textContent = step.q;
  els.wizBack.hidden = true; // geri butonu alt satırda

  const wrap = el("div");

  // Önceki seçimlerin özeti
  if (wiz.step > 0) {
    const sum = el("div", "wiz-summary");
    ["type", "format"].forEach((k) => wiz.labels[k] && wiz.step > WIZ_STEPS.findIndex((s) => s.key === k) && sum.append(el("span", "tag", wiz.labels[k])));
    if (step.key === "rating") {
      const sp = getSpecial(wiz.answers.type, "x:" + wiz.special);
      if (sp) sum.append(el("span", "tag", sp.label + (sp.asia ? ` · ${ASIA_LABELS[wiz.country]}` : "")));
      sum.append(el("span", "tag", wiz.genres.size ? [...wiz.genres].join(", ") : "Tüm türler"));
    }
    wrap.append(sum);
  }

  if (step.key === "genre") {
    wrap.append(genrePicker());
  } else {
    const box = el("div", "wiz-options");
    step.options(wiz.answers).forEach(([value, label]) => {
      box.append(wizBtn(label, "wiz-opt", () => {
        if (step.key === "type") { // film/dizi değişince eski seçimler sıfırlanır
          wiz.answers = {};
          wiz.labels = {};
          wiz.genres = new Set(); wiz.special = ""; wiz.country = "";
        }
        wiz.answers[step.key] = value;
        wiz.labels[step.key] = label;
        if (wiz.step < WIZ_STEPS.length - 1) {
          wiz.step++;
          renderWizStep();
        } else {
          wiz.queue = [];
          wiz.seen = new Set();
          wiz.total = 99;
          wiz.page = Math.floor(Math.random() * 3); // her seferinde farklı başlangıç
          recommend();
        }
      }));
    });
    wrap.append(box);
  }

  if (wiz.step > 0) {
    const row = el("div", "wiz-footer");
    row.append(wizBtn("← Geri", "btn", () => { wiz.step--; renderWizStep(); }));
    if (step.key === "genre") {
      row.append(el("span", "wiz-count"));
      row.append(wizBtn("Temizle", "btn", () => { wiz.genres.clear(); wiz.special = ""; wiz.country = ""; renderWizStep(); }));
      row.append(wizBtn("Devam →", "btn btn-primary", () => { wiz.step++; renderWizStep(); }));
    }
    wrap.append(row);
  }

  els.wizBody.replaceChildren(wrap);
  updateGenreCount();
}

async function fillQueue() {
  const a = wiz.answers;
  const test = FORMAT_TEST[a.format];
  const maxPage = a.format === "long" || a.format === "series" ? 10 : 6; // dar formatlarda daha derine bak
  const ids = [...new Set([...wiz.genres].map((n) => WIZ_GENRES.find((g) => g.name === n)[a.type]))];

  const special = getSpecial(a.type, "x:" + wiz.special);
  const minVotes = special ? 50 : (a.type === "movie" ? 300 : 150); // bölgesel içerikte oy sayısı düşük

  while (wiz.queue.length < 3 && wiz.page < Math.min(maxPage, wiz.total)) {
    wiz.page++;
    let params = `&sort_by=popularity.desc&vote_count.gte=${minVotes}&page=${wiz.page}`;
    params += specialParams(a.type, special, wiz.country);
    // Anime zaten with_genres=16 kullanır; seçilen türler sonuçlar üzerinde süzülür
    if (ids.length && !(special && special.anime)) params += `&with_genres=${encodeURIComponent(ids.join("|"))}`; // herhangi biri
    if (a.rating !== "0") params += `&vote_average.gte=${a.rating}`;

    const data = await tmdb(`/discover/${a.type}`, params);
    wiz.total = data.total_pages || 1;

    const fresh = (data.results || [])
      .filter((r) => !wiz.seen.has(r.id))
      .filter((r) => !(special && special.anime && ids.length) || (r.genre_ids || []).some((g) => ids.includes(g)))
      .slice(0, 15);
    fresh.forEach((r) => wiz.seen.add(r.id));

    const details = await Promise.all(fresh.map((r) => tmdb(`/${a.type}/${r.id}`).catch(() => null)));
    details.filter((d) => d && test(d)).forEach((d) => {
      d.media_type = a.type;
      wiz.queue.push(d);
    });
  }
}

async function recommend() {
  els.wizTitle.textContent = "Senin için seçtiklerim";
  els.wizProgress.textContent = "";
  els.wizBack.hidden = true;
  els.wizBody.replaceChildren(el("div", "spinner"), el("p", "wiz-msg", "Öneriler hazırlanıyor..."));

  try {
    if (isKeyMissing()) throw new Error("key");
    await fillQueue();
  } catch (err) {
    els.wizBody.replaceChildren(el("p", "wiz-msg", "Öneriler alınamadı. API anahtarını ve bağlantını kontrol edip tekrar dene."));
    return;
  }

  const picks = wiz.queue.splice(0, 3);
  const wrap = el("div");

  if (picks.length) {
    const grid = el("div", "wiz-results");
    picks.forEach((p) => grid.append(buildCard(p, wiz.answers.type)));
    wrap.append(grid);
  } else {
    const hint = wiz.answers.rating !== "0" ? " Puanı “Hepsi” yapmayı veya daha az tür seçmeyi dene." : " Farklı türler seçmeyi dene.";
    wrap.append(el("p", "wiz-msg", "Bu seçimlere uygun başka içerik bulunamadı." + hint));
  }

  const actions = el("div", "wiz-actions");
  if (picks.length) actions.append(wizBtn("Başka Öner", "btn btn-primary", recommend));
  actions.append(wizBtn("Baştan Başla", "btn", () => {
    wiz.step = 0;
    wiz.answers = {};
    wiz.labels = {};
    wiz.genres = new Set(); wiz.special = ""; wiz.country = "";
    renderWizStep();
  }));
  wrap.append(actions);

  els.wizBody.replaceChildren(wrap);
}

els.wizBtn.addEventListener("click", openWizard);
els.wizClose.addEventListener("click", closeWizard);
els.wizBack.addEventListener("click", () => {
  if (wiz.step > 0) {
    wiz.step--;
    renderWizStep();
  }
});
els.wizardModal.addEventListener("click", (e) => {
  if (e.target === els.wizardModal) closeWizard();
});

/* Başlangıç account.js dosyasının sonunda: önce oturum durumu okunur, ardından ana sayfa açılır */
