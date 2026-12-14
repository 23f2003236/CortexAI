/* Seeds curated Explore templates into the database (idempotent).
 * Run: node scripts/seed-templates.mjs
 */
import { PrismaClient } from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';

const prisma = new PrismaClient();

function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString('hex')}`;
}

const T = {};

T['pomodoro'] = {
  title: 'Pomodoro Focus Timer',
  description: 'A working focus timer with focus/break cycles, session counter and progress ring.',
  type: 'html',
  category: 'Productivity',
  content: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Pomodoro Focus Timer</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #f7f6f3; color: #1f1e1d; }
  .card { background: #fff; border-radius: 18px; padding: 36px 40px; box-shadow: 0 8px 30px rgba(0,0,0,.08); text-align: center; max-width: 340px; }
  h1 { font-size: 18px; margin: 0 0 6px; }
  .mode { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #0d7a6f; margin-bottom: 18px; }
  .ring { position: relative; width: 190px; height: 190px; margin: 0 auto 20px; }
  svg { transform: rotate(-90deg); }
  .time { position: absolute; inset: 0; display: grid; place-items: center; font-size: 42px; font-weight: 650; font-variant-numeric: tabular-nums; }
  button { border: 0; border-radius: 10px; padding: 10px 22px; font-size: 15px; font-weight: 600; cursor: pointer; background: #0d7a6f; color: #fff; margin: 4px; }
  button.secondary { background: #eceae5; color: #1f1e1d; }
  .count { color: #8b8983; font-size: 13px; margin-top: 12px; }
</style></head>
<body>
<div class="card">
  <h1>Pomodoro Focus Timer</h1>
  <div class="mode" id="mode">Focus</div>
  <div class="ring">
    <svg width="190" height="190"><circle cx="95" cy="95" r="86" fill="none" stroke="#e7e4dd" stroke-width="10"/><circle id="arc" cx="95" cy="95" r="86" fill="none" stroke="#0d7a6f" stroke-width="10" stroke-linecap="round" stroke-dasharray="540" stroke-dashoffset="0"/></svg>
    <div class="time" id="time">25:00</div>
  </div>
  <button id="startBtn">Start</button>
  <button class="secondary" id="resetBtn">Reset</button>
  <button class="secondary" id="skipBtn">Skip</button>
  <div class="count">Completed focus sessions: <b id="count">0</b></div>
</div>
<script>
  const FOCUS = 25 * 60, BREAK = 5 * 60;
  let remaining = FOCUS, focus = true, timer = null, sessions = 0;
  const timeEl = document.getElementById('time'), modeEl = document.getElementById('mode'),
        arc = document.getElementById('arc'), startBtn = document.getElementById('startBtn'),
        countEl = document.getElementById('count');
  function render() {
    const m = Math.floor(remaining / 60), s = remaining % 60;
    timeEl.textContent = String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
    const total = focus ? FOCUS : BREAK;
    arc.style.strokeDashoffset = 540 * (1 - remaining / total);
    arc.style.stroke = focus ? '#0d7a6f' : '#3aa89c';
    modeEl.textContent = focus ? 'Focus' : 'Break';
    modeEl.style.color = focus ? '#0d7a6f' : '#3aa89c';
    document.title = timeEl.textContent + ' — ' + (focus ? 'Focus' : 'Break');
  }
  function tick() {
    remaining--;
    if (remaining <= 0) {
      if (focus) { sessions++; countEl.textContent = sessions; remaining = BREAK; }
      else remaining = FOCUS;
      focus = !focus;
    }
    render();
  }
  startBtn.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = null; startBtn.textContent = 'Start'; }
    else { timer = setInterval(tick, 1000); startBtn.textContent = 'Pause'; }
  });
  document.getElementById('resetBtn').addEventListener('click', () => {
    clearInterval(timer); timer = null; focus = true; remaining = FOCUS;
    startBtn.textContent = 'Start'; render();
  });
  document.getElementById('skipBtn').addEventListener('click', () => {
    if (focus) { sessions++; countEl.textContent = sessions; remaining = BREAK; }
    else remaining = FOCUS;
    focus = !focus; render();
  });
  render();
</script>
</body></html>`,
};

T['sorting'] = {
  title: 'Sorting Algorithm Visualizer',
  description: 'Watch bubble, insertion and quick sort race on the same array, step by step.',
  type: 'html',
  category: 'Interactive Learning',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Sorting Visualizer</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:32px; }
  h1 { font-size:20px; margin:0 0 16px; }
  .bar { display:flex; gap:10px; margin-bottom:14px; flex-wrap:wrap; }
  button { border:0; border-radius:8px; padding:8px 14px; font-weight:600; cursor:pointer; background:#0d7a6f; color:#fff; }
  button.sec { background:#e7e4dd; color:#1f1e1d; }
  .panels { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
  .panel { background:#fff; border-radius:12px; padding:14px; box-shadow:0 2px 10px rgba(0,0,0,.06); }
  .panel h2 { font-size:13px; margin:0 0 10px; color:#0d7a6f; }
  .track { display:flex; align-items:flex-end; height:200px; gap:2px; }
  .cell { flex:1; background:#0d7a6f; border-radius:3px 3px 0 0; transition:height .18s, background .18s; position:relative; }
  .cell.cmp { background:#e07b72; } .cell.done { background:#3aa89c; }
  .stats { font-size:11px; color:#8b8983; margin-top:8px; }
</style></head>
<body>
<h1>Sorting Algorithm Visualizer</h1>
<div class="bar">
  <button id="run">Run all</button>
  <button class="sec" id="shuffle">Shuffle</button>
  <span style="font-size:12px;color:#8b8983;align-self:center" id="status"></span>
</div>
<div class="panels">
  <div class="panel"><h2>Bubble sort</h2><div class="track" id="bubble"></div><div class="stats" id="bubbleStats"></div></div>
  <div class="panel"><h2>Insertion sort</h2><div class="track" id="insertion"></div><div class="stats" id="insertionStats"></div></div>
  <div class="panel"><h2>Quick sort</h2><div class="track" id="quick"></div><div class="stats" id="quickStats"></div></div>
</div>
<script>
  let arr = [];
  function gen() { arr = Array.from({length: 26}, () => 8 + Math.floor(Math.random() * 92)); drawAll(); }
  function draw(el, a, cmp = [], done = []) {
    el.innerHTML = '';
    a.forEach((v, i) => {
      const d = document.createElement('div');
      d.className = 'cell' + (cmp.includes(i) ? ' cmp' : done.includes(i) ? ' done' : '');
      d.style.height = v + '%';
      el.appendChild(d);
    });
  }
  function drawAll() {
    draw(document.getElementById('bubble'), arr);
    draw(document.getElementById('insertion'), arr);
    draw(document.getElementById('quick'), arr);
  }
  function *bubbleSort(a) {
    let comps = 0, swaps = 0; const n = a.length;
    for (let i = 0; i < n; i++) for (let j = 0; j < n - 1 - i; j++) {
      comps++;
      yield { a: [...a], cmp: [j, j+1], comps, swaps };
      if (a[j] > a[j+1]) { [a[j], a[j+1]] = [a[j+1], a[j]]; swaps++; yield { a: [...a], cmp: [j, j+1], comps, swaps }; }
    }
    return { a: [...a], comps, swaps };
  }
  function *insertionSort(a) {
    let comps = 0, swaps = 0;
    for (let i = 1; i < a.length; i++) {
      let j = i;
      while (j > 0 && a[j-1] > a[j]) { comps++; [a[j-1], a[j]] = [a[j], a[j-1]]; swaps++; j--; yield { a: [...a], cmp: [j, j+1], comps, swaps }; }
      if (j > 0) comps++;
    }
    return { a: [...a], comps, swaps };
  }
  function *quickSort(a, lo = 0, hi = a.length - 1) {
    if (lo >= hi) return { comps: 0, swaps: 0 };
    let comps = 0, swaps = 0;
    const pivot = a[hi]; let i = lo;
    for (let j = lo; j < hi; j++) {
      comps++;
      yield { a: [...a], cmp: [j, hi], comps, swaps };
      if (a[j] < pivot) { [a[i], a[j]] = [a[j], a[i]]; swaps++; i++; yield { a: [...a], cmp: [j, hi], comps, swaps }; }
    }
    [a[i], a[hi]] = [a[hi], a[i]]; swaps++; yield { a: [...a], cmp: [i], comps, swaps };
    const r1 = yield* quickSort(a, lo, i - 1);
    const r2 = yield* quickSort(a, i + 1, hi);
    return { comps: comps + (r1?.comps||0) + (r2?.comps||0), swaps: swaps + (r1?.swaps||0) + (r2?.swaps||0) };
  }
  async function run() {
    document.getElementById('status').textContent = 'sorting…';
    const gens = [ ['bubble', bubbleSort([...arr])], ['insertion', insertionSort([...arr])], ['quick', quickSort([...arr])] ];
    const active = gens.map(([id, g]) => ({ id, g, done: false }));
    while (active.some(x => !x.done)) {
      for (const x of active) {
        if (x.done) continue;
        const r = x.g.next();
        if (r.done) { x.done = true; draw(document.getElementById(x.id), r.value.a, [], [...Array(arr.length).keys()]); document.getElementById(x.id + 'Stats').textContent = r.value.comps + ' comparisons · ' + r.value.swaps + ' swaps'; }
        else { draw(document.getElementById(x.id), r.value.a, r.value.cmp); document.getElementById(x.id + 'Stats').textContent = r.value.comps + ' comparisons · ' + r.value.swaps + ' swaps'; }
      }
      await new Promise(r => setTimeout(r, 26));
    }
    document.getElementById('status').textContent = 'done';
  }
  document.getElementById('run').addEventListener('click', run);
  document.getElementById('shuffle').addEventListener('click', gen);
  gen();
</script>
</body></html>`,
};

T['nn'] = {
  title: 'Neural Network Playground',
  description: 'Interactive toy network: tweak weights, see activations update live, watch a tiny gradient-descent demo learn.',
  type: 'html',
  category: 'Education',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Neural Network Playground</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:28px; }
  h1 { font-size:20px; margin:0 0 4px; } p.sub { color:#5d5b57; font-size:13px; margin:0 0 18px; }
  .wrap { display:flex; gap:22px; flex-wrap:wrap; }
  .card { background:#fff; border-radius:14px; padding:18px; box-shadow:0 2px 12px rgba(0,0,0,.07); }
  svg text { font-family: system-ui; font-size: 10px; fill: #5d5b57; }
  input[type=range] { width: 150px; }
  button { border:0; border-radius:8px; padding:8px 14px; font-weight:600; cursor:pointer; background:#0d7a6f; color:#fff; }
  .epoch { font-variant-numeric: tabular-nums; }
</style></head>
<body>
<h1>Neural Network Playground</h1>
<p class="sub">A 2-2-1 network. Sliders set the weights; the drawing shows activations for the chosen input. "Train" runs real gradient descent on XOR data.</p>
<div class="wrap">
  <div class="card"><svg id="net" width="420" height="300"></svg>
    <div style="margin-top:10px;display:flex;gap:14px;align-items:center;font-size:12px">
      <label>Input x₁ <input id="x1" type="range" min="0" max="1" step="0.05" value="1"></label>
      <label>Input x₂ <input id="x2" type="range" min="0" max="1" step="0.05" value="0"></label>
    </div>
  </div>
  <div class="card" style="min-width:250px">
    <b style="font-size:13px">Live weights</b>
    <div id="sliders" style="margin:10px 0"></div>
    <button id="train">Train 200 epochs</button>
    <button id="reset" style="background:#e7e4dd;color:#1f1e1d;margin-left:6px">Reset</button>
    <div style="margin-top:12px;font-size:12px">Epoch <b class="epoch" id="epoch">0</b> · Loss <b id="loss">—</b></div>
  </div>
</div>
<script>
  // 2-2-1 network: tanh hidden, sigmoid output
  let W1 = [[0.5,-0.6],[0.8,0.4]], B1 = [0.1,-0.1], W2 = [0.7,-0.9], B2 = 0.2;
  const names = ['w1₁','w1₂','w2₁','w2₂','v1','v2','b1₁','b1₂','b2'];
  function getW() { return [W1[0][0], W1[0][1], W1[1][0], W1[1][1], W2[0], W2[1], B1[0], B1[1], B2]; }
  function setW(v) { W1 = [[v[0], v[1]], [v[2], v[3]]]; W2 = [v[4], v[5]]; B1 = [v[6], v[7]]; B2 = v[8]; }
  const tanh = x => Math.tanh(x), sig = x => 1/(1+Math.exp(-x));
  function forward(x1, x2) {
    const h1 = tanh(x1*W1[0][0] + x2*W1[1][0] + B1[0]);
    const h2 = tanh(x1*W1[0][1] + x2*W1[1][1] + B1[1]);
    const y = sig(h1*W2[0] + h2*W2[1] + B2);
    return { h1, h2, y };
  }
  const data = [[0,0,0],[0,1,1],[1,0,1],[1,1,0]]; // XOR
  function loss() { let L = 0; for (const [a,b,t] of data) { const y = forward(a,b).y; L += (y-t)**2; } return L/4; }
  function trainEpoch(lr = 1.2) {
    const g = [0,0,0,0,0,0,0,0,0];
    for (const [x1,x2,t] of data) {
      const h1 = Math.tanh(x1*W1[0][0]+x2*W1[1][0]+B1[0]), h2 = Math.tanh(x1*W1[0][1]+x2*W1[1][1]+B1[1]);
      const y = sig(h1*W2[0]+h2*W2[1]+B2);
      const dY = 2*(y-t)*y*(1-y);
      g[4] += dY*h1; g[5] += dY*h2; g[8] += dY;
      const dH1 = dY*W2[0]*(1-h1*h1), dH2 = dY*W2[1]*(1-h2*h2);
      g[0] += dH1*x1; g[1] += dH2*x1; g[2] += dH1*x2; g[3] += dH2*x2; g[6] += dH1; g[7] += dH2;
    }
    setW(getW().map((w,i) => w - lr*g[i]/4));
  }
  let epochs = 0;
  const svg = document.getElementById('net');
  function drawNetwork() {
    const x1 = parseFloat(document.getElementById('x1').value), x2 = parseFloat(document.getElementById('x2').value);
    const { h1, h2, y } = forward(x1, x2);
    const nodes = { x1:[60,110], x2:[60,190], h1:[210,85], h2:[210,215], y:[350,150] };
    const acts = { x1, x2, h1, h2, y };
    let edges = '';
    const pairs = [['x1','h1'],['x1','h2'],['x2','h1'],['x2','h2'],['h1','y'],['h2','y']];
    const ws = [W1[0][0], W1[0][1], W1[1][0], W1[1][1], W2[0], W2[1]];
    pairs.forEach(([a,b], i) => {
      const c = ws[i] >= 0 ? '#0d7a6f' : '#b3453e';
      const w = Math.min(Math.abs(ws[i]) * 6, 9);
      edges += \`<line x1='\${nodes[a][0]+14}' y1='\${nodes[a][1]}' x2='\${nodes[b][0]-14}' y2='\${nodes[b][1]}' stroke='\${c}' stroke-width='\${w}' opacity='0.75'/>\`;
    });
    let circles = '';
    for (const [k, [cx, cy]] of Object.entries(nodes)) {
      const a = Math.abs(acts[k]);
      const fill = acts[k] >= 0 ? \`rgba(13,122,111,\${0.25 + a*0.7})\` : \`rgba(179,69,62,\${0.25 + a*0.7})\`;
      circles += \`<circle cx='\${cx}' cy='\${cy}' r='15' fill='\${fill}' stroke='#1f1e1d' stroke-width='1.2'/><text x='\${cx-8}' y='\${cy+34}'>\${k}=\${acts[k].toFixed(2)}</text>\`;
    }
    svg.innerHTML = edges + circles + \`<text x='160' y='150'>output ŷ = \${y.toFixed(3)}</text>\`;
    document.getElementById('loss').textContent = loss().toFixed(4);
  }
  function drawSliders() {
    const wrap = document.getElementById('sliders');
    wrap.innerHTML = '';
    const v = getW();
    names.forEach((n, i) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:4px 0';
      const val = i === 8 ? B2 : v[i];
      row.innerHTML = \`<span style='width:34px'>\${n}</span><input type='range' min='-3' max='3' step='0.05' value='\${val}' data-i='\${i}'><span style='width:40px;font-variant-numeric:tabular-nums'>\${val.toFixed(2)}</span>\`;
      row.querySelector('input').addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.i);
        if (idx === 8) B2 = parseFloat(e.target.value);
        else { const cur = getW(); cur[idx] = parseFloat(e.target.value); setW(cur); }
        drawNetwork(); drawSliders();
      });
      wrap.appendChild(row);
    });
  }
  document.getElementById('train').addEventListener('click', () => {
    let i = 0;
    const t = setInterval(() => {
      trainEpoch(); epochs++;
      if (++i >= 200) clearInterval(t);
      document.getElementById('epoch').textContent = epochs;
      drawNetwork(); drawSliders();
    }, 16);
  });
  document.getElementById('reset').addEventListener('click', () => {
    W1 = [[0.5,-0.6],[0.8,0.4]]; B1 = [0.1,-0.1]; W2 = [0.7,-0.9]; B2 = 0.2; epochs = 0;
    document.getElementById('epoch').textContent = 0;
    drawNetwork(); drawSliders();
  });
  ['x1','x2'].forEach(id => document.getElementById(id).addEventListener('input', drawNetwork));
  drawNetwork(); drawSliders();
</script>
</body></html>`,
};

T['flashcards'] = {
  title: 'Flashcard Study Deck',
  description: 'Flip-card study deck with shuffle, progress and your own cards saved between visits.',
  type: 'html',
  category: 'Education',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Flashcard Study Deck</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:30px; text-align:center; }
  h1 { font-size:20px; } .progress { color:#8b8983; font-size:13px; margin-bottom:16px; }
  .card3d { width: 460px; max-width: 92vw; height: 240px; margin: 0 auto 18px; perspective: 900px; cursor: pointer; }
  .inner { position: relative; width: 100%; height: 100%; transition: transform .45s; transform-style: preserve-3d; }
  .card3d.flipped .inner { transform: rotateY(180deg); }
  .face { position: absolute; inset: 0; backface-visibility: hidden; border-radius: 16px; display: grid; place-items: center; padding: 26px; font-size: 19px; box-shadow: 0 4px 18px rgba(0,0,0,.09); background: #fff; }
  .face.back { transform: rotateY(180deg); background: #0d7a6f; color: #fff; }
  button { border:0; border-radius:9px; padding:9px 16px; font-weight:600; cursor:pointer; background:#e7e4dd; color:#1f1e1d; margin:3px; }
  button.primary { background:#0d7a6f; color:#fff; }
  input { padding:9px 12px; border-radius:9px; border:1px solid #d2cfc8; font-size:14px; width:190px; }
</style></head>
<body>
<h1>Flashcard Study Deck</h1>
<div class="progress" id="progress"></div>
<div class="card3d" id="card"><div class="inner"><div class="face front" id="front"></div><div class="face back" id="back"></div></div></div>
<div>
  <button id="prev">← Prev</button>
  <button class="primary" id="flip">Flip</button>
  <button id="next">Next →</button>
  <button id="shuffle">Shuffle</button>
</div>
<div style="margin-top:22px">
  <input id="q" placeholder="Question"><input id="a" placeholder="Answer">
  <button class="primary" id="add">Add card</button>
</div>
<script>
  const DEFAULTS = [
    { q: 'What does the derivative of a function measure?', a: 'The instantaneous rate of change — the slope of the tangent line at a point.' },
    { q: 'What is overfitting in machine learning?', a: 'When a model memorises training data (including noise) and fails to generalise to new data.' },
    { q: 'What is Big-O of binary search?', a: 'O(log n) — the search space halves each step.' },
    { q: 'What does an embedding represent?', a: 'A dense vector that captures semantic similarity: similar items end up close together.' },
  ];
  let cards = JSON.parse(localStorage.getItem('cortex-flashcards') || 'null') || DEFAULTS;
  let idx = 0;
  function save() { localStorage.setItem('cortex-flashcards', JSON.stringify(cards)); }
  function render() {
    const c = cards[idx % cards.length];
    document.getElementById('front').textContent = c.q;
    document.getElementById('back').textContent = c.a;
    document.getElementById('progress').textContent = 'Card ' + ((idx % cards.length) + 1) + ' / ' + cards.length;
    document.getElementById('card').classList.remove('flipped');
  }
  document.getElementById('card').addEventListener('click', () => document.getElementById('card').classList.toggle('flipped'));
  document.getElementById('flip').addEventListener('click', () => document.getElementById('card').classList.toggle('flipped'));
  document.getElementById('next').addEventListener('click', () => { idx = (idx + 1) % cards.length; render(); });
  document.getElementById('prev').addEventListener('click', () => { idx = (idx - 1 + cards.length) % cards.length; render(); });
  document.getElementById('shuffle').addEventListener('click', () => {
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    idx = 0; save(); render();
  });
  document.getElementById('add').addEventListener('click', () => {
    const q = document.getElementById('q').value.trim(), a = document.getElementById('a').value.trim();
    if (!q || !a) return alert('Both a question and an answer are required.');
    cards.push({ q, a }); save(); idx = cards.length - 1; render();
    document.getElementById('q').value = ''; document.getElementById('a').value = '';
  });
  render();
</script>
</body></html>`,
};

T['dashboard'] = {
  title: 'Sales Dashboard (Sample Data)',
  description: 'A dashboard with hand-drawn canvas charts over sample quarterly data — no chart library needed.',
  type: 'html',
  category: 'Data Visualization',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Sales Dashboard</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:26px; }
  h1 { font-size:20px; margin:0 0 4px; } p { color:#5d5b57; font-size:13px; margin:0 0 18px; }
  .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:16px; }
  .kpi { background:#fff; border-radius:12px; padding:14px; box-shadow:0 2px 10px rgba(0,0,0,.06); }
  .kpi b { display:block; font-size:22px; } .kpi span { font-size:11px; color:#8b8983; }
  .charts { display:grid; grid-template-columns:2fr 1fr; gap:12px; }
  .chart { background:#fff; border-radius:12px; padding:14px; box-shadow:0 2px 10px rgba(0,0,0,.06); }
  .chart h2 { font-size:13px; margin:0 0 10px; color:#0d7a6f; }
  canvas { width:100%; height:260px; display:block; }
</style></head>
<body>
<h1>Q1–Q4 Sales Dashboard</h1><p>Sample data rendered with plain canvas 2D.</p>
<div class="kpis">
  <div class="kpi"><b>$1.28M</b><span>Revenue (year)</span></div>
  <div class="kpi"><b>3,412</b><span>Orders</span></div>
  <div class="kpi"><b>$375</b><span>Avg order value</span></div>
  <div class="kpi"><b>23.4%</b><span>Growth vs last year</span></div>
</div>
<div class="charts">
  <div class="chart"><h2>Monthly revenue</h2><canvas id="line"></canvas></div>
  <div class="chart"><h2>Revenue by region</h2><canvas id="pie"></canvas></div>
</div>
<script>
  const monthly = [78, 92, 85, 101, 118, 124, 110, 132, 128, 141, 137, 152].map(v => v * 1000);
  const regions = [ { label: 'North', value: 42 }, { label: 'South', value: 27 }, { label: 'East', value: 19 }, { label: 'West', value: 12 } ];
  const colors = ['#0d7a6f', '#3aa89c', '#e0a25e', '#e07b72'];
  function line() {
    const c = document.getElementById('line'), ctx = c.getContext('2d');
    c.width = c.offsetWidth * 2; c.height = 520;
    const W = c.width, H = c.height, pad = 50;
    const max = Math.max(...monthly) * 1.15;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#e7e4dd'; ctx.fillStyle = '#8b8983'; ctx.font = '18px system-ui';
    for (let i = 0; i <= 4; i++) {
      const y = pad + (H - 2 * pad) * i / 4;
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
      ctx.fillText('$' + Math.round(max * (1 - i / 4) / 1000) + 'k', 6, y + 6);
    }
    ctx.strokeStyle = '#0d7a6f'; ctx.lineWidth = 4; ctx.beginPath();
    monthly.forEach((v, i) => {
      const x = pad + (W - 2 * pad) * i / 11, y = pad + (H - 2 * pad) * (1 - v / max);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = '#0d7a6f';
    monthly.forEach((v, i) => {
      const x = pad + (W - 2 * pad) * i / 11, y = pad + (H - 2 * pad) * (1 - v / max);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
    });
    ctx.fillStyle = '#8b8983'; ctx.font = '16px system-ui';
    ['J','F','M','A','M','J','J','A','S','O','N','D'].forEach((m, i) => {
      ctx.fillText(m, pad + (W - 2 * pad) * i / 11 - 4, H - 14);
    });
  }
  function pie() {
    const c = document.getElementById('pie'), ctx = c.getContext('2d');
    c.width = c.offsetWidth * 2; c.height = 520;
    const total = regions.reduce((s, r) => s + r.value, 0);
    let angle = -Math.PI / 2;
    const cx = c.width / 2, cy = 230, R = 170;
    regions.forEach((r, i) => {
      const a2 = angle + (r.value / total) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, angle, a2); ctx.closePath();
      ctx.fillStyle = colors[i]; ctx.fill();
      angle = a2;
    });
    ctx.font = '17px system-ui';
    regions.forEach((r, i) => {
      ctx.fillStyle = colors[i]; ctx.fillRect(20, 430 + i * 26, 14, 14);
      ctx.fillStyle = '#5d5b57';
      ctx.fillText(r.label + ' — ' + r.value + '%', 42, 443 + i * 26);
    });
  }
  window.addEventListener('resize', () => { line(); pie(); });
  line(); pie();
</script>
</body></html>`,
};

T['transformer'] = {
  title: 'Transformer Architecture Explainer',
  description: 'An interactive walkthrough of a transformer block: embeddings, attention, feed-forward — click each stage.',
  type: 'html',
  category: 'Education',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Transformer Architecture Explainer</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:30px; }
  h1 { font-size:20px; margin:0 0 4px; } p.sub { color:#5d5b57; font-size:13px; margin:0 0 20px; }
  .flow { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:22px; }
  .stage { background:#fff; border:2px solid #e3e1db; border-radius:12px; padding:12px 16px; cursor:pointer; user-select:none; transition: all .2s; }
  .stage.active { border-color:#0d7a6f; background:#e3f0ee; }
  .stage small { display:block; color:#8b8983; font-size:11px; margin-top:2px; }
  .arrow { color:#8b8983; font-size:18px; }
  .detail { background:#fff; border-radius:14px; padding:22px; max-width:720px; box-shadow:0 2px 12px rgba(0,0,0,.07); }
  .detail h2 { margin-top:0; color:#0d7a6f; font-size:16px; }
  .detail p, .detail li { font-size:14px; line-height:1.65; color:#3c3a38; }
  pre { background:#f4f2ee; padding:12px; border-radius:8px; font-size:12px; overflow:auto; }
</style></head>
<body>
<h1>Inside a Transformer Block</h1>
<p class="sub">Click each stage to see what happens. The maths shown is the real computation, simplified to the essentials.</p>
<div class="flow" id="flow"></div>
<div class="detail" id="detail"></div>
<script>
  const stages = [
    { name:'Tokenization + Embedding', sub:'text → vectors',
      html: \`<h2>1. Tokens become vectors</h2>
      <p>The input is split into tokens (words or sub-words). Each token id maps to a learned vector of size d_model, and a positional encoding is added so the model knows word order:</p>
      <pre>x_i = Embed(token_i) + Position(i)</pre>
      <p>Example: "the cat sat" becomes [x₁, x₂, x₃]. From here on, every operation acts on these vectors in parallel.</p>\` },
    { name:'Q, K, V projections', sub:'queries, keys, values',
      html: \`<h2>2. Every token asks three questions</h2>
      <p>Each vector is projected by learned matrices into a <b>query</b> (what am I looking for?), a <b>key</b> (what do I contain?) and a <b>value</b> (what do I pass on?):</p>
      <pre>Q = X·W_Q    K = X·W_K    V = X·W_V</pre>
      <p>Think of it as a soft database lookup: every token queries all others, and relevance is measured by query·key similarity.</p>\` },
    { name:'Scaled Dot-Product Attention', sub:'the core mechanism',
      html: \`<h2>3. Attention weights</h2>
      <p>Scores between every pair of tokens are computed, scaled, normalised with softmax and used to mix the values:</p>
      <pre>Attention(Q,K,V) = softmax( Q·Kᵀ / √d_k ) · V</pre>
      <p>The √d_k divisor keeps scores from exploding as vectors grow. Multiple attention <b>heads</b> run in parallel with different projections, letting the model track different relationships (syntax, coreference, position) at once.</p>\` },
    { name:'Residual + LayerNorm', sub:'stability',
      html: \`<h2>4. Residual connection and normalisation</h2>
      <p>The attention output is added back to the input (a residual skip) and normalised:</p>
      <pre>X' = LayerNorm(X + Attention(X))</pre>
      <p>Residuals let gradients flow through many layers without vanishing; LayerNorm keeps activations in a stable range so deep stacks train reliably.</p>\` },
    { name:'Feed-Forward Network', sub:'per-token MLP',
      html: \`<h2>5. Position-wise feed-forward</h2>
      <p>Each token vector is passed through a small two-layer MLP, independently of the others:</p>
      <pre>FFN(x) = GELU(x·W₁ + b₁)·W₂ + b₂</pre>
      <p>This is where much of the model's factual "knowledge" is thought to live. The hidden dimension is usually 4× d_model. Another residual + LayerNorm follows.</p>\` },
    { name:'Stack it ×N', sub:'and predict',
      html: \`<h2>6. Repeat and predict</h2>
      <p>The whole block (attention + FFN) is stacked N times (e.g. 96 layers in large models). The final vectors are projected to vocabulary size and softmaxed to predict the next token:</p>
      <pre>next_token = argmax( softmax( x_final·W_out ) )</pre>
      <p>Training minimises cross-entropy against the real next token over huge corpora; inference generates one token at a time, each conditioned on everything generated so far.</p>\` },
  ];
  const flow = document.getElementById('flow'), detail = document.getElementById('detail');
  let active = 0;
  function render() {
    flow.innerHTML = '';
    stages.forEach((s, i) => {
      if (i > 0) { const a = document.createElement('span'); a.className = 'arrow'; a.textContent = '→'; flow.appendChild(a); }
      const d = document.createElement('div');
      d.className = 'stage' + (i === active ? ' active' : '');
      d.innerHTML = \`<b>\${i+1}. \${s.name}</b><small>\${s.sub}</small>\`;
      d.addEventListener('click', () => { active = i; render(); });
      flow.appendChild(d);
    });
    detail.innerHTML = stages[active].html;
  }
  render();
</script>
</body></html>`,
};

T['unit'] = {
  title: 'Unit Converter',
  description: 'Convert length, weight, temperature and data units instantly.',
  type: 'html',
  category: 'Utilities',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Unit Converter</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; display:grid; place-items:center; min-height:100vh; margin:0; }
  .card { background:#fff; border-radius:16px; padding:28px; box-shadow:0 4px 20px rgba(0,0,0,.08); width:420px; max-width:92vw; }
  h1 { font-size:18px; margin:0 0 14px; }
  .cats { display:flex; gap:6px; margin-bottom:16px; flex-wrap:wrap; }
  .cats button { border:1px solid #d2cfc8; background:#fff; border-radius:999px; padding:6px 14px; cursor:pointer; font-size:13px; }
  .cats button.active { background:#0d7a6f; color:#fff; border-color:#0d7a6f; }
  .row { display:flex; gap:10px; margin-bottom:12px; }
  input, select { padding:11px; border-radius:10px; border:1px solid #d2cfc8; font-size:15px; flex:1; }
  .result { margin-top:8px; font-size:15px; color:#0d7a6f; font-weight:600; min-height:24px; }
</style></head>
<body>
<div class="card">
  <h1>Unit Converter</h1>
  <div class="cats" id="cats"></div>
  <div class="row"><input id="val" type="number" value="1"></div>
  <div class="row"><select id="from"></select><select id="to"></select></div>
  <div class="result" id="out"></div>
</div>
<script>
  const CATS = {
    Length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254 },
    Weight: { kg: 1, g: 0.001, t: 1000, lb: 0.45359237, oz: 0.028349523, st: 6.35029318 },
    Temperature: 'special',
    Data: { MB: 1e6, KB: 1e3, GB: 1e9, TB: 1e12, MiB: 1048576, KiB: 1024, GiB: 1073741824 },
  };
  let cat = 'Length';
  const toC = { 'C→C': v=>v, 'C→F': v=>v*9/5+32, 'C→K': v=>v+273.15, 'F→C': v=>(v-32)*5/9, 'F→F': v=>v, 'F→K': v=>(v-32)*5/9+273.15, 'K→C': v=>v-273.15, 'K→F': v=>(v-273.15)*9/5+32, 'K→K': v=>v };
  const catsEl = document.getElementById('cats'), fromEl = document.getElementById('from'), toEl = document.getElementById('to'), valEl = document.getElementById('val'), outEl = document.getElementById('out');
  function renderCats() {
    catsEl.innerHTML = '';
    Object.keys(CATS).forEach(c => {
      const b = document.createElement('button');
      b.textContent = c; b.className = c === cat ? 'active' : '';
      b.onclick = () => { cat = c; renderCats(); fill(); };
      catsEl.appendChild(b);
    });
  }
  function fill() {
    const units = cat === 'Temperature' ? ['C','F','K'] : Object.keys(CATS[cat]);
    fromEl.innerHTML = units.map(u => \`<option>\${u}</option>\`).join('');
    toEl.innerHTML = units.map(u => \`<option \${u === units[1] ? 'selected' : ''}>\${u}</option>\`).join('');
    convert();
  }
  function convert() {
    const v = parseFloat(valEl.value) || 0, f = fromEl.value, t = toEl.value;
    if (cat === 'Temperature') { outEl.textContent = \`\${v} °\${f} = \${toC[f+'→'+t](v).toFixed(3)} °\${t}\`; return; }
    const base = v * CATS[cat][f];
    outEl.textContent = \`\${v} \${f} = \${(base / CATS[cat][t]).toPrecision(7).replace(/\\.?0+$/, '')} \${t}\`;
  }
  [valEl, fromEl, toEl].forEach(el => el.addEventListener('input', convert));
  renderCats(); fill();
</script>
</body></html>`,
};

T['pendulum'] = {
  title: 'Pendulum Physics Lab',
  description: 'Real equations of motion integrated live — drag the pendulum and watch kinetic and potential energy trade.',
  type: 'html',
  category: 'Interactive Learning',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Pendulum Physics Lab</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:26px; display:flex; gap:20px; flex-wrap:wrap; }
  canvas { background:#fff; border-radius:14px; box-shadow:0 2px 12px rgba(0,0,0,.07); cursor:grab; }
  .panel { background:#fff; border-radius:14px; padding:18px; box-shadow:0 2px 12px rgba(0,0,0,.07); width:250px; }
  label { font-size:13px; display:block; margin:10px 0 4px; }
  input[type=range] { width:100%; }
  .read { font-variant-numeric:tabular-nums; font-size:13px; color:#5d5b57; margin-top:10px; line-height:1.7; }
  button { border:0; border-radius:8px; padding:8px 14px; font-weight:600; cursor:pointer; background:#0d7a6f; color:#fff; margin-top:12px; }
</style></head>
<body>
<canvas id="cv" width="560" height="420"></canvas>
<div class="panel">
  <h2 style="font-size:15px;margin:0 0 6px">Pendulum Lab</h2>
  <label>Length L = <b id="Lv">1.5</b> m</label><input id="L" type="range" min="0.5" max="3" step="0.05" value="1.5">
  <label>Gravity g = <b id="gv">9.81</b> m/s²</label><input id="g" type="range" min="1.6" max="24.8" step="0.1" value="9.81">
  <label>Damping = <b id="dv">0.02</b></label><input id="d" type="range" min="0" max="0.2" step="0.005" value="0.02">
  <button id="reset">Release from 45°</button>
  <div class="read" id="read"></div>
  <p style="font-size:11px;color:#8b8983;margin-top:12px">Drag the bob to set the angle, release to swing. θ'' = -(g/L)·sin θ − c·θ'</p>
</div>
<script>
  const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
  let theta = Math.PI / 4, omega = 0, L = 1.5, g = 9.81, damp = 0.02, dragging = false, last = performance.now();
  const SCALE = 90;
  function physics(dt) {
    if (!dragging) {
      const alpha = -(g / L) * Math.sin(theta) - damp * omega;
      omega += alpha * dt;
      theta += omega * dt;
    }
  }
  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    const px = cv.width / 2, py = 60, bx = px + Math.sin(theta) * L * SCALE, by = py + Math.cos(theta) * L * SCALE;
    ctx.strokeStyle = '#c9c6bf'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px - 130, py); ctx.lineTo(px + 130, py); ctx.stroke();
    ctx.fillStyle = '#5d5b57';
    for (let i = -120; i <= 120; i += 30) ctx.fillRect(px + i - 1.5, py + 3, 3, 10);
    ctx.strokeStyle = '#1f1e1d'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bx, by); ctx.stroke();
    const ke = 0.5 * (L * L) * omega * omega, pe = g * L * (1 - Math.cos(theta));
    ctx.fillStyle = ke > pe ? '#0d7a6f' : '#e0a25e';
    ctx.beginPath(); ctx.arc(bx, by, 18, 0, 7); ctx.fill();
    ctx.fillStyle = '#8b8983'; ctx.font = '12px system-ui';
    ctx.fillText('KE ' + ke.toFixed(2) + ' J   PE ' + pe.toFixed(2) + ' J', 16, cv.height - 16);
    document.getElementById('read').innerHTML = 'θ = ' + (theta * 180 / Math.PI).toFixed(1) + '°<br>ω = ' + omega.toFixed(2) + ' rad/s<br>Period (small angle) ≈ ' + (2 * Math.PI * Math.sqrt(L / g)).toFixed(2) + ' s';
  }
  function loop(t) {
    const dt = Math.min(0.033, (t - last) / 1000); last = t;
    physics(dt); draw();
    requestAnimationFrame(loop);
  }
  cv.addEventListener('mousedown', (e) => {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const px = cv.width / 2, py = 60;
    if (Math.hypot(mx - (px + Math.sin(theta) * L * SCALE), my - (py + Math.cos(theta) * L * SCALE)) < 30) dragging = true;
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const px = cv.width / 2, py = 60;
    theta = Math.atan2(mx - px, my - py); omega = 0;
  });
  window.addEventListener('mouseup', () => dragging = false);
  ['L','g','d'].forEach(id => document.getElementById(id).addEventListener('input', (e) => {
    if (id === 'L') { L = parseFloat(e.target.value); document.getElementById('Lv').textContent = L.toFixed(2); }
    if (id === 'g') { g = parseFloat(e.target.value); document.getElementById('gv').textContent = g.toFixed(2); }
    if (id === 'd') { damp = parseFloat(e.target.value); document.getElementById('dv').textContent = damp.toFixed(3); }
  }));
  document.getElementById('reset').addEventListener('click', () => { theta = Math.PI / 4; omega = 0; });
  requestAnimationFrame(loop);
</script>
</body></html>`,
};

T['flowchart'] = {
  title: 'Feature Shipping Flowchart',
  description: 'A mermaid diagram of an ideal feature lifecycle — open the code view to copy the mermaid source.',
  type: 'mermaid',
  category: 'Design',
  content: `graph TD
  A[Idea / user problem] --> B{Worth solving?}
  B -- no --> X[Reject or park in backlog]
  B -- yes --> C[Spec: goals, scope, success metric]
  C --> D{Design review}
  D -- changes needed --> C
  D -- approved --> E[Build behind a feature flag]
  E --> F[Unit + integration tests]
  F -- failing --> E
  F -- passing --> G[Staging deploy]
  G --> H{QA + product sign-off}
  H -- issues --> E
  H -- approved --> I[Progressive rollout 5 -> 25 -> 100]
  I --> J{Metrics + error rates healthy?}
  J -- regression --> K[Roll back via flag]
  J -- healthy --> L[Remove flag · document · ship]`,
};

T['architecture'] = {
  title: 'Web App Architecture Diagram',
  description: 'A clean SVG reference architecture: client, edge, API, workers and storage.',
  type: 'svg',
  category: 'Design',
  content: `<svg viewBox="0 0 900 460" xmlns="http://www.w3.org/2000/svg" font-family="system-ui, sans-serif">
  <rect width="900" height="460" fill="#f7f6f3"/>
  <defs><marker id="ar" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#5d5b57"/></marker></defs>
  <text x="450" y="36" text-anchor="middle" font-size="20" font-weight="600" fill="#1f1e1d">Reference Web Architecture</text>
  <g>
    <rect x="60" y="70" width="170" height="66" rx="12" fill="#e3f0ee" stroke="#0d7a6f"/>
    <text x="145" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="#0d7a6f">Client</text>
    <text x="145" y="118" text-anchor="middle" font-size="11" fill="#5d5b57">browser · mobile app</text>
  </g>
  <g>
    <rect x="290" y="70" width="170" height="66" rx="12" fill="#ffffff" stroke="#c9c6bf"/>
    <text x="375" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="#1f1e1d">Edge / CDN</text>
    <text x="375" y="118" text-anchor="middle" font-size="11" fill="#5d5b57">static assets · WAF</text>
  </g>
  <g>
    <rect x="520" y="70" width="170" height="66" rx="12" fill="#ffffff" stroke="#c9c6bf"/>
    <text x="605" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="#1f1e1d">API layer</text>
    <text x="605" y="118" text-anchor="middle" font-size="11" fill="#5d5b57">auth · REST/GraphQL · SSE</text>
  </g>
  <g>
    <rect x="520" y="200" width="170" height="66" rx="12" fill="#ffffff" stroke="#c9c6bf"/>
    <text x="605" y="228" text-anchor="middle" font-size="14" font-weight="600" fill="#1f1e1d">Background workers</text>
    <text x="605" y="248" text-anchor="middle" font-size="11" fill="#5d5b57">jobs · emails · crons</text>
  </g>
  <g>
    <rect x="290" y="330" width="170" height="66" rx="12" fill="#f6ecdb" stroke="#a26a1c"/>
    <text x="375" y="358" text-anchor="middle" font-size="14" font-weight="600" fill="#a26a1c">Relational DB</text>
    <text x="375" y="378" text-anchor="middle" font-size="11" fill="#5d5b57">migrations · transactions</text>
  </g>
  <g>
    <rect x="520" y="330" width="170" height="66" rx="12" fill="#f6ecdb" stroke="#a26a1c"/>
    <text x="605" y="358" text-anchor="middle" font-size="14" font-weight="600" fill="#a26a1c">Object storage</text>
    <text x="605" y="378" text-anchor="middle" font-size="11" fill="#5d5b57">uploads · private buckets</text>
  </g>
  <g>
    <rect x="740" y="70" width="120" height="66" rx="12" fill="#ffffff" stroke="#c9c6bf"/>
    <text x="800" y="98" text-anchor="middle" font-size="14" font-weight="600" fill="#1f1e1d">AI provider</text>
    <text x="800" y="118" text-anchor="middle" font-size="11" fill="#5d5b57">LLM · vision · search</text>
  </g>
  <line x1="230" y1="103" x2="286" y2="103" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <line x1="460" y1="103" x2="516" y2="103" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <line x1="690" y1="103" x2="736" y2="103" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <line x1="605" y1="136" x2="605" y2="196" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <line x1="560" y1="136" x2="410" y2="326" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <line x1="640" y1="266" x2="590" y2="326" stroke="#5d5b57" stroke-width="1.6" marker-end="url(#ar)"/>
  <text x="240" y="95" font-size="11" fill="#8b8983">https</text>
  <text x="480" y="95" font-size="11" fill="#8b8983">session cookie</text>
</svg>`,
};

T['report'] = {
  title: 'Weekly Status Report Template',
  description: 'A ready-to-fill markdown report: progress, metrics, risks, decisions and next week.',
  type: 'markdown',
  category: 'Productivity',
  content: `# Weekly Status Report — Week of {DATE}

## TL;DR
One-paragraph summary a busy stakeholder can absorb in 20 seconds.

## Progress this week
- **Done:** …
- **In progress:** …
- **Blocked / waiting on:** …

## Key metrics
| Metric | This week | Last week | Target | Note |
| --- | --- | --- | --- | --- |
| Active users | | | | |
| p95 latency | | | | |
| Error rate | | | | |

## Risks & mitigations
1. **Risk** — impact — mitigation — owner.

## Decisions made
| Decision | Why | Alternatives considered |
| --- | --- | --- |

## Plan for next week
- [ ] …
- [ ] …

## Links
- Design doc:
- Dashboard:
- Incident review:`,
};

T['portfolio'] = {
  title: 'Personal Portfolio Starter',
  description: 'A clean single-file portfolio page: hero, projects grid, skills and contact — swap in your content.',
  type: 'html',
  category: 'Development',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portfolio — Your Name</title>
<style>
  :root { --ink:#1f1e1d; --muted:#5d5b57; --accent:#0d7a6f; --bg:#f7f6f3; --card:#fff; }
  * { box-sizing:border-box; } body { margin:0; font-family:system-ui,sans-serif; background:var(--bg); color:var(--ink); line-height:1.6; }
  .wrap { max-width:860px; margin:0 auto; padding:0 22px; }
  header { padding:72px 0 46px; }
  h1 { font-size:40px; margin:0 0 10px; letter-spacing:-0.02em; }
  .tagline { color:var(--muted); font-size:17px; max-width:560px; }
  .cta { display:inline-block; margin-top:20px; background:var(--accent); color:#fff; padding:11px 22px; border-radius:10px; text-decoration:none; font-weight:600; }
  section { padding:34px 0; border-top:1px solid #e3e1db; }
  h2 { font-size:15px; text-transform:uppercase; letter-spacing:.12em; color:var(--accent); margin:0 0 18px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:14px; }
  .proj { background:var(--card); border:1px solid #e3e1db; border-radius:14px; padding:18px; }
  .proj b { display:block; margin-bottom:6px; }
  .proj p { color:var(--muted); font-size:14px; margin:0; }
  .skills { display:flex; flex-wrap:wrap; gap:8px; }
  .skill { background:#fff; border:1px solid #e3e1db; padding:6px 14px; border-radius:999px; font-size:13px; color:var(--muted); }
  footer { padding:30px 0 60px; color:var(--muted); font-size:14px; }
  a.mail { color:var(--accent); }
</style></head>
<body>
<div class="wrap">
  <header>
    <h1>Your Name</h1>
    <p class="tagline">Engineer &amp; builder. I turn ambiguous problems into working products people enjoy using.</p>
    <a class="cta" href="mailto:you@example.com">Get in touch</a>
  </header>
  <section>
    <h2>Selected work</h2>
    <div class="grid">
      <div class="proj"><b>Project One</b><p>One-line description of what it does and the outcome it produced.</p></div>
      <div class="proj"><b>Project Two</b><p>What you built, the tech used, and the measurable result.</p></div>
      <div class="proj"><b>Project Three</b><p>A harder problem: your approach and what you learned.</p></div>
    </div>
  </section>
  <section>
    <h2>Skills</h2>
    <div class="skills">
      <span class="skill">TypeScript</span><span class="skill">Python</span><span class="skill">React</span>
      <span class="skill">PostgreSQL</span><span class="skill">ML systems</span><span class="skill">Product thinking</span>
    </div>
  </section>
  <footer>
    <p>Open to interesting problems — write to <a class="mail" href="mailto:you@example.com">you@example.com</a> or find me on GitHub.</p>
  </footer>
</div>
</body></html>`,
};

T['planner'] = {
  title: 'Weekly Planner',
  description: 'Weekly planner: add tasks per day, check them off, saved between visits.',
  type: 'html',
  category: 'Productivity',
  content: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Weekly Planner</title>
<style>
  body { font-family: system-ui, sans-serif; background:#f7f6f3; color:#1f1e1d; margin:0; padding:26px; }
  h1 { font-size:20px; margin:0 0 16px; }
  .grid { display:grid; grid-template-columns:repeat(7,1fr); gap:10px; }
  @media (max-width: 900px) { .grid { grid-template-columns:repeat(2,1fr); } }
  .day { background:#fff; border-radius:12px; padding:12px; min-height:190px; box-shadow:0 2px 10px rgba(0,0,0,.06); }
  .day h2 { font-size:13px; margin:0 0 10px; color:#0d7a6f; }
  .task { display:flex; align-items:flex-start; gap:7px; font-size:13px; padding:5px 6px; border-radius:7px; background:#f4f2ee; margin-bottom:6px; cursor:pointer; }
  .task.done span { text-decoration:line-through; color:#8b8983; }
  .task input { margin-top:2px; }
  .add { width:100%; margin-top:4px; border:1px dashed #d2cfc8; background:none; border-radius:8px; padding:6px; font-size:12px; color:#8b8983; cursor:pointer; }
  .del { margin-left:auto; color:#b3453e; opacity:0; }
  .task:hover .del { opacity:1; }
</style></head>
<body>
<h1>Weekly Planner <span id="week" style="font-size:13px;color:#8b8983"></span></h1>
<div class="grid" id="grid"></div>
<script>
  const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  let state = JSON.parse(localStorage.getItem('cortex-planner') || 'null') || { week: '', days: DAYS.map(() => []) };
  function save() { localStorage.setItem('cortex-planner', JSON.stringify(state)); }
  const monday = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  document.getElementById('week').textContent = '(week of ' + monday + ')';
  function render() {
    const grid = document.getElementById('grid');
    grid.innerHTML = '';
    DAYS.forEach((day, di) => {
      const el = document.createElement('div'); el.className = 'day';
      el.innerHTML = \`<h2>\${day}</h2>\`;
      state.days[di].forEach((t, ti) => {
        const item = document.createElement('div');
        item.className = 'task' + (t.done ? ' done' : '');
        item.innerHTML = \`<input type='checkbox' \${t.done ? 'checked' : ''}><span>\${t.text}</span><button class='del'>×</button>\`;
        item.querySelector('input').addEventListener('change', () => { t.done = !t.done; save(); render(); });
        item.querySelector('.del').addEventListener('click', () => { state.days[di].splice(ti, 1); save(); render(); });
        el.appendChild(item);
      });
      const add = document.createElement('button');
      add.className = 'add'; add.textContent = '+ add task';
      add.addEventListener('click', () => {
        const text = prompt('Task for ' + day + ':');
        if (text && text.trim()) { state.days[di].push({ text: text.trim(), done: false }); save(); render(); }
      });
      el.appendChild(add);
      grid.appendChild(el);
    });
  }
  render();
</script>
</body></html>`,
};

async function main() {
  const email = 'cortex-system@internal';
  let systemUser = await prisma.user.findUnique({ where: { email } });
  if (!systemUser) {
    systemUser = await prisma.user.create({
      data: { email, name: 'CORTEX', passwordHash: hashPassword(randomBytes(24).toString('hex')), appearance: 'light' },
    });
    console.log('created system user', systemUser.id);
  }

  let created = 0;
  for (const t of Object.values(T)) {
    const exists = await prisma.artifact.findFirst({ where: { isTemplate: true, title: t.title } });
    if (exists) continue;
    await prisma.artifact.create({
      data: {
        userId: systemUser.id,
        title: t.title,
        description: t.description,
        type: t.type,
        category: t.category,
        isTemplate: true,
        currentVersion: 1,
        versions: { create: { version: 1, title: t.title, content: t.content, note: 'Curated template' } },
      },
    });
    created++;
    console.log('seeded template:', t.title);
  }
  console.log(`done — ${created} created, ${Object.keys(T).length - created} already existed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
}).finally(() => prisma.$disconnect());
