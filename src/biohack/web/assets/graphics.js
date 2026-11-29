// Line icons share a common stroke width with the instrument plots.
const paths = {
  play: '<path d="m7 4 13 8-13 8z"/>',
  fullscreen: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  external: '<path d="M6 18 18 6M7 6h11v11"/>',
  spectrum: '<path d="M3 19h18M5 16v-3m3 3V8m4 8V3m4 13v-6m3 6v-4"/>',
  structure: '<path d="m8 5 8-1 4 7-4 7-8 1-4-7Z"/><path d="m8 5 2-3m6 16 3 3m1-10 3-1M7 12l2 4m1-9 5-.7"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 10v10M3 7l9 5 9-5M7.5 4.5l9 5"/>',
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>', left: '<path d="m15 5-7 7 7 7"/>',
  filter: '<path d="M3 6h18M6 12h12m-9 6h6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8Zm-9 10 9 5 9-5m-18 5 9 5 9-5"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
};
export function icon(name, size = 18) {
  return '<svg aria-hidden="true" focusable="false" width="' + size + '" height="' + size
    + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'
    + paths[name] + '</svg>';
}

// A decorative wireframe landscape, rendered in local coordinates at any screen density.
export function landscape(canvas) {
  const width = 810, height = 310;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  const hills = [
    [.43, .57, 100, .097, .23], [.65, .50, 173, .090, .20],
    [.86, .72, 104, .114, .20], [.31, .17, 54, .099, .10],
    [.82, .12, 81, .108, .18], [.1, .39, 37, .16, .19],
  ];
  function project(x, z) {
    let relief = 0;
    for (const [a, b, h, sx, sz] of hills) {
      const ridge = x - a - .047 * Math.sin(z * 8 + a * 8);
      relief += h * Math.exp(-((ridge / sx) ** 2 + ((z - b) / sz) ** 2));
    }
    const ripple = .75 + .16 * Math.sin(18 * x + 5 * z) + .09 * Math.cos(x * 41 - z * 8);
    return [x * 725 + z * 158 - 35, 158 + z * 160 - x * 18 - relief * ripple];
  }
  const rows = 76, cols = 156;
  for (let row = 0; row <= rows; row++) {
    const z = row / rows;
    const pts = Array.from({length: cols + 1}, (_, i) => project(i / cols, z));
    ctx.beginPath();
    pts.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.lineTo(pts[cols][0], height + 15);
    ctx.lineTo(pts[0][0], height + 15);
    ctx.closePath();
    ctx.fillStyle = '#19221b';
    ctx.fill();
    ctx.beginPath();
    pts.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.strokeStyle = 'rgba(188,234,113,' + (.29 + .55 * Math.sin(.45 + z * 2.3)) + ')';
    ctx.lineWidth = .76;
    ctx.stroke();
    if (row < rows) {
      ctx.beginPath();
      for (let i = 0; i <= cols; i += 2) {
        ctx.moveTo(...pts[i]); ctx.lineTo(...project(i / cols, (row + 1) / rows));
      }
      ctx.strokeStyle = 'rgba(155,205,94,.26)';
      ctx.lineWidth = .50; ctx.stroke();
    }
  }
}

const svgNS = 'http://www.w3.org/2000/svg';
function svgNode(tag, attrs, content) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

export function drawSpectrum(host, peaks) {
  if (!peaks.length) {
    host.innerHTML = '<div class="empty">No peaks were extracted for this spectrum.</div>';
    return;
  }
  const width = Math.max(285, host.clientWidth || 450);
  const height = host.classList.contains('large-plot') ? 280 : 168;
  const left = 39, right = width - 13, top = 22, bottom = height - 32;
  const base = peaks.reduce((best, p) => p[1] > best[1] ? p : best, peaks[0]);
  const maxMass = Math.max(...peaks.map(p => p[0]), 1);
  const approximateStep = maxMass / (width > 570 ? 8 : 5);
  const unit = 10 ** Math.floor(Math.log10(approximateStep));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * unit >= approximateStep) || 10) * unit;
  const domain = Math.ceil(maxMass / step) * step;
  const px = mz => left + mz / domain * (right - left);
  const py = intensity => bottom - intensity / (base[1] || 1) * (bottom - top);
  const svg = svgNode('svg', {viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': 'Mass spectrum. ' + peaks.length + ' peaks. Base peak at ' + base[0] + ' m/z.'});
  for (const percent of [0, 25, 50, 75, 100]) {
    const y = bottom - percent / 100 * (bottom - top);
    svg.append(svgNode('line', {x1:left, x2:right, y1:y, y2:y, class: 'plot-grid' + (!percent ? ' baseline' : '')}));
    svg.append(svgNode('text', {x:left-8, y:y+3, 'text-anchor':'end', class:'plot-tick'}, percent));
  }
  for (let mz = 0; mz <= domain + step / 100; mz += step) {
    svg.append(svgNode('text', {x:px(mz), y:bottom+16, 'text-anchor':'middle', class:'plot-tick'}, Number(mz.toPrecision(6))));
  }
  for (const [mz, intensity] of peaks) {
    const line = svgNode('line', {x1:px(mz), x2:px(mz), y1:bottom, y2:py(intensity), class:'peak'});
    line.append(svgNode('title', {}, mz.toFixed(4) + ' m/z · ' + (intensity / (base[1] || 1) * 100).toFixed(1) + '%'));
    svg.append(line);
  }
  svg.append(svgNode('text', {x: Math.max(left+26, Math.min(right-24, px(base[0]))), y:top-8, class:'peak-label', 'text-anchor':'middle'}, base[0].toFixed(2)));
  svg.append(svgNode('text', {x:(left+right)/2, y:height-1, class:'plot-axis', 'text-anchor':'middle'}, 'Mass-to-charge ratio (m/z)'));
  host.replaceChildren(svg);
}

export function drawPose(canvas, pose) {
  const ctx = canvas.getContext('2d');
  const atoms = pose.atoms;
  if (!atoms.length) return;
  const centroid = [1,2,3].map(i => atoms.reduce((v,a) => v + a[i], 0) / atoms.length);
  const coords = atoms.map(a => a.slice(1).map((v,i) => v - centroid[i]));
  const radius = Math.max(1, ...coords.map(p => Math.hypot(...p)));
  const palette = {C:'#788659', N:'#4e78b6', O:'#c5735b', S:'#c2a320', Cl:'#569e6a', H:'#c8cdbf'};
  let yaw = -.3, pitch = .23, previous;
  function paint() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.scale(dpr,dpr);
    const scale = .43 * Math.min(w,h) / radius;
    const points = coords.map(([x,y,z]) => {
      const a = x * Math.cos(yaw) + z * Math.sin(yaw);
      const b = z * Math.cos(yaw) - x * Math.sin(yaw);
      return [w/2 + a*scale, h/2 - (y*Math.cos(pitch) - b*Math.sin(pitch))*scale, b*Math.cos(pitch) + y*Math.sin(pitch)];
    });
    const items = pose.bonds.map(([a,b]) => ({a,b,z:(points[a][2]+points[b][2])/2}));
    points.forEach((p,a) => items.push({a,z:p[2]}));
    ctx.lineCap = 'round';
    for (const {a,b} of items.sort((i,j) => i.z-j.z)) {
      const [x,y] = points[a];
      if (b !== undefined) {
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(points[b][0],points[b][1]);
        ctx.strokeStyle = '#909a83'; ctx.lineWidth = Math.max(2,scale*.14); ctx.stroke();
      } else {
        const r = Math.max(2,scale*(atoms[a][0] === 'H' ? .22 : .38));
        const gradient = ctx.createRadialGradient(x-r*.4,y-r*.45,r*.04,x,y,r);
        gradient.addColorStop(0,'#f6f8e8'); gradient.addColorStop(.47,palette[atoms[a][0]] || '#a998ad'); gradient.addColorStop(1,'#64705c');
        ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
      }
    }
  }
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); previous = [e.clientX,e.clientY]; };
  canvas.onpointermove = e => {
    if (!previous) return;
    yaw += (e.clientX-previous[0])*.013; pitch += (e.clientY-previous[1])*.013;
    previous = [e.clientX,e.clientY]; paint();
  };
  canvas.onlostpointercapture = () => { previous = null; };
  canvas.onkeydown = e => {
    const delta = {ArrowLeft:[-.15,0], ArrowRight:[.15,0], ArrowUp:[0,-.15], ArrowDown:[0,.15]}[e.key];
    if (delta) { e.preventDefault(); yaw += delta[0]; pitch += delta[1]; paint(); }
  };
  return paint;
}
