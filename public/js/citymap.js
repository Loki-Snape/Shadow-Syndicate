(function () {
  const root = document.getElementById('city-root');
  const dataEl = document.getElementById('city-locations-data');
  if (!root || !dataEl) return;

  let locations = [];
  try {
    locations = JSON.parse(dataEl.textContent || '[]');
  } catch (err) {
    return;
  }

  const byId = new Map();
  locations.forEach(function (loc) {
    byId.set(loc.id, loc);
  });

  const nameEl = document.getElementById('city-loc-name');
  const statusEl = document.getElementById('city-loc-status');
  const gameEl = document.getElementById('city-loc-game');
  const difficultyEl = document.getElementById('city-loc-difficulty');
  const blurbEl = document.getElementById('city-loc-blurb');
  const actionEl = document.getElementById('city-loc-action');
  const mapSvg = document.getElementById('city-map-svg');
  const mapSection = mapSvg ? mapSvg.parentElement : null;
  const markers = Array.from(document.querySelectorAll('[data-location-id]'));
  const listButtons = Array.from(document.querySelectorAll('[data-city-list-btn]'));

  let selectedId = null;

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
    if (loc.id === 'home') {
      return {
        label: 'Planned',
        className: 'shrink-0 rounded-full border border-[#00FF66]/50 bg-[#00FF66]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#80FFB3]',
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
    if (gameEl) gameEl.textContent = loc.game;
    if (difficultyEl) difficultyEl.textContent = loc.difficulty;
    if (blurbEl) blurbEl.textContent = loc.blurb;

    if (statusEl) {
      const badge = statusBadge(loc);
      statusEl.textContent = badge.label;
      statusEl.className = badge.className;
    }

    if (actionEl) {
      clearNode(actionEl);
      if (loc.status === 'open' && loc.href) {
        const link = document.createElement('a');
        link.href = loc.href;
        link.className = 'btn-primary block w-full text-center';
        link.textContent = 'Enter';
        actionEl.appendChild(link);
      } else if (loc.status === 'soon') {
        const pill = document.createElement('div');
        pill.className = 'rounded-md border border-[#FF0055]/45 bg-[#FF0055]/10 px-4 py-2.5 text-center text-sm font-medium text-[#FF99BB]';
        pill.textContent = 'Game coming soon';
        actionEl.appendChild(pill);
      } else {
        const pill = document.createElement('div');
        pill.className = 'rounded-md border border-slate-700 bg-[#070B14] px-4 py-2.5 text-center text-sm font-medium text-slate-300';
        pill.textContent = 'Opening soon';
        actionEl.appendChild(pill);
      }
    }
  }

  function selectLocation(id) {
    const loc = byId.get(id);
    if (!loc) return;
    selectedId = id;

    markers.forEach(function (marker) {
      const active = marker.getAttribute('data-location-id') === selectedId;
      marker.setAttribute('data-selected', active ? 'true' : 'false');
    });

    listButtons.forEach(function (btn) {
      const active = btn.getAttribute('data-city-list-btn') === selectedId;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) {
        btn.classList.remove('border-slate-800', 'bg-[#070B14]', 'text-slate-200');
        btn.classList.add('border-[#00F0FF]', 'bg-[#00F0FF]/10', 'text-white');
      } else {
        btn.classList.remove('border-[#00F0FF]', 'bg-[#00F0FF]/10', 'text-white');
        btn.classList.add('border-slate-800', 'bg-[#070B14]', 'text-slate-200');
      }
    });

    if (mapSection && mapSvg && mapSection.scrollWidth > mapSection.clientWidth) {
      const svgWidth = mapSvg.getBoundingClientRect().width;
      mapSection.scrollLeft = (loc.x / 1600) * svgWidth - mapSection.clientWidth / 2;
    }

    renderDetail(loc);
  }

  markers.forEach(function (marker) {
    const id = marker.getAttribute('data-location-id');
    marker.addEventListener('click', function () {
      selectLocation(id);
    });
    marker.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectLocation(id);
      }
    });
  });

  listButtons.forEach(function (btn) {
    const id = btn.getAttribute('data-city-list-btn');
    btn.addEventListener('click', function () {
      selectLocation(id);
    });
  });

  window.addEventListener('resize', fitShellHeight);
  fitShellHeight();

  selectLocation(byId.has('omnidata') ? 'omnidata' : (locations[0] && locations[0].id));
})();
