// The doodle pad: a self-contained drawing widget (toolbar + canvas) built for
// trackpads — pointer events, chunky brushes, undo, and PNG export.
const COLORS = ['#1D1C1A', '#D6382E', '#E8842E', '#E8C63C', '#3E9C4E', '#2D6BC4', '#7A4FBF', '#E06FA8', '#8A5A33'];
const ERASER = '#FFFFFF';
const SIZES = [3, 8, 18];

const W = 800;
const H = 600;

export function createDoodlePad() {
  const el = document.createElement('div');
  el.className = 'doodlepad';

  const toolbar = document.createElement('div');
  toolbar.className = 'doodle-toolbar';
  el.appendChild(toolbar);

  const canvas = document.createElement('canvas');
  canvas.className = 'doodle-canvas';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let color = COLORS[0];
  let size = SIZES[1];
  let ops = [];        // { points, color, size } strokes and { clear: true } markers
  let current = null;
  let disabled = false;

  // ---- toolbar ----
  const swatches = [];
  for (const c of [...COLORS, ERASER]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'doodle-swatch' + (c === ERASER ? ' eraser' : '');
    b.style.setProperty('--swatch', c);
    b.title = c === ERASER ? 'Eraser' : 'Color';
    if (c === ERASER) b.textContent = '⌫';
    b.addEventListener('click', () => { color = c; syncToolbar(); });
    toolbar.appendChild(b);
    swatches.push({ el: b, color: c });
  }
  const sizeBtns = [];
  for (const s of SIZES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'doodle-size';
    b.title = `Brush ${s}px`;
    b.innerHTML = `<span style="width:${6 + s}px;height:${6 + s}px"></span>`;
    b.addEventListener('click', () => { size = s; syncToolbar(); });
    toolbar.appendChild(b);
    sizeBtns.push({ el: b, size: s });
  }
  const undoBtn = toolButton('↩ Undo', () => { ops.pop(); redraw(); });
  const clearBtn = toolButton('Clear', () => { ops.push({ clear: true }); redraw(); });
  function toolButton(label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'doodle-tool';
    b.textContent = label;
    b.addEventListener('click', fn);
    toolbar.appendChild(b);
    return b;
  }
  function syncToolbar() {
    for (const s of swatches) s.el.classList.toggle('active', s.color === color);
    for (const s of sizeBtns) s.el.classList.toggle('active', s.size === size);
  }
  syncToolbar();

  // ---- drawing ----
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    };
  }

  canvas.addEventListener('pointerdown', e => {
    if (disabled) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = { points: [pos(e)], color, size };
  });
  canvas.addEventListener('pointermove', e => {
    if (!current) return;
    const p = pos(e);
    current.points.push(p);
    paintStroke(current, current.points.length - 2);
  });
  const finish = () => {
    if (!current) return;
    if (current.points.length === 1) paintStroke(current, 0); // a dot counts
    ops.push(current);
    current = null;
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  function paintStroke(stroke, fromIdx) {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    const pts = stroke.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, stroke.size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    const start = Math.max(0, fromIdx);
    ctx.moveTo(pts[start].x, pts[start].y);
    for (let i = start + 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }

  function redraw() {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    for (const op of ops) {
      if (op.clear) ctx.fillRect(0, 0, W, H);
      else paintStroke(op, 0);
    }
  }
  redraw();

  return {
    el,
    toPNG() {
      // Export at logical size regardless of devicePixelRatio.
      const out = document.createElement('canvas');
      out.width = W;
      out.height = H;
      const octx = out.getContext('2d');
      octx.fillStyle = '#FFFFFF';
      octx.fillRect(0, 0, W, H);
      octx.drawImage(canvas, 0, 0, W, H);
      return out.toDataURL('image/png');
    },
    setDisabled(v) {
      disabled = v;
      el.classList.toggle('disabled', v);
      for (const b of toolbar.querySelectorAll('button')) b.disabled = v;
    },
  };
}
