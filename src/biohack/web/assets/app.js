import {icon, landscape, drawSpectrum, drawPose} from './graphics.js';
import {present} from './presentation.js';

const main = document.querySelector('main');
const fmt = n => n.toLocaleString('en-US');
const pad = n => String(n).padStart(2, '0');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const spectrumLink = id => '#spectra/' + encodeURIComponent(id);
const details = new Map();
let workspace, spectraById, rankedIds, selection;
let query = '', filter = 'all', page = 0;
const pageSize = 20;
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon, 16); });

async function json(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load ' + path);
  return response.json();
}

async function spectrum(id) {
  if (!details.has(id)) details.set(id, json('/api/spectra/' + encodeURIComponent(id)));
  try { return await details.get(id); }
  catch (error) { details.delete(id); throw error; }
}

const redraw = new WeakMap();
const observer = new ResizeObserver(entries => entries.forEach(({target}) => redraw.get(target)?.()));
function watch(el, fn) {
  redraw.set(el, fn); observer.observe(el); fn();
}

function message(title, body) {
  return '<section class="panel message"><h2>' + esc(title) + '</h2><p>' + esc(body) + '</p></section>';
}

function context(text) {
  return '<div class="context"><span class="context-line"></span>' + text + '</div>';
}

function metric(name, value, symbol) {
  return '<div class="metric"><div><div class="metric-label">' + name + '</div><strong>' + fmt(value) + '</strong></div>'
    + '<span class="metric-icon">' + icon(symbol, 22) + '</span></div>';
}

function panelHead(title, sub, action = '') {
  return '<div class="panel-head"><div><h2>' + title + '</h2><p>' + sub + '</p></div>' + action + '</div>';
}

function overview() {
  const {spectra, targets} = workspace;
  const rows = targets.map(t => {
    const guesses = [1,2,3].map(rank => {
      const match = t.matches.find(m => m.rank === rank);
      if (!match) return '<td>—</td>';
      const selected = selection?.target === t.id && selection.rank === rank;
      return '<td><button type="button" class="rank-chip' + (selected ? ' selected' : '') + '" data-target="' + t.id
        + '" data-rank="' + rank + '" aria-pressed="' + selected + '" aria-label="Preview spectrum ' + esc(match.spectrum)
        + ', target ' + t.id + ', rank ' + rank + '">' + esc(match.spectrum) + '</button></td>';
    }).join('');
    return '<tr><td><a class="target-name" href="#targets/' + t.id + '"><span class="target-icon">' + icon('target', 16)
      + '</span>Target ' + pad(t.id) + '</a></td>' + guesses + '</tr>';
  }).join('');
  main.innerHTML = '<section class="hero"><div class="hero-art" aria-hidden="true"><canvas></canvas></div><div class="hero-copy">'
    + context('NOVOGAIA TRACK <span class="context-slash">/</span> IMPERIAL BIOHACK')
    + '<h1>Needles in a Haystack</h1><p>Trace natural compounds from mass spectra to the<br class="wide-break"> protein targets they may bind.</p>'
    + '<div class="hero-actions"><a class="button primary" href="#present">' + icon('play',16) + 'Present project</a>'
    + '<a class="button explore-link" href="#spectra">Explore spectra ' + icon('arrow',16) + '</a></div></div></section>'
    + '<section class="metrics" aria-label="Submission summary">'
    + metric('Extracted spectra', spectra.length, 'spectrum') + metric('Structure assignments', spectra.filter(s => s.assigned).length, 'structure')
    + metric('Protein targets', targets.length, 'target') + metric('Docked poses', targets.filter(t => t.pose).length, 'box') + '</section>'
    + '<div class="dashboard-grid"><section class="panel assignments">'
    + panelHead('Target assignments', 'Ranked spectrum candidates for each protein.', '<a class="text-link" href="#targets">View targets ' + icon('external',14) + '</a>')
    + (rows ? '<div class="table-scroll"><table class="ranking-table"><thead><tr><th>Protein target</th><th>Rank 1</th><th>Rank 2</th><th>Rank 3</th></tr></thead><tbody>'
      + rows + '</tbody></table></div>' : '<p class="empty">No target assignments available.</p>')
    + '</section><section class="panel preview" id="preview">'
    + panelHead('Spectrum preview', 'Extracted fragment intensities by mass-to-charge ratio.')
    + '<div id="preview-body" aria-live="polite"></div></section></div>';
  landscape(main.querySelector('canvas'));
  main.querySelectorAll('.rank-chip').forEach(button => button.addEventListener('click', () => {
    const target = targets.find(t => t.id === Number(button.dataset.target));
    const match = target.matches.find(m => m.rank === Number(button.dataset.rank));
    selection = {target:target.id, rank:match.rank, id:match.spectrum};
    main.querySelectorAll('.rank-chip').forEach(el => {
      el.classList.toggle('selected', el === button);
      el.setAttribute('aria-pressed', el === button);
    });
    preview();
  }));
  preview();
}

async function preview() {
  const container = document.querySelector('#preview-body');
  const oldPlot = container.querySelector('.plot');
  if (oldPlot) observer.unobserve(oldPlot);
  const item = selection;
  if (!item) { container.innerHTML = '<p class="empty">No spectra available.</p>'; return; }
  container.setAttribute('aria-busy', 'true');
  try {
    const data = await spectrum(item.id);
    if (!container.isConnected || selection !== item) return;
    const base = data.peaks.reduce((best, p) => !best || p[1] > best[1] ? p : best, null);
    container.innerHTML = '<div class="preview-meta"><a class="spectrum-id" href="' + spectrumLink(data.id) + '"><span class="live-bar"></span>Spectrum '
      + esc(data.id) + '</a>' + (item.target ? '<span class="meta-note">Target ' + pad(item.target) + ' <b>·</b> Rank ' + item.rank + '</span>' : '')
      + '</div><div class="plot-label">Relative intensity (%)</div><div class="plot"></div><div class="preview-foot"><span><strong>' + data.peaks.length
      + '</strong> peaks' + (base ? ' <b>·</b> Base peak <strong>' + base[0].toFixed(4) + '</strong>' : '')
      + '</span><a class="text-link" href="' + spectrumLink(data.id) + '">Inspect ' + icon('arrow',14) + '</a></div>';
    const plot = container.querySelector('.plot');
    watch(plot, () => drawSpectrum(plot, data.peaks));
  } catch {
    if (container.isConnected && selection === item) container.innerHTML = '<p class="empty">Spectrum data unavailable.</p>';
  } finally {
    if (selection === item) container.setAttribute('aria-busy', 'false');
  }
}

function pageHeader(eyebrow, title, sub, action = '') {
  return '<div class="page-head"><div>' + context(eyebrow) + '<h1>' + title + '</h1><p>' + sub + '</p></div>' + action + '</div>';
}

function library() {
  main.innerHTML = pageHeader('DISCOVERY WORKSPACE', 'Spectrum library', 'Search the extracted spectra and inspect their structure assignments.')
    + '<section class="panel library"><div class="library-tools"><label class="search">' + icon('search')
    + '<input type="search" placeholder="Search spectrum ID or InChIKey" aria-label="Search spectrum ID or InChIKey" value="' + esc(query) + '"></label>'
    + '<label class="filter">' + icon('filter',16) + '<select aria-label="Filter spectra"><option value="all">All spectra</option>'
    + '<option value="ranked">Ranked candidates</option><option value="assigned">With structure</option><option value="unassigned">Without structure</option>'
    + '</select></label></div><div id="library-results"></div></section>';
  const search = main.querySelector('input'), select = main.querySelector('select');
  select.value = filter;
  search.oninput = () => { query = search.value; page = 0; libraryResults(); };
  select.onchange = () => { filter = select.value; page = 0; libraryResults(); };
  libraryResults();
}

function libraryResults() {
  const q = query.trim().toLowerCase().replace(/^#/, '');
  const matches = workspace.spectra.filter(s => (s.id.toLowerCase().includes(q) || s.key.toLowerCase().includes(q))
    && (filter === 'all' || (filter === 'ranked' && rankedIds.has(s.id)) || (filter === 'assigned' && s.assigned) || (filter === 'unassigned' && !s.assigned)));
  const container = document.querySelector('#library-results');
  const pages = Math.ceil(matches.length / pageSize);
  page = Math.min(page, Math.max(0,pages-1));
  const start = page * pageSize;
  const rows = matches.slice(start,start+pageSize).map(s => '<tr><td><a class="table-link" href="' + spectrumLink(s.id) + '">' + icon('spectrum',15)
    + '<span class="mono">' + esc(s.id) + '</span></a></td><td class="mono">' + s.peaks + '</td><td class="mono">' + (esc(s.precursor) || '—')
    + '</td><td class="mono">' + (esc(s.key) || (s.assigned ? 'SMILES only' : 'Unassigned')) + '</td><td>'
    + (rankedIds.has(s.id) ? '<span class="tag">Ranked</span>' : '—') + '</td></tr>').join('');
  container.innerHTML = (rows ? '<div class="table-scroll"><table><thead><tr><th>Spectrum ID</th><th>Peaks</th><th>Precursor m/z</th><th>InChIKey14</th><th>Target match</th></tr></thead><tbody>'
    + rows + '</tbody></table></div>' : '<div class="empty"><h3>No matching spectra</h3><p>Try another spectrum ID, InChIKey, or filter.</p></div>')
    + '<div class="pagination"><span role="status">' + (matches.length ? fmt(start+1) + '–' + fmt(Math.min(start+pageSize,matches.length)) + ' of ' : '')
    + fmt(matches.length) + ' spectra</span><div><button class="icon-btn prev" aria-label="Previous page" ' + (page === 0 ? 'disabled' : '') + '>' + icon('left',15)
    + '</button><span>' + (pages ? (page+1) + ' / ' + pages : '0 / 0') + '</span><button class="icon-btn next" aria-label="Next page" '
    + (page+1 >= pages ? 'disabled' : '') + '>' + icon('chevron',15) + '</button></div></div>';
  container.querySelector('.prev').onclick = () => { page--; libraryResults(); main.querySelector('.library-tools').scrollIntoView({block:'nearest'}); };
  container.querySelector('.next').onclick = () => { page++; libraryResults(); main.querySelector('.library-tools').scrollIntoView({block:'nearest'}); };
}

function recordList(rows) {
  return '<dl class="records">' + rows.map(([name,value]) => '<div><dt>' + esc(name) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>';
}

async function inspect(id) {
  main.innerHTML = '<a class="backlink" href="#spectra">' + icon('back',15) + 'Spectrum library</a><div id="inspector"><p class="loading">Loading spectrum…</p></div>';
  const host = document.querySelector('#inspector');
  try {
    const data = await spectrum(id);
    if (!host.isConnected) return;
    const hits = workspace.targets.flatMap(t => t.matches.filter(m => m.spectrum === id).map(m => [t.id,m.rank]));
    const status = hits.map(([target,rank]) => '<a class="tag" href="#targets/' + target + '">Target ' + pad(target) + ' · Rank ' + rank + ' ' + icon('external',12) + '</a>').join('');
    const keys = Object.entries(data.metadata);
    const properties = [];
    if (data.formula) properties.push(['Molecular formula', data.formula]);
    if (data.mass != null) properties.push(['Exact mass', data.mass.toFixed(4) + ' Da']);
    if (data.key) properties.push(['InChIKey14', data.key]);
    host.innerHTML = '<div class="record-head"><h1>Spectrum ' + esc(data.id) + '</h1><div class="tags">' + status + '</div></div>'
      + '<div class="detail-grid"><section class="panel">' + panelHead('Fragment spectrum', fmt(data.peaks.length) + ' extracted peaks.')
      + '<div class="detail-chart"><div class="plot-label">Relative intensity (%)</div><div class="plot large-plot"></div></div></section><section class="panel">'
      + panelHead('Assigned structure', 'Molecule proposed for this spectrum.')
      + (data.formula ? '<div class="chem-diagram"><img src="/api/diagrams/' + encodeURIComponent(id) + '" alt="Molecular structure for spectrum ' + esc(id) + '"></div>' : '')
      + (properties.length ? recordList(properties) : '<p class="empty">No structure assigned.</p>') + '</section></div>'
      + '<div class="detail-grid lower"><section class="panel">' + panelHead('Peak list', 'Mass-to-charge ratios and extracted intensities.')
      + (data.peaks.length ? '<div class="peak-list"><table><thead><tr><th>m/z</th><th>Intensity</th></tr></thead><tbody>'
      + data.peaks.map(([mass,intensity]) => '<tr><td class="mono">' + mass.toFixed(4) + '</td><td class="mono">' + intensity.toFixed(4) + '</td></tr>').join('')
      + '</tbody></table></div>' : '<p class="empty">No peaks available.</p>') + '</section><section class="panel">'
      + panelHead('Spectrum metadata', 'Fields recorded in the extracted spectrum.')
      + (keys.length ? recordList(keys) : '<p class="empty compact">No metadata fields recorded.</p>')
      + (data.smiles ? '<div class="smiles"><h3>Assigned SMILES</h3><code>' + esc(data.smiles) + '</code></div>' : '')
      + '</section></div>'
      + (data.image ? '<details class="panel source"><summary>Source image &amp; extraction <span class="mono">' + esc(data.image) + '</span></summary>'
        + '<div class="source-inner"><a href="/api/images/' + encodeURIComponent(id) + '" target="_blank" rel="noopener" aria-label="Open the full source image">'
        + '<img loading="lazy" src="/api/images/' + encodeURIComponent(id) + '" alt="Original spectrum figure ' + esc(data.image) + '"></a>'
        + '<div><h3>Extract peaks from this image</h3><p>Run the local image reader on every panel and save a fresh MGF.</p>'
        + '<button type="button" class="button run-extract">Run extraction ' + icon('arrow',15) + '</button>'
        + '<div class="extract-result" role="status"></div></div></div></details>' : '');
    const plot = host.querySelector('.plot');
    watch(plot, () => drawSpectrum(plot, data.peaks));
    const run = host.querySelector('.run-extract');
    if (run) run.onclick = () => extractSource(run, data);
  } catch {
    if (host.isConnected) host.innerHTML = message('Spectrum unavailable', 'Return to the library to select an available spectrum.');
  }
}

async function extractSource(button, data) {
  const output = button.nextElementSibling;
  button.disabled = true;
  output.textContent = 'Reading axes, peak labels and fragment intensities…';
  try {
    const response = await fetch('/api/extract/' + encodeURIComponent(data.id), {
      method:'POST', headers:{'X-NovaGuys':'extract'}
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Extraction failed.');
    if (!output.isConnected) return;
    output.innerHTML = result.panels.map(p => '<div>Spectrum ' + esc(p.id) + ' · ' + p.count + ' peaks</div>').join('')
      + '<button type="button" class="text-link save-mgf">Download extracted MGF ' + icon('download',14) + '</button>';
    output.querySelector('.save-mgf').onclick = () => {
      const url = URL.createObjectURL(new Blob([result.mgf], {type:'text/plain'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = data.image.replace(/\.[^.]+$/, '') + '.mgf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  } catch (error) {
    output.textContent = error.message;
  } finally { button.disabled = false; }
}

function targetView(id) {
  const targets = workspace.targets;
  const target = id ? targets.find(t => String(t.id) === id) : targets[0];
  main.innerHTML = pageHeader('DISCOVERY WORKSPACE', 'Protein targets', 'Review the ranked binder candidates and the saved pose for each target.')
    + '<div class="target-tabs" aria-label="Choose a protein target">' + targets.map(t => '<a href="#targets/' + t.id + '" '
      + (t === target ? 'aria-current="page" class="current"' : '') + '>' + icon('target',16) + 'Target ' + pad(t.id) + '</a>').join('') + '</div>';
  if (!target) { main.insertAdjacentHTML('beforeend', message('Target unavailable', 'No matching target was found in this submission.')); return; }
  const candidates = target.matches.map(m => {
    const s = spectraById.get(m.spectrum);
    return '<a class="candidate" href="' + spectrumLink(m.spectrum) + '"><span class="rank-num">R' + m.rank + '</span><span><strong>Spectrum ' + esc(m.spectrum)
      + '</strong><small class="mono">' + esc(s?.key || 'No InChIKey recorded') + '</small></span>' + icon('arrow',16) + '</a>';
  }).join('');
  main.insertAdjacentHTML('beforeend', '<div class="detail-grid target-grid"><section class="panel">' + panelHead('Target ' + pad(target.id), 'Spectrum candidates in submitted rank order.')
    + '<div class="candidates">' + candidates + '</div></section><section class="panel">' + panelHead('Docked pose', 'Saved ligand coordinates for Target ' + pad(target.id) + '.',
      target.pose ? '<a class="text-link" href="/download/poses/target_' + target.id + '.sdf" download>SDF ' + icon('download',14) + '</a>' : '')
    + (target.pose ? '<div class="pose-stage"><canvas tabindex="0" aria-label="Docked ligand. Drag or use arrow keys to rotate."></canvas></div><div class="pose-caption"><span>Drag or use arrow keys to rotate</span><span class="mono">SDF · 3D</span></div>'
      : '<div class="empty">No pose file available.</div>') + '</section></div>');
  if (target.pose) loadPose(main.querySelector('.pose-stage'), target.id);
}

async function loadPose(host, id) {
  try {
    const pose = await json('/api/poses/' + id);
    if (!host.isConnected) return;
    const canvas = host.querySelector('canvas');
    const paint = drawPose(canvas, pose);
    if (paint) watch(canvas, paint);
  } catch {
    if (host.isConnected) host.innerHTML = '<p class="empty">The saved pose could not be displayed.</p>';
  }
}

function route() {
  observer.disconnect();
  const [view, id] = location.hash.slice(1).split('/');
  const wasPresenting = document.body.classList.contains('presenting');
  document.body.classList.toggle('presenting', view === 'present');
  main.onkeydown = null;
  if (view === 'present') {
    present(main, id, {workspace, spectrum, loadPose, watch, esc}, !wasPresenting);
    window.scrollTo(0, 0);
    return;
  }
  if (wasPresenting && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  const section = ['spectra','targets'].includes(view) ? view : 'overview';
  document.querySelectorAll('[data-nav]').forEach(a => {
    if (a.dataset.nav === section) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  });
  document.title = (section === 'spectra' ? (id ? 'Spectrum ' + id : 'Spectrum library') : section === 'targets' ? 'Protein targets' : 'Overview') + ' · NovaGuys';
  if (section === 'spectra') { if (id) inspect(id); else library(); }
  else if (section === 'targets') targetView(id);
  else overview();
  window.scrollTo(0,0);
  if (wasPresenting) main.querySelector('[href="#present"]')?.focus({preventScroll:true});
}

async function start() {
  try {
    workspace = await json('/api/workspace');
    spectraById = new Map(workspace.spectra.map(s => [s.id,s]));
    rankedIds = new Set(workspace.targets.flatMap(t => t.matches.map(m => m.spectrum)));
    const firstTarget = workspace.targets.find(t => t.matches.length);
    const first = firstTarget?.matches[0];
    selection = first ? {id:first.spectrum,target:firstTarget.id,rank:first.rank}
      : workspace.spectra.length ? {id:workspace.spectra[0].id} : null;
    window.addEventListener('hashchange', route);
    route();
  } catch {
    main.innerHTML = message('Workspace unavailable', 'Check that the local server is running and reload this page.');
  }
}
document.querySelector('.skip').onclick = e => { e.preventDefault(); main.focus(); main.scrollIntoView(); };
start();
