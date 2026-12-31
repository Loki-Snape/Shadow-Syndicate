(function () {
  const trafficLayer = document.getElementById('city-traffic');
  const dataEl = document.getElementById('city-road-graph-data');
  const TrafficSim = window.TrafficSim;
  if (!trafficLayer || !dataEl || !TrafficSim) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  let graph = null;
  try {
    const parsed = JSON.parse(dataEl.textContent || '{}');
    if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges) && parsed.edges.length > 0) {
      graph = parsed;
    }
  } catch (err) {
    return;
  }
  if (!graph) return;

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(function (key) {
      el.setAttribute(key, String(attrs[key]));
    });
    return el;
  }

  // Drawing templates scaled directly from TrafficSim.VEHICLE_TYPES so SVG visuals match OBBs 1:1.
  const specsByKind = new Map();
  TrafficSim.VEHICLE_TYPES.forEach(function (t) { specsByKind.set(t.kind, t); });

  function buildVehicleSvg(kind) {
    const spec = specsByKind.get(kind) || TrafficSim.VEHICLE_TYPES[0];
    const hl = spec.length / 2;
    const hw = spec.width / 2;
    const g = svgEl('g', {});

    if (kind === 'bus') {
      g.appendChild(svgEl('rect', { x: -hl, y: -hw, width: spec.length, height: spec.width, rx: 1.4, fill: '#16263B', stroke: '#00F0FF', 'stroke-opacity': 0.8, 'stroke-width': 0.55 }));
      g.appendChild(svgEl('rect', { x: -hl + 1.4, y: -hw + 0.8, width: spec.length - 4.4, height: spec.width - 1.6, rx: 0.6, fill: '#0E1626' }));
      g.appendChild(svgEl('rect', { x: -hl + 3.2, y: -hw + 1.4, width: 2.2, height: spec.width - 2.8, rx: 0.4, fill: '#243B5E' }));
      g.appendChild(svgEl('rect', { x: hl - 6.6, y: -hw + 1.4, width: 2.2, height: spec.width - 2.8, rx: 0.4, fill: '#243B5E' }));
      g.appendChild(svgEl('rect', { x: hl - 2.4, y: -hw + 0.7, width: 1.4, height: spec.width - 1.4, rx: 0.4, fill: '#070B14' }));
      g.appendChild(svgEl('rect', { x: hl - 0.9, y: -hw + 0.5, width: 0.9, height: 0.9, rx: 0.25, fill: '#00F0FF' }));
      g.appendChild(svgEl('rect', { x: hl - 0.9, y: hw - 1.4, width: 0.9, height: 0.9, rx: 0.25, fill: '#00F0FF' }));
      g.appendChild(svgEl('rect', { x: -hl - 0.1, y: -hw + 0.5, width: 0.7, height: 0.9, rx: 0.2, fill: '#FF0055' }));
      g.appendChild(svgEl('rect', { x: -hl - 0.1, y: hw - 1.4, width: 0.7, height: 0.9, rx: 0.2, fill: '#FF0055' }));
      return g;
    }

    if (kind === 'van-courier') {
      g.appendChild(svgEl('rect', { x: -hl, y: -hw, width: spec.length, height: spec.width, rx: 1.2, fill: '#1E293B', stroke: '#475569', 'stroke-width': 0.5 }));
      g.appendChild(svgEl('rect', { x: -hl + 1.1, y: -hw + 0.7, width: spec.length - 4.4, height: spec.width - 1.4, rx: 0.5, fill: '#0F172A' }));
      g.appendChild(svgEl('line', { x1: -hl + 1.6, y1: 0, x2: hl - 3.8, y2: 0, stroke: '#00FF66', 'stroke-width': 0.65, 'stroke-opacity': 0.7 }));
      g.appendChild(svgEl('rect', { x: hl - 2.6, y: -hw + 0.6, width: 1.6, height: spec.width - 1.2, rx: 0.45, fill: '#070B14' }));
      g.appendChild(svgEl('rect', { x: hl - 0.9, y: -hw + 0.45, width: 0.9, height: 0.85, rx: 0.2, fill: '#E2E8F0' }));
      g.appendChild(svgEl('rect', { x: hl - 0.9, y: hw - 1.3, width: 0.9, height: 0.85, rx: 0.2, fill: '#E2E8F0' }));
      g.appendChild(svgEl('rect', { x: -hl - 0.1, y: -hw + 0.45, width: 0.7, height: 0.85, rx: 0.2, fill: '#FF0055' }));
      g.appendChild(svgEl('rect', { x: -hl - 0.1, y: hw - 1.3, width: 0.7, height: 0.85, rx: 0.2, fill: '#FF0055' }));
      return g;
    }

    if (kind === 'cruiser') {
      g.appendChild(svgEl('rect', { x: -hl, y: -hw, width: spec.length, height: spec.width, rx: 1.4, fill: '#0E1626', stroke: '#94A3B8', 'stroke-width': 0.5 }));
      g.appendChild(svgEl('rect', { x: -hl + 2.2, y: -hw + 0.65, width: spec.length - 4.8, height: spec.width - 1.3, rx: 0.65, fill: '#070B14' }));
      g.appendChild(svgEl('rect', { x: -0.6, y: -hw + 0.65, width: 1.0, height: hw - 0.65, rx: 0.2, fill: '#00F0FF' }));
      g.appendChild(svgEl('rect', { x: -0.6, y: 0, width: 1.0, height: hw - 0.65, rx: 0.2, fill: '#FF0055' }));
      g.appendChild(svgEl('rect', { x: hl - 0.95, y: -hw + 0.45, width: 0.95, height: 0.8, rx: 0.2, fill: '#E2E8F0' }));
      g.appendChild(svgEl('rect', { x: hl - 0.95, y: hw - 1.25, width: 0.95, height: 0.8, rx: 0.2, fill: '#E2E8F0' }));
      return g;
    }

    let bodyFill = '#334155';
    let bodyStroke = '#64748B';
    let headFill = '#E2E8F0';
    if (kind === 'sedan-cyan') {
      bodyFill = '#0E4A5F';
      bodyStroke = '#00F0FF';
      headFill = '#00F0FF';
    } else if (kind === 'compact-scarlet') {
      bodyFill = '#5C122E';
      bodyStroke = '#FF0055';
    }

    g.appendChild(svgEl('rect', { x: -hl, y: -hw, width: spec.length, height: spec.width, rx: 1.4, fill: bodyFill, stroke: bodyStroke, 'stroke-width': 0.5 }));
    g.appendChild(svgEl('rect', { x: -hl + 2.1, y: -hw + 0.65, width: spec.length - 4.6, height: spec.width - 1.3, rx: 0.65, fill: '#070B14' }));
    g.appendChild(svgEl('rect', { x: hl - 0.95, y: -hw + 0.45, width: 0.95, height: 0.8, rx: 0.2, fill: headFill }));
    g.appendChild(svgEl('rect', { x: hl - 0.95, y: hw - 1.25, width: 0.95, height: 0.8, rx: 0.2, fill: headFill }));
    g.appendChild(svgEl('rect', { x: -hl - 0.1, y: -hw + 0.45, width: 0.7, height: 0.8, rx: 0.2, fill: '#FF0055' }));
    g.appendChild(svgEl('rect', { x: -hl - 0.1, y: hw - 1.25, width: 0.7, height: 0.8, rx: 0.2, fill: '#FF0055' }));
    return g;
  }

  const sim = TrafficSim.createSimulation(graph);
  const reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const smallScreenMq = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;

  let vehicleNodes = [];
  let rafId = null;
  let lastTime = 0;

  function targetVehicleCount() {
    const isSmall = smallScreenMq ? smallScreenMq.matches : false;
    const isLargeCity = sim.totalRoadLength > 20000;
    if (isSmall) return isLargeCity ? 28 : 22;
    return isLargeCity ? 68 : 52;
  }

  function clearLayer() {
    while (trafficLayer.firstChild) {
      trafficLayer.removeChild(trafficLayer.firstChild);
    }
    vehicleNodes = [];
  }

  function renderAll() {
    const vs = sim.vehicles;
    for (let i = 0; i < vs.length; i += 1) {
      const v = vs[i];
      const node = vehicleNodes[i];
      if (!node) continue;
      node.setAttribute(
        'transform',
        'translate(' + v.x.toFixed(1) + ',' + v.y.toFixed(1) + ') rotate(' + v.angle.toFixed(1) + ')'
      );
    }
  }

  function spawnAndDraw() {
    clearLayer();
    sim.spawn(targetVehicleCount());
    const frag = document.createDocumentFragment();
    for (let i = 0; i < sim.vehicles.length; i += 1) {
      const el = buildVehicleSvg(sim.vehicles[i].kind);
      vehicleNodes.push(el);
      frag.appendChild(el);
    }
    trafficLayer.appendChild(frag);
    renderAll();
  }

  function tick(now) {
    if (document.hidden || (reducedMotionMq && reducedMotionMq.matches)) {
      stopLoop();
      return;
    }
    const dt = lastTime ? Math.min(0.05, Math.max(0, (now - lastTime) / 1000)) : 0;
    lastTime = now;
    if (dt > 0) {
      sim.step(dt);
      renderAll();
    }
    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId !== null) return;
    if (document.hidden) return;
    if (reducedMotionMq && reducedMotionMq.matches) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTime = 0;
  }

  spawnAndDraw();
  startLoop();

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  if (reducedMotionMq && typeof reducedMotionMq.addEventListener === 'function') {
    reducedMotionMq.addEventListener('change', function () {
      if (reducedMotionMq.matches) {
        stopLoop();
      } else {
        startLoop();
      }
    });
  }

  if (smallScreenMq && typeof smallScreenMq.addEventListener === 'function') {
    smallScreenMq.addEventListener('change', function () {
      spawnAndDraw();
    });
  }
})();
