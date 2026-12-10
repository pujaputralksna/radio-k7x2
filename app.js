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
  $("p-title").textContent = s.name;
  const sub = $("p-sub");
  sub.textContent = state.error || subtitle(s);
  sub.classList.toggle("err", !!state.error);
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

function start() {
  const s = current();
  if (!s) return;
  clearTimeout(retryTimer);
  state.error = null; state.retries = 0; state.pausedAt = 0; state.buffering = true;
  const a = audio();
  a.src = s.url;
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
  a.addEventListener("playing", () => { state.playing = true; state.buffering = false; state.error = null; state.retries = 0; render(); setPlaybackState(); });
  a.addEventListener("pause", () => { state.playing = false; state.pausedAt = Date.now(); render(); setPlaybackState(); });
  a.addEventListener("waiting", () => { state.buffering = true; render(); });
  a.addEventListener("stalled", () => { if (!a.paused) { state.buffering = true; render(); } });
  a.addEventListener("error", () => {
    if (!current() || !a.getAttribute("src")) return;
    // Mobile data drops often on the road: retry with backoff before showing an error.
    if (state.retries < MAX_RETRIES) {
      const delay = 2000 * 2 ** state.retries++;
      state.buffering = true; render();
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { a.src = current().url; a.play().catch(onPlayFailed); }, delay);
      return;
    }
    state.buffering = false; state.playing = false;
    state.error = navigator.onLine ? "Stasiun ini sedang tidak bisa diputar. Coba stasiun lain." : "Sinyal terputus. Ketuk tombol ulang saat internet kembali.";
    render();
  });
}

/* Lock screen, Control Center, CarPlay "Now Playing" and steering-wheel buttons. */
function updateMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const s = current();
  if (!s) return;
  const artwork = [{ src: new URL("icons/icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }];
  if (s.logo) artwork.unshift({ src: s.logo, sizes: "256x256" });
  navigator.mediaSession.metadata = new MediaMetadata({ title: s.name, artist: subtitle(s), album: "Gelombang", artwork });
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

  window.addEventListener("online", () => { if (state.catalog.kind === "failed" || state.fromCache) loadCatalog(); });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  loadCatalog();
}

document.addEventListener("DOMContentLoaded", init);
