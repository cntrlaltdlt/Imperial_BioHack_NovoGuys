"use strict";

// Storage can be blocked (privacy modes, embedded frames); never let that stop the page.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* not persisted */ } },
};

// =====================================================================
// State and small utilities
// =====================================================================

const state = {
  source: store.get("source") || "data",
  tab: "overview",
  images: [],
  image: null,        // selected image name
  trace: null,        // /api/trace result for it
  spectrumId: null,   // selected spectrum within it
  identify: null,     // /api/identify result
  hitIndex: 0,        // selected library hit for the mirror plot
  status: null,
  identifyTimer: null,
  statusTimer: null,
  loadTimer: null,
  selectTimer: null,
  spy: null,
};

const DEMO = { source: "example", image: "0004.png" }; // invented data, safe on screen
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d = 4) => (x === null || x === undefined || Number.isNaN(+x) ? "–" : Number(x).toFixed(d));
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const num = (n) => Number(n).toLocaleString();

async function api(path, params = {}) {
  const query = new URLSearchParams({ source: state.source, ...params });
  const response = await fetch(`${path}?${query}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || response.statusText);
  return body;
}

function countUp(el, target, suffix = "") {
  if (!el) return;
  if (reducedMotion || !Number.isFinite(target)) { el.innerHTML = num(target) + suffix; return; }
  const start = performance.now(), dur = 750;
  let done = false;
  const finish = () => { done = true; el.innerHTML = num(target) + suffix; };
  const tick = (now) => {
    if (done) return;
    const t = Math.min(1, (now - start) / dur);
    if (t >= 1) return finish();
    el.innerHTML = num(Math.round(target * (1 - (1 - t) ** 3))) + suffix;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setTimeout(finish, dur + 120); // final value even if frames are throttled; stops the animation
}

// =====================================================================
// Tooltip
// =====================================================================

const tooltip = $("#tooltip");
document.addEventListener("mousemove", (event) => {
  const target = event.target.closest?.("[data-tip]");
  if (!target) { tooltip.hidden = true; return; }
  tooltip.innerHTML = target.getAttribute("data-tip");
  tooltip.hidden = false;
  const pad = 14, box = tooltip.getBoundingClientRect();
  let x = event.clientX + pad, y = event.clientY + pad;
  if (x + box.width > innerWidth - 8) x = event.clientX - box.width - pad;
  if (y + box.height > innerHeight - 8) y = event.clientY - box.height - pad;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
});
addEventListener("scroll", () => (tooltip.hidden = true), { passive: true });

// =====================================================================
// Charts (SVG, no library)
// =====================================================================

function niceTicks(min, max, count = 6) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const ticks = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(+t.toFixed(6));
  return ticks;
}

/** Stick spectrum; a series with `down` is drawn below the axis (mirror plot). */
function stickChart(series, { height = 230, labelTop = 5 } = {}) {
  const W = 880, H = height, m = { l: 46, r: 16, t: 20, b: 32 };
  const all = series.flatMap((s) => s.peaks.map((p) => p[0]));
  if (!all.length) return `<p class="hint">No peaks.</p>`;
  let lo = Math.min(...all), hi = Math.max(...all);
  const padX = Math.max(5, (hi - lo) * 0.04);
  lo = Math.max(0, lo - padX); hi += padX;
  const mirror = series.some((s) => s.down);
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  const zero = mirror ? m.t + (H - m.t - m.b) / 2 : H - m.b;
  const half = mirror ? (H - m.t - m.b) / 2 : H - m.t - m.b;
  const name = series.map((s) => s.name).join(" vs ");

  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stick spectrum: ${esc(name)}">`;
  for (const g of mirror ? [-1, -0.5, 0.5, 1] : [0.25, 0.5, 0.75, 1]) {
    const y = zero - g * half;
    svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/>`;
    svg += `<text x="${m.l - 8}" y="${y + 4}" text-anchor="end">${Math.abs(g * 100)}%</text>`;
  }
  for (const t of niceTicks(lo, hi)) svg += `<text x="${x(t)}" y="${H - m.b + 18}" text-anchor="middle">${t}</text>`;
  svg += `<text x="${W - m.r}" y="${H - 3}" text-anchor="end">m/z</text>`;

  for (const s of series) {
    const max = Math.max(...s.peaks.map((p) => p[1]), 1e-9);
    const sign = s.down ? -1 : 1;
    const top = [...s.peaks].sort((a, b) => b[1] - a[1]).slice(0, labelTop);
    for (const [mz, inten] of s.peaks) {
      const rel = inten / max;
      const y = zero - sign * Math.max(rel * half, 1.5);
      const tip = `<b>${esc(s.name)}</b><br>m/z ${fmt(mz)}<br>intensity ${fmt(rel * 100, 1)}%`;
      svg += `<line class="hit" x1="${x(mz)}" x2="${x(mz)}" y1="${zero}" y2="${y}" data-tip="${esc(tip)}"/>`;
      svg += `<line class="${s.cls}" x1="${x(mz)}" x2="${x(mz)}" y1="${zero}" y2="${y}"/>`;
    }
    for (const [mz, inten] of top) {
      const y = zero - sign * ((inten / max) * half + 6);
      svg += `<text class="lbl" x="${x(mz)}" y="${s.down ? y + 10 : y}" text-anchor="middle">${mz.toFixed(2)}</text>`;
    }
  }
  svg += `<line class="axisline" x1="${m.l}" x2="${W - m.r}" y1="${zero}" y2="${zero}"/>`;
  return svg + `</svg>`;
}

function legend(items) {
  return `<div class="legend">${items
    .map(([label, color]) => `<span><i class="swatch" style="background:var(${color})"></i>${esc(label)}</span>`)
    .join("")}</div>`;
}

function barChart(rows, total) {
  if (!rows.length) return `<p class="hint">No header fields were read.</p>`;
  const W = 560, rowH = 30, labelW = 150, H = rows.length * rowH + 4;
  const max = Math.max(...rows.map((r) => r.count));
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Header fields read, by count">`;
  rows.forEach((r, i) => {
    const y = i * rowH + 2;
    const w = Math.max(3, ((W - labelW - 90) * r.count) / max);
    const tip = `<b>${esc(r.field)}</b><br>${num(r.count)} of ${num(total)} spectra (${pct(r.count, total)})`;
    svg += `<text x="${labelW - 10}" y="${y + 18}" text-anchor="end">${esc(r.field)}</text>`;
    svg += `<rect class="bar" x="${labelW}" y="${y + 7}" width="${w}" height="15" rx="4" data-tip="${esc(tip)}"/>`;
    svg += `<text class="lbl" x="${labelW + w + 8}" y="${y + 18}">${num(r.count)} · ${pct(r.count, total)}</text>`;
  });
  return svg + `</svg>`;
}

// =====================================================================
// System status
// =====================================================================

async function refreshStatus() {
  const pill = $("#status-pill");
  clearTimeout(state.statusTimer);
  try {
    const s = await (await fetch("/api/status")).json();
    state.status = s;
    const ref = s.reference, deps = s.dependencies;
    const live = deps.cv2 && deps["tesseract binary"];
    if (ref.state === "ready" && live) { pill.className = "pill ok"; pill.textContent = "Live · every stage"; }
    else if (ref.state === "loading") { pill.className = "pill busy"; pill.textContent = "Loading library…"; }
    else { pill.className = "pill err"; pill.textContent = live ? "Live extraction · saved answers" : "Saved results mode"; }
    pill.title = ref.message;

    const select = $("#source");
    if (!select.options.length) {
      for (const [key, info] of Object.entries(s.sources)) {
        const opt = new Option(info.label + (info.available ? "" : " (missing)"), key);
        opt.disabled = !info.available;
        select.add(opt);
      }
      if (!s.sources[state.source]?.available) state.source = Object.keys(s.sources).find((k) => s.sources[k].available) || "example";
      select.value = state.source;
    }

    const rows = Object.entries(deps)
      .map(([k, ok]) => `<span>${esc(k)}</span><span class="${ok ? "yes" : "no"}">${ok ? "available" : "missing"}</span>`)
      .join("");
    $("#deps").innerHTML =
      `<div class="deps">${rows}<span>reference library</span><span class="${ref.state === "ready" ? "yes" : "no"}">${esc(ref.state)}</span></div>` +
      `<p class="hint">${esc(ref.message)}</p>` +
      (deps["tesseract binary"] ? "" : `<div class="banner warn"><div>Tesseract isn't installed, so live extraction can't run. The explorer shows the spectra already in <code>spectra.mgf</code>.</div></div>`);

    // Keep checking while not ready, so a restarted server shows up without a reload.
    if (ref.state !== "ready") state.statusTimer = setTimeout(refreshStatus, ref.state === "loading" ? 3000 : 30000);
    return s;
  } catch {
    pill.className = "pill err";
    pill.textContent = "Backend offline";
    state.statusTimer = setTimeout(refreshStatus, 10000);
  }
}

// =====================================================================
// Overview
// =====================================================================

const PHASES = [
  {
    title: "Read the images", out: "→ spectra.mgf",
    steps: [
      ["Straighten", "darkness map from the minimum colour channel; scans deskewed by the x-axis slope"],
      ["Find panels", "long lines with evenly spaced ticks are x-axes; stacked plots split into a, b, c"],
      ["Calibrate m/z", "OCR the tick numbers, fit a robust line, then refine it with printed peak labels"],
      ["Measure sticks", "columns standing on the axis; fused blobs split where the ink per row drops"],
      ["Read the header", "precursor, charge, adduct, energy, instrument: only what is printed"],
    ],
  },
  {
    title: "Name the molecules", out: "→ structures.csv",
    steps: [
      ["Library search", "binned cosine shortlist over 156k reference spectra, then greedy peak matching"],
      ["Analogues", "peaks shifted by the precursor difference find relatives, not just exact matches"],
      ["Candidate fallback", "fragment 1,500 structures in silico and keep the one that explains most intensity"],
      ["Printed formula", "when the figure shows one, it narrows both searches"],
    ],
  },
  {
    title: "Find the binders", out: "→ targets.csv · poses/",
    steps: [
      ["Prepare pockets", "parse the five receptors and build scoring grids around each binding box"],
      ["Dock", "Vina-style scoring re-implemented in NumPy; every identified molecule into every pocket"],
      ["Rank", "affinity plus selectivity across the five proteins; top three per target"],
      ["Write poses", "rank-1 pose in the PDB's own coordinate frame"],
    ],
  },
];

async function renderOverview() {
  $("#phases").innerHTML = PHASES.map((p, i) => `
    <article class="phase">
      <div class="phase-head"><span class="phase-num">${i + 1}</span><h3>${p.title}</h3></div>
      <p class="out">${p.out}</p>
      <ol>${p.steps.map(([b, s]) => `<li><span><b>${b}.</b> ${s}</span></li>`).join("")}</ol>
    </article>`).join("");

  try {
    const o = await api("/api/overview");
    const steps = [
      { label: "Input", value: o.images, what: "spectrum pictures", note: `${num(o.jpeg)} JPEG · ${num(o.stacked_images)} with stacked panels`, go: ["explorer", "Open the explorer"] },
      { label: "Stage 1", value: o.spectra, what: "spectra read", note: `${pct(o.with_peaks, o.spectra)} with peaks · median ${o.median_peaks} each`, go: ["explorer", "See one being read"] },
      { label: "Stage 2", value: o.structures_named, what: "molecules named", note: `of ${num(o.structures_rows)} spectra (${pct(o.structures_named, o.structures_rows)})`, go: ["explorer", "See how one is named"] },
      { label: "Stage 3", value: o.targets_covered, suffix: "<small>/ 5</small>", what: "proteins matched", note: `${o.target_guesses} ranked guesses in targets.csv`, go: ["binders", "See the binders"], final: true },
    ];
    $("#funnel").innerHTML = steps.map((s, i) => `
      <li class="${s.final ? "final" : ""}">
        <span class="step-label">${s.label}</span>
        <span class="big" data-count="${i}">0</span>
        <span class="what">${s.what}</span>
        <span class="note">${esc(s.note)}</span>
        <button class="go" type="button" data-tab-link="${s.go[0]}">${s.go[1]} →</button>
      </li>`).join("");
    steps.forEach((s, i) => countUp($(`[data-count="${i}"]`), s.value, s.suffix || ""));
    $("#field-chart").innerHTML = barChart(o.fields, o.spectra);
  } catch (error) {
    $("#funnel").innerHTML = `<li class="banner err">${esc(error.message)}</li>`;
  }
}

// =====================================================================
// Explorer: image list
// =====================================================================

async function loadImages() {
  try {
    state.images = (await api("/api/images")).images;
  } catch {
    state.images = [];
  }
  renderImageList();
  if (!state.image) renderEmptyExplorer();
}

function visibleImages() {
  const filter = $("#filter").value.trim().toLowerCase();
  return state.images.filter((im) => im.name.toLowerCase().includes(filter));
}

function renderImageList() {
  const shown = visibleImages();
  $("#image-count").textContent = `${num(shown.length)} of ${num(state.images.length)} images`;
  $("#image-list").innerHTML = shown
    .slice(0, 2000)
    .map((im) => {
      const tag = im.ids.length > 1 ? `<span class="tag">${im.ids.length} panels</span>` : im.ids.length ? "" : `<span class="tag">no MGF</span>`;
      const sel = im.name === state.image;
      return `<button type="button" role="option" aria-selected="${sel}" data-name="${esc(im.name)}" tabindex="${sel ? 0 : -1}">${esc(im.name)}${tag}</button>`;
    })
    .join("");
  $(`#image-list [aria-selected="true"]`)?.scrollIntoView({ block: "nearest" });
}

function renderEmptyExplorer() {
  $("#stage-nav").hidden = true;
  $("#stages").innerHTML = `
    <div class="card empty-state">
      <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 52h48M16 52V36M26 52V14M36 52V28M46 52V40"/><circle cx="26" cy="12" r="3"/></svg>
      <h2>Pick an image to watch the pipeline read it</h2>
      <p>The extractor runs live on your choice. You'll see the axes, sticks and labels it found, the m/z calibration, the spectrum it wrote, and how the molecule was named.</p>
      <button class="btn primary" type="button" data-demo>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5l8 5-8 5z" class="fill"/></svg>Run the example
      </button>
    </div>`;
}

function stepImage(delta) {
  const shown = visibleImages();
  if (!shown.length) return;
  const i = shown.findIndex((im) => im.name === state.image);
  const next = shown[Math.max(0, Math.min(shown.length - 1, (i < 0 ? -1 : i) + delta))];
  if (!next || next.name === state.image) return;
  state.image = next.name;
  renderImageList();
  // Debounce: holding an arrow key should not start an OCR run per image.
  clearTimeout(state.selectTimer);
  state.selectTimer = setTimeout(() => selectImage(next.name), 280);
}

// =====================================================================
// Explorer: stages
// =====================================================================

async function selectImage(name) {
  state.image = name;
  state.trace = null;
  state.spectrumId = null;
  renderImageList();
  history.replaceState(null, "", `#${state.source}/${encodeURIComponent(name)}`);
  showLoading(name);
  try {
    const trace = await api("/api/trace", { name });
    if (state.image !== name) return;
    state.trace = trace;
    const ids = trace.live ? trace.spectra.map((s) => s.id) : Object.keys(trace.submitted);
    state.spectrumId = ids[0] || null;
    renderStages();
  } catch (error) {
    if (state.image === name) $("#stages").innerHTML = `<div class="card"><div class="banner err"><div>${esc(error.message)}</div></div></div>`;
  } finally {
    if (state.image === name) clearInterval(state.loadTimer);
  }
}

function showLoading(name) {
  clearInterval(state.loadTimer);
  state.spy?.disconnect();
  $("#stage-nav").hidden = false;
  $("#stage-nav-title").textContent = name;
  $$("#stage-nav a").forEach((a) => a.classList.remove("active"));
  const started = performance.now();
  $("#stages").innerHTML = `
    <div class="card loading-card">
      <div class="loading-head"><span class="spinner" aria-hidden="true"></span>
        <div><b>Running the extractor on <code>${esc(name)}</code></b>
        <div class="hint" style="margin:0">OCR takes several seconds on a first run; results are cached afterwards. <span id="elapsed">0.0 s</span></div></div>
      </div>
      <div class="loading-steps"><span>find panels &amp; axes</span><span>read tick numbers</span><span>measure sticks</span><span>read labels &amp; header</span><span>write MGF</span></div>
      <div class="skeleton" style="height:320px"></div>
    </div>
    <div class="card"><div class="skeleton" style="height:22px;width:40%;margin-bottom:14px"></div><div class="skeleton" style="height:140px"></div></div>`;
  state.loadTimer = setInterval(() => {
    const el = $("#elapsed");
    if (el) el.textContent = `${((performance.now() - started) / 1000).toFixed(1)} s`;
  }, 100);
}

function stageHead(n, title, meta = "") {
  return `<div class="stage-head"><span class="stage-num">${n}</span><h2>${title}</h2><span class="meta">${meta}</span></div>`;
}

function renderStages() {
  const t = state.trace;
  $("#stage-nav-title").textContent = t.name;
  let html = "";

  if (!t.live) {
    html += `<div class="banner warn"><div><b>Showing saved results.</b> Live extraction couldn't run on this machine, so these stages show what the pipeline already wrote to <code>spectra.mgf</code>.<pre>${esc(t.error)}</pre></div></div>`;
  }

  // Stage 1: image and overlay
  html += `<section class="card stage" id="stage-1">${stageHead(1, "Image, panels and sticks", t.live ? `${t.panels.length} panel${t.panels.length === 1 ? "" : "s"} · ${t.seconds}s` : "")}
    <p class="stage-sub">${t.live ? "Everything the extractor found, drawn over the figure. Hover any mark for its values." : "The figure as received."}</p>
    <div class="image-stage">`;
  if (t.live) {
    html += `<div class="toggles" role="group" aria-label="Overlay layers">
      ${[["panels", "--series-3", "Panels & axis"], ["ticks", "--text-secondary", "Ticks read"], ["sticks", "--series-1", "Sticks found"], ["labels", "--series-2", "Labels matched"]]
        .map(([k, c, l]) => `<label class="toggle"><input type="checkbox" data-layer="${k}" checked><i class="swatch" style="background:var(${c})"></i>${esc(l)}</label>`).join("")}
    </div>`;
  }
  html += `<div class="image-wrap"><img src="/api/image?${new URLSearchParams({ source: state.source, name: t.name })}" alt="Spectrum figure ${esc(t.name)}">${t.live ? overlaySvg(t) : ""}</div>`;
  html += `</div></section>`;

  if (t.live) html += calibrationCard(t);
  html += peaksCard(t);
  html += `<section class="card stage" id="stage-4">${stageHead(4, "Identification", "")}
    <p class="stage-sub">Library search first; candidate structures if nothing in the library convinces.</p>
    <div id="identify-body"><div class="skeleton" style="height:180px"></div></div></section>`;

  $("#stages").innerHTML = html;
  setupScrollSpy();
  loadIdentification();
}

function overlaySvg(t) {
  const [W, H] = t.image_size;
  const ns = `vector-effect="non-scaling-stroke"`;
  const dot = Math.max(5, W / 140); // markers stay visible when a big image is shown small
  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><g data-layer="panels">`;
  t.panels.forEach((p, i) => {
    const b = p.box;
    const tip = `<b>Panel ${esc(p.spectrum_id ?? i)}</b><br>rows ${b.top}–${b.baseline_bottom}, columns ${b.left}–${b.right}<br>${b.boxed ? "framed" : "open"} axes`;
    svg += `<rect x="${b.left}" y="${b.top}" width="${b.right - b.left}" height="${b.baseline_top - b.top}" fill="var(--series-3)" fill-opacity="0.05" stroke="var(--series-3)" stroke-width="2" ${ns} data-tip="${esc(tip)}"/>`;
    svg += `<line x1="${b.left}" x2="${b.right}" y1="${p.baseline}" y2="${p.baseline}" stroke="var(--series-3)" stroke-width="2" ${ns}/>`;
  });
  svg += `</g><g data-layer="ticks">`;
  const last = t.panels[t.panels.length - 1]?.box;
  if (last) {
    const read = new Map(t.tick_readings.map((r) => [r.x, r.value]));
    for (const x of t.ticks) {
      const value = read.get(x);
      const tip = value !== undefined ? `Tick at column ${fmt(x, 1)}<br>OCR read <b>${value}</b>` : `Tick at column ${fmt(x, 1)}<br>number not read`;
      svg += `<circle cx="${x}" cy="${last.baseline_bottom + dot}" r="${dot}" fill="${value !== undefined ? "#6b7280" : "none"}" stroke="#6b7280" stroke-width="1.5" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  svg += `</g><g data-layer="sticks">`;
  const cal = t.calibration;
  for (const p of t.panels) {
    for (const s of p.sticks) {
      const mz = cal ? cal.slope * s.x + cal.intercept : null;
      const tip = `<b>Stick</b> in ${esc(p.spectrum_id)}<br>column ${fmt(s.x, 2)} · height ${fmt(s.height, 1)} px${mz !== null ? `<br>≈ m/z ${fmt(mz)}` : ""}`;
      svg += `<line x1="${s.x}" x2="${s.x}" y1="${p.baseline}" y2="${s.top_row}" stroke="var(--series-1)" stroke-width="2.5" stroke-opacity="0.9" ${ns}/>`;
      svg += `<line x1="${s.x}" x2="${s.x}" y1="${p.baseline}" y2="${s.top_row}" stroke="transparent" stroke-width="12" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  svg += `</g><g data-layer="labels">`;
  for (const p of t.panels) {
    for (const l of p.labels) {
      if (l.stick_x === undefined) continue;
      const tip = `<b>Label ${l.value}</b>${l.adduct ? ` ${esc(l.adduct)}` : ""}<br>on stick at column ${fmt(l.stick_x, 2)}<br>residual ${fmt(l.residual_da, 4)} Da`;
      svg += `<circle cx="${l.stick_x}" cy="${l.stick_top}" r="${dot * 1.1}" fill="var(--series-2)" stroke="#fff" stroke-width="2" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  return svg + `</g></svg>`;
}

function calibrationCard(t) {
  const eq = (c) => (c ? `m/z = ${fmt(c.slope, 6)} × col ${c.intercept >= 0 ? "+" : "−"} ${fmt(Math.abs(c.intercept), 3)}` : "–");
  const labels = t.panels.flatMap((p) => p.labels.map((l) => ({ ...l, panel: p.spectrum_id })));
  const matched = labels.filter((l) => l.residual_da !== undefined);
  const rms = matched.length ? Math.sqrt(matched.reduce((a, l) => a + l.residual_da ** 2, 0) / matched.length) : null;
  return `<section class="card stage" id="stage-2">${stageHead(2, "Axis calibration", `from ${esc(t.calibration_source ?? "nothing")}`)}
    <p class="stage-sub">Tick numbers give a rough pixel-to-m/z line; printed peak labels, read to 3–5 decimals, sharpen it.</p>
    ${t.calibration ? "" : `<div class="banner err"><div>No calibration could be fitted, so no peaks were written for this image.</div></div>`}
    <div class="stat-row">
      <div class="stat"><div class="k">Ticks read</div><div class="v">${t.tick_readings.length} / ${t.ticks.length}</div></div>
      <div class="stat"><div class="k">Labels on sticks</div><div class="v">${matched.length} / ${labels.length}</div></div>
      <div class="stat"><div class="k">RMS label residual</div><div class="v">${rms !== null ? fmt(rms, 3) + " Da" : "–"}</div></div>
      <div class="stat"><div class="k">Pixel width</div><div class="v">${t.calibration ? fmt(t.calibration.slope, 3) + " Da" : "–"}</div></div>
    </div>
    <dl class="kv" style="margin-bottom:14px">
      <dt>Rough, from ticks</dt><dd>${eq(t.rough_calibration)}</dd>
      <dt>Refined, from labels</dt><dd>${eq(t.calibration)}</dd>
    </dl>
    <div class="grid2">
      <div><h3 style="margin-top:0">Tick numbers</h3>
        <div class="scroll"><table><thead><tr><th class="num">column</th><th class="num">read</th><th class="num">fit error px</th></tr></thead><tbody>
        ${t.tick_readings.map((r) => {
          const c = t.rough_calibration;
          const err = c ? (c.slope * r.x + c.intercept - r.value) / c.slope : null;
          return `<tr><td class="num">${fmt(r.x, 1)}</td><td class="num">${r.value}</td><td class="num">${fmt(err, 2)}</td></tr>`;
        }).join("") || `<tr><td colspan="3" class="hint">No tick numbers read.</td></tr>`}
        </tbody></table></div></div>
      <div><h3 style="margin-top:0">Peak labels</h3>
        <div class="scroll"><table><thead><tr><th>panel</th><th class="num">label</th><th>adduct</th><th class="num">residual Da</th></tr></thead><tbody>
        ${labels.map((l) => `<tr><td>${esc(l.panel)}</td><td class="num">${l.value}</td><td>${esc(l.adduct ?? "")}</td><td class="num">${l.residual_da === undefined ? "no stick" : fmt(l.residual_da, 4)}</td></tr>`).join("") || `<tr><td colspan="4" class="hint">No labels printed or read.</td></tr>`}
        </tbody></table></div></div>
    </div></section>`;
}

function currentSpectra(t) {
  if (t.live) return t.spectra;
  return Object.entries(t.submitted).map(([id, s]) => ({ id, metadata: s.metadata, peaks: s.peaks, mgf: null }));
}

function spectrumTabs(spectra) {
  if (spectra.length < 2) return "";
  return `<div class="seg" role="group" aria-label="Panel">${spectra
    .map((s) => `<button type="button" data-spectrum="${esc(s.id)}" aria-pressed="${s.id === state.spectrumId}">${esc(s.id)}</button>`)
    .join("")}</div>`;
}

function peaksCard(t) {
  const spectra = currentSpectra(t);
  const s = spectra.find((x) => x.id === state.spectrumId) || spectra[0];
  let html = `<section class="card stage" id="stage-3">${stageHead(3, "Peaks and header → spectra.mgf", s ? `${s.peaks.length} peaks` : "")}
    <p class="stage-sub">Labelled sticks take the printed m/z; unlabelled ones take it from the calibration. Heights become relative intensity.</p>`;
  if (!s) return html + `<p class="hint">No spectrum for this image.</p></section>`;
  html += spectrumTabs(spectra);
  const panel = t.live ? t.panels.find((p) => p.spectrum_id === s.id) : null;
  const meta = Object.entries(s.metadata).filter(([k]) => k !== "TITLE");
  const mgf = s.mgf ?? ["BEGIN IONS", `TITLE=${s.id}`, ...meta.map(([k, v]) => `${k}=${v}`), ...s.peaks.map(([a, b]) => `${a.toFixed(4)} ${b.toFixed(4)}`), "END IONS"].join("\n");
  html += legend([[`Extracted peaks · ${s.id}`, "--series-1"]]);
  html += stickChart([{ peaks: s.peaks, cls: "stick-q", name: s.id }]);
  html += `<div class="grid2" style="margin-top:14px"><div>
      <h3 style="margin-top:0">Header read off the figure</h3>
      ${meta.length ? `<dl class="kv">${meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<p class="hint">No header fields printed (or none read). Nothing is guessed.</p>`}
      ${panel && panel.other_text.length ? `<h3>Other text OCR'd</h3><div class="ocr-text">${panel.other_text.map(esc).join("<br>")}</div>` : ""}
    </div><div>
      <h3 style="margin-top:0">MGF block <button class="copy" type="button" data-copy>Copy</button></h3>
      <pre class="mgf" id="mgf-block">${esc(mgf)}</pre>
    </div></div></section>`;
  return html;
}

function setupScrollSpy() {
  state.spy?.disconnect();
  const links = $$("#stage-nav a");
  links.forEach((a) => (a.hidden = !document.getElementById(`stage-${a.dataset.stage}`)));
  state.spy = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const n = e.target.id.split("-")[1];
      links.forEach((a) => a.classList.toggle("active", a.dataset.stage === n));
    }
  }, { rootMargin: "-140px 0px -55% 0px" });
  $$(".stage").forEach((el) => state.spy.observe(el));
  if (!links.some((a) => a.classList.contains("active"))) links[0]?.classList.add("active");
}

// =====================================================================
// Explorer: identification
// =====================================================================

async function loadIdentification() {
  clearTimeout(state.identifyTimer);
  const id = state.spectrumId;
  const body = $("#identify-body");
  if (!body) return;
  if (!id) { body.innerHTML = `<p class="hint">No spectrum to identify.</p>`; return; }
  try {
    const r = await api("/api/identify", { id });
    if (state.spectrumId !== id || !$("#identify-body")) return;
    state.identify = r;
    state.hitIndex = Math.max(0, (r.library_hits || []).findIndex((h) => h.chosen));
    renderIdentification();
    if (r.reference.state === "loading") state.identifyTimer = setTimeout(loadIdentification, 4000);
  } catch (error) {
    body.innerHTML = `<div class="banner err"><div>${esc(error.message)}</div></div>`;
  }
}

function molBox(svg, label = "No structure drawn") {
  return svg ? `<div class="mol">${svg}</div>` : `<div class="mol-empty">${esc(label)}</div>`;
}

function renderIdentification() {
  const r = state.identify;
  let html = spectrumTabs(currentSpectra(state.trace));
  if (r.error) html += `<div class="banner err"><div>${esc(r.error)}</div></div>`;

  if (!r.decision) {
    const ref = r.reference;
    html += `<div class="banner ${ref.state === "loading" ? "warn" : "err"}"><div>Live search ${ref.state === "loading" ? "starts when the library finishes loading" : "isn't available on this machine"}. ${esc(ref.message)}</div></div>`;
    html += `<h3>Saved answer · structures.csv</h3>${submittedRow(r)}`;
    $("#identify-body").innerHTML = html;
    return;
  }

  const q = r.query, th = r.thresholds, d = r.decision;
  const hits = r.library_hits || [];
  const best = hits.find((h) => h.chosen);
  const cand = (r.candidate_hits || [])[0];
  const strong = best && best.score >= th.strong_library && !best.shifted;
  const libSoft = !best || best.shifted;
  const candWins = cand && cand.score >= th.min_candidate && libSoft;

  html += `<ol class="timeline">
    <li class="pass"><span class="dot">1</span><div class="body">Precursor <b>${fmt(q.precursor)}</b> ${q.precursor_stated ? "printed on the figure" : "inferred from the heaviest peak"} ·
      ${q.positive === null ? "ion mode unknown" : q.positive ? "positive mode" : "negative mode"} · window ±${th.precursor_window} Da${q.formula ? ` · printed formula <b>${esc(q.formula)}</b> narrows both searches` : ""}. ${num(r.library_considered)} library spectra re-scored.</div></li>
    <li class="${strong ? "pass" : "fail"}"><span class="dot">${strong ? "✓" : "✗"}</span><div class="body">A strong library match needs cosine ≥ ${th.strong_library} at the same precursor. Best compound: ${best ? `<b>${fmt(best.score, 3)}</b>${best.shifted ? " (analogue at a shifted precursor)" : ""}` : "none"}.</div></li>
    ${strong ? "" : `<li class="${candWins ? "pass" : "fail"}"><span class="dot">${candWins ? "✓" : "✗"}</span><div class="body">${num(r.candidates_in_mass_window)} candidate structures fit the mass${q.formula ? " and formula" : ""}. The best explains <b>${cand ? fmt(cand.score * 100, 1) + "%" : "–"}</b> of the intensity (needs ≥ ${th.min_candidate * 100}%${libSoft ? "" : "; a candidate can only win when the library has no exact-precursor hit, and here it has one"}).</div></li>`}
    <li class="final"><span class="dot">→</span><div class="body">Answer <span class="badge ${esc(d.source)}">${esc(d.source)}</span> · score ${fmt(d.score, 3)}${d.note ? ` · <span class="smiles">${esc(d.note)}</span>` : ""}</div></li>
  </ol>`;

  html += `<div class="result-row"><div>${molBox(r.decision_svg, "No call")}
      <p class="smiles" style="margin:8px 0 2px">${esc(d.smiles) || "no call"}</p>
      <p class="smiles" style="margin:0">InChIKey14 ${esc(d.inchikey14) || "–"}</p>
      ${r.submitted && r.submitted.inchikey14 && d.inchikey14 && r.submitted.inchikey14 !== d.inchikey14 ? `<div class="banner warn" style="margin-top:10px"><div>structures.csv holds a different answer (${esc(r.submitted.inchikey14)}). Re-run <code>biohack-identify</code> to update it.</div></div>` : ""}
    </div><div>
      <h3 style="margin-top:0">Mirror plot · extracted above, library below</h3>
      <div id="mirror"></div>
    </div></div>`;

  html += `<h3>Library hits · click a row to compare</h3><div class="scroll"><table>
    <thead><tr><th>#</th><th class="num">score</th><th>match</th><th class="num">precursor</th><th>adduct</th><th>formula</th><th>library entry</th></tr></thead><tbody>
    ${hits.map((h, i) => `<tr class="clickable ${i === state.hitIndex ? "selected" : ""}" data-hit="${i}" tabindex="0">
        <td>${i + 1}${h.chosen ? " ★" : ""}</td><td class="num">${fmt(h.score, 3)}</td><td>${h.shifted ? "analogue" : "exact"}</td>
        <td class="num">${fmt(h.precursor)}</td><td>${esc(h.adduct)}</td><td>${esc(h.formula)}</td><td class="smiles">${esc(h.title)}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="hint">No library spectra within the precursor window.</td></tr>`}
  </tbody></table></div>`;

  if ((r.candidate_hits || []).length) {
    html += `<h3>Candidate structures that fit the mass</h3><div class="scroll"><table>
      <thead><tr><th>candidate</th><th class="num">explained</th><th>as</th><th class="num">mass</th><th>SMILES</th></tr></thead><tbody>
      ${r.candidate_hits.map((c) => `<tr><td>${esc(c.id)}</td><td class="num">${fmt(c.score * 100, 1)}%</td><td>${esc(c.adduct)}</td><td class="num">${fmt(c.mass)}</td><td class="smiles">${esc(c.smiles)}</td></tr>`).join("")}
    </tbody></table></div>`;
  }

  $("#identify-body").innerHTML = html;
  renderMirror();
}

function renderMirror() {
  const r = state.identify;
  const hit = (r.library_hits || [])[state.hitIndex];
  const box = $("#mirror");
  if (!box) return;
  if (!hit) { box.innerHTML = stickChart([{ peaks: r.query.peaks, cls: "stick-q", name: "extracted" }]); return; }
  box.innerHTML =
    legend([["Extracted from the image", "--series-1"], [`Library hit #${state.hitIndex + 1} · score ${fmt(hit.score, 3)}`, "--series-2"]]) +
    stickChart([
      { peaks: r.query.peaks, cls: "stick-q", name: "extracted" },
      { peaks: hit.peaks, cls: "stick-r", name: `library #${state.hitIndex + 1}`, down: true },
    ], { height: 300, labelTop: 4 }) +
    `<div class="mirror-mol">${molBox(hit.svg)}<div class="smiles">${esc(hit.smiles)}</div></div>`;
}

function submittedRow(r) {
  const s = r.submitted || {};
  if (!s.smiles && !s.inchikey14) return `<p class="hint">No call in structures.csv for ${esc(r.id)}.</p>`;
  return `<div class="result-row"><div>${molBox(r.submitted_svg, "Structure drawing needs RDKit")}</div><div>
    <dl class="kv"><dt>spectrum</dt><dd>${esc(r.id)}</dd><dt>SMILES</dt><dd>${esc(s.smiles) || "–"}</dd><dt>InChIKey14</dt><dd>${esc(s.inchikey14) || "–"}</dd></dl></div></div>`;
}

// =====================================================================
// Binders
// =====================================================================

async function renderBinders() {
  const box = $("#binder-cards");
  box.innerHTML = [1, 2, 3].map(() => `<div class="card"><div class="skeleton" style="height:240px"></div></div>`).join("");
  try {
    const { targets } = await api("/api/binders");
    if (!targets.length) {
      box.innerHTML = `<div class="card empty-state"><h2>No targets yet</h2><p><code>targets.csv</code> is empty and no pockets were found for this source.</p></div>`;
      return;
    }
    box.innerHTML = targets.map((t) => {
      const p = t.pocket;
      const chips = p
        ? `<div class="chips"><span class="chip">centre ${fmt(+p.centre_x, 1)}, ${fmt(+p.centre_y, 1)}, ${fmt(+p.centre_z, 1)} Å</span><span class="chip">box ${esc(p.size_x)} × ${esc(p.size_y)} × ${esc(p.size_z)} Å</span></div>`
        : "";
      const [top, ...rest] = t.guesses;
      const pose = t.pose_file ? `<span class="chip ok pose" title="${esc(t.pose_file)}">pose ✓</span>` : `<span class="chip pose">no pose</span>`;
      const topHtml = top
        ? `<div class="top-guess">${molBox(top.svg, "Structure not drawn")}
            <div><div class="rank-tag">Rank 1</div>
              <a href="#" class="spec-link" data-goto="${esc(top.spectrum_id)}">${esc(top.spectrum_id)}</a>
              <p class="smiles" style="margin:4px 0 0">${esc(top.smiles) || "structure not identified"}</p></div></div>`
        : `<div class="banner warn"><div>No guesses yet. Docking fills this in.</div></div>`;
      const restHtml = rest.length
        ? `<div class="other-guesses">${rest.map((g) => `<div class="other-guess"><span class="r">#${esc(g.rank)}</span>${molBox(g.svg, "–")}
            <div><a href="#" data-goto="${esc(g.spectrum_id)}">${esc(g.spectrum_id)}</a><div class="smiles">${esc((g.smiles || "").slice(0, 70)) || "not identified"}</div></div></div>`).join("")}</div>`
        : "";
      return `<article class="card binder"><div class="binder-head"><h2>Target ${esc(t.target_id)}</h2>${pose}</div>${chips}${topHtml}${restHtml}</article>`;
    }).join("");
  } catch (error) {
    box.innerHTML = `<div class="card"><div class="banner err"><div>${esc(error.message)}</div></div></div>`;
  }
}

// =====================================================================
// Navigation and wiring
// =====================================================================

function showTab(tab, { focus = false } = {}) {
  state.tab = tab;
  $$(".tabs [role=tab]").forEach((b) => {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", on);
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  $$(".tab").forEach((s) => s.classList.toggle("active", s.id === `tab-${tab}`));
  if (tab === "overview") { renderOverview(); refreshStatus(); history.replaceState(null, "", location.pathname); }
  if (tab === "binders") { renderBinders(); history.replaceState(null, "", "#binders"); }
  if (tab === "explorer") {
    if (!state.images.length) loadImages();
    else if (!state.image) renderEmptyExplorer();
  }
  scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
}

async function runDemo() {
  const available = state.status?.sources?.[DEMO.source]?.available;
  if (available && state.source !== DEMO.source) setSource(DEMO.source, { quiet: true });
  showTab("explorer");
  if (!state.images.length) await loadImages();
  const pick = state.images.find((i) => i.name === DEMO.image) || state.images[0];
  if (pick) selectImage(pick.name);
}

function setSource(src, { quiet = false } = {}) {
  state.source = src;
  $("#source").value = src;
  store.set("source", src);
  state.images = [];
  state.image = null;
  state.trace = null;
  if (!quiet) showTab(state.tab);
}

function gotoSpectrum(id) {
  const stem = id.replace(/[a-z]$/, "");
  showTab("explorer");
  const open = async () => {
    const im = state.images.find((i) => i.name.startsWith(stem + "."));
    if (!im) return;
    await selectImage(im.name);
    if (state.trace && id !== state.spectrumId) $(`[data-spectrum="${id}"]`)?.click();
  };
  state.images.length ? open() : loadImages().then(open);
}

document.addEventListener("click", (event) => {
  const t = event.target;
  const tabButton = t.closest(".tabs [role=tab]");
  if (tabButton) return showTab(tabButton.dataset.tab);

  const tabLink = t.closest("[data-tab-link]");
  if (tabLink) { event.preventDefault(); return showTab(tabLink.dataset.tabLink); }

  if (t.closest("[data-demo]")) return runDemo();

  if (t.closest("#status-pill")) {
    showTab("overview");
    setTimeout(() => $("#system-card")?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" }), 60);
    return;
  }

  const item = t.closest("#image-list [data-name]");
  if (item) { clearTimeout(state.selectTimer); return selectImage(item.dataset.name); }

  const spec = t.closest("[data-spectrum]");
  if (spec) {
    state.spectrumId = spec.dataset.spectrum;
    $("#stage-3").outerHTML = peaksCard(state.trace);
    setupScrollSpy();
    $("#identify-body").innerHTML = `<div class="skeleton" style="height:180px"></div>`;
    return loadIdentification();
  }

  const row = t.closest("[data-hit]");
  if (row) {
    state.hitIndex = +row.dataset.hit;
    $$("[data-hit]").forEach((r) => r.classList.toggle("selected", r === row));
    return renderMirror();
  }

  const go = t.closest("[data-goto]");
  if (go) { event.preventDefault(); return gotoSpectrum(go.dataset.goto); }

  const copy = t.closest("[data-copy]");
  if (copy) {
    navigator.clipboard?.writeText($("#mgf-block").textContent).then(() => {
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1400);
    });
    return;
  }

  const navLink = t.closest("#stage-nav a");
  if (navLink) {
    event.preventDefault();
    document.getElementById(`stage-${navLink.dataset.stage}`)?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
  }
});

document.addEventListener("keydown", (event) => {
  // Tabs: arrow keys move between them (WAI-ARIA tabs pattern).
  const tab = event.target.closest?.(".tabs [role=tab]");
  if (tab && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
    const tabs = $$(".tabs [role=tab]");
    const i = tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1);
    showTab(tabs[(i + tabs.length) % tabs.length].dataset.tab, { focus: true });
    event.preventDefault();
    return;
  }
  // Explorer: up/down steps through images, unless focus is in another control.
  if (state.tab === "explorer" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    if (event.target.matches?.("input:not(#filter), select, textarea, .scroll, .scroll *")) return;
    event.preventDefault();
    stepImage(event.key === "ArrowDown" ? 1 : -1);
    return;
  }
  const row = event.target.closest?.("[data-hit]");
  if (row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); row.click(); }
});

document.addEventListener("change", (event) => {
  const layer = event.target.dataset?.layer;
  if (layer) $$(`g[data-layer="${layer}"]`).forEach((g) => (g.style.display = event.target.checked ? "" : "none"));
});

$("#filter").addEventListener("input", renderImageList);
$("#source").addEventListener("change", (event) => setSource(event.target.value));
$("#theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  store.set("theme", next);
});

(async function init() {
  const theme = store.get("theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = theme;
  await refreshStatus();
  const hash = location.hash.slice(1);
  const [src, name] = hash.split("/");
  if (src && name) {
    setSource(src, { quiet: true });
    showTab("explorer");
    await loadImages();
    selectImage(decodeURIComponent(name));
  } else if (hash === "binders") {
    showTab("binders");
  } else {
    showTab("overview");
  }
})();
