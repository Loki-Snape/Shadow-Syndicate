(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const FETCH_TIMEOUT_MS = 30000;

  const root = document.getElementById('heist-root');
  if (!root) return;

  const csrfInput = document.getElementById('heist-csrf');
  const mapNameEl = document.getElementById('heist-map-name');
  const stageLabelEl = document.getElementById('heist-stage-label');
  const alarmValueEl = document.getElementById('heist-alarm-value');
  const alarmFillEl = document.getElementById('heist-alarm-fill');
  const lootValueEl = document.getElementById('heist-loot-value');
  const extractBtn = document.getElementById('heist-extract-btn');
  const errorBoxEl = document.getElementById('heist-error-box');
  const errorEl = document.getElementById('heist-error');
  const errorRetryBtn = document.getElementById('heist-error-retry-btn');
  const pendingEl = document.getElementById('heist-pending');
  const mapPendingEl = document.getElementById('heist-map-pending');
  const loadingEl = document.getElementById('heist-loading');
  const loadErrorEl = document.getElementById('heist-load-error');
  const loadErrorTextEl = document.getElementById('heist-load-error-text');
  const retryBtn = document.getElementById('heist-retry-btn');
  const lockdownBannerEl = document.getElementById('heist-lockdown-banner');
  const mapSvg = document.getElementById('heist-map-svg');
  const squadListEl = document.getElementById('heist-squad-list');
  const eventLogEl = document.getElementById('heist-event-log');
  const startOverlayEl = document.getElementById('heist-start-overlay');
  const startTitleEl = document.getElementById('heist-start-title');
  const startErrorEl = document.getElementById('heist-start-error');
  const idleListEl = document.getElementById('heist-idle-list');
  const noAgentsEl = document.getElementById('heist-no-agents');
  const selectedCountEl = document.getElementById('heist-selected-count');
  const startBtn = document.getElementById('heist-start-btn');
  const resultOverlayEl = document.getElementById('heist-result-overlay');
  const resultEyebrowEl = document.getElementById('heist-result-eyebrow');
  const resultTitleEl = document.getElementById('heist-result-title');
  const resultSubtitleEl = document.getElementById('heist-result-subtitle');
  const resultLootLabelEl = document.getElementById('heist-result-loot-label');
  const resultLootValueEl = document.getElementById('heist-result-loot-value');
  const resultRepRowEl = document.getElementById('heist-result-rep-row');
  const resultRepValueEl = document.getElementById('heist-result-rep-value');
  const resultCapturedRowEl = document.getElementById('heist-result-captured-row');
  const resultCapturedNameEl = document.getElementById('heist-result-captured-name');
  const resultErrorEl = document.getElementById('heist-result-error');
  const resultContinueBtn = document.getElementById('heist-result-continue-btn');

  let state = null;
  let selectedAgentId = null;
  let selectedStartIds = new Set();
  let isPending = false;
  let pendingResult = null;
  let finishedChallengeView = null;
  const eventLog = [];

  function isChallengeOpen() {
    return Boolean(state && state.challenge && state.challenge.status === 'OPEN');
  }

  function isChallengeBlocking() {
    return isChallengeOpen() || Boolean(finishedChallengeView);
  }

  function uiForChallengeType(type) {
    if (type === 'CODE') return window.CodeBreakerUI || null;
    if (type === 'GRID') return window.PatrolGridUI || null;
    return null;
  }

  function closeAllChallengeUis() {
    if (window.CodeBreakerUI) window.CodeBreakerUI.close();
    if (window.PatrolGridUI) window.PatrolGridUI.close();
  }

  function closeOtherChallengeUi(type) {
    if (type === 'CODE' && window.PatrolGridUI) {
      window.PatrolGridUI.close();
    } else if (type === 'GRID' && window.CodeBreakerUI) {
      window.CodeBreakerUI.close();
    }
  }

  function getChallengeMeta(challenge) {
    const room =
      state && state.map && Array.isArray(state.map.rooms)
        ? state.map.rooms.find(function (r) { return r.id === challenge.roomId; })
        : null;
    const agent =
      state && Array.isArray(state.squad)
        ? state.squad.find(function (a) { return a.id === challenge.agentId; })
        : null;
    return {
      roomName: room ? room.name : challenge.roomId,
      agentName: agent ? agent.name : 'Agent',
      alarm: state && state.run ? Number(state.run.alarm) || 0 : 0,
    };
  }

  function syncChallengeUi() {
    if (pendingResult) {
      closeAllChallengeUis();
      return;
    }

    if (finishedChallengeView) {
      const finished = finishedChallengeView.challenge;
      const ui = uiForChallengeType(finished && finished.type);
      if (!ui) {
        closeAllChallengeUis();
        return;
      }
      closeOtherChallengeUi(finished.type);
      ui.open({
        challenge: finished,
        meta: finishedChallengeView.meta,
        summary: finishedChallengeView.summary,
        onContinue: handleChallengeContinue,
      });
      ui.setPending(isPending);
      return;
    }

    if (isChallengeOpen()) {
      const challenge = state.challenge;
      const ui = uiForChallengeType(challenge.type);
      if (!ui) {
        closeAllChallengeUis();
        return;
      }
      closeOtherChallengeUi(challenge.type);
      const meta = getChallengeMeta(challenge);
      if (ui.isOpen()) {
        ui.update({
          challenge: challenge,
          meta: meta,
        });
      } else if (challenge.type === 'GRID') {
        ui.open({
          challenge: challenge,
          meta: meta,
          onAction: submitChallengeAction,
          onAbandon: submitChallengeAbandon,
          onContinue: handleChallengeContinue,
        });
      } else {
        ui.open({
          challenge: challenge,
          meta: meta,
          onSubmit: submitChallengeGuess,
          onAbandon: submitChallengeAbandon,
          onContinue: handleChallengeContinue,
        });
      }
      ui.setPending(isPending);
      return;
    }

    closeAllChallengeUis();
  }

  function fitShellHeight() {
    const nav = document.querySelector('nav');
    const navHeight = nav ? Math.ceil(nav.getBoundingClientRect().height) : 0;
    root.style.setProperty('--nav-h', navHeight + 'px');
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        el.setAttribute(key, String(attrs[key]));
      });
    }
    return el;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showError(target, message) {
    const container = target === errorEl && errorBoxEl ? errorBoxEl : target;
    if (!message) {
      target.textContent = '';
      container.classList.add('hidden');
      return;
    }
    target.textContent = message;
    container.classList.remove('hidden');
  }

  function setLoadingVisible(visible) {
    if (!loadingEl) return;
    if (visible) {
      loadingEl.classList.remove('hidden');
      loadingEl.classList.add('flex');
    } else {
      loadingEl.classList.add('hidden');
      loadingEl.classList.remove('flex');
    }
  }

  function showLoadError(message) {
    if (!loadErrorEl || !loadErrorTextEl) return;
    if (!message) {
      loadErrorTextEl.textContent = '';
      loadErrorEl.classList.add('hidden');
      loadErrorEl.classList.remove('flex');
      return;
    }
    loadErrorTextEl.textContent = message;
    loadErrorEl.classList.remove('hidden');
    loadErrorEl.classList.add('flex');
  }

  function setPendingMessage(message) {
    if (!message) {
      if (pendingEl) {
        pendingEl.textContent = '';
        pendingEl.classList.add('hidden');
      }
      if (mapPendingEl) {
        mapPendingEl.classList.add('hidden');
      }
      mapSvg.classList.remove('opacity-70');
      mapSvg.removeAttribute('aria-busy');
      return;
    }
    if (pendingEl) {
      pendingEl.textContent = message;
      pendingEl.classList.remove('hidden');
    }
    if (mapPendingEl) {
      mapPendingEl.textContent = message;
      mapPendingEl.classList.remove('hidden');
    }
    mapSvg.classList.add('opacity-70');
    mapSvg.setAttribute('aria-busy', 'true');
  }

  function alarmStageInfo(alarm) {
    if (alarm >= 100) {
      return {
        label: 'Lockdown',
        badgeClass: 'shrink-0 rounded-full border border-[#FF0055]/60 bg-[#FF0055]/15 px-2.5 py-0.5 text-xs font-medium text-[#FF99BB]',
        barClass: 'h-full bg-[#FF0055] transition-all duration-300',
      };
    }
    if (alarm >= 75) {
      return {
        label: 'High',
        badgeClass: 'shrink-0 rounded-full border border-[#FF0055]/50 bg-[#FF0055]/10 px-2.5 py-0.5 text-xs font-medium text-[#FF85AD]',
        barClass: 'h-full bg-[#FF0055] transition-all duration-300',
      };
    }
    if (alarm >= 40) {
      return {
        label: 'Alert',
        badgeClass: 'shrink-0 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300',
        barClass: 'h-full bg-amber-400 transition-all duration-300',
      };
    }
    return {
      label: 'Calm',
      badgeClass: 'shrink-0 rounded-full border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 py-0.5 text-xs font-medium text-[#00FF66]',
      barClass: 'h-full bg-[#00F0FF] transition-all duration-300',
    };
  }

  function formatRoomType(type) {
    if (type === 'entry') return 'Entry';
    if (type === 'hack') return 'Hack';
    if (type === 'stealth') return 'Stealth';
    if (type === 'combat') return 'Combat';
    return type || '';
  }

  function avatarColorClass(agentClass) {
    if (agentClass === 'Netrunner') {
      return 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#00F0FF]/40 bg-[#00F0FF]/15 font-display text-xs font-bold text-[#00F0FF]';
    }
    if (agentClass === 'Enforcer') {
      return 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#FF0055]/40 bg-[#FF0055]/15 font-display text-xs font-bold text-[#FF85AD]';
    }
    if (agentClass === 'Decryptor') {
      return 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#00FF66]/40 bg-[#00FF66]/15 font-display text-xs font-bold text-[#00FF66]';
    }
    return 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-600 bg-slate-800 font-display text-xs font-bold text-slate-200';
  }

  function formatStatsLine(agent) {
    const s = agent && agent.stats;
    if (!s) return '';
    return 'Hack ' + s.hack + ' · Stealth ' + s.stealth + ' · Combat ' + s.combat;
  }

  function addLogEntry(text, tone) {
    eventLog.unshift({ text: text, tone: tone || 'neutral' });
    if (eventLog.length > 30) {
      eventLog.length = 30;
    }
    renderEventLog();
  }

  function renderEventLog() {
    clearNode(eventLogEl);

    if (eventLog.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'rounded-md border border-slate-800 bg-[#070B14] px-3 py-2 text-slate-400';
      empty.textContent = 'No moves yet. Select a pulsing room to advance.';
      eventLogEl.appendChild(empty);
      return;
    }

    eventLog.forEach(function (entry) {
      const li = document.createElement('li');
      if (entry.tone === 'success') {
        li.className = 'rounded-md border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-[#80FFB3]';
      } else if (entry.tone === 'error') {
        li.className = 'rounded-md border border-[#FF0055]/45 bg-[#FF0055]/10 px-3 py-2 text-[#FF99BB]';
      } else if (entry.tone === 'warn') {
        li.className = 'rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-200';
      } else {
        li.className = 'rounded-md border border-slate-800 bg-[#070B14] px-3 py-2 text-slate-300';
      }
      li.textContent = entry.text;
      eventLogEl.appendChild(li);
    });
  }

  async function fetchJson(url, options) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(function () {
      controller.abort();
    }, FETCH_TIMEOUT_MS);

    const fetchOptions = Object.assign({}, options, { signal: controller.signal });
    let response;
    let rawText;

    try {
      response = await fetch(url, fetchOptions);
      rawText = await response.text();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Request timed out after 30 seconds. Try again.');
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
    }

    let data = null;

    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch (err) {
        data = null;
      }
    }

    if (!response.ok) {
      if (data && typeof data.error === 'string' && data.error.trim()) {
        throw new Error(data.error);
      }
      if (/<!doctype|<html/i.test(rawText)) {
        if (response.status === 403) {
          throw new Error('Your session expired. Reload the page and try again.');
        }
        throw new Error('Request failed (' + response.status + ').');
      }
      const fallback = rawText.trim().slice(0, 180);
      throw new Error(fallback || 'Request failed (' + response.status + ').');
    }

    if (data === null) {
      throw new Error('Server returned an unexpected non-JSON response.');
    }

    return data;
  }

  function applyResponseState(data) {
    const prevIdleAgents = (state && Array.isArray(state.idleAgents)) ? state.idleAgents : [];
    let nextIdleAgents = prevIdleAgents;

    if (Array.isArray(data.idleAgents)) {
      nextIdleAgents = data.idleAgents;
    } else if (Array.isArray(data.squad)) {
      const squadIds = new Set(data.squad.map(function (a) { return a.id; }));
      nextIdleAgents = prevIdleAgents.filter(function (a) { return !squadIds.has(a.id); });
    }

    state = {
      run: data.run || null,
      map: data.map || (state ? state.map : null),
      squad: Array.isArray(data.squad) ? data.squad : [],
      idleAgents: nextIdleAgents,
      options: Array.isArray(data.options) ? data.options : [],
      challenge: data.challenge || null,
    };

    if (state.run && state.run.status === 'ACTIVE' && Array.isArray(state.squad)) {
      const available = state.squad.filter(function (a) { return !a.captured; });
      const stillValid = available.some(function (a) { return a.id === selectedAgentId; });
      if (!stillValid) {
        selectedAgentId = available.length > 0 ? available[0].id : null;
      }
    } else {
      selectedAgentId = null;
    }

    render();
  }

  async function loadState() {
    const data = await fetchJson('/heist/state', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    applyResponseState(data);
  }

  function renderHud() {
    const map = state && state.map;
    const run = state && state.run;
    const isActiveRun = Boolean(run && run.status === 'ACTIVE');
    const alarm = run ? Math.max(0, Math.min(100, Number(run.alarm) || 0)) : 0;
    const loot = run ? Number(run.loot) || 0 : 0;
    const info = alarmStageInfo(alarm);

    mapNameEl.textContent = map ? map.name : 'Heist';
    stageLabelEl.textContent = info.label;
    stageLabelEl.className = info.badgeClass;
    alarmValueEl.textContent = alarm + ' / 100';
    alarmFillEl.className = info.barClass;
    alarmFillEl.style.width = alarm + '%';
    lootValueEl.textContent = loot.toLocaleString('en-US') + ' CR';

    if (extractBtn) {
      if (isActiveRun) {
        const canExtract =
          Array.isArray(run.cleared_room_ids) &&
          run.cleared_room_ids.includes(run.current_room_id) &&
          alarm < 100;
        extractBtn.classList.remove('hidden');
        extractBtn.disabled = isPending || !canExtract || Boolean(pendingResult) || isChallengeBlocking();
      } else {
        extractBtn.classList.add('hidden');
        extractBtn.disabled = true;
      }
    }

    if (run && alarm >= 100) {
      lockdownBannerEl.classList.remove('hidden');
    } else {
      lockdownBannerEl.classList.add('hidden');
    }
  }

  function roomShapePoints(type, r) {
    if (type === 'hack') {
      // Hexagon
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        pts.push((Math.cos(angle) * r).toFixed(1) + ',' + (Math.sin(angle) * r).toFixed(1));
      }
      return pts.join(' ');
    }
    if (type === 'stealth') {
      // Diamond
      return '0,' + (-r) + ' ' + r + ',0 0,' + r + ' ' + (-r) + ',0';
    }
    if (type === 'combat') {
      // Octagon
      const c = r * 0.42;
      return [
        (-c).toFixed(1) + ',' + (-r),
        c.toFixed(1) + ',' + (-r),
        r + ',' + (-c).toFixed(1),
        r + ',' + c.toFixed(1),
        c.toFixed(1) + ',' + r,
        (-c).toFixed(1) + ',' + r,
        (-r) + ',' + c.toFixed(1),
        (-r) + ',' + (-c).toFixed(1),
      ].join(' ');
    }
    return null;
  }

  function createRoomShape(type, radius, attrs) {
    if (type === 'entry') {
      const side = radius * 1.65;
      return svgEl('rect', Object.assign({
        x: (-side / 2).toFixed(1),
        y: (-side / 2).toFixed(1),
        width: side.toFixed(1),
        height: side.toFixed(1),
        rx: 10,
      }, attrs));
    }
    const pts = roomShapePoints(type, radius);
    return svgEl('polygon', Object.assign({ points: pts }, attrs));
  }

  function renderMap() {
    clearNode(mapSvg);
    const map = state && state.map;
    if (!map) return;

    const vb = map.viewBox || { width: 1400, height: 900 };
    mapSvg.setAttribute('viewBox', '0 0 ' + vb.width + ' ' + vb.height);

    const run = state.run;
    const isLockdown = Boolean(
      run && (Number(run.alarm) >= 100 || run.status !== 'ACTIVE' || isChallengeBlocking())
    );
    const currentId = run ? run.current_room_id : map.startRoomId;
    const clearedSet = new Set(run && Array.isArray(run.cleared_room_ids) ? run.cleared_room_ids : []);
    const optionsByRoom = new Map();
    if (run && Array.isArray(state.options)) {
      state.options.forEach(function (opt) {
        optionsByRoom.set(opt.roomId, opt);
      });
    }

    const roomMap = new Map();
    map.rooms.forEach(function (room) {
      roomMap.set(room.id, room);
    });

    // Corridors layer (directly over the bright city background with no border box)
    const edgeLayer = svgEl('g');
    map.edges.forEach(function (pair) {
      const a = roomMap.get(pair[0]);
      const b = roomMap.get(pair[1]);
      if (!a || !b) return;

      const bothCleared = clearedSet.has(a.id) && clearedSet.has(b.id);
      const isActiveCorridor =
        run &&
        !isLockdown &&
        ((a.id === currentId && optionsByRoom.has(b.id)) ||
          (b.id === currentId && optionsByRoom.has(a.id)));

      let stroke = '#24344F';
      let strokeWidth = 3;
      let dash = '';

      if (isActiveCorridor) {
        stroke = '#00F0FF';
        strokeWidth = 4;
        dash = '10 6';
      } else if (bothCleared) {
        stroke = '#00FF66';
        strokeWidth = 3;
      }

      const attrs = {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        stroke: stroke,
        'stroke-width': strokeWidth,
        'stroke-opacity': isActiveCorridor ? 0.85 : bothCleared ? 0.45 : 0.7,
        'stroke-linecap': 'round',
      };
      if (dash) {
        attrs['stroke-dasharray'] = dash;
      }
      edgeLayer.appendChild(svgEl('line', attrs));
    });
    mapSvg.appendChild(edgeLayer);

    // Rooms layer
    const nodeLayer = svgEl('g');
    map.rooms.forEach(function (room) {
      const isCurrent = Boolean(run && room.id === currentId);
      const isCleared = clearedSet.has(room.id);
      const option = optionsByRoom.get(room.id);
      const isReachable = Boolean(run && option && !isLockdown);

      let stroke = '#334155';
      let fill = '#0E1626';
      let strokeWidth = 2.5;
      let labelColor = '#94A3B8';
      let iconColor = '#64748B';

      if (isCurrent) {
        stroke = '#00F0FF';
        fill = '#0B2436';
        strokeWidth = 4;
        labelColor = '#FFFFFF';
        iconColor = '#00F0FF';
      } else if (isCleared) {
        stroke = '#00FF66';
        fill = '#0A241A';
        strokeWidth = 3;
        labelColor = '#D1FAE5';
        iconColor = '#00FF66';
      } else if (isReachable) {
        stroke = '#00F0FF';
        fill = '#0E1D33';
        strokeWidth = 3;
        labelColor = '#F8FAFC';
        iconColor = '#00F0FF';
      }

      const group = svgEl('g', {
        transform: 'translate(' + room.x + ',' + room.y + ')',
      });

      const gameBadge =
        option && !option.cleared && option.game === 'CODE'
          ? 'CODE'
          : option && !option.cleared && option.game === 'GRID'
            ? 'SNEAK'
            : null;

      const selectedOdds =
        option &&
        option.odds &&
        selectedAgentId !== null &&
        Object.prototype.hasOwnProperty.call(option.odds, selectedAgentId)
          ? option.odds[selectedAgentId]
          : null;

      if (isReachable) {
        const ring = createRoomShape(room.type, 50, {
          fill: 'none',
          stroke: '#00F0FF',
          'stroke-width': 3.5,
          class: 'heist-room-reachable-ring',
        });
        group.appendChild(ring);

        group.setAttribute('role', 'button');
        group.setAttribute('tabindex', '0');
        group.setAttribute('class', 'heist-room-node');
        group.setAttribute('style', 'cursor: pointer; outline: none;');

        const ariaParts = [
          room.name,
          formatRoomType(room.type),
          option.cleared ? 'cleared' : 'difficulty ' + room.difficulty + ', loot ' + room.loot + ' CR',
        ];
        if (gameBadge) {
          ariaParts.push(gameBadge);
        } else if (selectedOdds !== null) {
          ariaParts.push(selectedOdds + '% success odds');
        }
        group.setAttribute('aria-label', ariaParts.join(', '));

        const triggerMove = function (event) {
          if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') {
            return;
          }
          if (event.type === 'keydown') {
            event.preventDefault();
          }
          submitMove(room.id);
        };

        group.addEventListener('click', triggerMove);
        group.addEventListener('keydown', triggerMove);
      }

      // Main node shape
      const shape = createRoomShape(room.type, 39, {
        fill: fill,
        stroke: stroke,
        'stroke-width': strokeWidth,
        class: 'heist-room-shape',
      });
      group.appendChild(shape);

      // Type glyph letter inside node
      const glyph = svgEl('text', {
        x: 0,
        y: 7,
        'text-anchor': 'middle',
        fill: iconColor,
        'font-family': '"Chakra Petch", sans-serif',
        'font-size': '21',
        'font-weight': '700',
      });
      glyph.textContent =
        room.type === 'entry' ? 'E' :
        room.type === 'hack' ? 'H' :
        room.type === 'stealth' ? 'S' :
        room.type === 'combat' ? 'C' : '?';
      group.appendChild(glyph);

      // Odds / challenge badge pill above reachable rooms (strictly from server options)
      if (isReachable && gameBadge) {
        const badgeStroke = gameBadge === 'SNEAK' ? '#00FF66' : '#00F0FF';
        const pill = svgEl('rect', {
          x: -44,
          y: -84,
          width: 88,
          height: 30,
          rx: 15,
          fill: '#070B14',
          stroke: badgeStroke,
          'stroke-width': 2.5,
        });
        const pillText = svgEl('text', {
          x: 0,
          y: -63,
          'text-anchor': 'middle',
          fill: badgeStroke,
          'font-family': '"Chakra Petch", sans-serif',
          'font-size': '16',
          'font-weight': '700',
        });
        pillText.textContent = gameBadge;
        group.appendChild(pill);
        group.appendChild(pillText);
      } else if (isReachable && selectedOdds !== null) {
        const pill = svgEl('rect', {
          x: -41,
          y: -84,
          width: 82,
          height: 30,
          rx: 15,
          fill: '#070B14',
          stroke: '#00F0FF',
          'stroke-width': 2.5,
        });
        const pillText = svgEl('text', {
          x: 0,
          y: -63,
          'text-anchor': 'middle',
          fill: '#00F0FF',
          'font-family': '"Chakra Petch", sans-serif',
          'font-size': '17',
          'font-weight': '700',
        });
        pillText.textContent = selectedOdds + '%';
        group.appendChild(pill);
        group.appendChild(pillText);
      } else if (isCurrent) {
        const herePill = svgEl('rect', {
          x: -42,
          y: -84,
          width: 84,
          height: 28,
          rx: 14,
          fill: '#00F0FF',
        });
        const hereText = svgEl('text', {
          x: 0,
          y: -65,
          'text-anchor': 'middle',
          fill: '#070B14',
          'font-family': '"IBM Plex Sans", sans-serif',
          'font-size': '14',
          'font-weight': '700',
        });
        hereText.textContent = 'Here';
        group.appendChild(herePill);
        group.appendChild(hereText);
      }

      // Room name label (larger, crisp halo over the bright city)
      const nameText = svgEl('text', {
        x: 0,
        y: 68,
        'text-anchor': 'middle',
        fill: labelColor,
        stroke: '#070B14',
        'stroke-width': 6,
        'stroke-linejoin': 'round',
        'paint-order': 'stroke',
        'font-family': '"Chakra Petch", sans-serif',
        'font-size': '22',
        'font-weight': '700',
      });
      nameText.textContent = room.name;
      group.appendChild(nameText);

      // Room meta label (type, difficulty, loot)
      const metaText = svgEl('text', {
        x: 0,
        y: 92,
        'text-anchor': 'middle',
        fill: isCleared ? '#00FF66' : '#CBD5E1',
        stroke: '#070B14',
        'stroke-width': 5,
        'stroke-linejoin': 'round',
        'paint-order': 'stroke',
        'font-family': '"IBM Plex Sans", sans-serif',
        'font-size': '16',
        'font-weight': '500',
      });
      if (room.type === 'entry') {
        metaText.textContent = 'Entry';
      } else if (isCleared) {
        metaText.textContent = formatRoomType(room.type) + ' · Cleared';
      } else {
        metaText.textContent = formatRoomType(room.type) + ' · D' + room.difficulty + ' · ' + room.loot + ' CR';
      }
      group.appendChild(metaText);

      nodeLayer.appendChild(group);
    });
    mapSvg.appendChild(nodeLayer);
  }

  function renderSquad() {
    clearNode(squadListEl);
    const squad = (state && Array.isArray(state.squad)) ? state.squad : [];

    if (squad.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'text-xs text-slate-400';
      empty.textContent = 'No active squad.';
      squadListEl.appendChild(empty);
      return;
    }

    squad.forEach(function (agent) {
      const isSelected = agent.id === selectedAgentId;
      const isCaptured = Boolean(agent.captured);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = isCaptured || isPending;

      if (isSelected && !isCaptured) {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-[#00F0FF] bg-[#00F0FF]/10 p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';
      } else if (isCaptured) {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-[#070B14] p-3 text-left opacity-50 cursor-not-allowed';
      } else {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-slate-700 bg-[#070B14] p-3 text-left transition-colors hover:border-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';
      }

      const avatar = document.createElement('div');
      avatar.className = avatarColorClass(agent.class);
      avatar.textContent = agent.name ? agent.name.trim().charAt(0).toUpperCase() : '?';

      const body = document.createElement('div');
      body.className = 'min-w-0 flex-1';

      const topRow = document.createElement('div');
      topRow.className = 'flex items-center justify-between gap-2';

      const nameEl = document.createElement('p');
      nameEl.className = 'truncate font-display text-sm font-semibold text-white';
      nameEl.textContent = agent.name;
      topRow.appendChild(nameEl);

      if (isCaptured) {
        const badge = document.createElement('span');
        badge.className = 'shrink-0 rounded-full border border-[#FF0055]/50 bg-[#FF0055]/10 px-2 py-0.5 text-[10px] font-medium text-[#FF85AD]';
        badge.textContent = 'Captured';
        topRow.appendChild(badge);
      } else if (agent.injured) {
        const badge = document.createElement('span');
        badge.className = 'shrink-0 rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300';
        badge.textContent = 'Injured';
        topRow.appendChild(badge);
      }

      const classEl = document.createElement('p');
      classEl.className = 'text-xs text-slate-400';
      classEl.textContent = agent.class;

      const statsEl = document.createElement('p');
      statsEl.className = 'mt-1 text-[11px] text-slate-300';
      statsEl.textContent = formatStatsLine(agent);

      body.appendChild(topRow);
      body.appendChild(classEl);
      body.appendChild(statsEl);

      btn.appendChild(avatar);
      btn.appendChild(body);

      btn.addEventListener('click', function () {
        if (isCaptured || isPending) return;
        selectedAgentId = agent.id;
        renderSquad();
        renderMap();
      });

      squadListEl.appendChild(btn);
    });
  }

  function renderStartOverlay() {
    const run = state && state.run;
    if (run || pendingResult || finishedChallengeView) {
      startOverlayEl.classList.add('hidden');
      startOverlayEl.classList.remove('flex');
      return;
    }

    startOverlayEl.classList.remove('hidden');
    startOverlayEl.classList.add('flex');
    startTitleEl.textContent = state && state.map ? 'Start heist: ' + state.map.name : 'Start heist';

    const idleAgents = (state && Array.isArray(state.idleAgents)) ? state.idleAgents : [];
    clearNode(idleListEl);

    if (idleAgents.length === 0) {
      noAgentsEl.classList.remove('hidden');
      idleListEl.classList.add('hidden');
      startBtn.disabled = true;
      selectedCountEl.textContent = '0 of 3 selected';
      return;
    }

    noAgentsEl.classList.add('hidden');
    idleListEl.classList.remove('hidden');

    const idleIds = new Set(idleAgents.map(function (a) { return a.id; }));
    selectedStartIds = new Set(Array.from(selectedStartIds).filter(function (id) { return idleIds.has(id); }));

    idleAgents.forEach(function (agent) {
      const checked = selectedStartIds.has(agent.id);
      const limitReached = selectedStartIds.size >= 3 && !checked;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = limitReached || isPending;

      if (checked) {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-[#00F0FF] bg-[#00F0FF]/10 p-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';
      } else if (limitReached) {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-[#070B14] p-3.5 text-left opacity-45 cursor-not-allowed';
      } else {
        btn.className = 'flex w-full items-center gap-3 rounded-lg border border-slate-700 bg-[#070B14] p-3.5 text-left transition-colors hover:border-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';
      }

      const avatar = document.createElement('div');
      avatar.className = avatarColorClass(agent.class);
      avatar.textContent = agent.name ? agent.name.trim().charAt(0).toUpperCase() : '?';

      const body = document.createElement('div');
      body.className = 'min-w-0 flex-1';

      const nameEl = document.createElement('p');
      nameEl.className = 'truncate font-display text-sm font-semibold text-white';
      nameEl.textContent = agent.name;

      const classEl = document.createElement('p');
      classEl.className = 'text-xs text-slate-400';
      classEl.textContent = agent.class;

      const statsEl = document.createElement('p');
      statsEl.className = 'mt-1 text-[11px] text-slate-300';
      statsEl.textContent = formatStatsLine(agent);

      body.appendChild(nameEl);
      body.appendChild(classEl);
      body.appendChild(statsEl);

      btn.appendChild(avatar);
      btn.appendChild(body);

      btn.addEventListener('click', function () {
        if (isPending) return;
        if (selectedStartIds.has(agent.id)) {
          selectedStartIds.delete(agent.id);
        } else if (selectedStartIds.size < 3) {
          selectedStartIds.add(agent.id);
        }
        renderStartOverlay();
      });

      idleListEl.appendChild(btn);
    });

    selectedCountEl.textContent = selectedStartIds.size + ' of 3 selected';
    startBtn.textContent = isPending ? 'Starting...' : 'Start heist';
    startBtn.disabled = isPending || selectedStartIds.size < 1 || selectedStartIds.size > 3;
  }

  function renderResultOverlay() {
    if (!resultOverlayEl) return;
    if (!pendingResult) {
      resultOverlayEl.classList.add('hidden');
      resultOverlayEl.classList.remove('flex');
      return;
    }

    const isExtracted = pendingResult.status === 'EXTRACTED';
    if (resultEyebrowEl) {
      resultEyebrowEl.textContent = isExtracted ? 'Heist complete' : 'Heist failed';
    }
    if (resultTitleEl) {
      resultTitleEl.textContent = isExtracted ? 'Extracted' : 'Lockdown';
      resultTitleEl.className = isExtracted
        ? 'mt-1 font-display text-3xl font-semibold tracking-wide text-[#00FF66]'
        : 'mt-1 font-display text-3xl font-semibold tracking-wide text-[#FF85AD]';
    }
    if (resultSubtitleEl) {
      resultSubtitleEl.textContent = isExtracted
        ? 'Your crew pulled out with the haul.'
        : 'Security sealed the facility before your crew escaped.';
    }
    if (resultLootLabelEl) {
      resultLootLabelEl.textContent = isExtracted ? 'Credits added' : 'Loot lost';
    }
    if (resultLootValueEl) {
      const amount = isExtracted ? Number(pendingResult.loot) || 0 : Number(pendingResult.lootLost) || 0;
      resultLootValueEl.textContent = (isExtracted ? '+' : '') + amount.toLocaleString('en-US') + ' CR';
      resultLootValueEl.className = isExtracted
        ? 'font-display text-2xl font-bold text-[#00FF66]'
        : 'font-display text-2xl font-bold text-[#FF85AD]';
    }
    if (resultRepRowEl && resultRepValueEl) {
      if (isExtracted) {
        const rep = Number(pendingResult.reputationGained) || 0;
        resultRepValueEl.textContent = '+' + rep.toLocaleString('en-US') + ' REP';
        resultRepRowEl.classList.remove('hidden');
        resultRepRowEl.classList.add('flex');
      } else {
        resultRepValueEl.textContent = '+0 REP';
        resultRepRowEl.classList.add('hidden');
        resultRepRowEl.classList.remove('flex');
      }
    }
    if (resultCapturedRowEl && resultCapturedNameEl) {
      if (!isExtracted && pendingResult.capturedAgentName) {
        resultCapturedNameEl.textContent = pendingResult.capturedAgentName;
        resultCapturedRowEl.classList.remove('hidden');
        resultCapturedRowEl.classList.add('flex');
      } else {
        resultCapturedNameEl.textContent = '';
        resultCapturedRowEl.classList.add('hidden');
        resultCapturedRowEl.classList.remove('flex');
      }
    }
    if (resultContinueBtn) {
      resultContinueBtn.disabled = isPending;
      resultContinueBtn.textContent = isPending ? 'Loading...' : 'Continue';
    }

    resultOverlayEl.classList.remove('hidden');
    resultOverlayEl.classList.add('flex');
  }

  function render() {
    renderHud();
    renderMap();
    renderSquad();
    renderEventLog();
    renderStartOverlay();
    renderResultOverlay();
    syncChallengeUi();
  }

  function logMoveOutcome(move, agentLabel, roomLabel, wasCleared) {
    if (!move) return;
    if (move.lockdown) {
      addLogEntry(agentLabel + ' triggered LOCKDOWN at ' + roomLabel + ' (alarm 100).', 'error');
    } else if (move.success) {
      addLogEntry(
        agentLabel +
          (wasCleared ? ' moved to ' : ' cleared ') +
          roomLabel +
          ' (' +
          move.odds +
          '% odds, alarm ' +
          move.alarm +
          ').',
        wasCleared ? 'neutral' : 'success'
      );
    } else {
      const injuryNote = move.injured ? ' Agent injured.' : '';
      addLogEntry(
        agentLabel + ' failed ' + roomLabel + ' (' + move.odds + '% odds, alarm ' + move.alarm + ').' + injuryNote,
        move.injured ? 'warn' : 'error'
      );
    }
  }

  function handleChallengeFinishedResponse(result, abandoned) {
    const challenge = result.challenge;
    const move = result.move;
    const isGrid = Boolean(challenge && challenge.type === 'GRID');
    const meta = challenge ? getChallengeMeta(challenge) : { roomName: 'room', agentName: 'Agent', alarm: 0 };
    const nextAlarm = result.run ? Number(result.run.alarm) || 0 : meta.alarm;
    const injuryNote = move && move.injured ? ' ' + meta.agentName + ' was injured.' : '';
    const gridLossReason =
      isGrid && challenge.status === 'LOST' && !abandoned
        ? (Number(challenge.spotted) > Number(challenge.allowedSpots) ? 'spotted too often' : 'out of time')
        : null;

    if (move && move.lockdown) {
      addLogEntry(meta.agentName + ' triggered LOCKDOWN at ' + meta.roomName + ' (alarm 100).', 'error');
    } else if (abandoned) {
      addLogEntry(
        meta.agentName + ' abandoned ' + (isGrid ? 'patrol at ' : '') + meta.roomName + ' (alarm ' + nextAlarm + ').' + injuryNote,
        move && move.injured ? 'warn' : 'error'
      );
    } else if (challenge && challenge.status === 'WON') {
      addLogEntry(
        meta.agentName + (isGrid ? ' slipped through ' : ' cracked ') + meta.roomName + ' (alarm ' + nextAlarm + ').',
        'success'
      );
    } else {
      const reasonText = isGrid ? (gridLossReason || 'spotted too often') : 'out of attempts';
      addLogEntry(
        meta.agentName + ' failed ' + meta.roomName + ' (' + reasonText + ', alarm ' + nextAlarm + ').' + injuryNote,
        move && move.injured ? 'warn' : 'error'
      );
    }

    if (result.result) {
      finishedChallengeView = null;
      pendingResult = result.result;
      applyResponseState(Object.assign({}, result, { challenge: null }));
      return;
    }

    let summary = '';
    if (isGrid) {
      if (challenge.status === 'WON') {
        summary = 'Slipped through. ' + meta.roomName + ' cleared (alarm ' + nextAlarm + ').';
      } else if (abandoned) {
        summary = 'Abandoned patrol. Alarm rose to ' + nextAlarm + '.';
      } else if (gridLossReason === 'spotted too often') {
        summary = 'Spotted too often. Alarm rose to ' + nextAlarm + '.';
      } else {
        summary = 'Out of time. Alarm rose to ' + nextAlarm + '.';
      }
    } else if (challenge && challenge.status === 'WON') {
      summary = 'Code cracked. ' + meta.roomName + ' cleared (alarm ' + nextAlarm + ').';
    } else if (abandoned) {
      summary = 'Breach abandoned. Alarm rose to ' + nextAlarm + '.';
    } else {
      summary = 'Out of attempts. Alarm rose to ' + nextAlarm + '.';
    }
    if (injuryNote) {
      summary += injuryNote;
    }

    finishedChallengeView = {
      challenge: challenge,
      meta: {
        roomName: meta.roomName,
        agentName: meta.agentName,
        alarm: nextAlarm,
      },
      summary: summary,
    };

    applyResponseState(result);
  }

  async function submitChallengeGuess(guess) {
    if (isPending || !isChallengeOpen() || state.challenge.type !== 'CODE') return;

    const challengeId = state.challenge.id;
    const ui = window.CodeBreakerUI;
    isPending = true;
    if (ui) {
      ui.setPending(true);
      ui.setError('');
    }
    renderHud();

    try {
      const result = await fetchJson('/heist/challenge/guess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
          challengeId: challengeId,
          guess: guess,
        }),
      });

      if (result && result.challenge && !result.run) {
        // Still OPEN: update only the challenge panel, never reset run/map/squad
        state.challenge = result.challenge;
        if (ui) {
          ui.update({
            challenge: result.challenge,
            meta: getChallengeMeta(result.challenge),
          });
        }
        return;
      }

      handleChallengeFinishedResponse(result, false);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to submit guess.';
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        const combined = message + ' (' + reloadMsg + ')';
        showError(errorEl, combined);
        if (ui) {
          ui.setError(combined);
        }
        return;
      }
      const activeUi = isChallengeOpen() ? uiForChallengeType(state.challenge.type) : ui;
      if (activeUi) {
        activeUi.setError(message);
      }
    } finally {
      isPending = false;
      if (ui) {
        ui.setPending(false);
      }
      renderHud();
      renderSquad();
    }
  }

  async function submitChallengeAction(action) {
    if (isPending || !isChallengeOpen() || state.challenge.type !== 'GRID') return;

    const challengeId = state.challenge.id;
    const ui = window.PatrolGridUI;
    isPending = true;
    if (ui) {
      ui.setPending(true);
      ui.setError('');
    }
    renderHud();

    try {
      const result = await fetchJson('/heist/challenge/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
          challengeId: challengeId,
          action: action,
        }),
      });

      if (result && result.challenge && !result.run) {
        // Still OPEN: update only the challenge panel, never reset run/map/squad
        state.challenge = result.challenge;
        if (ui) {
          ui.update({
            challenge: result.challenge,
            meta: getChallengeMeta(result.challenge),
          });
        }
        return;
      }

      handleChallengeFinishedResponse(result, false);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to submit action.';
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        const combined = message + ' (' + reloadMsg + ')';
        showError(errorEl, combined);
        if (ui) {
          ui.setError(combined);
        }
        return;
      }
      const activeUi = isChallengeOpen() ? uiForChallengeType(state.challenge.type) : ui;
      if (activeUi) {
        activeUi.setError(message);
      }
    } finally {
      isPending = false;
      if (ui) {
        ui.setPending(false);
      }
      renderHud();
      renderSquad();
    }
  }

  async function submitChallengeAbandon() {
    if (isPending || !isChallengeOpen()) return;

    const challengeId = state.challenge.id;
    const challengeType = state.challenge.type;
    const ui = uiForChallengeType(challengeType);
    isPending = true;
    if (ui) {
      ui.setPending(true);
      ui.setError('');
    }
    renderHud();

    try {
      const result = await fetchJson('/heist/challenge/abandon', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
          challengeId: challengeId,
        }),
      });

      handleChallengeFinishedResponse(result, true);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to abandon challenge.';
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        const combined = message + ' (' + reloadMsg + ')';
        showError(errorEl, combined);
        if (ui) {
          ui.setError(combined);
        }
        return;
      }
      const activeUi = isChallengeOpen() ? uiForChallengeType(state.challenge.type) : ui;
      if (activeUi) {
        activeUi.setError(message);
      }
    } finally {
      isPending = false;
      if (ui) {
        ui.setPending(false);
      }
      renderHud();
      renderSquad();
    }
  }

  function handleChallengeContinue() {
    finishedChallengeView = null;
    if (state) {
      state.challenge = null;
    }
    closeAllChallengeUis();
    render();
  }

  async function submitStart() {
    if (isPending || selectedStartIds.size < 1 || selectedStartIds.size > 3) return;

    isPending = true;
    showError(startErrorEl, '');
    showError(errorEl, '');
    setPendingMessage('Starting...');
    startBtn.disabled = true;
    renderHud();
    renderStartOverlay();

    try {
      const data = await fetchJson('/heist/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
          agentIds: Array.from(selectedStartIds),
        }),
      });
      selectedStartIds.clear();
      pendingResult = null;
      finishedChallengeView = null;
      addLogEntry('Heist started at Service Dock.', 'neutral');
      applyResponseState(data);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to start heist.';
      showError(startErrorEl, message);
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        const combined = message + ' (' + reloadMsg + ')';
        showError(startErrorEl, combined);
        showError(errorEl, combined);
      }
    } finally {
      isPending = false;
      setPendingMessage('');
      renderHud();
      renderStartOverlay();
      renderSquad();
    }
  }

  async function submitMove(roomId) {
    if (isPending || pendingResult || isChallengeBlocking() || !state || !state.run) return;
    if (state.run.status !== 'ACTIVE' || Number(state.run.alarm) >= 100) return;
    if (selectedAgentId === null) {
      showError(errorEl, 'Select an acting agent first.');
      return;
    }

    const room = state.map && state.map.rooms.find(function (r) { return r.id === roomId; });
    const agent = state.squad && state.squad.find(function (a) { return a.id === selectedAgentId; });
    const wasCleared = Array.isArray(state.run.cleared_room_ids) && state.run.cleared_room_ids.includes(roomId);
    const roomLabel = room ? room.name : roomId;
    const agentLabel = agent ? agent.name : 'Agent';

    isPending = true;
    showError(errorEl, '');
    setPendingMessage('Moving...');
    renderHud();
    renderSquad();

    try {
      const result = await fetchJson('/heist/move', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
          agentId: selectedAgentId,
          roomId: roomId,
        }),
      });

      const move = result.move;
      if (move) {
        logMoveOutcome(move, agentLabel, roomLabel, wasCleared);
      } else if (result.challenge) {
        const kindLabel = result.challenge.type === 'GRID' ? 'a patrol grid' : 'a code breaker';
        addLogEntry(agentLabel + ' started ' + kindLabel + ' at ' + roomLabel + '.', 'neutral');
      }

      if (result.result) {
        pendingResult = result.result;
      }

      applyResponseState(result);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to process move.';
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        showError(errorEl, message + ' (' + reloadMsg + ')');
      }
    } finally {
      isPending = false;
      setPendingMessage('');
      renderHud();
      renderSquad();
      renderResultOverlay();
      syncChallengeUi();
    }
  }

  async function submitExtract() {
    if (isPending || pendingResult || isChallengeBlocking() || !state || !state.run) return;
    if (state.run.status !== 'ACTIVE' || Number(state.run.alarm) >= 100) return;

    isPending = true;
    showError(errorEl, '');
    setPendingMessage('Extracting...');
    if (extractBtn) {
      extractBtn.disabled = true;
      extractBtn.textContent = 'Extracting...';
    }
    renderSquad();

    try {
      const result = await fetchJson('/heist/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          _csrf: csrfInput ? csrfInput.value : '',
        }),
      });

      const keptLoot = result.result ? Number(result.result.loot) || 0 : Number(state.run.loot) || 0;
      const repGained = result.result ? Number(result.result.reputationGained) || 0 : 0;
      const repSuffix = repGained > 0 ? ' and +' + repGained.toLocaleString('en-US') + ' REP' : '';
      addLogEntry('Extracted safely with +' + keptLoot.toLocaleString('en-US') + ' CR' + repSuffix + '.', 'success');
      if (result.result) {
        pendingResult = result.result;
      }
      applyResponseState(result);
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to extract from heist.';
      showError(errorEl, message);
      try {
        await loadState();
      } catch (reloadErr) {
        const reloadMsg = reloadErr && reloadErr.message ? reloadErr.message : 'Failed to reload heist state.';
        showError(errorEl, message + ' (' + reloadMsg + ')');
      }
    } finally {
      isPending = false;
      setPendingMessage('');
      if (extractBtn) {
        extractBtn.textContent = 'Extract';
      }
      renderHud();
      renderSquad();
      renderResultOverlay();
    }
  }

  async function handleResultContinue() {
    if (isPending) return;
    isPending = true;
    showError(errorEl, '');
    if (resultErrorEl) {
      showError(resultErrorEl, '');
    }
    renderResultOverlay();

    try {
      await loadState();
      pendingResult = null;
      renderResultOverlay();
      renderStartOverlay();
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to reload heist state.';
      if (resultErrorEl) {
        showError(resultErrorEl, message);
      }
      showError(errorEl, message);
    } finally {
      isPending = false;
      renderHud();
      renderSquad();
      renderResultOverlay();
      if (state) {
        renderStartOverlay();
      }
    }
  }

  function retryLoadState() {
    if (isPending) return;
    isPending = true;
    showError(errorEl, '');
    showError(startErrorEl, '');
    if (!state) {
      showLoadError('');
      setLoadingVisible(true);
    } else {
      setPendingMessage('Loading map...');
    }

    loadState()
      .then(function () {
        setLoadingVisible(false);
        showLoadError('');
      })
      .catch(function (err) {
        const message = err && err.message ? err.message : 'Failed to load heist state.';
        if (!state) {
          setLoadingVisible(false);
          showLoadError(message);
        }
        showError(errorEl, message);
      })
      .finally(function () {
        isPending = false;
        setPendingMessage('');
        renderSquad();
        if (state) {
          renderStartOverlay();
        }
        syncChallengeUi();
      });
  }

  startBtn.addEventListener('click', submitStart);
  if (extractBtn) {
    extractBtn.addEventListener('click', submitExtract);
  }
  if (resultContinueBtn) {
    resultContinueBtn.addEventListener('click', handleResultContinue);
  }
  if (retryBtn) {
    retryBtn.addEventListener('click', retryLoadState);
  }
  if (errorRetryBtn) {
    errorRetryBtn.addEventListener('click', retryLoadState);
  }
  window.addEventListener('resize', fitShellHeight);
  fitShellHeight();

  setLoadingVisible(true);
  loadState()
    .then(function () {
      setLoadingVisible(false);
      showLoadError('');
    })
    .catch(function (err) {
      const message = err && err.message ? err.message : 'Failed to load heist state.';
      setLoadingVisible(false);
      showLoadError(message);
      showError(errorEl, message);
    });
})();
