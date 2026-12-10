"use strict";
/* Gelombang PWA. Same catalogue rules as the Android app: radio-browser.info stations for
   Indonesia, folded into regions and genres a listener can pick from in one tap. */

const MIRRORS = [
  "https://de1.api.radio-browser.info",
  "https://de2.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
];
const QUERY = "/json/stations/search?countrycode=ID&hidebroken=true&order=clickcount&reverse=true&limit=600";
const TILE_COLORS = ["#E0401F", "#1C6E53", "#9C2A12", "#0E4434"];
const MAX_RETRIES = 4;
const MAX_HOPS = 3;                 // stations tried in a row after the chosen one fails
const STALL_MS = 20000;             // stuck "connecting" this long counts as a failure
const LIVE_EDGE_AFTER_MS = 30000;

const REGIONS = [
  ["JAKARTA", "Jakarta", ["jakarta", "depok", "bekasi", "tangerang", "bogor"]],
  ["JAWA_BARAT", "Jawa Barat", ["jawa barat", "west java", "bandung", "cirebon", "tasik", "sukabumi", "garut", "karawang", "banten", "serang"]],
  ["JAWA_TENGAH", "Jawa Tengah & DIY", ["jawa tengah", "central java", "yogya", "jogja", "solo", "surakarta", "semarang", "tegal", "purwokerto", "klaten", "magelang", "pekalongan", "kudus", "banyumas", "cilacap"]],
  ["JAWA_TIMUR", "Jawa Timur", ["jawa timur", "east java", "surabaya", "malang", "banyuwangi", "lumajang", "tuban", "kediri", "jember", "madiun", "madura", "gresik", "sidoarjo"]],
  ["BALI_NUSRA", "Bali & Nusa Tenggara", ["bali", "denpasar", "nusa tenggara", "lombok", "mataram", "kupang", "ntb", "ntt"]],
  ["SUMATRA", "Sumatra", ["sumatra", "sumatera", "medan", "aceh", "padang", "palembang", "lampung", "riau", "batam", "jambi", "bengkulu", "bangka", "belitung", "pekanbaru"]],
  ["KALIMANTAN", "Kalimantan", ["kalimantan", "balikpapan", "samarinda", "pontianak", "banjarmasin", "palangka", "tarakan"]],
  ["SULAWESI_TIMUR", "Sulawesi, Maluku & Papua", ["sulawesi", "makassar", "manado", "parepare", "palu", "kendari", "gorontalo", "maluku", "ambon", "papua", "jayapura", "sorong"]],
  ["NASIONAL", "Nasional & lainnya", []],
];
const GENRES = [
  ["POP", "Pop & Hits", ["pop", "hits", "top 40", "top40", "contemporary", "chr", "music"]],
  ["DANGDUT", "Dangdut & Koplo", ["dangdut", "koplo", "campursari", "melayu"]],
  ["BERITA", "Berita & Talk", ["news", "berita", "talk", "information", "informasi", "sport"]],
  ["RELIGI", "Religi", ["islam", "religi", "religious", "quran", "dakwah", "sunnah", "salaf", "kristen", "christian", "gospel", "rohani", "muslim"]],
  ["ROCK", "Rock & Metal", ["rock", "metal", "punk", "alternative", "indie"]],
  ["SANTAI", "Jazz & Santai", ["jazz", "easy listening", "smooth", "adult contemporary", "oldies", "80s", "90s", "70s", "classic", "lounge", "chill"]],
  ["ASIA", "K-Pop & Asia", ["k-pop", "kpop", "j-pop", "jpop", "anime", "j-rock", "korea", "mandarin", "c-pop"]],
  ["BUDAYA", "Budaya & Lokal", ["culture", "budaya", "local music", "traditional", "gamelan", "keroncong", "sunda", "jawa", "folk"]],
];
const regionLabel = Object.fromEntries(REGIONS.map(([k, l]) => [k, l]));
const genreLabel = Object.fromEntries(GENRES.map(([k, l]) => [k, l]));

function classifyRegion(state, name) {
  const s = state.toLowerCase(), n = name.toLowerCase();
  for (const [k, , keys] of REGIONS) if (keys.some((x) => s.includes(x))) return k;
  for (const [k, , keys] of REGIONS) if (keys.some((x) => n.includes(x))) return k;
  return "NASIONAL";
}
function classifyGenres(tags, name) {
  const hay = tags.toLowerCase() + " " + name.toLowerCase();
  return GENRES.filter(([, , keys]) => keys.some((x) => hay.includes(x))).map(([k]) => k);
}

function parseStations(rows) {
  const seen = new Set();
  return rows
    .map((o) => {
      const url = o.url_resolved || o.url || "";
      const name = (o.name || "").trim().replace(/\s+/g, " ");
      // An https page cannot play http audio (mixed content), so http-only streams are left out.
      if (!url.startsWith("https://") || !name) return null;
      return {
        id: o.stationuuid,
        name,
        url,
        logo: (o.favicon || "").startsWith("https://") ? o.favicon : null,
        region: classifyRegion(o.state || "", name),
        place: o.state || "",
        genres: classifyGenres(o.tags || "", name),
        bitrate: o.bitrate || 0,
        hls: !!o.hls,
        pop: (o.clickcount || 0) + (o.votes || 0),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.pop - a.pop)
    .filter((s) => !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()));
}

const subtitle = (s) =>
  [s.region !== "NASIONAL" ? regionLabel[s.region] : null, s.genres[0] ? genreLabel[s.genres[0]] : null, s.bitrate ? `${s.bitrate} kbps` : null]
    .filter(Boolean).join(" · ") || "Indonesia";
const isSaver = (s) => s.bitrate > 0 && s.bitrate <= 64;
function matches(s, q) {
  q = q.trim().toLowerCase();
  if (!q) return true;
  return s.name.toLowerCase().includes(q) || regionLabel[s.region].toLowerCase().includes(q) ||
    s.place.toLowerCase().includes(q) ||
    s.genres.some((g) => genreLabel[g].toLowerCase().includes(q) || GENRES.find((x) => x[0] === g)[2].some((k) => k.startsWith(q)));
}
function tileColor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return TILE_COLORS[Math.abs(h) % TILE_COLORS.length];
}
function initials(name) {
  const skip = new Set(["radio", "fm", "am", "the", "streaming", "online", "rri"]);
  const words = name.split(/[\s\-_.]+/).filter(Boolean);
  const useful = words.filter((w) => !skip.has(w.toLowerCase()));
  return (useful.length ? useful : words).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

/* ---------- Storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem("gel." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("gel." + k, JSON.stringify(v)); } catch { /* storage full or private mode */ } },
};

/* ---------- State ---------- */
const state = {
  catalog: { kind: "loading" },       // loading | ready | failed
  stations: [],
  fromCache: false,
  filters: { q: "", region: null, genre: null, fav: false, saver: false },
  favs: store.get("favs", []),
  recents: store.get("recents", []),
  theme: store.get("theme", "system"),
  queue: [],
  index: -1,
  playing: false,
  buffering: false,
  error: null,
  retries: 0,
  pausedAt: 0,
  everPlayed: false,   // the current station produced sound at least once
  waitingNet: false,   // offline: reconnect when the network returns
  hops: 0,
  tried: new Set(),
  notice: null,        // "X tidak bisa diputar. Pindah ke Y."
  song: null,          // song title from the Gelombang server
  sync: store.get("sync", null),   // { code, base, at, err }
  usage: store.get("usage", { day: "", dayBytes: 0, month: "", monthBytes: 0 }),
};
const byId = (id) => state.stations.find((s) => s.id === id);
const current = () => state.queue[state.index] || null;
const filtersActive = () => { const f = state.filters; return !!(f.q.trim() || f.region || f.genre || f.fav || f.saver); };

/* ---------- Catalogue ---------- */
async function fetchCatalog() {
  const order = [...MIRRORS].sort(() => Math.random() - 0.5);
  let last;
  for (const base of order) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(base + QUERY, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { last = e; }
  }
  throw last || new Error("no mirror");
}

async function loadCatalog() {
  const cached = store.get("stations", null);
  if (cached && cached.length && state.catalog.kind !== "ready") {
    state.stations = cached; state.fromCache = true; state.catalog = { kind: "ready" };
    render();
  } else if (state.catalog.kind !== "ready") {
    state.catalog = { kind: "loading" }; render();
  }
  try {
    const fresh = parseStations(await fetchCatalog());
    if (!fresh.length) throw new Error("empty");
    state.stations = fresh; state.fromCache = false; state.catalog = { kind: "ready" };
    store.set("stations", fresh);
  } catch {
    if (state.catalog.kind !== "ready") state.catalog = { kind: "failed" };
  }
  render();
}

/* ---------- DOM helpers ---------- */
const $ = (id) => document.getElementById(id);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#" + name);
  svg.append(use);
  return svg;
}
const bars = () => el("span", { class: "bars", "aria-hidden": "true" }, el("i"), el("i"), el("i"));

/** Palette tile with initials and broadcast arcs; the station logo covers it once loaded. */
function art(s, size) {
  const a = el("span", { class: "art", style: `--c:${tileColor(s.id)}` }, el("span", { class: "ini", "aria-hidden": "true" }, initials(s.name)));
  a.append(icon("arcs"));
  if (s.logo) {
    const img = el("img", { src: s.logo, alt: "", width: size, height: size, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    // Tiny favicons look like mush; keep the tile instead.
    img.addEventListener("load", () => { if (img.naturalWidth < 64) img.remove(); });
    a.append(img);
  }
  return a;
}

/* ---------- Rendering ---------- */
function visibleStations() {
  const f = state.filters;
  return state.stations.filter((s) =>
    matches(s, f.q) && (!f.region || s.region === f.region) && (!f.genre || s.genres.includes(f.genre)) &&
    (!f.fav || state.favs.includes(s.id)) && (!f.saver || isSaver(s)));
}

function renderChips() {
  const f = state.filters;
  $("f-fav").setAttribute("aria-pressed", String(f.fav));
  $("f-saver").setAttribute("aria-pressed", String(f.saver));
  $("f-reset").hidden = !filtersActive();

  const used = (key, pick) => state.stations.some((s) => pick(s) === key || (Array.isArray(pick(s)) && pick(s).includes(key)));
  const regionRow = $("regions"), genreRow = $("genres");
  regionRow.replaceChildren(...REGIONS.filter(([k]) => used(k, (s) => s.region)).map(([k, l]) =>
    el("button", { type: "button", class: "chip", "aria-pressed": String(f.region === k), "data-region": k,
      onclick: () => { state.filters.region = f.region === k ? null : k; render(); } }, l)));
  genreRow.replaceChildren(...GENRES.filter(([k]) => used(k, (s) => s.genres)).map(([k, l]) =>
    el("button", { type: "button", class: "chip", "aria-pressed": String(f.genre === k), "data-genre": k,
      onclick: () => { state.filters.genre = f.genre === k ? null : k; render(); } }, l)));
  $("lbl-region").hidden = regionRow.hidden = !regionRow.children.length;
  $("lbl-genre").hidden = genreRow.hidden = !genreRow.children.length;
  requestAnimationFrame(() => { edges(regionRow); edges(genreRow); });
}

/* Side-scrolling rows: mark which edges still hide content, so the CSS fade shows there is more to swipe. */
function edges(row) {
  const max = row.scrollWidth - row.clientWidth;
  row.classList.toggle("more-l", max > 2 && row.scrollLeft > 2);
  row.classList.toggle("more-r", max > 2 && row.scrollLeft < max - 2);
}
function sideScroll(row) {
  row.addEventListener("scroll", () => edges(row), { passive: true });
  // A mouse wheel scrolls vertically; turn it sideways while the pointer is over a row that can still move.
  row.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const max = row.scrollWidth - row.clientWidth;
    if (max <= 0 || (e.deltaY < 0 && row.scrollLeft <= 0) || (e.deltaY > 0 && row.scrollLeft >= max)) return;
    e.preventDefault(); row.scrollLeft += e.deltaY;
  }, { passive: false });
}

function renderRecents() {
  const list = state.recents.map(byId).filter(Boolean);
  const show = state.catalog.kind === "ready" && !filtersActive() && list.length > 0;
  $("recents").hidden = !show;
  if (!show) return;
  const cur = current();
  $("carousel").replaceChildren(...list.map((s) => {
    const a = art(s, 116);
    if (cur && cur.id === s.id) a.append(el("span", { class: "onair" + (state.playing ? " playing" : "") }, bars()));
    return el("button", { type: "button", class: "card", "aria-label": `Putar ${s.name}`, onclick: () => play(s, list) },
      a, el("span", { class: "card-name", "aria-hidden": "true" }, s.name));
  }));
  requestAnimationFrame(() => edges($("carousel")));
}

function renderList() {
  const status = $("status"), list = $("list");
  const k = state.catalog.kind;
  $("tagline").textContent = k === "ready"
    ? `${state.stations.length} stasiun radio Indonesia` : "Radio Indonesia di iPhone dan Android";

  if (k === "loading") {
    $("list-count").textContent = "";
    list.replaceChildren();
    status.replaceChildren(el("div", { class: "loading", role: "status" }, el("span", { class: "spinner", "aria-hidden": "true" }),
      el("span", {}, "Memuat daftar stasiun radio Indonesia…")));
    return;
  }
  if (k === "failed") {
    $("list-count").textContent = "";
    list.replaceChildren();
    status.replaceChildren(el("div", { class: "state" },
      el("h3", {}, "Belum tersambung"),
      el("p", {}, "Daftar stasiun tidak bisa dimuat. Periksa koneksi internet, lalu coba lagi."),
      el("button", { type: "button", class: "btn", id: "retry", onclick: loadCatalog }, icon("i-refresh"), "Muat ulang daftar")));
    return;
  }

  const f = state.filters;
  const vis = visibleStations();
  $("list-title").textContent = f.fav ? "Favoritmu" : filtersActive() ? "Hasil" : "Paling banyak didengar";
  $("list-count").textContent = `${vis.length} stasiun`;

  const notices = [];
  if (state.fromCache) notices.push(el("p", { class: "notice" }, "Menampilkan daftar tersimpan. Daftar terbaru dimuat saat internet tersedia."));
  if (!vis.length) {
    const onlyFav = f.fav && !f.q.trim() && !f.region && !f.genre && !f.saver;
    const [title, body] = onlyFav
      ? ["Belum ada favorit", "Ketuk ikon hati di samping stasiun untuk menyimpannya di sini."]
      : f.q.trim()
        ? ["Tidak ada yang cocok", `Tidak ada stasiun untuk "${f.q.trim()}" dengan filter ini.`]
        : ["Tidak ada stasiun", "Kombinasi filter ini tidak punya stasiun."];
    notices.push(el("div", { class: "state", id: "empty" }, el("h3", {}, title), el("p", {}, body),
      el("button", { type: "button", class: "btn outline", onclick: clearFilters }, "Tampilkan semua stasiun")));
  }
  status.replaceChildren(...notices);

  const cur = current();
  const frag = document.createDocumentFragment();
  for (const s of vis) {
    const isCur = cur && cur.id === s.id;
    const fav = state.favs.includes(s.id);
    frag.append(el("li", { class: isCur ? "current" + (state.playing ? " playing" : "") : null, "data-id": s.id },
      el("button", { type: "button", class: "row", "aria-label": `${isCur && state.playing ? "Jeda" : "Putar"} ${s.name}, ${subtitle(s)}`,
        onclick: () => play(s, vis) },
        art(s, 56),
        el("span", { class: "row-text", "aria-hidden": "true" }, el("span", { class: "row-name", style: "display:block" }, s.name),
          el("span", { class: "row-sub", style: "display:block" }, subtitle(s))),
        isCur ? bars() : null),
      el("button", { type: "button", class: "icon-btn fav", "aria-pressed": String(fav),
        "aria-label": `${s.name} di favorit`, onclick: () => toggleFav(s.id) }, icon(fav ? "i-heart" : "i-heart-o"))));
  }
  list.replaceChildren(frag);
}

function renderPlayer() {
  const s = current();
  const bar = $("player");
  bar.hidden = !s;
  document.body.classList.toggle("has-player", !!s);
  if (!s) return;
  bar.classList.toggle("playing", state.playing);
  $("p-art").replaceWith(Object.assign(art(s, 52), { id: "p-art" }));
  // With a song title from the server: title = song, subtitle = station.
  $("p-title").textContent = state.song || s.name;
  const sub = $("p-sub");
  sub.textContent = state.error || state.notice || (state.song ? s.name : subtitle(s));
  sub.classList.toggle("err", !!(state.error || state.notice));
  $("p-state").textContent = state.error ? "Terputus" : state.buffering ? "Menyambung…" : state.playing ? "Mengudara" : "Dijeda";
  const play = $("p-play");
  const [ic, label] = state.error ? ["i-refresh", "Coba sambungkan lagi"] : state.playing ? ["i-pause", "Jeda"] : ["i-play", "Putar"];
  play.replaceChildren(icon(ic));
  play.setAttribute("aria-label", label);
  play.classList.toggle("buffering", state.buffering && !state.error);
  $("p-prev").disabled = state.index <= 0;
  $("p-next").disabled = state.index >= state.queue.length - 1;
  const fav = state.favs.includes(s.id);
  const pf = $("p-fav");
  pf.setAttribute("aria-pressed", String(fav));
  pf.setAttribute("aria-label", fav ? "Hapus dari favorit" : "Simpan ke favorit");
  pf.replaceChildren(icon(fav ? "i-heart" : "i-heart-o"));
}

function renderTheme() {
  const root = document.documentElement;
  if (state.theme === "system") root.removeAttribute("data-theme"); else root.dataset.theme = state.theme;
  const label = { system: "ikuti sistem", light: "terang", dark: "gelap" }[state.theme];
  $("theme").setAttribute("aria-label", `Tema: ${label}. Ketuk untuk mengganti`);
  const dark = state.theme === "dark" || (state.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute("content", dark ? "#17130F" : "#FBF5EC");
    m.removeAttribute("media");
  });
}

function render() {
  renderUsage();
  renderChips();
  renderRecents();
  renderList();
  renderPlayer();
}

/* ---------- Actions ---------- */
function clearFilters() {
  state.filters = { q: "", region: null, genre: null, fav: false, saver: false };
  $("q").value = "";
  $("q-clear").hidden = true;
  render();
}
function toggleFav(id) {
  state.favs = state.favs.includes(id) ? state.favs.filter((x) => x !== id) : [id, ...state.favs];
  store.set("favs", state.favs);
  render();
  queueSync();
}
function markPlayed(s) {
  state.recents = [s.id, ...state.recents.filter((x) => x !== s.id)].slice(0, 12);
  store.set("recents", state.recents);
  // radio-browser asks clients to report plays so its popularity order stays meaningful.
  fetch(`${MIRRORS[0]}/json/url/${s.id}`).catch(() => {});
}

/* ---------- Playback ---------- */
const audio = () => $("audio");
let retryTimer = null;

function play(s, list) {
  const cur = current();
  if (cur && cur.id === s.id) { togglePlay(); return; }
  const q = (list && list.length ? list : [s]).slice(0, 80);
  state.queue = q.some((x) => x.id === s.id) ? q : [s, ...q];
  state.index = state.queue.findIndex((x) => x.id === s.id);
  start();
}

function start(opts = {}) {
  const s = current();
  if (!s) return;
  clearTimeout(retryTimer); clearTimeout(stallTimer); clearTimeout(songTimer);
  if (!opts.fallback) { state.hops = 0; state.tried = new Set(); setNotice(null); }
  state.tried.add(s.id);
  state.error = null; state.retries = 0; state.pausedAt = 0; state.buffering = true;
  state.everPlayed = false; state.waitingNet = false; state.song = null;
  const a = audio();
  countUsage();
  a.src = s.url;
  lastPos = 0;
  a.play().catch(onPlayFailed);
  markPlayed(s);
  updateMediaSession();
  render();
}

function onPlayFailed(e) {
  if (e && e.name === "NotAllowedError") { state.buffering = false; state.playing = false; render(); }
}

function togglePlay() {
  const a = audio();
  if (state.error) { start(); return; }
  if (!a.paused) { a.pause(); return; }
  // A radio paused for a while should come back live, not replay a stale buffer.
  if (state.pausedAt && Date.now() - state.pausedAt > LIVE_EDGE_AFTER_MS) { start(); return; }
  a.play().catch(onPlayFailed);
}
function next() { if (state.index < state.queue.length - 1) { state.index++; start(); } }
function previous() { if (state.index > 0) { state.index--; start(); } }

function bindAudio() {
  const a = audio();
  a.addEventListener("playing", () => {
    clearTimeout(stallTimer);
    state.playing = true; state.buffering = false; state.error = null; state.retries = 0; state.everPlayed = true; state.waitingNet = false;
    render(); setPlaybackState(); updateMediaSession();
    scheduleSong(1500);
  });
  a.addEventListener("pause", () => { countUsage(); clearTimeout(songTimer); state.playing = false; state.pausedAt = Date.now(); render(); setPlaybackState(); });
  a.addEventListener("waiting", () => { state.buffering = true; watchStall(); render(); });
  a.addEventListener("stalled", () => { if (!a.paused) { state.buffering = true; watchStall(); render(); } });
  a.addEventListener("error", () => { if (current() && a.getAttribute("src")) handleFailure(); });
}

/* Some streams hang without ever firing "error"; treat a long silent "connecting" as a failure. */
let stallTimer = null;
function watchStall() {
  clearTimeout(stallTimer);
  stallTimer = setTimeout(() => { if (state.buffering && !audio().paused) handleFailure(); }, STALL_MS);
}

function reconnect() {
  const s = current();
  if (!s) return;
  const a = audio();
  countUsage();
  a.src = s.url;
  lastPos = 0;
  a.play().catch(onPlayFailed);
}

/**
 * Offline: wait for the network and resume by itself.
 * Dropped while playing: retry with backoff (2, 4, 8, 16 s), since that is usually the signal.
 * Never started: the station is probably down, so after one retry move to a similar station.
 */
function handleFailure() {
  const s = current();
  if (!s) return;
  clearTimeout(retryTimer); clearTimeout(stallTimer);
  if (!navigator.onLine) {
    state.waitingNet = true; state.buffering = false; state.playing = false;
    state.error = "Sinyal terputus. Gelombang menyambung lagi sendiri saat internet kembali.";
    render();
    return;
  }
  const limit = state.everPlayed ? MAX_RETRIES : 1;
  if (state.retries < limit) {
    const delay = 2000 * 2 ** state.retries++;
    state.buffering = true; render();
    retryTimer = setTimeout(reconnect, delay);
    return;
  }
  if (switchToAlternative(s)) return;
  state.buffering = false; state.playing = false;
  state.error = "Stasiun ini sedang tidak bisa diputar. Coba stasiun lain.";
  render();
}

/** A station sharing the first genre (then the region) that has not failed yet, most popular first. */
function alternativeTo(s) {
  const g = s.genres[0];
  const score = (x) => (g && x.genres.includes(g) ? 2 : 0) + (s.region !== "NASIONAL" && x.region === s.region ? 1 : 0);
  let best = null, bestScore = -1;
  for (const x of state.stations) {
    if (state.tried.has(x.id)) continue;
    const sc = score(x);
    if (sc > bestScore) { best = x; bestScore = sc; if (sc === 3) break; }
  }
  return best;
}

function switchToAlternative(s) {
  if (state.hops >= MAX_HOPS) return false;
  const alt = alternativeTo(s);
  if (!alt) return false;
  state.hops++;
  state.queue.splice(state.index + 1, 0, alt);
  state.index++;
  const g = s.genres.find((x) => alt.genres.includes(x));
  setNotice(`${s.name} tidak bisa diputar. Pindah ke ${alt.name}${g ? `, sesama ${genreLabel[g]}` : ""}.`);
  start({ fallback: true });
  return true;
}

let noticeTimer = null;
function setNotice(text) {
  clearTimeout(noticeTimer);
  state.notice = text;
  if (text) {
    $("announce").textContent = text;
    noticeTimer = setTimeout(() => { state.notice = null; renderPlayer(); }, 12000);
  }
}

/* ---------- Song titles (needs the Gelombang server) ---------- */
let songTimer = null;
function scheduleSong(delay) { clearTimeout(songTimer); songTimer = setTimeout(fetchSong, delay); }
async function fetchSong() {
  const s = current(), api = apiBase();
  if (!s || !api || !state.playing || s.hls) return;
  try {
    const r = await fetch(`${api}/api/now?url=${encodeURIComponent(s.url)}`);
    if (r.ok) {
      const title = (await r.json()).title || null;
      if (current() === s && title !== state.song) { state.song = title; renderPlayer(); updateMediaSession(); }
    }
  } catch { /* server unreachable: keep showing the station */ }
  // Fewer checks while the screen is off; the lock screen still gets the new title.
  if (current() === s && state.playing) scheduleSong(document.hidden ? 45000 : 20000);
}

/* ---------- Data usage (estimate: bitrate x time actually played) ---------- */
let lastPos = null;
function countUsage() {
  const a = audio(), s = current();
  const pos = a.currentTime || 0;
  if (s && lastPos != null && pos > lastPos && pos - lastPos < 3600) {
    const bytes = ((s.bitrate || 128) * 1000 / 8) * (pos - lastPos);
    const day = new Date().toLocaleDateString("sv"); // YYYY-MM-DD in local time
    const u = state.usage;
    if (u.month !== day.slice(0, 7)) { u.month = day.slice(0, 7); u.monthBytes = 0; }
    if (u.day !== day) { u.day = day; u.dayBytes = 0; }
    u.dayBytes += bytes; u.monthBytes += bytes;
    store.set("usage", u);
    renderUsage();
  }
  lastPos = pos;
}
function fmtBytes(b) {
  const mb = b / 1048576;
  if (mb < 1) return "di bawah 1 MB";
  if (mb < 1000) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1).replace(".", ",")} GB`;
}
function renderUsage() {
  const u = state.usage, day = new Date().toLocaleDateString("sv");
  const today = u.day === day ? u.dayBytes : 0, month = u.month === day.slice(0, 7) ? u.monthBytes : 0;
  const box = $("usage");
  box.hidden = month < 1;
  if (box.hidden) return;
  $("usage-day").textContent = fmtBytes(today);
  $("usage-month").textContent = fmtBytes(month);
}

/* ---------- Gelombang server (song titles and favourite sync) ---------- */
// On the VPS the server answers on the same address; elsewhere (GitHub Pages) the listener fills it in.
function apiBase() {
  const saved = store.get("api", "");
  if (saved) return saved;
  return /github\.io$|^localhost$|^127\./.test(location.hostname) ? "" : location.origin;
}
async function api(path, opts = {}) {
  const base = apiBase();
  if (!base) throw new Error("no-server");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(base + path, { ...opts, signal: ctl.signal,
      headers: opts.body ? { "Content-Type": "application/json" } : undefined });
    if (r.status === 404) throw new Error("not-found");
    if (!r.ok) throw new Error("http");
    return await r.json();
  } finally { clearTimeout(t); }
}

/* ---------- Favourite sync ---------- */
/**
 * Three-way merge against what both sides last agreed on: hearts added here are kept,
 * hearts removed here are dropped, and everything else follows the other devices.
 */
function mergeFavs(base, local, remote) {
  const added = local.filter((x) => !base.includes(x));
  const removed = new Set(base.filter((x) => !local.includes(x)));
  return [...added, ...remote.filter((x) => !added.includes(x) && !removed.has(x))];
}
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function saveSync() { store.set("sync", state.sync); }

let syncing = null, syncTimer = null;
function queueSync() { clearTimeout(syncTimer); if (state.sync) syncTimer = setTimeout(syncNow, 1500); }
function syncNow() {
  if (!state.sync || !apiBase()) return Promise.resolve();
  if (syncing) return syncing.then(() => syncNow());
  syncing = (async () => {
    const sync = state.sync;
    try {
      const remote = await api(`/api/sync/${sync.code}`);
      let favs = mergeFavs(sync.base || [], state.favs, remote.favs);
      if (!sameList(favs, remote.favs)) favs = (await api(`/api/sync/${sync.code}`, { method: "PUT", body: JSON.stringify({ favs }) })).favs;
      if (state.sync !== sync) return;
      if (!sameList(favs, state.favs)) { state.favs = favs; store.set("favs", favs); render(); }
      Object.assign(sync, { base: favs, at: Date.now(), err: null });
    } catch (e) {
      if (state.sync !== sync) return;
      sync.err = e.message === "not-found" ? "Kode ini tidak ada lagi di server. Buat kode baru atau masukkan kode lain."
        : "Server Gelombang tidak bisa dihubungi. Favorit disinkronkan lagi nanti.";
    }
    saveSync();
    renderSync();
  })().finally(() => { syncing = null; });
  return syncing;
}

async function createCode() {
  const data = await api("/api/sync", { method: "POST", body: JSON.stringify({ favs: state.favs }) });
  state.sync = { code: data.code, base: data.favs, at: Date.now(), err: null };
  saveSync();
}
async function joinCode(raw) {
  const code = raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (code.length !== 10) throw new Error("format");
  const pretty = code.slice(0, 5) + "-" + code.slice(5);
  await api(`/api/sync/${pretty}`);
  // Empty base: favourites on this device and on the code are combined, nothing is lost.
  state.sync = { code: pretty, base: [], at: 0, err: null };
  saveSync();
  await syncNow();
}

let syncMsg = "";
function renderSync() {
  const body = $("sync-body");
  if (!body || !$("sync").open) return;
  const field = (id, label, attrs) => el("div", { class: "field" }, el("label", { for: id }, label), el("input", { id, ...attrs }));
  const msg = el("p", { class: "dlg-msg", role: "status" }, syncMsg);
  const say = (t) => { syncMsg = t; msg.textContent = t; };
  const busy = (btn, fn) => async () => {
    btn.disabled = true; say("");
    try { await fn(); } catch (e) { say(errorText(e)); }
    btn.disabled = false;
    renderSync();
  };
  const kids = [];
  const base = apiBase();

  if (!base) {
    kids.push(el("p", {}, "Sinkron Favorit dan judul lagu butuh server Gelombang di VPS Anda. Isi alamatnya di bawah ini."));
  } else if (!state.sync) {
    kids.push(el("p", {}, "Satu kode membuat Favorit di HP, laptop, dan aplikasi Android Gelombang selalu sama. Tidak perlu akun."));
    const make = el("button", { type: "button", class: "btn" }, "Buat kode baru");
    make.addEventListener("click", busy(make, createCode));
    kids.push(make);
    kids.push(el("h3", {}, "Sudah punya kode dari perangkat lain?"));
    const join = el("button", { type: "button", class: "btn outline" }, "Sambungkan");
    kids.push(el("div", { class: "inline-form" },
      field("sync-code", "Kode sinkron", { type: "text", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "mis. K7Q2M-9XAPB", maxlength: "13" }),
      join));
    join.addEventListener("click", busy(join, () => joinCode($("sync-code").value)));
  } else {
    const s = state.sync;
    kids.push(el("p", {}, "Kode sinkron perangkat ini. Masukkan kode yang sama di perangkat lain."));
    const copy = el("button", { type: "button", class: "btn outline" }, "Salin kode");
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(s.code); say("Kode disalin."); } catch { say("Salin manual: " + s.code); }
    });
    kids.push(el("div", { class: "code-row" }, el("span", { class: "code" }, s.code), copy));
    const when = s.at ? new Date(s.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : null;
    kids.push(el("p", { class: s.err ? "dlg-err" : "dlg-ok" }, s.err || (when ? `Tersinkron pukul ${when}, ${state.favs.length} favorit.` : "Belum tersinkron.")));
    const now = el("button", { type: "button", class: "btn" }, icon("i-sync"), "Sinkronkan sekarang");
    now.addEventListener("click", busy(now, syncNow));
    const leave = el("button", { type: "button", class: "btn outline" }, "Putuskan perangkat ini");
    leave.addEventListener("click", () => { state.sync = null; saveSync(); say(""); renderSync(); });
    kids.push(el("div", { class: "btn-row" }, now, leave));
    kids.push(el("p", { class: "small" }, "Siapa pun yang tahu kode ini bisa melihat dan mengubah daftar Favorit Anda. Favorit Anda di perangkat ini tetap tersimpan setelah diputuskan."));
  }
  kids.push(msg);

  const save = el("button", { type: "button", class: "btn outline" }, "Simpan");
  const server = el("details", { class: "server", open: !base },
    el("summary", {}, "Server Gelombang"),
    el("div", { class: "inline-form" },
      field("api-url", "Alamat server", { type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", placeholder: "https://radio.domainmu.com", value: store.get("api", "") || base }),
      save),
    el("p", { class: "small" }, "Alamat VPS tempat layanan Gelombang dipasang. Dipakai untuk sinkron Favorit dan judul lagu."));
  save.addEventListener("click", busy(save, async () => {
    const v = $("api-url").value.trim().replace(/\/+$/, "");
    if (v && !/^https:\/\/[^\s/]+/.test(v)) throw new Error("https");
    if (v) {
      const r = await fetch(v + "/api/health").then((x) => x.json()).catch(() => null);
      if (!r || !r.ok) throw new Error("server");
    }
    store.set("api", v);
    say(v ? "Server tersimpan." : "");
    if (state.sync) await syncNow();
  }));
  kids.push(server);
  body.replaceChildren(...kids);
}
function errorText(e) {
  return {
    "not-found": "Kode tidak ditemukan. Periksa lagi kodenya.",
    format: "Kode terdiri dari 10 huruf dan angka, mis. K7Q2M-9XAPB.",
    https: "Alamat harus diawali https://",
    server: "Server tidak menjawab di alamat itu. Periksa alamatnya, atau pastikan layanan Gelombang sudah berjalan di VPS.",
    "no-server": "Isi alamat server Gelombang dulu.",
  }[e && e.message] || "Server Gelombang tidak bisa dihubungi. Coba lagi sebentar lagi.";
}

/* Lock screen, Control Center, CarPlay "Now Playing" and steering-wheel buttons. */
function updateMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const s = current();
  if (!s) return;
  const artwork = [{ src: new URL("icons/icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }];
  if (s.logo) artwork.unshift({ src: s.logo, sizes: "256x256" });
  navigator.mediaSession.metadata = new MediaMetadata({
    title: state.song || s.name, artist: state.song ? s.name : subtitle(s), album: "Gelombang", artwork });
}
function setPlaybackState() {
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = state.playing ? "playing" : "paused";
}
function bindMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported action */ } };
  set("play", () => togglePlay());
  set("pause", () => audio().pause());
  set("stop", () => audio().pause());
  set("nexttrack", next);
  set("previoustrack", previous);
  // Live radio: no scrubbing, so iOS shows next/previous instead of 15-second skips.
  set("seekbackward", null);
  set("seekforward", null);
  set("seekto", null);
}

/* ---------- Wiring ---------- */
function init() {
  renderTheme();
  bindAudio();
  bindMediaSession();

  const q = $("q");
  q.addEventListener("input", () => { state.filters.q = q.value; $("q-clear").hidden = !q.value; render(); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") q.blur(); });
  $("q-clear").addEventListener("click", () => { q.value = ""; state.filters.q = ""; $("q-clear").hidden = true; q.focus(); render(); });
  $("f-fav").addEventListener("click", () => { state.filters.fav = !state.filters.fav; render(); });
  $("f-saver").addEventListener("click", () => { state.filters.saver = !state.filters.saver; render(); });
  $("f-reset").addEventListener("click", clearFilters);
  $("theme").addEventListener("click", () => {
    const order = ["system", "light", "dark"];
    state.theme = order[(order.indexOf(state.theme) + 1) % 3];
    store.set("theme", state.theme);
    renderTheme();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderTheme);

  $("p-play").addEventListener("click", togglePlay);
  $("p-next").addEventListener("click", next);
  $("p-prev").addEventListener("click", previous);
  $("p-fav").addEventListener("click", () => { const s = current(); if (s) toggleFav(s.id); });

  // iOS Safari has no install prompt, so explain "Add to Home Screen" once.
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  $("install").hidden = !(ios && !standalone && !store.get("installHidden", false));
  $("install-close").addEventListener("click", () => { store.set("installHidden", true); $("install").hidden = true; });

  ["regions", "genres", "carousel"].forEach((id) => sideScroll($(id)));
  window.addEventListener("resize", () => ["regions", "genres", "carousel"].forEach((id) => edges($(id))));

  window.addEventListener("online", () => {
    if (state.catalog.kind === "failed" || state.fromCache) loadCatalog();
    if (state.waitingNet) { state.waitingNet = false; state.error = null; state.retries = 0; state.buffering = true; render(); reconnect(); }
    syncNow();
  });
  document.addEventListener("visibilitychange", () => {
    countUsage();
    if (!document.hidden) { syncNow(); if (state.playing) scheduleSong(500); }
  });
  window.addEventListener("pagehide", countUsage);
  setInterval(countUsage, 15000);

  const dlg = $("sync");
  $("sync-open").addEventListener("click", () => { syncMsg = ""; dlg.showModal(); renderSync(); if (state.sync) syncNow(); });
  $("sync-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  syncNow();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  loadCatalog();
}

document.addEventListener("DOMContentLoaded", init);
