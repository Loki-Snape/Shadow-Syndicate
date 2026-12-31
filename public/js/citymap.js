(function () {
  const root = document.getElementById('city-root');
  const dataEl = document.getElementById('city-locations-data');
  if (!root || !dataEl) return;

  let dataset = { downtown: [], residential: [] };
  try {
    const parsed = JSON.parse(dataEl.textContent || '{}');
    if (Array.isArray(parsed)) {
      dataset = { downtown: parsed, residential: [] };
    } else if (parsed && typeof parsed === 'object') {
      dataset = {
        downtown: Array.isArray(parsed.downtown) ? parsed.downtown : [],
        residential: Array.isArray(parsed.residential) ? parsed.residential : [],
      };
    }
  } catch (err) {
    return;
  }

  const byId = new Map();
  dataset.downtown.forEach(function (loc) {
    byId.set(loc.id, { loc: loc, tab: 'downtown' });
  });
  dataset.residential.forEach(function (loc) {
    byId.set(loc.id, { loc: loc, tab: 'residential' });
  });

  const nameEl = document.getElementById('city-loc-name');
  const aiBadgeEl = document.getElementById('city-loc-ai-badge');
  const statusEl = document.getElementById('city-loc-status');
  const gameEl = document.getElementById('city-loc-game');
  const difficultyEl = document.getElementById('city-loc-difficulty');
  const blurbEl = document.getElementById('city-loc-blurb');
  const actionEl = document.getElementById('city-loc-action');
  const listHeadingEl = document.getElementById('city-list-heading');
  const mapSvg = document.getElementById('city-map-svg');
  const mapSection = mapSvg ? mapSvg.parentElement : null;

  const tabs = Array.from(document.querySelectorAll('[data-district-tab]'));
  const panels = {
    downtown: document.getElementById('city-panel-downtown'),
    residential: document.getElementById('city-panel-residential'),
  };
  const markers = Array.from(document.querySelectorAll('[data-location-id]'));
  const listButtons = Array.from(document.querySelectorAll('[data-city-list-btn]'));

  let activeTab = 'downtown';
  const lastSelected = {
    downtown: byId.has('omnidata') ? 'omnidata' : (dataset.downtown[0] && dataset.downtown[0].id) || null,
    residential: byId.has('home') ? 'home' : (dataset.residential[0] && dataset.residential[0].id) || null,
  };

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

  function selectLocation(id) {
    const entry = byId.get(id);
    if (!entry) return;
    const loc = entry.loc;
    lastSelected[entry.tab] = id;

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

    if (
      entry.tab === 'downtown' &&
      typeof loc.x === 'number' &&
      mapSection &&
      mapSvg &&
      mapSection.scrollWidth > mapSection.clientWidth
    ) {
      const svgWidth = mapSvg.getBoundingClientRect().width;
      mapSection.scrollLeft = (loc.x / 1600) * svgWidth - mapSection.clientWidth / 2;
    }

    renderDetail(loc);
  }

  function setActiveTab(tabName, moveFocus) {
    if (tabName !== 'downtown' && tabName !== 'residential') return;
    activeTab = tabName;

    tabs.forEach(function (tab) {
      const isSelected = tab.getAttribute('data-district-tab') === activeTab;
      tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      tab.setAttribute('tabindex', isSelected ? '0' : '-1');
      if (isSelected) {
        tab.classList.remove('border-transparent', 'text-slate-400', 'hover:text-slate-200');
        tab.classList.add('border-[#00F0FF]', 'text-white');
        if (moveFocus) tab.focus();
      } else {
        tab.classList.remove('border-[#00F0FF]', 'text-white');
        tab.classList.add('border-transparent', 'text-slate-400', 'hover:text-slate-200');
      }
    });

    if (panels.downtown) {
      panels.downtown.classList.toggle('hidden', activeTab !== 'downtown');
    }
    if (panels.residential) {
      panels.residential.classList.toggle('hidden', activeTab !== 'residential');
    }

    listButtons.forEach(function (btn) {
      const btnTab = btn.getAttribute('data-tab');
      btn.classList.toggle('hidden', btnTab !== activeTab);
    });

    if (listHeadingEl) {
      listHeadingEl.textContent = activeTab === 'downtown' ? 'Downtown' : 'Residential';
    }

    const nextId = lastSelected[activeTab];
    if (nextId) {
      selectLocation(nextId);
    }
  }

  tabs.forEach(function (tab, index) {
    const tabName = tab.getAttribute('data-district-tab');
    tab.addEventListener('click', function () {
      setActiveTab(tabName, false);
    });
    tab.addEventListener('keydown', function (event) {
      let targetIndex = null;
      if (event.key === 'ArrowRight') {
        targetIndex = (index + 1) % tabs.length;
      } else if (event.key === 'ArrowLeft') {
        targetIndex = (index - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') {
        targetIndex = 0;
      } else if (event.key === 'End') {
        targetIndex = tabs.length - 1;
      }

      if (targetIndex !== null) {
        event.preventDefault();
        const nextTabName = tabs[targetIndex].getAttribute('data-district-tab');
        setActiveTab(nextTabName, true);
      }
    });
  });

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

  setActiveTab('downtown', false);
})();
