(function () {
  const root = document.getElementById('city-root');
  const dataEl = document.getElementById('city-locations-data');
  if (!root || !dataEl) return;

  let world = { width: 4200, height: 3200 };
  let center = { x: 2100, y: 1600 };
  let allLocations = [];

  try {
    const parsed = JSON.parse(dataEl.textContent || '{}');
    if (Array.isArray(parsed)) {
      allLocations = parsed;
    } else if (parsed && typeof parsed === 'object') {
      if (
        parsed.viewBox &&
        typeof parsed.viewBox.width === 'number' &&
        typeof parsed.viewBox.height === 'number'
      ) {
        world = { width: parsed.viewBox.width, height: parsed.viewBox.height };
      }
      if (
        parsed.center &&
        typeof parsed.center.x === 'number' &&
        typeof parsed.center.y === 'number'
      ) {
        center = { x: parsed.center.x, y: parsed.center.y };
      }
      const downtown = Array.isArray(parsed.downtown) ? parsed.downtown : [];
      const houses = Array.isArray(parsed.houses) ? parsed.houses : [];
      allLocations = downtown.concat(houses);
    }
  } catch (err) {
    return;
  }

  const byId = new Map();
  allLocations.forEach(function (loc) {
    if (loc && typeof loc.id === 'string') {
      byId.set(loc.id, loc);
    }
  });

  const nameEl = document.getElementById('city-loc-name');
  const aiBadgeEl = document.getElementById('city-loc-ai-badge');
  const statusEl = document.getElementById('city-loc-status');
  const gameEl = document.getElementById('city-loc-game');
  const difficultyEl = document.getElementById('city-loc-difficulty');
  const neighbourhoodEl = document.getElementById('city-loc-neighbourhood');
  const colonyEl = document.getElementById('city-loc-colony');
  const streetEl = document.getElementById('city-loc-street');
  const blurbEl = document.getElementById('city-loc-blurb');
  const actionEl = document.getElementById('city-loc-action');
  const mapSvg = document.getElementById('city-map-svg');
  const zoomInBtn = document.getElementById('city-zoom-in');
  const zoomOutBtn = document.getElementById('city-zoom-out');
  const zoomResetBtn = document.getElementById('city-zoom-reset');
  const markers = Array.from(document.querySelectorAll('[data-location-id]'));
  const listButtons = Array.from(document.querySelectorAll('[data-city-list-btn]'));

  const MIN_VIEW_W = 680;
  const MAX_VIEW_W = Math.max(world.width, 3600);
  const DEFAULT_VIEW_W = 2100;
  const FOCUS_HOUSE_W = 1280;
  const FOCUS_DOWNTOWN_W = 1850;
  const HOUSE_LABEL_THRESHOLD_W = 1950;
  const DRAG_THRESHOLD_PX = 6;

  const view = { cx: center.x, cy: center.y, w: DEFAULT_VIEW_W };

  function fitShellHeight() {
    const nav = document.querySelector('nav');
    const navHeight = nav ? Math.ceil(nav.getBoundingClientRect().height) : 0;
    root.style.setProperty('--nav-h', navHeight + 'px');
    applyViewBox();
  }

  function svgAspect() {
    if (!mapSvg) return 16 / 10;
    const rect = mapSvg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return 16 / 10;
    return rect.width / rect.height;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function applyViewBox() {
    if (!mapSvg) return;
    const aspect = svgAspect();
    view.w = clamp(view.w, MIN_VIEW_W, MAX_VIEW_W);
    const h = view.w / aspect;

    const minCx = Math.min(world.width / 2, view.w / 2 - 120);
    const maxCx = Math.max(world.width / 2, world.width - view.w / 2 + 120);
    const minCy = Math.min(world.height / 2, h / 2 - 120);
    const maxCy = Math.max(world.height / 2, world.height - h / 2 + 120);

    view.cx = clamp(view.cx, minCx, maxCx);
    view.cy = clamp(view.cy, minCy, maxCy);

    const x = view.cx - view.w / 2;
    const y = view.cy - h / 2;
    mapSvg.setAttribute(
      'viewBox',
      x.toFixed(1) + ' ' + y.toFixed(1) + ' ' + view.w.toFixed(1) + ' ' + h.toFixed(1)
    );
    mapSvg.classList.toggle('show-house-labels', view.w <= HOUSE_LABEL_THRESHOLD_W);
  }

  function zoomAt(factor, clientX, clientY) {
    if (!mapSvg) return;
    const rect = mapSvg.getBoundingClientRect();
    const prevW = view.w;
    const nextW = clamp(prevW * factor, MIN_VIEW_W, MAX_VIEW_W);
    if (nextW === prevW) return;

    if (typeof clientX === 'number' && typeof clientY === 'number' && rect.width > 0 && rect.height > 0) {
      const aspect = rect.width / rect.height;
      const prevH = prevW / aspect;
      const nextH = nextW / aspect;
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;

      const worldX = view.cx - prevW / 2 + nx * prevW;
      const worldY = view.cy - prevH / 2 + ny * prevH;
      view.w = nextW;
      view.cx = worldX - (nx - 0.5) * nextW;
      view.cy = worldY - (ny - 0.5) * nextH;
    } else {
      view.w = nextW;
    }

    applyViewBox();
  }

  function focusOnLocation(loc, forceZoom) {
    if (!loc || typeof loc.x !== 'number' || typeof loc.y !== 'number') return;
    view.cx = loc.x;
    view.cy = loc.y;
    const desiredW = loc.colony ? FOCUS_HOUSE_W : FOCUS_DOWNTOWN_W;
    if (forceZoom || view.w > desiredW) {
      view.w = desiredW;
    }
    applyViewBox();
  }

  function resetToDowntown() {
    view.cx = center.x;
    view.cy = center.y;
    view.w = DEFAULT_VIEW_W;
    applyViewBox();
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function statusBadge(loc) {
    if (loc.status === 'open') {
      return {
        label: 'Open',
        className: 'shrink-0 rounded-full border border-[#00F0FF]/60 bg-[#00F0FF]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#00F0FF]',
      };
    }
    if (loc.kind === 'home') {
      return {
        label: 'Planned',
        className: 'shrink-0 rounded-full border border-[#00FF66]/50 bg-[#00FF66]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#80FFB3]',
      };
    }
    if (loc.kind === 'player-house') {
      return {
        label: 'Soon',
        className: 'shrink-0 rounded-full border border-[#00F0FF]/55 bg-[#00F0FF]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#00F0FF]',
      };
    }
    if (loc.status === 'soon') {
      return {
        label: 'Soon',
        className: 'shrink-0 rounded-full border border-[#FF0055]/55 bg-[#FF0055]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#FF85AD]',
      };
    }
    return {
      label: 'Planned',
      className: 'shrink-0 rounded-full border border-slate-600 bg-slate-800/70 px-2.5 py-0.5 text-[11px] font-medium text-slate-300',
    };
  }

  function renderDetail(loc) {
    if (!loc) return;
    if (nameEl) nameEl.textContent = loc.name;
    if (aiBadgeEl) {
      aiBadgeEl.classList.toggle('hidden', loc.kind !== 'ai-house');
    }
    if (gameEl) gameEl.textContent = loc.game;
    if (difficultyEl) difficultyEl.textContent = loc.difficulty;
    if (neighbourhoodEl) {
      if (loc.colony) {
        neighbourhoodEl.classList.remove('hidden');
        if (colonyEl) colonyEl.textContent = loc.colony;
        if (streetEl) streetEl.textContent = loc.street || '—';
      } else {
        neighbourhoodEl.classList.add('hidden');
        if (colonyEl) colonyEl.textContent = '';
        if (streetEl) streetEl.textContent = '';
      }
    }
    if (blurbEl) blurbEl.textContent = loc.blurb;

    if (statusEl) {
      const badge = statusBadge(loc);
      statusEl.textContent = badge.label;
      statusEl.className = badge.className;
    }

    if (actionEl) {
      clearNode(actionEl);
      if (loc.id === 'omnidata' && loc.href) {
        const link = document.createElement('a');
        link.href = loc.href;
        link.className = 'btn-primary block w-full text-center';
        link.textContent = 'Enter';
        actionEl.appendChild(link);
      } else if (loc.kind === 'player-house') {
        const notice = document.createElement('div');
        notice.className = 'rounded-md border border-slate-700 bg-[#070B14] px-4 py-2.5 text-center text-sm font-medium text-slate-300';
        notice.textContent = 'Break-in coming soon';
        actionEl.appendChild(notice);
      } else {
        const link = document.createElement('a');
        link.href = '/city/' + encodeURIComponent(loc.id);
        link.className = 'btn-primary block w-full text-center';
        link.textContent = 'Visit';
        actionEl.appendChild(link);
      }
    }
  }

  function selectLocation(id, shouldFocus, forceZoom) {
    const loc = byId.get(id);
    if (!loc) return;

    markers.forEach(function (marker) {
      const active = marker.getAttribute('data-location-id') === id;
      marker.setAttribute('data-selected', active ? 'true' : 'false');
    });

    listButtons.forEach(function (btn) {
      const active = btn.getAttribute('data-city-list-btn') === id;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) {
        btn.classList.remove('border-slate-800', 'bg-[#070B14]', 'text-slate-200');
        btn.classList.add('border-[#00F0FF]', 'bg-[#00F0FF]/10', 'text-white');
      } else {
        btn.classList.remove('border-[#00F0FF]', 'bg-[#00F0FF]/10', 'text-white');
        btn.classList.add('border-slate-800', 'bg-[#070B14]', 'text-slate-200');
      }
    });

    if (shouldFocus) {
      focusOnLocation(loc, forceZoom);
    }

    renderDetail(loc);
  }

  function readHashLocationId() {
    const raw = window.location.hash;
    if (!raw || raw.length < 2) return null;
    try {
      const candidate = decodeURIComponent(raw.slice(1));
      return byId.has(candidate) ? candidate : null;
    } catch (err) {
      return null;
    }
  }

  // Pointer drag-to-pan and 2-finger pinch-to-zoom
  const pointers = new Map();
  let dragStart = null;
  let didDrag = false;
  let pinchState = null;

  function getPinchMetrics() {
    const pts = Array.from(pointers.values());
    if (pts.length < 2) return null;
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.hypot(dx, dy),
      midX: (pts[0].x + pts[1].x) / 2,
      midY: (pts[0].y + pts[1].y) / 2,
    };
  }

  if (mapSvg) {
    mapSvg.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size === 1) {
        dragStart = { x: event.clientX, y: event.clientY, cx: view.cx, cy: view.cy };
        didDrag = false;
        pinchState = null;
      } else if (pointers.size === 2) {
        didDrag = true;
        dragStart = null;
        pinchState = getPinchMetrics();
      }
    });

    mapSvg.addEventListener('pointermove', function (event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      const rect = mapSvg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (pointers.size >= 2) {
        const nextPinch = getPinchMetrics();
        if (pinchState && nextPinch && pinchState.dist > 8 && nextPinch.dist > 8) {
          const factor = pinchState.dist / nextPinch.dist;
          const worldPerPx = view.w / rect.width;
          view.cx -= (nextPinch.midX - pinchState.midX) * worldPerPx;
          view.cy -= (nextPinch.midY - pinchState.midY) * worldPerPx;
          zoomAt(factor, nextPinch.midX, nextPinch.midY);
        }
        pinchState = nextPinch;
        return;
      }

      if (dragStart) {
        const dxPx = event.clientX - dragStart.x;
        const dyPx = event.clientY - dragStart.y;
        if (!didDrag && Math.hypot(dxPx, dyPx) > DRAG_THRESHOLD_PX) {
          didDrag = true;
          try {
            mapSvg.setPointerCapture(event.pointerId);
          } catch (err) {
            // Ignore capture errors on synthetic events
          }
        }
        if (didDrag) {
          const worldPerPx = view.w / rect.width;
          view.cx = dragStart.cx - dxPx * worldPerPx;
          view.cy = dragStart.cy - dyPx * worldPerPx;
          applyViewBox();
        }
      }
    });

    function endPointer(event) {
      pointers.delete(event.pointerId);
      if (pointers.size === 1) {
        const remaining = Array.from(pointers.values())[0];
        dragStart = { x: remaining.x, y: remaining.y, cx: view.cx, cy: view.cy };
        pinchState = null;
      } else if (pointers.size === 0) {
        dragStart = null;
        pinchState = null;
        if (didDrag) {
          // Keep didDrag true through the imminent click event, then clear it
          window.setTimeout(function () {
            didDrag = false;
          }, 0);
        }
      }
    }

    mapSvg.addEventListener('pointerup', endPointer);
    mapSvg.addEventListener('pointercancel', endPointer);

    // Suppress marker click immediately after a pan/pinch drag
    mapSvg.addEventListener(
      'click',
      function (event) {
        if (didDrag) {
          event.stopPropagation();
          event.preventDefault();
          didDrag = false;
        }
      },
      true
    );

    mapSvg.addEventListener(
      'wheel',
      function (event) {
        event.preventDefault();
        const factor = event.deltaY > 0 ? 1.14 : 0.88;
        zoomAt(factor, event.clientX, event.clientY);
      },
      { passive: false }
    );
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', function () {
      zoomAt(0.76);
    });
  }
  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', function () {
      zoomAt(1.3);
    });
  }
  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', function () {
      resetToDowntown();
    });
  }

  markers.forEach(function (marker) {
    const id = marker.getAttribute('data-location-id');
    marker.addEventListener('click', function () {
      selectLocation(id, false, false);
    });
    marker.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectLocation(id, true, false);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomAt(0.78);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomAt(1.28);
      } else if (event.key === '0') {
        event.preventDefault();
        resetToDowntown();
      }
    });
  });

  listButtons.forEach(function (btn) {
    const id = btn.getAttribute('data-city-list-btn');
    btn.addEventListener('click', function () {
      selectLocation(id, true, true);
    });
  });

  window.addEventListener('resize', fitShellHeight);
  fitShellHeight();

  const hashId = readHashLocationId();
  if (hashId) {
    selectLocation(hashId, true, true);
  } else {
    const defaultId = byId.has('omnidata') ? 'omnidata' : (allLocations[0] && allLocations[0].id);
    resetToDowntown();
    if (defaultId) {
      selectLocation(defaultId, false, false);
    }
  }
})();
