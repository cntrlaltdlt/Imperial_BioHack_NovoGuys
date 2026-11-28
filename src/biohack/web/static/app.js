"use strict";

// ------------------------------------------------------------ state & utils

const state = {
  source: localStorage.getItem("source") || "data",
  tab: "overview",
  images: [],
  image: null,      // selected image name
  trace: null,      // /api/trace result for it
  spectrumId: null, // selected spectrum within it
  hitIndex: 0,      // selected library hit for the mirror plot
  identifyTimer: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d = 4) => (x === null || x === undefined || Number.isNaN(x) ? "–" : Number(x).toFixed(d));
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");

async function api(path, params = {}) {
  const query = new URLSearchParams({ source: state.source, ...params });
  const response = await fetch(`${path}?${query}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || response.statusText);
  return body;
}

// ------------------------------------------------------------ tooltip

const tooltip = $("#tooltip");
document.addEventListener("mousemove", (event) => {
  const target = event.target.closest?.("[data-tip]");
  if (!target) { tooltip.hidden = true; return; }
  tooltip.innerHTML = target.getAttribute("data-tip");
  tooltip.hidden = false;
  const pad = 14;
  const { innerWidth: w } = window;
  const box = tooltip.getBoundingClientRect();
  let x = event.clientX + pad;
  if (x + box.width > w - 8) x = event.clientX - box.width - pad;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${event.clientY + pad}px`;
});

// ------------------------------------------------------------ charts

function niceTicks(min, max, count = 6) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const ticks = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(+t.toFixed(6));
  return ticks;
}

/**
 * Stick spectrum. `series` is [{peaks:[[mz,i]], cls, name, down}], drawn up
 * from the axis, or down from it when `down` is set (mirror plot).
 */
function stickChart(series, { height = 220, labelTop = 5 } = {}) {
  const W = 860, H = height, m = { l: 44, r: 14, t: 18, b: 30 };
  const all = series.flatMap((s) => s.peaks.map((p) => p[0]));
  if (!all.length) return `<div class="hint">No peaks.</div>`;
  let lo = Math.min(...all), hi = Math.max(...all);
  const padX = Math.max(5, (hi - lo) * 0.04);
  lo = Math.max(0, lo - padX); hi += padX;
  const mirror = series.some((s) => s.down);
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  const zero = mirror ? m.t + (H - m.t - m.b) / 2 : H - m.b;
  const half = mirror ? (H - m.t - m.b) / 2 : H - m.t - m.b;

  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  // recessive grid
  const ys = mirror ? [-1, -0.5, 0.5, 1] : [0.25, 0.5, 0.75, 1];
  for (const g of ys) {
    const y = zero - g * half;
    svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/>`;
    svg += `<text x="${m.l - 6}" y="${y + 4}" text-anchor="end">${Math.abs(g * 100)}%</text>`;
  }
  for (const t of niceTicks(lo, hi)) {
    svg += `<text x="${x(t)}" y="${H - m.b + 16}" text-anchor="middle">${t}</text>`;
  }
  svg += `<text x="${W - m.r}" y="${H - 4}" text-anchor="end">m/z</text>`;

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
      const y = zero - sign * ((inten / max) * half + 5);
      svg += `<text class="lbl" x="${x(mz)}" y="${s.down ? y + 9 : y}" text-anchor="middle">${mz.toFixed(2)}</text>`;
    }
  }
  svg += `<line class="axisline" x1="${m.l}" x2="${W - m.r}" y1="${zero}" y2="${zero}"/>`;
  return svg + `</svg>`;
}

function legend(items) {
  return `<div class="legend">${items
    .map(([name, color]) => `<span><i class="swatch" style="background:var(${color})"></i>${esc(name)}</span>`)
    .join("")}</div>`;
}

function barChart(rows, total) {
  if (!rows.length) return `<div class="hint">No header fields were read.</div>`;
  const W = 520, rowH = 26, labelW = 150, H = rows.length * rowH + 6;
  const max = Math.max(...rows.map((r) => r.count));
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  rows.forEach((r, i) => {
    const y = i * rowH + 4;
    const w = Math.max(2, ((W - labelW - 70) * r.count) / max);
    const tip = `<b>${esc(r.field)}</b><br>${r.count} of ${total} spectra (${pct(r.count, total)})`;
    svg += `<text x="${labelW - 8}" y="${y + 15}" text-anchor="end">${esc(r.field)}</text>`;
    svg += `<rect class="bar" x="${labelW}" y="${y + 4}" width="${w}" height="14" rx="4" data-tip="${esc(tip)}"/>`;
    svg += `<text class="lbl" x="${labelW + w + 6}" y="${y + 15}">${r.count}</text>`;
  });
  return svg + `</svg>`;
}

// ------------------------------------------------------------ status

async function refreshStatus() {
  const pill = $("#status-pill");
  try {
    const s = await (await fetch("/api/status")).json();
    const ref = s.reference;
    pill.className = "pill " + (ref.state === "ready" ? "ok" : ref.state === "loading" ? "busy" : "err");
    pill.textContent = ref.state === "ready" ? "library ready" : ref.state === "loading" ? ref.message + "…" : `library ${ref.state}`;
    pill.title = ref.message;

    const select = $("#source");
    if (!select.options.length) {
      for (const [key, info] of Object.entries(s.sources)) {
        const opt = new Option(info.label + (info.available ? "" : " — missing"), key);
        opt.disabled = !info.available;
        select.add(opt);
      }
      if (!s.sources[state.source]?.available) state.source = Object.keys(s.sources).find((k) => s.sources[k].available) || "example";
      select.value = state.source;
    }

    $("#deps").innerHTML =
      `<div class="deps">` +
      Object.entries(s.dependencies)
        .map(([k, ok]) => `<span>${esc(k)}</span><span class="${ok ? "yes" : "no"}">${ok ? "✓ available" : "✗ missing"}</span>`)
        .join("") +
      `<span>reference library</span><span class="${ref.state === "ready" ? "yes" : "no"}">${esc(ref.state)}</span></div>` +
      `<p class="hint" style="margin-top:10px">${esc(ref.message)}</p>` +
      (s.dependencies["tesseract binary"] ? "" : `<div class="banner warn">Tesseract is not installed, so live extraction cannot run. The explorer will show the spectra already in <code>spectra.mgf</code> instead.</div>`);

    // Keep checking while not ready, so a restarted server shows up without a reload.
    clearTimeout(state.statusTimer);
    if (ref.state !== "ready") state.statusTimer = setTimeout(refreshStatus, ref.state === "loading" ? 3000 : 30000);
    return s;
  } catch (error) {
    pill.className = "pill err";
    pill.textContent = "backend offline";
    clearTimeout(state.statusTimer);
    state.statusTimer = setTimeout(refreshStatus, 10000);
  }
}

// ------------------------------------------------------------ overview

const FLOW = [
  ["Load & straighten", "Darkness map from the min colour channel; deskew scans by the x-axis slope.", "geometry.py"],
  ["Find panels & axes", "Long horizontal lines with evenly spaced ticks are x-axes; stacked plots split into a, b, c.", "geometry.py"],
  ["Calibrate m/z", "OCR tick numbers → robust line fit, then refine with printed peak labels.", "calibrate.py"],
  ["Detect sticks", "Columns standing on the axis; fused blobs split where per-row ink drops.", "sticks.py"],
  ["Read header", "OCR the remaining text: precursor, charge, adduct, energy, instrument.", "header.py"],
  ["Write MGF", "One block per panel; only printed fields go in the header.", "spectra.mgf"],
  ["Identify", "Cosine search of the library; else score candidate fragments.", "structures.csv"],
  ["Match binders", "Dock identified molecules into the five pockets; keep top 3.", "targets.csv"],
];

async function renderOverview() {
  $("#flow").innerHTML = FLOW.map(([b, s, f]) => `<li><b>${b}</b><span>${s}</span><br><code>${f}</code></li>`).join("");
  try {
    const o = await api("/api/overview");
    const tile = (label, value, note = "") =>
      `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div><div class="note">${note}</div></div>`;
    $("#tiles").innerHTML = [
      tile("Images", o.images.toLocaleString(), `${o.jpeg} JPEG · ${o.stacked_images} stacked`),
      tile("Spectra extracted", o.spectra.toLocaleString(), o.files["spectra.mgf"] ? "in spectra.mgf" : "spectra.mgf missing"),
      tile("With peaks", pct(o.with_peaks, o.spectra), `median ${o.median_peaks} peaks each`),
      tile("Molecules named", pct(o.structures_named, o.structures_rows), `${o.structures_named} of ${o.structures_rows} rows`),
      tile("Targets covered", `${o.targets_covered} / 5`, `${o.target_guesses} guesses in targets.csv`),
    ].join("");
    $("#field-chart").innerHTML = barChart(o.fields, o.spectra);
  } catch (error) {
    $("#tiles").innerHTML = `<div class="banner err">${esc(error.message)}</div>`;
  }
}

// ------------------------------------------------------------ explorer

async function loadImages() {
  try {
    const { images } = await api("/api/images");
    state.images = images;
  } catch (error) {
    state.images = [];
  }
  renderImageList();
}

function renderImageList() {
  const filter = $("#filter").value.trim().toLowerCase();
  const shown = state.images.filter((im) => im.name.toLowerCase().includes(filter));
  $("#image-count").textContent = `${shown.length} of ${state.images.length} images`;
  $("#image-list").innerHTML = shown
    .slice(0, 2000)
    .map((im) => {
      const tag = im.ids.length > 1 ? `${im.ids.length} panels` : im.ids.length ? "" : "no MGF";
      return `<li data-name="${esc(im.name)}" class="${im.name === state.image ? "active" : ""}">${esc(im.name)}<span class="tag">${tag}</span></li>`;
    })
    .join("");
}

async function selectImage(name) {
  state.image = name;
  state.trace = null;
  state.spectrumId = null;
  renderImageList();
  history.replaceState(null, "", `#${state.source}/${encodeURIComponent(name)}`);
  $("#stages").innerHTML = `<div class="card empty">Running the extractor on <code>${esc(name)}</code>…</div>`;
  try {
    const trace = await api("/api/trace", { name });
    if (state.image !== name) return;
    state.trace = trace;
    const ids = trace.live ? trace.spectra.map((s) => s.id) : Object.keys(trace.submitted);
    state.spectrumId = ids[0] || null;
    renderStages();
  } catch (error) {
    $("#stages").innerHTML = `<div class="card banner err">${esc(error.message)}</div>`;
  }
}

function stageHead(n, title, meta = "") {
  return `<div class="stage-head"><span class="stage-num">${n}</span><h2>${title}</h2><span class="meta">${meta}</span></div>`;
}

function renderStages() {
  const t = state.trace;
  let html = "";

  if (!t.live) {
    html += `<div class="card banner warn"><b>Live extraction unavailable</b> — showing what the pipeline already wrote to <code>spectra.mgf</code>.
      <pre>${esc(t.error)}</pre></div>`;
  }

  // Stage 1: image + overlay
  html += `<div class="card">${stageHead(1, "Image, panels and sticks", t.live ? `${t.panels.length} panel(s) · ${t.seconds}s` : "")}`;
  if (t.live) {
    html += `<div class="toggles">
      <label><input type="checkbox" data-layer="panels" checked><i class="swatch" style="background:var(--series-3)"></i>panels & axis</label>
      <label><input type="checkbox" data-layer="ticks" checked><i class="swatch" style="background:var(--text-secondary)"></i>ticks read</label>
      <label><input type="checkbox" data-layer="sticks" checked><i class="swatch" style="background:var(--series-1)"></i>sticks found</label>
      <label><input type="checkbox" data-layer="labels" checked><i class="swatch" style="background:var(--series-2)"></i>labels matched</label>
    </div>`;
  }
  html += `<div class="image-wrap"><img src="/api/image?${new URLSearchParams({ source: state.source, name: t.name })}" alt="${esc(t.name)}">${t.live ? overlaySvg(t) : ""}</div>`;
  if (t.live) html += `<p class="hint">Overlay is drawn in the straightened frame the extractor works in. Hover a mark for its values.</p>`;
  html += `</div>`;

  // Stage 2: calibration
  if (t.live) html += calibrationCard(t);

  // Stage 3: peaks and header, per spectrum
  html += peaksCard(t);

  // Stage 4: identification (filled asynchronously)
  html += `<div class="card" id="identify-card">${stageHead(4, "Identification", "")}<div id="identify-body" class="hint">Loading…</div></div>`;

  $("#stages").innerHTML = html;
  loadIdentification();
}

function overlaySvg(t) {
  const [W, H] = t.image_size;
  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
  const ns = `vector-effect="non-scaling-stroke"`;
  const dot = Math.max(5, W / 140); // markers stay visible when a big image is shown small
  svg += `<g data-layer="panels">`;
  t.panels.forEach((p, i) => {
    const b = p.box;
    const tip = `<b>Panel ${p.spectrum_id ?? i}</b><br>rows ${b.top}–${b.baseline_bottom}, cols ${b.left}–${b.right}<br>${b.boxed ? "framed" : "open"} axes`;
    svg += `<rect x="${b.left}" y="${b.top}" width="${b.right - b.left}" height="${b.baseline_top - b.top}" fill="var(--series-3)" fill-opacity="0.05" stroke="var(--series-3)" stroke-width="2" ${ns} data-tip="${esc(tip)}"/>`;
    svg += `<line x1="${b.left}" x2="${b.right}" y1="${p.baseline}" y2="${p.baseline}" stroke="var(--series-3)" stroke-width="2" ${ns}/>`;
  });
  svg += `</g><g data-layer="ticks">`;
  const last = t.panels[t.panels.length - 1]?.box;
  if (last) {
    const read = new Map(t.tick_readings.map((r) => [r.x, r.value]));
    for (const x of t.ticks) {
      const value = read.get(x);
      const tip = value !== undefined ? `tick at column ${fmt(x, 1)}<br>OCR read <b>${value}</b>` : `tick at column ${fmt(x, 1)}<br>number not read`;
      svg += `<circle cx="${x}" cy="${last.baseline_bottom + dot}" r="${dot}" fill="${value !== undefined ? "var(--text-secondary)" : "none"}" stroke="var(--text-secondary)" stroke-width="1.5" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  svg += `</g><g data-layer="sticks">`;
  const cal = t.calibration;
  for (const p of t.panels) {
    for (const s of p.sticks) {
      const mz = cal ? cal.slope * s.x + cal.intercept : null;
      const tip = `<b>stick</b> in ${esc(p.spectrum_id)}<br>column ${fmt(s.x, 2)}<br>height ${fmt(s.height, 1)} px${mz !== null ? `<br>≈ m/z ${fmt(mz)}` : ""}`;
      svg += `<line x1="${s.x}" x2="${s.x}" y1="${p.baseline}" y2="${s.top_row}" stroke="var(--series-1)" stroke-width="2.5" stroke-opacity="0.85" ${ns}/>`;
      svg += `<line x1="${s.x}" x2="${s.x}" y1="${p.baseline}" y2="${s.top_row}" stroke="transparent" stroke-width="10" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  svg += `</g><g data-layer="labels">`;
  for (const p of t.panels) {
    for (const l of p.labels) {
      if (l.stick_x === undefined) continue;
      const tip = `<b>label ${l.value}</b>${l.adduct ? ` ${esc(l.adduct)}` : ""}<br>stick column ${fmt(l.stick_x, 2)}<br>residual ${fmt(l.residual_da, 4)} Da`;
      svg += `<circle cx="${l.stick_x}" cy="${l.stick_top}" r="${dot * 1.1}" fill="var(--series-2)" stroke="#fff" stroke-width="2" ${ns} data-tip="${esc(tip)}"/>`;
    }
  }
  return svg + `</g></svg>`;
}

function calibrationCard(t) {
  const eq = (c) => (c ? `m/z = ${fmt(c.slope, 6)} × column ${c.intercept >= 0 ? "+" : "−"} ${fmt(Math.abs(c.intercept), 3)}` : "–");
  const labels = t.panels.flatMap((p) => p.labels.map((l) => ({ ...l, panel: p.spectrum_id })));
  const matched = labels.filter((l) => l.residual_da !== undefined);
  const rms = matched.length ? Math.sqrt(matched.reduce((a, l) => a + l.residual_da ** 2, 0) / matched.length) : null;
  let html = `<div class="card">${stageHead(2, "Axis calibration", `from ${esc(t.calibration_source ?? "nothing")}`)}`;
  if (!t.calibration) {
    html += `<div class="banner err">No calibration could be fitted, so no peaks were written for this image.</div>`;
  }
  html += `<div class="grid2"><div>
      <dl class="kv">
        <dt>Rough (ticks)</dt><dd>${eq(t.rough_calibration)}</dd>
        <dt>Refined (labels)</dt><dd>${eq(t.calibration)}</dd>
        <dt>Pixel width</dt><dd>${t.calibration ? fmt(t.calibration.slope, 4) + " Da / px" : "–"}</dd>
        <dt>Labels matched</dt><dd>${matched.length} of ${labels.length}${rms !== null ? ` · RMS residual ${fmt(rms, 4)} Da` : ""}</dd>
        <dt>Text height</dt><dd>${t.text_height ?? "–"} px</dd>
      </dl>
      <h3>Tick numbers read (${t.tick_readings.length} of ${t.ticks.length} ticks)</h3>
      <div class="scroll"><table><tr><th class="num">column</th><th class="num">value</th><th class="num">fit error (px)</th></tr>
      ${t.tick_readings
        .map((r) => {
          const c = t.rough_calibration;
          const err = c ? (c.slope * r.x + c.intercept - r.value) / c.slope : null;
          return `<tr><td class="num">${fmt(r.x, 1)}</td><td class="num">${r.value}</td><td class="num">${fmt(err, 2)}</td></tr>`;
        })
        .join("")}</table></div>
    </div><div>
      <h3 style="margin-top:0">Peak labels OCR'd</h3>
      <div class="scroll"><table><tr><th>panel</th><th class="num">label</th><th>adduct</th><th class="num">residual (Da)</th></tr>
      ${labels
        .map((l) => `<tr><td>${esc(l.panel)}</td><td class="num">${l.value}</td><td>${esc(l.adduct ?? "")}</td><td class="num">${l.residual_da === undefined ? "no stick" : fmt(l.residual_da, 4)}</td></tr>`)
        .join("") || `<tr><td colspan="4" class="hint">No labels printed or read.</td></tr>`}
      </table></div>
    </div></div></div>`;
  return html;
}

function currentSpectra(t) {
  if (t.live) return t.spectra;
  return Object.entries(t.submitted).map(([id, s]) => ({ id, metadata: s.metadata, peaks: s.peaks, mgf: null }));
}

function spectrumTabs(spectra) {
  if (spectra.length < 2) return "";
  return `<div class="seg">${spectra
    .map((s) => `<button data-spectrum="${esc(s.id)}" class="${s.id === state.spectrumId ? "active" : ""}">${esc(s.id)}</button>`)
    .join("")}</div>`;
}

function peaksCard(t) {
  const spectra = currentSpectra(t);
  const s = spectra.find((x) => x.id === state.spectrumId) || spectra[0];
  let html = `<div class="card" id="peaks-card">${stageHead(3, "Peaks and header → spectra.mgf", s ? `${s.peaks.length} peaks` : "")}`;
  if (!s) return html + `<div class="hint">No spectrum for this image.</div></div>`;
  html += spectrumTabs(spectra);
  const panel = t.live ? t.panels.find((p) => p.spectrum_id === s.id) : null;
  const meta = Object.entries(s.metadata).filter(([k]) => k !== "TITLE");
  const mgf =
    s.mgf ??
    ["BEGIN IONS", `TITLE=${s.id}`, ...meta.map(([k, v]) => `${k}=${v}`), ...s.peaks.map(([a, b]) => `${a.toFixed(4)} ${b.toFixed(4)}`), "END IONS"].join("\n");
  html += legend([["Extracted peaks (relative intensity)", "--series-1"]]);
  html += stickChart([{ peaks: s.peaks, cls: "stick-q", name: s.id }]);
  html += `<div class="grid2" style="margin-top:10px"><div>
      <h3 style="margin-top:0">Header read off the picture</h3>
      ${meta.length ? `<dl class="kv">${meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<p class="hint">No header fields printed (or none read).</p>`}
      ${panel && panel.other_text.length ? `<h3>Other text OCR'd</h3><div class="smiles">${panel.other_text.map(esc).join("<br>")}</div>` : ""}
    </div><div>
      <h3 style="margin-top:0">MGF block</h3>
      <pre class="mgf">${esc(mgf)}</pre>
    </div></div></div>`;
  return html;
}

// ------------------------------------------------------------ identification

async function loadIdentification() {
  clearTimeout(state.identifyTimer);
  const id = state.spectrumId;
  const body = $("#identify-body");
  if (!body) return;
  if (!id) { body.textContent = "No spectrum to identify."; return; }
  try {
    const r = await api("/api/identify", { id });
    if (state.spectrumId !== id || !$("#identify-body")) return;
    state.identify = r;
    state.hitIndex = Math.max(0, (r.library_hits || []).findIndex((h) => h.chosen));
    renderIdentification();
    if (r.reference.state === "loading") state.identifyTimer = setTimeout(loadIdentification, 4000);
  } catch (error) {
    body.innerHTML = `<div class="banner err">${esc(error.message)}</div>`;
  }
}

function molBox(svg, width = 240) {
  return svg ? `<div class="mol" style="width:${width}px">${svg}</div>` : `<div class="hint">No structure.</div>`;
}

function renderIdentification() {
  const r = state.identify;
  const spectra = currentSpectra(state.trace);
  let html = spectrumTabs(spectra);

  if (r.error) html += `<div class="banner err">${esc(r.error)}</div>`;

  if (!r.decision) {
    const ref = r.reference;
    html += `<div class="banner ${ref.state === "loading" ? "warn" : "err"}">Live search ${ref.state === "loading" ? "waits for the library to finish loading" : "is unavailable"}: ${esc(ref.message)}</div>`;
    html += `<h3>Submitted answer (structures.csv)</h3>`;
    html += submittedRow(r);
    $("#identify-body").innerHTML = html;
    $("#identify-body").className = "";
    return;
  }

  const q = r.query, th = r.thresholds, d = r.decision;
  const hits = r.library_hits || [];
  const best = hits.find((h) => h.chosen);
  const cand = (r.candidate_hits || [])[0];
  const strong = best && best.score >= th.strong_library && !best.shifted;
  const libSoft = !best || best.shifted;

  html += `<div class="decision">
    <div class="step pass"><span class="icon">1</span><div>Precursor <b>${fmt(q.precursor)}</b> ${q.precursor_stated ? "printed on the figure" : "inferred from the heaviest peak"} ·
      ${q.positive === null ? "ion mode unknown" : q.positive ? "positive mode" : "negative mode"} ·
      search window ±${th.precursor_window} Da (analogues up to ±250 Da)${q.formula ? ` · printed formula <b>${esc(q.formula)}</b> filters library and candidates` : ""}. ${r.library_considered} library spectra re-scored.</div></div>
    <div class="step ${strong ? "pass" : "fail"}"><span class="icon">${strong ? "✓" : "✗"}</span><div>Strong library match needs cosine ≥ ${th.strong_library} at the same precursor.
      Best compound: ${best ? `<b>${fmt(best.score, 3)}</b>${best.shifted ? " (analogue — shifted precursor)" : ""}` : "none"}.</div></div>
    ${strong ? "" : `<div class="step ${cand && cand.score >= th.min_candidate && libSoft ? "pass" : "fail"}"><span class="icon">${cand && cand.score >= th.min_candidate && libSoft ? "✓" : "✗"}</span><div>
      Candidate structures: ${r.candidates_in_mass_window} fit the precursor mass${q.formula ? " and formula" : ""}.
      Best explains <b>${cand ? fmt(cand.score * 100, 1) + "%" : "–"}</b> of the intensity (needs ≥ ${th.min_candidate * 100}%, and the library hit must be weak or an analogue).</div></div>`}
    <div class="step final"><span class="icon">→</span><div>Answer: <span class="badge ${esc(d.source)}">${esc(d.source)}</span>
      score ${fmt(d.score, 3)} ${d.note ? `· <span class="smiles">${esc(d.note)}</span>` : ""}</div></div>
  </div>`;

  html += `<div class="result-row"><div>${molBox(r.decision_svg, 250)}
      <div class="smiles" style="margin-top:6px">${esc(d.smiles) || "no call"}</div>
      <div class="smiles">InChIKey14 ${esc(d.inchikey14) || "–"}</div>
      ${r.submitted && r.submitted.inchikey14 && d.inchikey14 && r.submitted.inchikey14 !== d.inchikey14 ? `<div class="banner warn">structures.csv holds a different answer (${esc(r.submitted.inchikey14)}); re-run <code>biohack-identify</code> to update it.</div>` : ""}
    </div><div>
      <h3 style="margin-top:0">Mirror plot: extracted (up) vs library hit (down)</h3>
      <div id="mirror"></div>
    </div></div>`;

  html += `<h3>Library hits (click to compare)</h3><div class="scroll"><table>
    <tr><th>#</th><th class="num">score</th><th>type</th><th class="num">precursor</th><th>adduct</th><th>formula</th><th>library entry</th></tr>
    ${hits
      .map(
        (h, i) => `<tr class="clickable ${i === state.hitIndex ? "selected" : ""}" data-hit="${i}">
        <td>${i + 1}${h.chosen ? " ★" : ""}</td><td class="num">${fmt(h.score, 3)}</td><td>${h.shifted ? "analogue" : "exact"}</td>
        <td class="num">${fmt(h.precursor)}</td><td>${esc(h.adduct)}</td><td>${esc(h.formula)}</td><td class="smiles">${esc(h.title)}</td></tr>`
      )
      .join("") || `<tr><td colspan="7" class="hint">No library spectra within the precursor window.</td></tr>`}
  </table></div>`;

  if ((r.candidate_hits || []).length) {
    html += `<h3>Candidate structures that fit the mass (fragment explanation)</h3><div class="scroll"><table>
      <tr><th>candidate</th><th class="num">explained</th><th>as</th><th class="num">mass</th><th>SMILES</th></tr>
      ${r.candidate_hits
        .map((c) => `<tr><td>${esc(c.id)}</td><td class="num">${fmt(c.score * 100, 1)}%</td><td>${esc(c.adduct)}</td><td class="num">${fmt(c.mass)}</td><td class="smiles">${esc(c.smiles)}</td></tr>`)
        .join("")}
    </table></div>`;
  }

  $("#identify-body").innerHTML = html;
  $("#identify-body").className = "";
  renderMirror();
}

function renderMirror() {
  const r = state.identify;
  const hit = (r.library_hits || [])[state.hitIndex];
  const box = $("#mirror");
  if (!box) return;
  if (!hit) { box.innerHTML = stickChart([{ peaks: r.query.peaks, cls: "stick-q", name: "extracted" }]); return; }
  box.innerHTML =
    legend([["Extracted from image", "--series-1"], [`Library #${state.hitIndex + 1} (${fmt(hit.score, 3)})`, "--series-2"]]) +
    stickChart(
      [
        { peaks: r.query.peaks, cls: "stick-q", name: "extracted" },
        { peaks: hit.peaks, cls: "stick-r", name: `library #${state.hitIndex + 1}`, down: true },
      ],
      { height: 280, labelTop: 4 }
    ) +
    `<div style="display:flex;gap:12px;align-items:center;margin-top:6px">${molBox(hit.svg, 140)}<div class="smiles">${esc(hit.smiles)}</div></div>`;
}

function submittedRow(r) {
  const s = r.submitted || {};
  if (!s.smiles && !s.inchikey14) return `<p class="hint">No call in structures.csv for ${esc(r.id)}.</p>`;
  return `<div class="result-row"><div>${molBox(r.submitted_svg, 250)}</div><div>
    <dl class="kv"><dt>spectrum</dt><dd>${esc(r.id)}</dd><dt>SMILES</dt><dd>${esc(s.smiles) || "–"}</dd><dt>InChIKey14</dt><dd>${esc(s.inchikey14) || "–"}</dd></dl></div></div>`;
}

// ------------------------------------------------------------ binders

async function renderBinders() {
  const box = $("#binder-cards");
  box.innerHTML = `<div class="hint">Loading…</div>`;
  try {
    const { targets } = await api("/api/binders");
    if (!targets.length) {
      box.innerHTML = `<div class="card empty">No targets yet — <code>targets.csv</code> is empty and no pockets were found.</div>`;
      return;
    }
    box.innerHTML = targets
      .map((t) => {
        const p = t.pocket;
        const pocket = p
          ? `<p class="hint">Pocket centre (${fmt(+p.centre_x, 1)}, ${fmt(+p.centre_y, 1)}, ${fmt(+p.centre_z, 1)}) Å · box ${p.size_x} × ${p.size_y} × ${p.size_z} Å</p>`
          : "";
        const guesses = t.guesses.length
          ? t.guesses
              .map(
                (g) => `<div class="guess">${molBox(g.svg, 110)}<div>
                <div><span class="rank">#${esc(g.rank)}</span> spectrum <a href="#" data-goto="${esc(g.spectrum_id)}"><code>${esc(g.spectrum_id)}</code></a></div>
                <div class="smiles">${esc(g.smiles) || "structure not identified"}</div></div></div>`
              )
              .join("")
          : `<div class="banner warn">No guesses yet. Docking (step 6) fills this in.</div>`;
        return `<div class="card"><h2>Target ${esc(t.target_id)}</h2>${pocket}${guesses}
          <p class="hint" style="margin-top:8px">Rank-1 pose: ${t.pose_file ? `<code>${esc(t.pose_file)}</code>` : "not written yet"}</p></div>`;
      })
      .join("");
  } catch (error) {
    box.innerHTML = `<div class="banner err">${esc(error.message)}</div>`;
  }
}

// ------------------------------------------------------------ wiring

function showTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("active", s.id === `tab-${tab}`));
  if (tab === "overview") { renderOverview(); refreshStatus(); }
  if (tab === "binders") renderBinders();
  if (tab === "explorer" && !state.images.length) loadImages();
}

document.addEventListener("click", (event) => {
  const tabButton = event.target.closest(".tabs button");
  if (tabButton) return showTab(tabButton.dataset.tab);

  const li = event.target.closest(".image-list li");
  if (li) return selectImage(li.dataset.name);

  const spec = event.target.closest("[data-spectrum]");
  if (spec) {
    state.spectrumId = spec.dataset.spectrum;
    $("#peaks-card").outerHTML = peaksCard(state.trace);
    $("#identify-body").innerHTML = "Loading…";
    return loadIdentification();
  }

  const row = event.target.closest("[data-hit]");
  if (row) {
    state.hitIndex = +row.dataset.hit;
    document.querySelectorAll("[data-hit]").forEach((r) => r.classList.toggle("selected", r === row));
    return renderMirror();
  }

  const go = event.target.closest("[data-goto]");
  if (go) {
    event.preventDefault();
    const id = go.dataset.goto;
    const stem = id.replace(/[a-z]$/, "");
    showTab("explorer");
    const open = () => {
      const im = state.images.find((i) => i.name.startsWith(stem + "."));
      if (im) selectImage(im.name).then(() => {
        if (state.trace && id !== state.spectrumId) document.querySelector(`[data-spectrum="${id}"]`)?.click();
      });
    };
    state.images.length ? open() : loadImages().then(open);
  }
});

document.addEventListener("change", (event) => {
  const layer = event.target.dataset?.layer;
  if (layer) {
    document.querySelectorAll(`g[data-layer="${layer}"]`).forEach((g) => (g.style.display = event.target.checked ? "" : "none"));
  }
});

$("#filter").addEventListener("input", renderImageList);
$("#source").addEventListener("change", (event) => {
  state.source = event.target.value;
  localStorage.setItem("source", state.source);
  state.images = [];
  state.image = null;
  $("#stages").innerHTML = `<div class="card empty">Pick an image on the left to run the extractor on it and follow each stage.</div>`;
  showTab(state.tab);
  if (state.tab !== "explorer") loadImages();
});
$("#theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
});

(async function init() {
  const theme = localStorage.getItem("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = theme;
  await refreshStatus();
  const [src, name] = location.hash.slice(1).split("/");
  if (src && name) {
    state.source = src;
    $("#source").value = src;
    showTab("explorer");
    await loadImages();
    selectImage(decodeURIComponent(name));
  } else {
    showTab("overview");
  }
})();
