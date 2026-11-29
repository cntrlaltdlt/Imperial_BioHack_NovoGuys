import {drawSpectrum, icon, landscape} from './graphics.js';

const chapters = [
  {id:'challenge', name:'The challenge'},
  {id:'extract', name:'Read the image'},
  {id:'identify', name:'Identify the molecule'},
  {id:'bind', name:'Rank the binders'},
  {id:'discover', name:'Beyond the library'},
];
const linkTo = i => i === 0 ? '#present' : '#present/' + chapters[i].id;
const number = n => n.toLocaleString('en-US');
let session;

function chapterHeading(title, description) {
  return '<header class="chapter-heading"><h1 tabindex="-1">' + title + '</h1><p>' + description + '</p></header>';
}

function stat(value, label) {
  return '<div><strong>' + number(value) + '</strong><span>' + label + '</span></div>';
}

function intro(stage, {workspace}) {
  const {spectra, targets} = workspace;
  stage.innerHTML = '<div class="talk-cover"><div class="cover-landscape" aria-hidden="true"><canvas></canvas></div>'
    + '<div class="cover-copy"><p class="cover-credit">Imperial BioHack &nbsp;/&nbsp; Novogaia track</p>'
    + '<h1 tabindex="-1">Needles in a<br>Haystack</h1><p>Which mass spectrum contains the molecule that binds each protein?</p></div></div>'
    + '<div class="cover-stats">' + stat(spectra.length, 'extracted spectra')
    + stat(spectra.filter(s => s.assigned).length, 'structure assignments') + stat(targets.length, 'protein targets') + '</div>';
  landscape(stage.querySelector('canvas'));
}

async function runExample() {
  const response = await fetch('/api/demo/extract', {method:'POST', headers:{'X-NovaGuys':'extract'}});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The example could not be extracted.');
  return result.panels;
}

function extraction(stage, {workspace, watch, esc, runState}) {
  stage.innerHTML = chapterHeading('Read peaks from a picture', 'Split the panels, calibrate each axis, then measure the position and height of every stick.');
  if (!workspace.demoImage) {
    stage.insertAdjacentHTML('beforeend', '<div class="talk-panel talk-empty">The worked example figure is unavailable in this workspace.</div>');
    return;
  }
  stage.insertAdjacentHTML('beforeend',
    '<div class="talk-split"><figure class="talk-panel demo-figure"><figcaption>Example input <span>0004.png · synthetic figure</span></figcaption>'
    + '<img src="/api/demo/figure" alt="The example image contains three vertically stacked mass spectra labeled a, b and c."></figure>'
    + '<section class="talk-panel live-extraction"><div class="evidence-label">Extractor output</div>'
    + '<div class="run-line"><h2>Image to peaks</h2><button class="talk-button extract-demo">' + icon('play',16) + 'Run extractor</button></div>'
    + '<div class="run-status" role="status"></div><div class="panel-picker" aria-label="Extracted panels"></div>'
    + '<div class="talk-plot" hidden><div class="plot-label">Relative intensity (%)</div><div class="plot large-plot"></div></div>'
    + '<p class="validation-note">In validation on 400 synthetic figures, the extractor recovered 83.6% of distinct peaks.</p></section></div>');
  const status = stage.querySelector('.run-status');
  const button = stage.querySelector('.extract-demo');
  const picker = stage.querySelector('.panel-picker');
  const plot = stage.querySelector('.plot');
  const chart = stage.querySelector('.talk-plot');
  let panel;
  watch(plot, () => { if (panel) drawSpectrum(plot, panel.peaks); });

  function selectPanel(index) {
    panel = runState.panels[index];
    picker.querySelectorAll('button').forEach((el,i) => el.setAttribute('aria-pressed', i === index));
    chart.hidden = false;
    status.textContent = runState.panels.length + ' panels recovered. Spectrum ' + panel.id + ' contains ' + panel.peaks.length + ' peaks.';
    drawSpectrum(plot, panel.peaks);
  }

  function showResult() {
    button.innerHTML = icon('reset',16) + 'Run again';
    picker.innerHTML = runState.panels.map(p => '<button aria-pressed="false">' + esc(p.id) + '</button>').join('');
    picker.querySelectorAll('button').forEach((el,i) => { el.onclick = () => selectPanel(i); });
    if (runState.panels.length) selectPanel(0);
    else status.textContent = 'The extractor returned no panels.';
  }

  async function run() {
    button.disabled = true;
    chart.hidden = true;
    picker.replaceChildren();
    status.textContent = 'Reading the axes and peak labels on this computer…';
    if (!runState.pending) {
      runState.pending = runExample().then(panels => { runState.panels = panels; })
        .finally(() => { runState.pending = null; });
    }
    try {
      await runState.pending;
      if (stage.isConnected) showResult();
    } catch (error) {
      if (stage.isConnected) status.textContent = 'Extraction unavailable. ' + error.message;
    } finally { button.disabled = false; }
  }
  button.onclick = run;
  if (runState.pending) run();
  else if (runState.panels) showResult();
  else status.textContent = 'Run the local extractor to turn this figure into interactive spectra.';
}

function chooseTarget(workspace, runState) {
  return workspace.targets.find(t => t.id === runState.targetId)
    || workspace.targets.find(t => t.pose && t.matches.some(m => m.rank === 1))
    || workspace.targets[0];
}

async function identification(stage, {workspace, spectrum, esc, runState}) {
  const target = chooseTarget(workspace, runState);
  const candidate = target?.matches.find(m => m.rank === 1);
  const id = candidate?.spectrum ?? workspace.spectra.find(s => s.assigned)?.id;
  stage.innerHTML = chapterHeading('Assign a candidate structure', 'The fragment peaks give us two ways to propose a molecule.')
    + '<div class="talk-split identify-split"><section class="talk-panel reasoning"><div class="evidence-label">Identification method</div>'
    + '<h2>Search the spectral library</h2><p>Compare the extracted peaks with measured reference spectra.</p>'
    + '<hr><h2>Predict candidate fragments</h2><p>For a weak library match, score candidate structures by how many observed fragments they explain.</p></section>'
    + '<figure class="talk-panel candidate-diagram"><figcaption>Submitted prediction <span></span></figcaption>'
    + '<div class="diagram-content" role="status">Loading structure…</div><div class="diagram-properties"></div></figure></div>';
  const content = stage.querySelector('.diagram-content');
  if (!id) { content.textContent = 'No assigned structure in this workspace.'; return; }
  stage.querySelector('figcaption span').textContent = 'Spectrum ' + id;
  try {
    const data = await spectrum(id);
    if (!stage.isConnected) return;
    if (data.formula) {
      content.innerHTML = '<img src="/api/diagrams/' + encodeURIComponent(id) + '" alt="Proposed structure for spectrum ' + esc(id) + '">';
    } else { content.textContent = 'No molecular diagram available.'; }
    const properties = [];
    if (data.formula) properties.push(['Formula', data.formula]);
    if (data.mass != null) properties.push(['Exact mass', data.mass.toFixed(4) + ' Da']);
    if (candidate) properties.push(['Predicted binder', 'Target ' + target.id + ' · rank 1']);
    stage.querySelector('.diagram-properties').innerHTML = properties.map(([name,value]) =>
      '<div><span>' + name + '</span><strong>' + esc(value) + '</strong></div>').join('');
  } catch { content.textContent = 'The submitted structure could not be loaded.'; }
}

function binding(stage, {workspace, loadPose, esc, runState}) {
  stage.innerHTML = chapterHeading('Rank binders for each protein', 'Dock the proposed molecules into the binding pockets, then rank spectra by affinity and selectivity.');
  if (!workspace.targets.length) {
    stage.insertAdjacentHTML('beforeend','<div class="talk-panel talk-empty">No target predictions in this workspace.</div>');
    return;
  }
  const matches = workspace.targets.map(t => {
    const guesses = [1,2,3].map(rank => esc(t.matches.find(m => m.rank === rank)?.spectrum || '—'));
    return '<tr><th scope="row"><button data-target="' + t.id + '">Target ' + t.id + '</button></th>'
      + guesses.map(id => '<td>' + id + '</td>').join('') + '</tr>';
  });
  stage.insertAdjacentHTML('beforeend','<div class="talk-split"><section class="talk-panel binder-table"><h2>Submitted candidates</h2>'
    + '<table><thead><tr><th>Protein</th><th>Rank 1</th><th>Rank 2</th><th>Rank 3</th></tr></thead><tbody>' + matches.join('') + '</tbody></table></section>'
    + '<figure class="talk-panel dock-evidence"><figcaption>Predicted ligand pose <span></span></figcaption>'
    + '<div class="pose-holder"></div><p>Drag the ligand to rotate it.</p></figure></div>');
  const buttons = stage.querySelectorAll('[data-target]');
  function select(target) {
    runState.targetId = target.id;
    buttons.forEach(btn => btn.setAttribute('aria-pressed', Number(btn.dataset.target) === target.id));
    const guess = target.matches.find(m => m.rank === 1);
    stage.querySelector('figcaption span').textContent = 'Target ' + target.id + (guess ? ' · Spectrum ' + guess.spectrum : '');
    const holder = stage.querySelector('.pose-holder');
    stage.querySelector('.dock-evidence p').hidden = !target.pose;
    if (target.pose) {
      holder.innerHTML = '<div class="pose-stage"><canvas tabindex="0" aria-label="Docked ligand. Drag or use arrow keys to rotate."></canvas></div>';
      loadPose(holder.firstElementChild, target.id);
    } else { holder.innerHTML = '<div class="talk-empty">No saved pose for this target.</div>'; }
  }
  buttons.forEach((btn,i) => { btn.onclick = () => select(workspace.targets[i]); });
  select(chooseTarget(workspace, runState));
}

function discovery(stage) {
  stage.innerHTML = chapterHeading('What if the molecule is new?', 'With no reference spectrum or database entry, we would build a shortlist from the measurements.')
    + '<ol class="discovery-path">'
    + '<li><div class="method-icon">' + icon('spectrum',28) + '</div><h2>Constrain the formula</h2><p>Use accurate mass and the isotope pattern to narrow the elemental composition.</p></li>'
    + '<li><div class="method-icon">' + icon('layers',28) + '</div><h2>Link the fragments</h2><p>Build a tree of plausible mass losses to identify substructures that can fit together.</p></li>'
    + '<li><div class="method-icon">' + icon('structure',28) + '</div><h2>Test a shortlist</h2><p>Rank compatible structures by fragment evidence and pocket fit, then confirm candidates with NMR or an authentic standard.</p></li></ol>';
}

const views = [intro, extraction, identification, binding, discovery];

function syncFullscreen() {
  const button = document.querySelector('.talk-fullscreen');
  if (button) {
    button.setAttribute('aria-pressed', Boolean(document.fullscreenElement));
    const label = document.fullscreenElement ? 'Leave full screen' : 'Full screen';
    button.setAttribute('aria-label', label);
    button.querySelector('span').textContent = label;
  }
}
document.addEventListener('fullscreenchange', syncFullscreen);

export function present(main, id, context, newSession) {
  if (newSession || !session) session = {};
  const index = Math.max(0, chapters.findIndex(chapter => chapter.id === id));
  const chapter = chapters[index];
  document.title = chapter.name + ' · NovaGuys presentation';
  main.innerHTML = '<div class="talk-shell"><div class="talk-bar"><a class="brand" href="#overview" aria-label="NovaGuys overview"><img src="/mark.svg" alt="">NovaGuys</a>'
    + '<div class="talk-controls"><button type="button" class="talk-fullscreen" ' + (document.fullscreenEnabled ? '' : 'hidden') + '>'
    + icon('fullscreen',17) + '<span>Full screen</span></button><a href="#overview">Exit presentation ' + icon('external',14) + '</a></div></div>'
    + '<div class="fullscreen-help" role="status" hidden></div>'
    + '<section class="chapter-body"></section><div class="talk-navigation"><div class="chapter-position" aria-label="Presentation chapters">'
    + chapters.map((c,i) => '<a href="' + linkTo(i) + '" aria-label="Chapter ' + (i+1) + ', ' + c.name + '" '
      + (i === index ? 'aria-current="step"' : '') + '></a>').join('')
    + '<span>' + (index+1) + ' / ' + chapters.length + ' &nbsp;·&nbsp; ' + chapter.name + '</span></div>'
    + '<div class="slide-controls">' + (index ? '<a href="' + linkTo(index-1) + '" class="prev-slide" aria-label="Previous chapter">' + icon('back',19) + '</a>' : '')
    + '<a class="advance" href="' + (index+1 < chapters.length ? linkTo(index+1) : '#overview') + '">'
    + (index+1 < chapters.length ? 'Next' : 'Finish') + ' ' + icon('arrow',18) + '</a></div></div></div>';
  const stage = main.querySelector('.chapter-body');
  views[index](stage, {...context, runState:session});
  stage.querySelector('h1')?.focus({preventScroll:true});
  const fullscreen = main.querySelector('.talk-fullscreen');
  fullscreen.onclick = async () => {
    const help = main.querySelector('.fullscreen-help');
    help.hidden = true;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      help.textContent = 'Use your browser’s View menu to enter full screen.';
      help.hidden = false;
    }
  };
  syncFullscreen();
  main.onkeydown = event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const keys = {ArrowLeft:index-1, PageUp:index-1, ArrowRight:index+1, PageDown:index+1, Home:0, End:chapters.length-1};
    if (!(event.key in keys)) return;
    event.preventDefault();
    location.hash = linkTo(Math.max(0, Math.min(chapters.length-1, keys[event.key])));
  };
}
