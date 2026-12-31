(function () {
  const trafficLayer = document.getElementById('city-traffic');
  const dataEl = document.getElementById('city-road-graph-data');
  if (!trafficLayer || !dataEl) return;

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

  const edges = graph.edges.filter(function (e) {
    return e && Array.isArray(e.points) && e.points.length >= 2 && e.length > 1;
  });
  if (edges.length === 0) return;

  // Build adjacency map from node id -> incident edges
  const edgesByNode = new Map();
  edges.forEach(function (edge) {
    if (!edgesByNode.has(edge.from)) edgesByNode.set(edge.from, []);
    if (!edgesByNode.has(edge.to)) edgesByNode.set(edge.to, []);
    edgesByNode.get(edge.from).push(edge);
    if (edge.to !== edge.from) edgesByNode.get(edge.to).push(edge);

    // Precompute cumulative segment lengths for fast O(k) sampling
    const segs = [];
    let accum = 0;
    for (let i = 1; i < edge.points.length; i += 1) {
      const a = edge.points[i - 1];
      const b = edge.points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len <= 0) continue;
      segs.push({
        ax: a.x,
        ay: a.y,
        dx: dx,
        dy: dy,
        ux: dx / len,
        uy: dy / len,
        start: accum,
        len: len,
      });
      accum += len;
    }
    edge._segs = segs;
    edge._totalLen = accum;
  });

  const validEdges = edges.filter(function (e) { return e._totalLen > 1; });
  if (validEdges.length === 0) return;

  // Distance-weighted total so initial vehicles spread evenly across the whole city
  let totalRoadLength = 0;
  validEdges.forEach(function (e) { totalRoadLength += e._totalLen; });

  function pickWeightedEdge() {
    let target = Math.random() * totalRoadLength;
    for (let i = 0; i < validEdges.length; i += 1) {
      target -= validEdges[i]._totalLen;
      if (target <= 0) return validEdges[i];
    }
    return validEdges[validEdges.length - 1];
  }

  // Never U-turns unless arriving at a dead end (degree 1)
  function chooseNextEdge(incidentEdges, currentEdgeId) {
    if (!incidentEdges || incidentEdges.length === 0) return null;
    if (incidentEdges.length === 1) return incidentEdges[0];
    const choices = incidentEdges.filter(function (e) { return e.id !== currentEdgeId; });
    const pool = choices.length > 0 ? choices : incidentEdges;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(function (key) {
      el.setAttribute(key, String(attrs[key]));
    });
    return el;
  }

  // Top-down vehicle templates matching Shadow Syndicate's palette (nose points along +x)
  const VEHICLE_TYPES = [
    {
      kind: 'sedan-slate',
      weight: 30,
      speedMin: 44,
      speedMax: 68,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -6.2, y: -2.9, width: 12.4, height: 5.8, rx: 2, fill: '#334155', stroke: '#64748B', 'stroke-width': 0.5 }));
        g.appendChild(svgEl('rect', { x: -3.2, y: -2.1, width: 5.8, height: 4.2, rx: 1, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: 4.8, y: -2.2, width: 1.4, height: 1.2, rx: 0.4, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: 4.8, y: 1.0, width: 1.4, height: 1.2, rx: 0.4, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: -6.3, y: -2.2, width: 1.0, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: -6.3, y: 1.0, width: 1.0, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        return g;
      },
    },
    {
      kind: 'sedan-cyan',
      weight: 18,
      speedMin: 52,
      speedMax: 78,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -6.0, y: -2.8, width: 12.0, height: 5.6, rx: 2, fill: '#0E4A5F', stroke: '#00F0FF', 'stroke-width': 0.6 }));
        g.appendChild(svgEl('rect', { x: -3.0, y: -2.0, width: 5.5, height: 4.0, rx: 1, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: 4.6, y: -2.1, width: 1.4, height: 1.2, rx: 0.4, fill: '#00F0FF' }));
        g.appendChild(svgEl('rect', { x: 4.6, y: 0.9, width: 1.4, height: 1.2, rx: 0.4, fill: '#00F0FF' }));
        g.appendChild(svgEl('rect', { x: -6.1, y: -2.1, width: 1.0, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: -6.1, y: 0.9, width: 1.0, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        return g;
      },
    },
    {
      kind: 'compact-scarlet',
      weight: 14,
      speedMin: 54,
      speedMax: 80,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -5.0, y: -2.6, width: 10.0, height: 5.2, rx: 2, fill: '#5C122E', stroke: '#FF0055', 'stroke-width': 0.6 }));
        g.appendChild(svgEl('rect', { x: -2.5, y: -1.9, width: 4.4, height: 3.8, rx: 0.9, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: 3.8, y: -2.0, width: 1.2, height: 1.1, rx: 0.3, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: 3.8, y: 0.9, width: 1.2, height: 1.1, rx: 0.3, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: -5.1, y: -2.0, width: 0.9, height: 1.1, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: -5.1, y: 0.9, width: 0.9, height: 1.1, rx: 0.3, fill: '#FF0055' }));
        return g;
      },
    },
    {
      kind: 'van-courier',
      weight: 16,
      speedMin: 38,
      speedMax: 56,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -7.5, y: -3.1, width: 15.0, height: 6.2, rx: 1.6, fill: '#1E293B', stroke: '#475569', 'stroke-width': 0.6 }));
        g.appendChild(svgEl('rect', { x: -5.8, y: -2.2, width: 8.6, height: 4.4, rx: 0.8, fill: '#0F172A' }));
        g.appendChild(svgEl('line', { x1: -5.2, y1: 0, x2: 2.2, y2: 0, stroke: '#00FF66', 'stroke-width': 0.8, 'stroke-opacity': 0.65 }));
        g.appendChild(svgEl('rect', { x: 3.6, y: -2.3, width: 2.2, height: 4.6, rx: 0.7, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: 6.2, y: -2.3, width: 1.3, height: 1.2, rx: 0.3, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: 6.2, y: 1.1, width: 1.3, height: 1.2, rx: 0.3, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: -7.6, y: -2.3, width: 0.9, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: -7.6, y: 1.1, width: 0.9, height: 1.2, rx: 0.3, fill: '#FF0055' }));
        return g;
      },
    },
    {
      kind: 'cruiser',
      weight: 10,
      speedMin: 48,
      speedMax: 72,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -6.4, y: -2.9, width: 12.8, height: 5.8, rx: 2, fill: '#0E1626', stroke: '#94A3B8', 'stroke-width': 0.6 }));
        g.appendChild(svgEl('rect', { x: -3.2, y: -2.0, width: 5.8, height: 4.0, rx: 1, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: -0.9, y: -2.0, width: 1.4, height: 1.9, rx: 0.3, fill: '#00F0FF' }));
        g.appendChild(svgEl('rect', { x: -0.9, y: 0.1, width: 1.4, height: 1.9, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: 5.0, y: -2.2, width: 1.4, height: 1.2, rx: 0.3, fill: '#E2E8F0' }));
        g.appendChild(svgEl('rect', { x: 5.0, y: 1.0, width: 1.4, height: 1.2, rx: 0.3, fill: '#E2E8F0' }));
        return g;
      },
    },
    {
      kind: 'bus',
      weight: 12,
      speedMin: 28,
      speedMax: 42,
      build: function () {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: -12.0, y: -3.6, width: 24.0, height: 7.2, rx: 2.0, fill: '#16263B', stroke: '#00F0FF', 'stroke-opacity': 0.75, 'stroke-width': 0.7 }));
        g.appendChild(svgEl('rect', { x: -9.8, y: -2.4, width: 17.2, height: 4.8, rx: 0.9, fill: '#0E1626' }));
        g.appendChild(svgEl('rect', { x: -6.5, y: -1.4, width: 3.4, height: 2.8, rx: 0.5, fill: '#243B5E' }));
        g.appendChild(svgEl('rect', { x: 0.8, y: -1.4, width: 3.4, height: 2.8, rx: 0.5, fill: '#243B5E' }));
        g.appendChild(svgEl('rect', { x: 8.6, y: -2.6, width: 2.0, height: 5.2, rx: 0.6, fill: '#070B14' }));
        g.appendChild(svgEl('rect', { x: 10.8, y: -2.8, width: 1.2, height: 1.4, rx: 0.3, fill: '#00F0FF' }));
        g.appendChild(svgEl('rect', { x: 10.8, y: 1.4, width: 1.2, height: 1.4, rx: 0.3, fill: '#00F0FF' }));
        g.appendChild(svgEl('rect', { x: -12.1, y: -2.8, width: 1.0, height: 1.4, rx: 0.3, fill: '#FF0055' }));
        g.appendChild(svgEl('rect', { x: -12.1, y: 1.4, width: 1.0, height: 1.4, rx: 0.3, fill: '#FF0055' }));
        return g;
      },
    },
  ];

  const totalTypeWeight = VEHICLE_TYPES.reduce(function (sum, t) { return sum + t.weight; }, 0);
  function pickVehicleType() {
    let r = Math.random() * totalTypeWeight;
    for (let i = 0; i < VEHICLE_TYPES.length; i += 1) {
      r -= VEHICLE_TYPES[i].weight;
      if (r <= 0) return VEHICLE_TYPES[i];
    }
    return VEHICLE_TYPES[0];
  }

  function samplePose(edge, dist, dir) {
    const segs = edge._segs;
    const clampedDist = Math.max(0, Math.min(edge._totalLen, dist));
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i += 1) {
      if (clampedDist <= segs[i].start + segs[i].len) {
        seg = segs[i];
        break;
      }
    }
    const localT = seg.len > 0 ? (clampedDist - seg.start) / seg.len : 0;
    const cx = seg.ax + seg.dx * localT;
    const cy = seg.ay + seg.dy * localT;

    // Direction of travel along road
    const tx = dir >= 0 ? seg.ux : -seg.ux;
    const ty = dir >= 0 ? seg.uy : -seg.uy;

    // Left-hand traffic in SVG coordinates (x right, y down): left normal is (ty, -tx)
    const laneOffset = (edge.width || 12) * 0.22;
    const x = cx + ty * laneOffset;
    const y = cy - tx * laneOffset;
    const angle = Math.atan2(ty, tx) * (180 / Math.PI);

    return { x: x, y: y, angle: angle };
  }

  function targetVehicleCount() {
    const isSmall = window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
    const isLargeCity = totalRoadLength > 20000;
    if (isSmall) return isLargeCity ? 28 : 22;
    return isLargeCity ? 68 : 52;
  }

  const vehicles = [];
  let rafId = null;
  let lastTime = 0;

  const reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const smallScreenMq = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;

  function clearLayer() {
    while (trafficLayer.firstChild) {
      trafficLayer.removeChild(trafficLayer.firstChild);
    }
    vehicles.length = 0;
  }

  function applyVehicleTransform(v) {
    const pose = samplePose(v.edge, v.dist, v.dir);
    v.el.setAttribute(
      'transform',
      'translate(' + pose.x.toFixed(1) + ',' + pose.y.toFixed(1) + ') rotate(' + pose.angle.toFixed(1) + ')'
    );
  }

  function spawnVehicles() {
    clearLayer();
    const count = targetVehicleCount();
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const type = pickVehicleType();
      const edge = pickWeightedEdge();
      const dir = Math.random() < 0.5 ? 1 : -1;
      const dist = Math.random() * edge._totalLen;
      const speed = type.speedMin + Math.random() * (type.speedMax - type.speedMin);
      const el = type.build();
      const v = {
        edge: edge,
        dir: dir,
        dist: dist,
        speed: speed,
        el: el,
      };
      applyVehicleTransform(v);
      vehicles.push(v);
      frag.appendChild(el);
    }
    trafficLayer.appendChild(frag);
  }

  function advanceVehicle(v, dt) {
    let remaining = v.speed * dt;
    let guard = 0;
    while (remaining > 0 && guard < 6) {
      guard += 1;
      if (v.dir >= 0) {
        const leftOnEdge = v.edge._totalLen - v.dist;
        if (remaining < leftOnEdge) {
          v.dist += remaining;
          remaining = 0;
        } else {
          remaining -= leftOnEdge;
          const arrivalNode = v.edge.to;
          const next = chooseNextEdge(edgesByNode.get(arrivalNode), v.edge.id);
          if (!next) {
            v.dir = -1;
            v.dist = v.edge._totalLen;
            break;
          }
          if (next.from === arrivalNode) {
            v.edge = next;
            v.dir = 1;
            v.dist = 0;
          } else {
            v.edge = next;
            v.dir = -1;
            v.dist = next._totalLen;
          }
        }
      } else {
        const leftOnEdge = v.dist;
        if (remaining < leftOnEdge) {
          v.dist -= remaining;
          remaining = 0;
        } else {
          remaining -= leftOnEdge;
          const arrivalNode = v.edge.from;
          const next = chooseNextEdge(edgesByNode.get(arrivalNode), v.edge.id);
          if (!next) {
            v.dir = 1;
            v.dist = 0;
            break;
          }
          if (next.from === arrivalNode) {
            v.edge = next;
            v.dir = 1;
            v.dist = 0;
          } else {
            v.edge = next;
            v.dir = -1;
            v.dist = next._totalLen;
          }
        }
      }
    }
    applyVehicleTransform(v);
  }

  function tick(now) {
    if (document.hidden || (reducedMotionMq && reducedMotionMq.matches)) {
      stopLoop();
      return;
    }
    const dt = lastTime ? Math.min(0.05, Math.max(0, (now - lastTime) / 1000)) : 0;
    lastTime = now;
    if (dt > 0) {
      for (let i = 0; i < vehicles.length; i += 1) {
        advanceVehicle(vehicles[i], dt);
      }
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

  spawnVehicles();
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
      spawnVehicles();
    });
  }
})();
