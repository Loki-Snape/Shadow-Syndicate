(function () {
  const root = document.getElementById('city-root');
  const dataEl = document.getElementById('city-locations-data');
  if (!root || !dataEl) return;

  let viewBox = { width: 1600, height: 900 };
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
        viewBox = { width: parsed.viewBox.width, height: parsed.viewBox.height };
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
  const mapPanel = document.getElementById('city-map-panel');
  const mapSvg = document.getElementById('city-map-svg');
  const markers = Array.from(document.querySelectorAll('[data-location-id]'));
  const listButtons = Array.from(document.querySelectorAll('[data-city-list-btn]'));

  function fitShellHeight() {
    const nav = document.querySelector('nav');
    const navHeight = nav ? Math.ceil(nav.getBoundingClientRect().height) : 0;
    root.style.setProperty('--nav-h', navHeight + 'px');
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

  function scrollToLocation(loc) {
    if (!mapPanel || !mapSvg || typeof loc.x !== 'number' || typeof loc.y !== 'number') {
      return;
    }
    const svgRect = mapSvg.getBoundingClientRect();
    const targetX = (loc.x / viewBox.width) * svgRect.width;
    const targetY = (loc.y / viewBox.height) * svgRect.height;

    if (mapPanel.scrollWidth > mapPanel.clientWidth) {
      mapPanel.scrollLeft = Math.max(0, targetX - mapPanel.clientWidth / 2);
    }
    if (mapPanel.scrollHeight > mapPanel.clientHeight) {
      mapPanel.scrollTop = Math.max(0, targetY - mapPanel.clientHeight / 2);
    }
  }

  function selectLocation(id, shouldScroll) {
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

    if (shouldScroll) {
      scrollToLocation(loc);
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

  markers.forEach(function (marker) {
    const id = marker.getAttribute('data-location-id');
    marker.addEventListener('click', function () {
      selectLocation(id, false);
    });
    marker.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectLocation(id, false);
      }
    });
  });

  listButtons.forEach(function (btn) {
    const id = btn.getAttribute('data-city-list-btn');
    btn.addEventListener('click', function () {
      selectLocation(id, true);
    });
  });

  window.addEventListener('resize', fitShellHeight);
  fitShellHeight();

  const initialId =
    readHashLocationId() ||
    (byId.has('omnidata') ? 'omnidata' : allLocations[0] && allLocations[0].id);
  if (initialId) {
    selectLocation(initialId, true);
  }
})();
