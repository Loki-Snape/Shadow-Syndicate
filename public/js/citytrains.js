(function () {
  const trainLayer = document.getElementById('city-trains');
  const dataEl = document.getElementById('city-railway-data');
  const TrainSim = window.TrainSim;
  if (!trainLayer || !dataEl || !TrainSim) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  let railway = null;
  try {
    const parsed = JSON.parse(dataEl.textContent || '{}');
    if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
      railway = parsed;
    }
  } catch (err) {
    return;
  }
  if (!railway) return;

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(function (key) {
      el.setAttribute(key, String(attrs[key]));
    });
    return el;
  }

  function buildEngineSvg() {
    const hl = TrainSim.ENGINE_SPEC.length / 2;
    const hw = TrainSim.ENGINE_SPEC.width / 2;
    const g = svgEl('g', {});

    // Soft elevated drop shadow beneath chassis
    g.appendChild(svgEl('rect', {
      x: -hl + 1,
      y: -hw + 2.2,
      width: TrainSim.ENGINE_SPEC.length,
      height: TrainSim.ENGINE_SPEC.width,
      rx: 2,
      fill: '#020409',
      opacity: 0.55,
    }));

    // Main locomotive body
    g.appendChild(svgEl('rect', {
      x: -hl,
      y: -hw,
      width: TrainSim.ENGINE_SPEC.length,
      height: TrainSim.ENGINE_SPEC.width,
      rx: 2.2,
      fill: '#0E1626',
      stroke: '#00F0FF',
      'stroke-width': 0.9,
    }));

    // Nose cab & windshield (nose points toward +x, i.e. toward the station)
    g.appendChild(svgEl('rect', {
      x: hl - 4.4,
      y: -hw + 1.0,
      width: 2.4,
      height: TrainSim.ENGINE_SPEC.width - 2.0,
      rx: 0.7,
      fill: '#070B14',
      stroke: '#00F0FF',
      'stroke-opacity': 0.5,
      'stroke-width': 0.5,
    }));

    // Roof vent panel + stripe
    g.appendChild(svgEl('rect', {
      x: -hl + 2.2,
      y: -hw + 1.5,
      width: TrainSim.ENGINE_SPEC.length - 7.8,
      height: TrainSim.ENGINE_SPEC.width - 3.0,
      rx: 0.8,
      fill: '#16243D',
    }));
    g.appendChild(svgEl('line', {
      x1: -hl + 3,
      y1: 0,
      x2: hl - 5.8,
      y2: 0,
      stroke: '#00F0FF',
      'stroke-width': 0.7,
      'stroke-opacity': 0.8,
    }));

    // Front and rear lights (toggled by TrainSim lightEnd so zero angle flip on depart!)
    const frontLeft = svgEl('rect', { x: hl - 1.1, y: -hw + 0.9, width: 1.2, height: 1.4, rx: 0.3, fill: '#00F0FF', 'data-light': 'front' });
    const frontRight = svgEl('rect', { x: hl - 1.1, y: hw - 2.3, width: 1.2, height: 1.4, rx: 0.3, fill: '#00F0FF', 'data-light': 'front' });
    g.appendChild(frontLeft);
    g.appendChild(frontRight);

    return { group: g, frontLights: [frontLeft, frontRight] };
  }

  function buildCarriageSvg(isLast) {
    const hl = TrainSim.CARRIAGE_SPEC.length / 2;
    const hw = TrainSim.CARRIAGE_SPEC.width / 2;
    const g = svgEl('g', {});

    g.appendChild(svgEl('rect', {
      x: -hl + 1,
      y: -hw + 2.0,
      width: TrainSim.CARRIAGE_SPEC.length,
      height: TrainSim.CARRIAGE_SPEC.width,
      rx: 1.6,
      fill: '#020409',
      opacity: 0.5,
    }));

    g.appendChild(svgEl('rect', {
      x: -hl,
      y: -hw,
      width: TrainSim.CARRIAGE_SPEC.length,
      height: TrainSim.CARRIAGE_SPEC.width,
      rx: 1.4,
      fill: '#111C31',
      stroke: '#334155',
      'stroke-width': 0.8,
    }));

    g.appendChild(svgEl('rect', {
      x: -hl + 1.5,
      y: -hw + 1.1,
      width: TrainSim.CARRIAGE_SPEC.length - 3.0,
      height: TrainSim.CARRIAGE_SPEC.width - 2.2,
      rx: 0.6,
      fill: '#182843',
    }));

    // Subtle green/cyan roof lights along the carriage
    g.appendChild(svgEl('line', {
      x1: -hl + 2.8,
      y1: 0,
      x2: hl - 2.8,
      y2: 0,
      stroke: '#00F0FF',
      'stroke-opacity': 0.42,
      'stroke-width': 0.6,
      'stroke-dasharray': '2.4 2.2',
    }));

    const rearLights = [];
    if (isLast) {
      const rl = svgEl('rect', { x: -hl - 0.1, y: -hw + 0.8, width: 1.1, height: 1.3, rx: 0.25, fill: '#FF0055', 'data-light': 'rear' });
      const rr = svgEl('rect', { x: -hl - 0.1, y: hw - 2.1, width: 1.1, height: 1.3, rx: 0.25, fill: '#FF0055', 'data-light': 'rear' });
      g.appendChild(rl);
      g.appendChild(rr);
      rearLights.push(rl, rr);
    }

    return { group: g, rearLights: rearLights };
  }

  const sim = TrainSim.createTrainSimulation(railway);
  const reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const smallScreenMq = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;

  let trainNodeSets = [];
  let rafId = null;
  let lastTime = 0;

  function carriageCountForViewport() {
    return smallScreenMq && smallScreenMq.matches
      ? TrainSim.DEFAULT_CARRIAGES_SMALL
      : TrainSim.DEFAULT_CARRIAGES_DESKTOP;
  }

  function clearLayer() {
    while (trainLayer.firstChild) {
      trainLayer.removeChild(trainLayer.firstChild);
    }
    trainNodeSets = [];
  }

  function renderAll() {
    const trains = sim.trains;
    for (let i = 0; i < trains.length; i += 1) {
      const train = trains[i];
      const visual = trainNodeSets[i];
      if (!visual) continue;
      const isDeparting = train.lightEnd === 'rear';

      for (let uIdx = 0; uIdx < train.units.length; uIdx += 1) {
        const unit = train.units[uIdx];
        const node = visual.units[uIdx];
        if (!node) continue;
        if (train.phase === 'waiting' || !unit.visible) {
          node.setAttribute('display', 'none');
        } else {
          node.removeAttribute('display');
          node.setAttribute(
            'transform',
            'translate(' + unit.x.toFixed(1) + ',' + unit.y.toFixed(1) + ') rotate(' + unit.angle.toFixed(1) + ')'
          );
        }
      }

      // Swap cyan headlights / scarlet tail markers cleanly with zero body rotation jump
      for (let f = 0; f < visual.frontLights.length; f += 1) {
        visual.frontLights[f].setAttribute('fill', isDeparting ? '#FF0055' : '#00F0FF');
      }
      for (let r = 0; r < visual.rearLights.length; r += 1) {
        visual.rearLights[r].setAttribute('fill', isDeparting ? '#00F0FF' : '#FF0055');
      }
    }
  }

  function spawnAndDraw() {
    clearLayer();
    sim.spawn(carriageCountForViewport());
    const frag = document.createDocumentFragment();

    for (let i = 0; i < sim.trains.length; i += 1) {
      const train = sim.trains[i];
      const visualUnits = [];
      const frontLights = [];
      const rearLights = [];

      for (let uIdx = 0; uIdx < train.units.length; uIdx += 1) {
        const unit = train.units[uIdx];
        if (unit.kind === 'engine') {
          const built = buildEngineSvg();
          visualUnits.push(built.group);
          frontLights.push.apply(frontLights, built.frontLights);
          frag.appendChild(built.group);
        } else {
          const isLast = uIdx === train.units.length - 1;
          const built = buildCarriageSvg(isLast);
          visualUnits.push(built.group);
          rearLights.push.apply(rearLights, built.rearLights);
          frag.appendChild(built.group);
        }
      }

      trainNodeSets.push({
        units: visualUnits,
        frontLights: frontLights,
        rearLights: rearLights,
      });
    }

    trainLayer.appendChild(frag);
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
