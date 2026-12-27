// Geometry in local map units. All positions are illustrative.
const tau = Math.PI * 2,
  tilt = -0.095;
export const buildings = [];
export const stands = {};
for (let i = 0; i < 5; i++) {
  stands['A' + (i + 1)] = [319 + i * 104, 181];
  stands['B' + (i + 1)] = [319 + i * 104, 299];
}
stands.P1 = [864, 200];
stands.P2 = [864, 280];
const point = (p, q, t) => p.map((n, i) => n + (q[i] - n) * t);
function onPath(points, u) {
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const segments = points.slice(1).map((p, i) => distance(points[i], p));
  let at = segments.reduce((a, b) => a + b, 0) * u;
  for (let i = 0; i < segments.length; i++) {
    const a = points[i],
      b = points[i + 1];
    if (at <= segments[i] || i === segments.length - 1)
      return [...point(a, b, at / segments[i]), Math.atan2(b[1] - a[1], b[0] - a[0])];
    at -= segments[i];
  }
}
export function planes(flights, seconds) {
  const list = [];
  for (const f of flights) {
    if (f.cancelled) continue;
    const d = seconds / 60 - f.eta,
      arr = f.direction === 'Arrival';
    const [x, y] = stands[f.gate],
      r = f.runway === '01L' ? 65 : 415,
      lane = r === 65 ? 119 : 361;
    const by = y < 240 ? 119 : 361,
      remote = x > 800;
    const bay = remote ? [920, y] : [x, by];
    const route = remote
      ? [
          [947, lane],
          [947, y],
        ]
      : lane === by
        ? [bay]
        : [[947, lane], [947, by], bay];
    let pos,
      alt = 0,
      active = true;
    if (seconds / 60 >= f.window[0] && seconds / 60 < f.window[1]) {
      active = false;
      pos = [x, y, remote ? Math.PI : y < 240 ? Math.PI / 2 : -Math.PI / 2];
    } else if (arr && d >= -12 && d < 2) {
      pos = [d < 0 ? 12 + (12 + d) * 9 : 120 + d * 360, r, 0];
      alt = Math.max(0, -d * 6);
    } else if (arr && d >= 2 && d < 7) {
      pos = onPath([[840, r], [900, lane], ...route, [x, y]], (d - 2) / 5);
    } else if (!arr && d >= -8 && d < -2) {
      pos = onPath([[x, y], ...[...route].reverse(), [168, lane], [110, r]], (d + 8) / 6);
    } else if (!arr && d >= -2 && d < 0) {
      pos = [110 + (d + 2) * 471, r, 0];
      alt = Math.max(0, (d + 0.75) * 78);
    }
    if (pos) list.push({ x: pos[0], y: pos[1], a: pos[2], alt, active, f });
  }
  return list.sort((a, b) => Number(a.active) - Number(b.active));
}
function buildTexture() {
  const c = document.createElement('canvas');
  c.width = 3200;
  c.height = 1920;
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.translate(250, 240);
  let seed = 48101;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function rect(x, y, w, h, colour) {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
  }
  function line(points, colour, width = 1, dash = []) {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.setLineDash([]);
  }
  function label(s, x, y, size, color = '#e7f4ff', angle = 0) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold ' + size + 'px monospace';
    g.fillStyle = color;
    g.fillText(s, 0, 0);
    g.restore();
  }
  rect(-300, -300, 1800, 1100, '#102538');
  // Neighbourhood blocks, side streets, arterial roads and water.
  g.save();
  g.translate(480, 240);
  g.rotate(-0.25);
  for (let y = -900; y < 900; y += 52) {
    for (let x = -1200; x < 1200; x += 89) {
      rect(x, y, 85, 48, rnd() > 0.8 ? '#163436' : '#192f43');
      for (let i = 0; i < 27; i++) {
        rect(
          x + rnd() * 72,
          y + rnd() * 40,
          rnd() * 11 + 2,
          rnd() * 7 + 2,
          rnd() > 0.4 ? '#233b51' : '#10273c',
        );
      }
      line(
        [
          [x - 2, y - 2],
          [x + 87, y - 2],
        ],
        '#2b4254',
        1,
      );
    }
  }
  g.restore();
  const river = [
    [1290, -220],
    [1190, 90],
    [1110, 170],
    [1090, 320],
    [978, 511],
    [1025, 820],
  ];
  line(river, '#22526c', 64);
  line(river, '#103857', 58);
  for (let i = 0; i < 12; i++) {
    const road = [
      [i * 159 - 420, -230],
      [i * 159 - 190, 300],
      [i * 159 - 180, 410],
      [i * 159 - 30, 750],
    ];
    line(road, '#0e2032', 9);
    line(road, '#415163', 5);
    line(road, '#1c354c', 2);
  }
  const border = [
    [38, 25],
    [1034, 25],
    [1034, 455],
    [38, 455],
    [38, 25],
  ];
  g.lineJoin = 'round';
  line(border, '#182a37', 38);
  line(border, '#495965', 27);
  line(border, '#142730', 24);
  line(border, '#16393d', 20);
  rect(38, 25, 997, 430, '#17373e');
  for (let i = 0; i < 3000; i++)
    rect(40 + rnd() * 981, 28 + rnd() * 416, 2 + rnd() * 12, 1 + rnd() * 5, '#3e696619');
  rect(205, 144, 607, 192, '#3c505e');
  rect(812, 160, 87, 162, '#374d5c');
  function taxi(p) {
    line(p, '#51606a', 25);
    line(p, '#334554', 22);
    line(p, '#e2b459', 1);
    line(p, '#9af7e7', 2, [2, 16]);
  }
  for (const x of [144, 947])
    taxi([
      [x, 119],
      [x, 361],
    ]);
  for (const y of [119, 361])
    taxi([
      [98, y],
      [983, y],
    ]);
  for (const [gate, [x, y]] of Object.entries(stands)) {
    let side = y < 240 ? 1 : -1;
    if (x > 800)
      taxi([
        [x, y],
        [947, y],
      ]);
    else
      taxi([
        [x, y + side * 14],
        [x, y < 240 ? 119 : 361],
      ]);
    g.strokeStyle = '#90a4ac';
    g.lineWidth = 0.9;
    g.strokeRect(x - 29, y - 26, 58, 52);
    const lx = x > 800 ? x - 44 : x + 39;
    rect(lx - 13, y - 9, 26, 18, '#142734');
    label(gate, lx, y, 14, '#d7ecf3');
  }
  for (const y of [65, 415]) {
    const sign = y === 65 ? 1 : -1;
    for (const x of [103, 226, 460, 674, 840, 961])
      taxi([
        [x, y],
        [x + (x === 840 ? 60 : 0), y + sign * 54],
      ]);
    rect(64, y - 22, 935, 44, '#556673');
    rect(66, y - 20, 931, 40, '#192633');
    for (let j of [-1, 1]) {
      rect(81, y + j * 17, 902, 1, '#9cabbb');
      for (let x = 83; x < 988; x += 17) rect(x, y + j * 21, 2, 2, '#dbedff');
    }
    line(
      [
        [159, y],
        [910, y],
      ],
      '#e5eaf3',
      2,
      [21, 15],
    );
    for (let i = 0; i < 8; i++) {
      rect(90, y - 14 + i * 4, 21, 2, '#eff4fc');
      rect(955, y - 14 + i * 4, 21, 2, '#eff4fc');
    }
    for (const x of [180, 852]) for (const offset of [-11, 7]) rect(x, y + offset, 34, 4, '#d3dde8');
    label(y === 65 ? '01L' : '01R', 132, y, 15, '#f6fbff', Math.PI / 2);
    label(y === 65 ? '19R' : '19L', 934, y, 15, '#f6fbff', -Math.PI / 2);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 3; i++) rect(75 - j * 9, y - 6 + i * 6, 2, 2, '#ffe5a4');
  }
  function building(x, y, w, h, height, color) {
    buildings.push({ x, y, w, h, height, color });
    rect(x + 5, y + 7, w, h, '#102235aa');
    rect(x, y, w, h, '#8293a3');
    rect(x + 2, y + 2, w - 4, h - 4, color);
    for (let i = 5; i < w - 3; i += 6) rect(x + i, y + 3, 1, h - 6, '#e3f2ff25');
    rect(x, y, w, 2, '#a1b4c6');
    rect(x, y + h - 3, w, 3, '#263747');
  }
  for (let i = 0; i < 5; i++) {
    const x = 319 + i * 104;
    for (const side of [1, -1]) {
      line(
        [
          [x + 12, 240],
          [x + 12, 240 + side * 33],
          [x + 5, 240 + side * 41],
        ],
        '#273037',
        10,
      );
      line(
        [
          [x + 12, 240],
          [x + 12, 240 + side * 33],
          [x + 5, 240 + side * 41],
        ],
        '#91a6b9',
        6,
      );
    }
  }
  building(270, 217, 523, 46, 16, '#536d87');
  building(438, 208, 177, 64, 26, '#647e95');
  rect(460, 224, 133, 32, '#20384c');
  label('TERMINAL 1', 526, 241, 17);
  for (let i = 0; i < 3; i++) building(216, 157 + i * 62, 42, 46, 14, '#62788d');
  for (let j = 0; j < 3; j++) for (let k = 0; k < 4; k++) rect(660 + k * 24, 228 + j * 9, 21, 6, '#37506c');
  for (let i = 0; i < 22; i++) rect(169, 158 + 7 * i, 23, 3, '#97ad98');
  label('APRON', 855, 240, 13, '#d0dfeb');
  return c;
}
let texture;
function aircraft(g, p) {
  const { x, y, a, active } = p;
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(active ? 1.3 : 1, active ? 1.3 : 1);
  g.shadowBlur = active ? 14 : 4;
  g.shadowColor = active ? '#36dbfe' : '#051826';
  g.shadowOffsetY = 2;
  g.beginPath();
  g.moveTo(23, 0);
  g.quadraticCurveTo(21, -4, 13, -4);
  for (let s of [-1, 1]) {
    const pts = [
      [6, 4],
      [-4, 22],
      [-8, 22],
      [-4, 4],
      [-15, 3],
      [-20, 10],
      [-22, 10],
      [-20, 1],
    ];
    if (s === 1) pts.reverse();
    for (const [i, j] of pts) g.lineTo(i, s * j);
  }
  g.lineTo(13, 4);
  g.quadraticCurveTo(21, 4, 23, 0);
  g.fillStyle = active ? '#53e1ff' : '#e5edf9';
  g.fill();
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.fillStyle = active ? '#13689a' : '#397ff5';
  g.fillRect(-19, -2, 7, 4);
  g.fillRect(14, -2, 2, 4);
  g.fillStyle = '#d4eaff';
  for (const j of [-12, 9]) g.fillRect(-2, j, 7, 3);
  g.restore();
}
export function mountField(el, read, select, error) {
  if (!texture) texture = buildTexture();
  const canvas = el.querySelector('canvas'),
    ctx = canvas.getContext('2d');
  let lastImageKey,
    zoom = 1,
    cx = 0,
    cy = 0,
    drag = null,
    positions = [],
    tags = [],
    last = 0,
    frame,
    alive = true,
    mode = null,
    loading = false;
  function zoomBy(m) {
    zoom = Math.min(3.3, Math.max(0.75, zoom * m));
    mode?.zoom(m);
  }
  function reset() {
    zoom = 1;
    cx = cy = 0;
    mode?.reset();
  }
  const area = el.querySelector('.viewport');
  area.onpointerdown = (e) => {
    if (e.target.tagName !== 'CANVAS') return;
    drag = [e.clientX, e.clientY, cx, cy];
    area.setPointerCapture(e.pointerId);
  };
  area.onpointermove = (e) => {
    if (!drag || mode) return;
    cx = Math.max(
      -area.clientWidth * zoom * 0.55,
      Math.min(area.clientWidth * zoom * 0.55, drag[2] + e.clientX - drag[0]),
    );
    cy = Math.max(
      -area.clientHeight * zoom * 0.55,
      Math.min(area.clientHeight * zoom * 0.55, drag[3] + e.clientY - drag[1]),
    );
  };
  area.onpointerup = (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 6) {
      const box = area.getBoundingClientRect(),
        x = e.clientX - box.left,
        y = e.clientY - box.top;
      const hit = mode
        ? mode.pick(x, y)
        : tags.find((t) => Math.abs(t.x - x) < 29 && Math.abs(t.y - y) < 11)?.id ||
          positions.find((p) => Math.hypot(x - p.x, y - p.y) < p.radius)?.id;
      if (hit) select(hit);
    }
    drag = null;
  };
  area.onpointercancel = () => (drag = null);
  for (const btn of el.querySelectorAll('[data-map]'))
    btn.onclick = async () => {
      const action = btn.dataset.map;
      if (action === 'in') zoomBy(1.25);
      if (action === 'out') zoomBy(0.8);
      if (action === 'reset') reset();
      if (action === '3D' && !mode && !loading) {
        loading = true;
        try {
          const { scene3D } = await import('./scene.js');
          if (!alive) return;
          mode = scene3D(area, texture);
          canvas.hidden = true;
        } catch (e) {
          console.error(e);
          error('3D needs WebGL 2. Enable graphics acceleration or use the 2D map.');
        } finally {
          loading = false;
        }
      }
      if (action === '2D' && mode) {
        mode.dispose();
        mode = null;
        canvas.hidden = false;
      }
      el.querySelectorAll('[data-mode]').forEach((b) =>
        b.classList.toggle('selected', b.dataset.map === (mode ? '3D' : '2D')),
      );
    };
  function draw(t) {
    if (!alive) return;
    frame = requestAnimationFrame(draw);
    if (t - last < (mode ? 50 : 40)) return;
    last = t;
    const { flights, seconds } = read(),
      pl = planes(flights, seconds);
    if (mode) {
      lastImageKey = null;
      mode.draw(pl);
      return;
    }
    const w = area.clientWidth,
      h = area.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    const key = [
      w,
      h,
      dpr,
      cx,
      cy,
      zoom,
      ...pl.map((p) => [p.f.id, p.x.toFixed(1), p.y.toFixed(1), p.a]),
    ].join('|');
    if (lastImageKey === key) return;
    lastImageKey = key;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const scale = Math.min(w / 1090, h / 504) * zoom;
    const g = ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#132a3c';
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2 + cx, h / 2 + cy);
    g.scale(scale, scale);
    g.rotate(tilt);
    g.translate(-532, -240);
    g.imageSmoothingQuality = 'high';
    g.drawImage(texture, -250, -240, 1600, 960);
    positions = [];
    for (const p of pl) {
      aircraft(g, p);
      const m = g.getTransform().transformPoint({ x: p.x, y: p.y });
      positions.unshift({ x: m.x / dpr, y: m.y / dpr, radius: Math.max(14, 22 * scale), id: p.f.id });
    }
    g.restore();
    tags = [];
    for (const p of positions) {
      const a = pl.find((a) => a.f.id === p.id);
      if (!a.active && zoom < 1.55) continue;
      const x = Math.min(w - 36, Math.max(36, p.x + (p.x < w * 0.65 ? 45 : -45))),
        y = p.y + (p.y < h / 2 ? 29 : -29);
      if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
      tags.push({ x, y, id: p.id });
      g.strokeStyle = '#70ddff';
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(x, y);
      g.stroke();
      g.fillStyle = '#0b283b';
      g.beginPath();
      g.roundRect(x - 29, y - 10, 58, 20, 4);
      g.fill();
      g.stroke();
      g.fillStyle = '#a2f4ff';
      g.font = '500 12px Mono,monospace';
      g.textAlign = 'center';
      g.fillText(a.f.code, x, y + 4);
    }
  }
  frame = requestAnimationFrame(draw);
  return () => {
    alive = false;
    cancelAnimationFrame(frame);
    mode?.dispose();
  };
}
