(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const overlayEl = document.getElementById('pg-overlay');
  if (!overlayEl) return;

  const sceneTitleEl = document.getElementById('pg-scene-title');
  const roomNameEl = document.getElementById('pg-room-name');
  const agentNameEl = document.getElementById('pg-agent-name');
  const alarmEl = document.getElementById('pg-alarm');
  const turnsLeftEl = document.getElementById('pg-turns-left');
  const spottingsEl = document.getElementById('pg-spottings');
  const spottedWarningEl = document.getElementById('pg-spotted-warning');
  const errorEl = document.getElementById('pg-error');
  const gridEl = document.getElementById('pg-grid');
  const controlsEl = document.getElementById('pg-controls');
  const waitBtn = document.getElementById('pg-wait-btn');
  const giveUpBtn = document.getElementById('pg-giveup-btn');
  const giveUpConfirmEl = document.getElementById('pg-giveup-confirm');
  const giveUpYesBtn = document.getElementById('pg-giveup-yes-btn');
  const giveUpNoBtn = document.getElementById('pg-giveup-no-btn');
  const resultBoxEl = document.getElementById('pg-result');
  const resultTitleEl = document.getElementById('pg-result-title');
  const resultTextEl = document.getElementById('pg-result-text');
  const continueBtn = document.getElementById('pg-continue-btn');
  const radiusNoteEl = document.getElementById('pg-radius-note');

  let currentChallenge = null;
  let currentMeta = null;
  let isPending = false;
  let optimisticPlayer = null;
  let tileCells = [];
  let confirmingGiveUp = false;
  let finishedSummary = '';
  let callbacks = {
    onAction: null,
    onAbandon: null,
    onContinue: null,
  };

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showError(message) {
    if (!errorEl) return;
    if (!message) {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
      return;
    }
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  }

  function isOpen() {
    return Boolean(currentChallenge && !overlayEl.classList.contains('hidden'));
  }

  function canAct() {
    return Boolean(currentChallenge && currentChallenge.status === 'OPEN' && !isPending);
  }

  function coordKey(x, y) {
    return x + ',' + y;
  }

  function withinRadius(x, y, px, py, radius) {
    return Math.abs(x - px) <= radius && Math.abs(y - py) <= radius;
  }

  function facingRotation(facing) {
    if (facing === 'right') return 0;
    if (facing === 'down') return 90;
    if (facing === 'left') return 180;
    if (facing === 'up') return -90;
    return 0;
  }

  function createArrowIcon(facing, color, size) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', String(size || 12));
    svg.setAttribute('height', String(size || 12));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.style.transform = 'rotate(' + facingRotation(facing) + 'deg)';

    const arrow = document.createElementNS(SVG_NS, 'polygon');
    arrow.setAttribute('points', '3,2 14,8 3,14');
    arrow.setAttribute('fill', color);
    svg.appendChild(arrow);
    return svg;
  }

  function actionForDelta(dx, dy) {
    if (dx === 0 && dy === 0) return 'wait';
    if (dx === 0 && dy === -1) return 'up';
    if (dx === 0 && dy === 1) return 'down';
    if (dx === -1 && dy === 0) return 'left';
    if (dx === 1 && dy === 0) return 'right';
    return null;
  }

  function renderMeta() {
    const roomLabel = (currentMeta && currentMeta.roomName) || (currentChallenge && currentChallenge.roomId) || 'Stealth';
    const agentLabel = (currentMeta && currentMeta.agentName) || 'Agent';
    const alarmVal = currentMeta && typeof currentMeta.alarm === 'number' ? currentMeta.alarm : 0;

    if (sceneTitleEl) {
      sceneTitleEl.textContent = roomLabel;
    }
    if (roomNameEl) {
      roomNameEl.textContent = roomLabel;
    }
    if (agentNameEl) {
      agentNameEl.textContent = agentLabel;
    }
    if (alarmEl) {
      alarmEl.textContent = alarmVal + ' / 100';
      if (alarmVal >= 75) {
        alarmEl.className = 'font-display text-sm font-semibold text-[#FF85AD]';
      } else if (alarmVal >= 40) {
        alarmEl.className = 'font-display text-sm font-semibold text-amber-300';
      } else {
        alarmEl.className = 'font-display text-sm font-semibold text-[#00F0FF]';
      }
    }
    if (turnsLeftEl && currentChallenge) {
      const left = typeof currentChallenge.turnsLeft === 'number'
        ? currentChallenge.turnsLeft
        : Math.max(0, currentChallenge.turnLimit - currentChallenge.turn);
      turnsLeftEl.textContent = left + ' / ' + currentChallenge.turnLimit + ' left';
    }
    if (spottingsEl && currentChallenge) {
      const spotted = Number(currentChallenge.spotted) || 0;
      const allowed = Number(currentChallenge.allowedSpots) || 0;
      spottingsEl.textContent = 'Spottings: ' + spotted + ' of ' + allowed + ' allowed';
      if (spotted > allowed) {
        spottingsEl.className = 'text-xs font-semibold text-[#FF85AD]';
      } else if (spotted === allowed && allowed > 0) {
        spottingsEl.className = 'text-xs font-semibold text-amber-300';
      } else {
        spottingsEl.className = 'text-xs font-medium text-slate-200';
      }
    }
    if (spottedWarningEl && currentChallenge) {
      if (currentChallenge.spottedThisTurn) {
        const over = Number(currentChallenge.spotted) > Number(currentChallenge.allowedSpots);
        spottedWarningEl.textContent = over
          ? 'Spotted! Security locked onto your position.'
          : 'Spotted this turn! You burned a warning.';
        spottedWarningEl.classList.remove('hidden');
      } else {
        spottedWarningEl.textContent = '';
        spottedWarningEl.classList.add('hidden');
      }
    }
    if (radiusNoteEl && currentChallenge) {
      const hasRadius = typeof currentChallenge.viewRadius === 'number' && Number.isFinite(currentChallenge.viewRadius);
      if (hasRadius) {
        radiusNoteEl.textContent = 'Limited sight: tiles farther than ' + currentChallenge.viewRadius + ' away are darkened (exit stays visible).';
        radiusNoteEl.classList.remove('hidden');
      } else {
        radiusNoteEl.textContent = '';
        radiusNoteEl.classList.add('hidden');
      }
    }
  }

  function tileClassName(cell, showPlayerHere, canClick) {
    const classes = [
      'relative flex aspect-square w-full flex-col items-center justify-center rounded border text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]',
    ];

    if (cell.isDarkened) {
      classes.push('border-slate-900 bg-[#050810] text-slate-700');
    } else if (cell.isWall) {
      classes.push('border-slate-600 bg-slate-800/90 text-slate-500');
    } else if (showPlayerHere) {
      classes.push('border-2 border-[#00F0FF] bg-[#00F0FF]/20 text-[#00F0FF]');
      if (!optimisticPlayer && currentChallenge && currentChallenge.spottedThisTurn) {
        classes.push('ring-2 ring-[#FF0055]');
      }
    } else if (cell.isExit) {
      classes.push(
        cell.isWatched && cell.isInSight
          ? 'border-2 border-[#00FF66] bg-[#FF0055]/25 text-[#80FFB3]'
          : 'border-2 border-[#00FF66] bg-[#00FF66]/20 text-[#80FFB3]'
      );
    } else if (cell.isWatched) {
      classes.push('border-[#FF0055]/75 bg-[#FF0055]/25 text-[#FF99BB]');
    } else {
      classes.push('border-slate-700/90 bg-[#070B14] text-slate-300');
    }

    if (canClick) {
      classes.push('cursor-pointer hover:border-[#00F0FF]');
      if (!showPlayerHere && !cell.isExit && !cell.isWatched && !cell.isDarkened) {
        classes.push('border-[#00F0FF]/45');
      }
    } else {
      classes.push('cursor-default');
    }

    return classes.join(' ');
  }

  function createPlayerDot(faded) {
    const dot = document.createElement('span');
    dot.setAttribute('data-pg-player', '1');
    dot.className = 'z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[#00F0FF] font-display text-[10px] font-bold text-[#070B14]' + (faded ? ' opacity-50' : '');
    dot.textContent = 'P';
    dot.setAttribute('aria-hidden', 'true');
    return dot;
  }

  function syncGridInPlace() {
    if (!currentChallenge || tileCells.length === 0) return;

    const serverPlayer = currentChallenge.player || { x: 0, y: 0 };
    const displayPlayer = optimisticPlayer || serverPlayer;
    const faded = Boolean(optimisticPlayer);
    const interactive = canAct();

    for (let i = 0; i < tileCells.length; i++) {
      const cell = tileCells[i];
      const showPlayerHere = cell.x === displayPlayer.x && cell.y === displayPlayer.y;
      const moveAction = actionForDelta(cell.x - serverPlayer.x, cell.y - serverPlayer.y);
      const canClick = interactive && !cell.isWall && moveAction !== null;

      cell.btn.disabled = !canClick;
      cell.btn.className = tileClassName(cell, showPlayerHere, canClick);

      const existingDot = cell.btn.querySelector('[data-pg-player="1"]');
      if (showPlayerHere) {
        if (existingDot) {
          existingDot.classList.toggle('opacity-50', faded);
        } else {
          cell.btn.appendChild(createPlayerDot(faded));
        }
        if (cell.exitLabel) {
          cell.exitLabel.classList.add('hidden');
        }
      } else {
        if (existingDot) {
          cell.btn.removeChild(existingDot);
        }
        if (cell.exitLabel) {
          cell.exitLabel.classList.remove('hidden');
        }
      }
    }
  }

  function renderGrid() {
    if (!gridEl || !currentChallenge) return;
    clearNode(gridEl);
    tileCells = [];

    const width = Number(currentChallenge.width) || 0;
    const height = Number(currentChallenge.height) || 0;
    const serverPlayer = currentChallenge.player || { x: 0, y: 0 };
    const displayPlayer = optimisticPlayer || serverPlayer;
    const faded = Boolean(optimisticPlayer);
    const exit = currentChallenge.exit || { x: -1, y: -1 };
    const walls = new Set(
      (Array.isArray(currentChallenge.walls) ? currentChallenge.walls : []).map(function (w) {
        return coordKey(w.x, w.y);
      })
    );
    const watchers = Array.isArray(currentChallenge.watchers) ? currentChallenge.watchers : [];
    const watchedSet = new Set();
    const watcherByCoord = new Map();
    const nextByCoord = new Map();

    watchers.forEach(function (w) {
      watcherByCoord.set(coordKey(w.x, w.y), w);
      (Array.isArray(w.watched) ? w.watched : []).forEach(function (tile) {
        watchedSet.add(coordKey(tile.x, tile.y));
      });
      if (w.next && typeof w.next.x === 'number' && typeof w.next.y === 'number') {
        const nk = coordKey(w.next.x, w.next.y);
        if (!nextByCoord.has(nk)) {
          nextByCoord.set(nk, []);
        }
        nextByCoord.get(nk).push({ kind: w.kind, facing: w.next.facing });
      }
    });

    const hasRadius = typeof currentChallenge.viewRadius === 'number' && Number.isFinite(currentChallenge.viewRadius);
    const viewRadius = hasRadius ? currentChallenge.viewRadius : Infinity;
    const interactive = canAct();

    gridEl.style.gridTemplateColumns = 'repeat(' + width + ', minmax(0, 1fr))';

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const key = coordKey(x, y);
        const isWall = walls.has(key);
        const isRealPlayer = x === serverPlayer.x && y === serverPlayer.y;
        const showPlayerHere = x === displayPlayer.x && y === displayPlayer.y;
        const isExit = x === exit.x && y === exit.y;
        const isWatched = watchedSet.has(key);
        const watcher = watcherByCoord.get(key) || null;
        const nextSteps = nextByCoord.get(key) || [];
        const isInSight = !hasRadius || withinRadius(x, y, serverPlayer.x, serverPlayer.y, viewRadius);
        const isDarkened = hasRadius && !isInSight && !isExit;

        const dx = x - serverPlayer.x;
        const dy = y - serverPlayer.y;
        const moveAction = actionForDelta(dx, dy);
        const canClick = interactive && !isWall && moveAction !== null;

        const cell = {
          btn: null,
          x: x,
          y: y,
          isWall: isWall,
          isExit: isExit,
          isWatched: isWatched,
          isInSight: isInSight,
          isDarkened: isDarkened,
          exitLabel: null,
        };

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-pg-tile', '1');
        btn.disabled = !canClick;
        btn.className = tileClassName(cell, showPlayerHere, canClick);
        cell.btn = btn;

        // Dashed ghost indicator for server-supplied next step
        if (!isDarkened && nextSteps.length > 0 && !isWall) {
          const ghost = document.createElement('span');
          ghost.className = 'pointer-events-none absolute inset-[3px] flex items-end justify-end rounded-sm border border-dashed border-amber-300/85 p-0.5';
          ghost.setAttribute('aria-hidden', 'true');
          ghost.appendChild(createArrowIcon(nextSteps[0].facing, '#FCD34D', 8));
          btn.appendChild(ghost);
        }

        // Tile contents
        if (isWall && !isDarkened) {
          const mark = document.createElement('span');
          mark.className = 'font-display text-xs text-slate-500';
          mark.textContent = '#';
          mark.setAttribute('aria-hidden', 'true');
          btn.appendChild(mark);
        } else if (!isDarkened && watcher) {
          const badge = document.createElement('span');
          badge.className = 'z-10 flex items-center justify-center gap-0.5 rounded bg-[#070B14]/90 px-1 py-0.5 font-display text-[10px] font-bold leading-none text-[#FF85AD] ring-1 ring-[#FF0055]/70';
          const letter = document.createElement('span');
          letter.textContent = watcher.kind === 'guard' ? 'G' : 'C';
          badge.appendChild(letter);
          badge.appendChild(createArrowIcon(watcher.facing, '#FF4D88', 9));
          btn.appendChild(badge);
        }

        if (isExit && !watcher) {
          const exitLabel = document.createElement('span');
          exitLabel.className = 'z-10 font-display text-[10px] font-bold tracking-wide text-[#00FF66]' + (showPlayerHere ? ' hidden' : '');
          exitLabel.textContent = 'EXIT';
          exitLabel.setAttribute('aria-hidden', 'true');
          cell.exitLabel = exitLabel;
          btn.appendChild(exitLabel);
        } else if (isExit && watcher) {
          const exitTag = document.createElement('span');
          exitTag.className = 'pointer-events-none absolute bottom-0.5 left-0.5 rounded bg-[#00FF66]/90 px-0.5 text-[7px] font-bold leading-none text-[#070B14]';
          exitTag.textContent = 'EX';
          exitTag.setAttribute('aria-hidden', 'true');
          btn.appendChild(exitTag);
        }

        if (showPlayerHere) {
          btn.appendChild(createPlayerDot(faded));
        }

        // Descriptive aria-label
        const labelParts = ['Row ' + (y + 1) + ', column ' + (x + 1)];
        if (isExit) {
          labelParts.push('exit');
        }
        if (isDarkened) {
          labelParts.push('darkened');
        } else if (isWall) {
          labelParts.push('wall');
        } else if (isRealPlayer) {
          labelParts.push('player');
        }
        if (!isDarkened && watcher) {
          labelParts.push(watcher.kind + ' facing ' + watcher.facing);
        }
        if (!isDarkened && isWatched) {
          labelParts.push('watched');
        }
        if (!isDarkened && nextSteps.length > 0) {
          labelParts.push('next step ' + nextSteps[0].kind + ' facing ' + nextSteps[0].facing);
        }
        if (canClick) {
          labelParts.push(moveAction === 'wait' ? 'wait here' : 'move ' + moveAction);
        }
        btn.setAttribute('aria-label', labelParts.join(', '));

        if (!isWall && moveAction !== null) {
          btn.addEventListener('click', function () {
            triggerAction(moveAction);
          });
        }

        tileCells.push(cell);
        gridEl.appendChild(btn);
      }
    }
  }

  function renderControls() {
    if (!currentChallenge) return;
    const isChallengeOpen = currentChallenge.status === 'OPEN';

    if (controlsEl) {
      if (isChallengeOpen) {
        controlsEl.classList.remove('hidden');
      } else {
        controlsEl.classList.add('hidden');
      }
    }

    if (waitBtn) {
      waitBtn.disabled = !canAct();
      waitBtn.textContent = isPending ? 'Moving...' : 'Wait (Space)';
    }
    if (giveUpBtn) {
      giveUpBtn.disabled = !isChallengeOpen || isPending;
    }

    if (giveUpConfirmEl) {
      if (isChallengeOpen && confirmingGiveUp) {
        giveUpConfirmEl.classList.remove('hidden');
      } else {
        giveUpConfirmEl.classList.add('hidden');
      }
    }
    if (giveUpYesBtn) {
      giveUpYesBtn.disabled = isPending;
      giveUpYesBtn.textContent = isPending ? 'Leaving...' : 'Confirm give up';
    }
    if (giveUpNoBtn) {
      giveUpNoBtn.disabled = isPending;
    }

    if (resultBoxEl) {
      if (isChallengeOpen) {
        resultBoxEl.classList.add('hidden');
      } else {
        resultBoxEl.classList.remove('hidden');
        const won = currentChallenge.status === 'WON';
        if (resultTitleEl) {
          resultTitleEl.textContent = won ? 'Slipped through' : 'Caught on patrol';
          resultTitleEl.className = won
            ? 'font-display text-2xl font-semibold tracking-wide text-[#00FF66]'
            : 'font-display text-2xl font-semibold tracking-wide text-[#FF85AD]';
        }
        if (resultTextEl) {
          resultTextEl.textContent =
            finishedSummary ||
            (won ? 'Slipped through. Room cleared.' : 'Failed stealth run. Alarm increased.');
        }
        if (continueBtn) {
          continueBtn.disabled = isPending;
        }
      }
    }
  }

  function renderAll() {
    if (!currentChallenge) return;
    renderMeta();
    renderGrid();
    renderControls();
  }

  function triggerAction(action) {
    if (!canAct()) return;
    const player = currentChallenge.player;
    const deltas = {
      up: { dx: 0, dy: -1 },
      down: { dx: 0, dy: 1 },
      left: { dx: -1, dy: 0 },
      right: { dx: 1, dy: 0 },
      wait: { dx: 0, dy: 0 },
    };
    const delta = deltas[action];
    if (!delta) return;

    const nx = player.x + delta.dx;
    const ny = player.y + delta.dy;
    if (nx < 0 || ny < 0 || nx >= currentChallenge.width || ny >= currentChallenge.height) {
      showError('Cannot move outside the grid.');
      return;
    }
    const hitWall = (Array.isArray(currentChallenge.walls) ? currentChallenge.walls : []).some(function (w) {
      return w.x === nx && w.y === ny;
    });
    if (hitWall) {
      showError('Cannot move into a wall.');
      return;
    }

    if (typeof callbacks.onAction === 'function') {
      showError('');
      confirmingGiveUp = false;
      optimisticPlayer = { x: nx, y: ny };
      syncGridInPlace();
      callbacks.onAction(action);
    }
  }

  function handleKeyDown(event) {
    if (!isOpen()) return;
    if (event.repeat) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;

    const tag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (event.key === 'Escape' && confirmingGiveUp && !isPending) {
      event.preventDefault();
      confirmingGiveUp = false;
      renderControls();
      return;
    }

    if (!canAct()) return;

    let action = null;
    if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
      action = 'up';
    } else if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
      action = 'down';
    } else if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
      action = 'left';
    } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
      action = 'right';
    } else if (event.key === ' ') {
      const target = event.target;
      const targetTag = target && target.tagName ? target.tagName.toUpperCase() : '';
      if (targetTag === 'BUTTON' && (!target.dataset || target.dataset.pgTile !== '1')) {
        return;
      }
      action = 'wait';
    }

    if (action) {
      event.preventDefault();
      triggerAction(action);
    }
  }

  function open(options) {
    const opts = options || {};
    callbacks = {
      onAction: opts.onAction || null,
      onAbandon: opts.onAbandon || null,
      onContinue: opts.onContinue || null,
    };
    const isNewChallenge = !currentChallenge || currentChallenge.id !== opts.challenge.id;
    currentChallenge = opts.challenge;
    currentMeta = opts.meta || currentMeta;
    finishedSummary = opts.summary || '';
    optimisticPlayer = null;
    if (isNewChallenge) {
      confirmingGiveUp = false;
      showError('');
    }
    overlayEl.classList.remove('hidden');
    overlayEl.classList.add('flex');
    renderAll();
  }

  function update(options) {
    const opts = options || {};
    if (!opts.challenge) {
      close();
      return;
    }
    const prevId = currentChallenge ? currentChallenge.id : null;
    currentChallenge = opts.challenge;
    optimisticPlayer = null;
    if (opts.meta) {
      currentMeta = opts.meta;
    }
    if (typeof opts.summary === 'string') {
      finishedSummary = opts.summary;
    }
    if (prevId !== opts.challenge.id || opts.challenge.status !== 'OPEN') {
      confirmingGiveUp = false;
    }

    overlayEl.classList.remove('hidden');
    overlayEl.classList.add('flex');
    renderAll();
  }

  function setPending(pending) {
    isPending = Boolean(pending);
    if (!isPending) {
      optimisticPlayer = null;
    }
    if (currentChallenge) {
      syncGridInPlace();
      renderControls();
    }
  }

  function setError(message) {
    if (message) {
      optimisticPlayer = null;
      if (currentChallenge) {
        syncGridInPlace();
      }
    }
    showError(message);
  }

  function close() {
    currentChallenge = null;
    currentMeta = null;
    isPending = false;
    optimisticPlayer = null;
    tileCells = [];
    confirmingGiveUp = false;
    finishedSummary = '';
    showError('');
    overlayEl.classList.add('hidden');
    overlayEl.classList.remove('flex');
  }

  if (waitBtn) {
    waitBtn.addEventListener('click', function () {
      triggerAction('wait');
    });
  }
  if (giveUpBtn) {
    giveUpBtn.addEventListener('click', function () {
      if (!currentChallenge || currentChallenge.status !== 'OPEN' || isPending) return;
      confirmingGiveUp = !confirmingGiveUp;
      renderControls();
    });
  }
  if (giveUpNoBtn) {
    giveUpNoBtn.addEventListener('click', function () {
      confirmingGiveUp = false;
      renderControls();
    });
  }
  if (giveUpYesBtn) {
    giveUpYesBtn.addEventListener('click', function () {
      if (isPending || !currentChallenge || currentChallenge.status !== 'OPEN') return;
      if (typeof callbacks.onAbandon === 'function') {
        showError('');
        callbacks.onAbandon();
      }
    });
  }
  if (continueBtn) {
    continueBtn.addEventListener('click', function () {
      if (isPending) return;
      if (typeof callbacks.onContinue === 'function') {
        callbacks.onContinue();
      }
    });
  }

  document.addEventListener('keydown', handleKeyDown);

  window.PatrolGridUI = {
    open: open,
    update: update,
    setPending: setPending,
    setError: setError,
    close: close,
    isOpen: isOpen,
  };
})();
