(() => {
  const root = document.querySelector('.hx');
  if (!root) return;
  const cv = root.querySelector('.hx-canvas');
  const disc = root.querySelector('.hx-disc');
  const ctx = cv.getContext('2d');
  const steps = [...root.querySelectorAll('.hx-step')];
  const readout = root.querySelector('.hx-readout');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Colores desde tus tokens
  const tok = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const C = {
    ink: tok('--color-ink'), muted: tok('--color-muted'),
    paper: tok('--color-paper'), line: tok('--hx-line')
  };

  const DUR = [3200, 3400, 4200, 5200];   // ms por etapa
  const TXT = [
    n => `Antes: ${n} incidentes abiertos detienen la operación`,
    n => n ? `Ordeno: controles y procesos, incidentes: ${n}` : `Ordeno: procesos estandarizados, incidentes: 0`,
    () => `Mido: tablero semanal, también con quienes no respondieron`,
    () => `Automatizo: agentes de IA sobre un proceso que ya funciona`
  ];

  let W = 0, H = 0, dpr = 1, S = 20, cols = 0, rows = 0, dots = [];
  let barTops = new Set(), baseY = 0, gateX = 0, lanes = [], laneLen = 0;
  let phase = 0, prev = 0, phaseStart = performance.now(), t0 = performance.now();
  let mouse = { x: -1e4, y: -1e4, on: false };
  let running = true, visible = true, lastTxt = '';

  const rand = (a, b) => a + Math.random() * (b - a);

  function build() {
    const r = cv.getBoundingClientRect();
    W = r.width; H = r.height; if (!W || !H) return;
    dpr = Math.min(devicePixelRatio || 1, W < 520 ? 1.5 : 2);
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    S = W < 520 ? 17 : 19;
    cols = Math.floor((W - S * 2) / S); rows = Math.floor((H - S * 2) / S);
    const N = cols * rows;
    const ox = (W - (cols - 1) * S) / 2, oy = (H - (rows - 1) * S) / 2;

    const old = dots;
    dots = [];
    for (let i = 0; i < N; i++) {
      const c = i % cols, rr = Math.floor(i / cols);
      const o = old[i];
      dots.push({
        x: o ? o.x : rand(0, W), y: o ? o.y : rand(0, H), vx: 0, vy: 0,
        g: [ox + c * S, oy + rr * S],            // grilla (ordeno)
        c: [rand(S, W - S), rand(S, H - S)],     // caos
        ph: rand(0, 6.28), fr: rand(.4, 1.1),
        inc: Math.random() < .09,                // incidente
        sw: 0, ptx: null, p: phase
      });
    }

    // --- Mido: barras de 2 puntos de ancho que crecen semana a semana
    const bw = 2, gap = 1, B = Math.max(4, Math.floor((cols + gap) / (bw + gap)));
    const maxH = Math.round((rows - 1) * .62) - 3;
    let hts = [];
    for (let b = 0; b < B; b++) hts.push(.22 + .74 * (b / (B - 1)) + rand(-.07, .05));
    hts = hts.map(h => Math.max(1, Math.min(maxH, Math.round(h * maxH))));   // tendencia visible: crece semana a semana
    const bx0 = (W - ((B * bw + (B - 1) * gap) - 1) * S) / 2;
    baseY = oy + Math.round((rows - 1) * .62) * S;   // a la altura de los hombros
    const slots = []; barTops = new Set();
    for (let b = 0; b < B; b++) for (let x = 0; x < bw; x++) for (let y = 0; y < hts[b]; y++) {
      if (slots.length >= N) break;
      slots.push([bx0 + (b * (bw + gap) + x) * S, baseY - y * S, y === hts[b] - 1]);
    }
    // los que "no respondieron": anillos arriba del gráfico, también cuentan
    let li = 0;
    const per = Math.max(4, cols - 12), x0 = (W - (per - 1) * S) / 2;
    while (slots.length < N) {
      if (li < per) slots.push([x0 + li * S, oy + S * 1.2, false, true]);       // una fila de anillos arriba
      else slots.push([rand(W * .25, W * .75), rand(H * .82, H * .97), false]); // el resto descansa tras el retrato
      li++;
    }
    // asignación con poco recorrido: columna de la grilla → barra cercana
    const order = dots.map((d, i) => i).sort((a, b) => dots[a].g[0] - dots[b].g[0] || dots[b].g[1] - dots[a].g[1]);
    const sOrder = slots.map((s, i) => i).sort((a, b) => (slots[a][3] - slots[b][3]) || slots[a][0] - slots[b][0] || slots[b][1] - slots[a][1]);
    order.forEach((di, j) => { const s = slots[sOrder[j]]; const d = dots[di]; d.m = [s[0], s[1]]; d.top = s[2]; d.left = !!s[3]; });

    // --- Automatizo: carriles con paquetes de 4
    const L = Math.max(3, Math.floor(rows / 2.2));
    laneLen = W + S * 4; gateX = W * .8;   // la compuerta queda a la derecha del retrato
    lanes = [];
    for (let l = 0; l < L; l++) lanes.push(oy + (l + .5) * ((rows - 1) * S) / L);
    const perLane = Math.ceil(N / L);
    const pk = 4, unit = laneLen / (Math.ceil(perLane / pk) * (pk + 1.6));
    dots.forEach((d, i) => {
      const l = i % L, kk = Math.floor(i / L);
      d.lane = l;
      d.a0 = (Math.floor(kk / pk) * (pk + 1.6) + (kk % pk)) * unit + l * 37;
      d.spd = 34 + (l % 3) * 9;
    });
  }

  function target(d, ph, t) {
    if (ph === 0) return [d.c[0] + Math.sin(t * d.fr + d.ph) * 14, d.c[1] + Math.cos(t * d.fr * .8 + d.ph) * 14];
    if (ph === 1) return d.g;
    if (ph === 2) return d.m;
    const x = ((d.a0 + t * d.spd) % laneLen) - S * 2;
    return [x, lanes[d.lane] + Math.sin(x * .02 + d.lane) * 3];
  }

  function setPhase(p, now = performance.now()) {
    prev = phase; phase = p; phaseStart = now;
    dots.forEach(d => {
      const tx = (phase === 2 ? d.m[0] : d.g[0]);
      d.sw = now + (tx / W) * 650 + rand(0, 160);   // ola de izquierda a derecha
    });
    steps.forEach((s, i) => { s.setAttribute('aria-pressed', i === p); s.style.setProperty('--p', i < p ? 1 : 0); });
    if (reduce) draw(now);
  }

  function burst(x, y, f = 14) {
    dots.forEach(d => {
      const dx = d.x - x, dy = d.y - y, dist = Math.hypot(dx, dy) || 1;
      if (dist < 170) { const k = (1 - dist / 170) * f; d.vx += dx / dist * k; d.vy += dy / dist * k; }
    });
  }

  function draw(now) {
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, W, H);

    // guías por etapa
    if (phase === 2) {
      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(S, baseY + S * .7); ctx.lineTo(W - S, baseY + S * .7); ctx.stroke();
    }
    if (phase === 3) {
      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      lanes.forEach(y => { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); });
      ctx.setLineDash([3, 5]); ctx.strokeStyle = C.ink;
      ctx.beginPath(); ctx.moveTo(gateX, S * .6); ctx.lineTo(gateX, H - S * .6); ctx.stroke(); ctx.setLineDash([]);
    }

    let openInc = 0;
    for (const d of dots) {
      const ph = reduce ? phase : (now >= d.sw ? phase : prev);
      let [tx, ty] = target(d, ph, t);

      if (reduce) { d.x = tx; d.y = ty; }
      else {
        // en la cinta: al dar la vuelta se teletransporta fuera de cuadro
        if (ph === 3 && d.p === 3 && d.ptx !== null && Math.abs(tx - d.ptx) > W / 2) { d.x = tx; d.y = ty; d.vx = d.vy = 0; }
        d.ptx = tx; d.p = ph;
        d.vx = (d.vx + (tx - d.x) * .055) * .83;
        d.vy = (d.vy + (ty - d.y) * .055) * .83;
        if (mouse.on) {
          const dx = d.x - mouse.x, dy = d.y - mouse.y, q = dx * dx + dy * dy;
          if (q < 8100) { const dist = Math.sqrt(q) || 1, k = (1 - dist / 90) * 2.2; d.vx += dx / dist * k; d.vy += dy / dist * k; }
        }
        d.x += d.vx; d.y += d.vy;
      }

      // estilo (sobre naranjo: crema = normal, tinta = lo que importa)
      let col = C.paper, r = 3, a = 1, ring = false, hollow = false;
      if (ph === 0) {
        col = d.inc ? C.ink : C.paper; a = d.inc ? 1 : .95; r = d.inc ? 3.8 : 3;
        if (d.inc) { openInc++; ring = true; }
      } else if (ph === 1) {
        if (d.inc && now < d.sw + 500) { col = C.ink; openInc++; }
      } else if (ph === 2) {
        if (d.top) col = C.ink;
        if (d.left) { col = C.ink; hollow = true; r = 2.6; }
      } else {
        col = d.x > gateX ? C.ink : C.paper;
        a = Math.max(0, Math.min(1, d.x / 40, (W - d.x) / 40)) * (d.x > gateX ? 1 : .95);
      }
      const speed = Math.hypot(d.vx, d.vy);
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      if (speed > 2.5 && !reduce) {            // estela cuando vuela
        ctx.strokeStyle = col; ctx.lineWidth = r * 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.vx * 2.2, d.y - d.vy * 2.2); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, 6.283);
      if (hollow) { ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke(); } else ctx.fill();
      if (ring && !reduce) {
        const pulse = (t * 1.3 + d.ph) % 1;
        ctx.globalAlpha = (1 - pulse) * .55; ctx.strokeStyle = C.ink; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(d.x, d.y, r + pulse * 10, 0, 6.283); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    const txt = TXT[phase](openInc);
    if (txt !== lastTxt) { readout.textContent = txt; lastTxt = txt; }
  }

  function loop(now) {
    if (running && visible) {
      const p = (now - phaseStart) / DUR[phase];
      steps[phase].style.setProperty('--p', Math.min(1, p));
      if (p >= 1) setPhase((phase + 1) % 4, now);
      draw(now);
    }
    requestAnimationFrame(loop);
  }

  // interacción
  cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top, on: true }; });
  cv.addEventListener('pointerleave', () => { mouse.on = false; disc.style.setProperty('--mx', 0); disc.style.setProperty('--my', 0); });
  if (!reduce && matchMedia('(hover: hover) and (pointer: fine)').matches) disc.addEventListener('pointermove', e => {
    const r = disc.getBoundingClientRect();
    disc.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3));
    disc.style.setProperty('--my', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3));
  });
  cv.addEventListener('pointerdown', e => { const r = cv.getBoundingClientRect(); burst(e.clientX - r.left, e.clientY - r.top); });
  steps.forEach((s, i) => s.addEventListener('click', () => setPhase(i)));

  new ResizeObserver(() => { build(); if (reduce) draw(performance.now()); }).observe(cv);
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(cv);
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) phaseStart = performance.now() - 200; });

  // barra de contacto en teléfono: aparece al salir del hero, se va al llegar al cierre
  const dock = document.querySelector('.dock');
  const foot = document.querySelector('.footer');
  if (dock && foot) {
    let heroOut = false, footIn = false;
    const sync = () => {
      const show = heroOut && !footIn;
      dock.dataset.show = show;
      dock.inert = !show;
    };
    new IntersectionObserver(([en]) => { heroOut = !en.isIntersecting; sync(); }).observe(root);
    new IntersectionObserver(([en]) => { footIn = en.isIntersecting; sync(); }).observe(foot);
  }

  build();
  if (reduce) setPhase(1); else { setPhase(0); requestAnimationFrame(loop); }
})();
