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

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        el.setAttribute(key, String(attrs[key]));
      });
    }
    return el;
  }

  function createArrowIcon(facing, color, size) {
    const svg = svgEl('svg', {
      viewBox: '0 0 16 16',
      width: size || 12,
      height: size || 12,
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.style.transform = 'rotate(' + facingRotation(facing) + 'deg)';
    svg.appendChild(svgEl('polygon', { points: '3,2 14,8 3,14', fill: color }));
    return svg;
  }

  function createWallIcon() {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      class: 'h-3/5 w-3/5',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.appendChild(svgEl('rect', {
      x: 2, y: 2, width: 20, height: 20, rx: 2.5,
      fill: '#334155', stroke: '#64748B', 'stroke-width': 1.5,
    }));
    svg.appendChild(svgEl('rect', {
      x: 5.5, y: 5.5, width: 13, height: 13, rx: 1,
      fill: '#1E293B',
    }));
    svg.appendChild(svgEl('line', {
      x1: 5.5, y1: 5.5, x2: 18.5, y2: 18.5,
      stroke: '#475569', 'stroke-width': 1.5,
    }));
    svg.appendChild(svgEl('line', {
      x1: 18.5, y1: 5.5, x2: 5.5, y2: 18.5,
      stroke: '#475569', 'stroke-width': 1.5,
    }));
    return svg;
  }

  function createGuardIcon(facing) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      class: 'h-3/5 w-3/5',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.style.transform = 'rotate(' + facingRotation(facing) + 'deg)';
    svg.appendChild(svgEl('rect', {
      x: 4, y: 6.5, width: 10, height: 11, rx: 5,
      fill: '#FF4D88',
    }));
    svg.appendChild(svgEl('polygon', {
      points: '14,7 22,12 14,17',
      fill: '#FF0055',
    }));
    svg.appendChild(svgEl('rect', {
      x: 9, y: 8.8, width: 3.6, height: 6.4, rx: 1.2,
      fill: '#FFE4EC',
    }));
    return svg;
  }

  function createCameraIcon(facing) {
    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      class: 'h-3/5 w-3/5',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.style.transform = 'rotate(' + facingRotation(facing) + 'deg)';
    svg.appendChild(svgEl('rect', {
      x: 2.5, y: 7.5, width: 13.5, height: 9, rx: 2,
      fill: '#FF4D88',
    }));
    svg.appendChild(svgEl('polygon', {
      points: '16,9.2 21.5,7 21.5,17 16,14.8',
      fill: '#FF0055',
    }));
    svg.appendChild(svgEl('circle', {
      cx: 6.8, cy: 12, r: 1.7,
      fill: '#070B14',
    }));
    return svg;
  }

  function createExitContent() {
    const wrap = document.createElement('span');
    wrap.className = 'z-10 flex flex-col items-center justify-center gap-0.5';
    wrap.setAttribute('aria-hidden', 'true');

    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      class: 'h-5 w-5 sm:h-6 sm:w-6',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.appendChild(svgEl('rect', {
      x: 4, y: 2.5, width: 16, height: 19, rx: 1.5,
      fill: 'none', stroke: '#00FF66', 'stroke-width': 2,
    }));
    svg.appendChild(svgEl('path', {
      d: 'M8 4.8 L15.5 6.8 L15.5 17.2 L8 19.2 Z',
      fill: '#00FF66', 'fill-opacity': '0.38',
    }));
    svg.appendChild(svgEl('circle', {
      cx: 13.2, cy: 12, r: 1.3,
      fill: '#00FF66',
    }));
    wrap.appendChild(svg);

    const text = document.createElement('span');
    text.className = 'font-display text-[9px] font-bold leading-none tracking-wider text-[#00FF66]';
    text.textContent = 'EXIT';
    wrap.appendChild(text);

    return wrap;
  }

  function createPlayerDot(faded) {
    const dot = document.createElement('span');
    dot.setAttribute('data-pg-player', '1');
    dot.className = 'z-20 flex h-3/5 w-3/5 items-center justify-center rounded-full bg-[#00F0FF]/15 ring-1 ring-[#00F0FF]/60' + (faded ? ' opacity-50' : '');
    dot.setAttribute('aria-hidden', 'true');

    const svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      class: 'h-4/5 w-4/5',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    svg.appendChild(svgEl('circle', {
      cx: 12, cy: 7.5, r: 4,
      fill: '#00F0FF',
    }));
    svg.appendChild(svgEl('path', {
      d: 'M5 20.5 C5 16.4 8.1 13.5 12 13.5 C15.9 13.5 19 16.4 19 20.5 Z',
      fill: '#00F0FF',
    }));
    dot.appendChild(svg);
    return dot;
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
      const distBucket = Math.min(3, Math.max(0, Number(cell.watchDist) || 0));
      classes.push('pg-watched-' + distBucket);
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
    const watchedDist = new Map();
    const watcherByCoord = new Map();
    const nextByCoord = new Map();

    watchers.forEach(function (w) {
      watcherByCoord.set(coordKey(w.x, w.y), w);
      (Array.isArray(w.watched) ? w.watched : []).forEach(function (tile) {
        const tk = coordKey(tile.x, tile.y);
        const dist = Math.abs(tile.x - w.x) + Math.abs(tile.y - w.y);
        if (!watchedDist.has(tk) || dist < watchedDist.get(tk)) {
          watchedDist.set(tk, dist);
        }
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
        const isWatched = watchedDist.has(key);
        const watchDist = isWatched ? watchedDist.get(key) : null;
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
          watchDist: watchDist,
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
          ghost.appendChild(createArrowIcon(nextSteps[0].facing, '#FCD34D', 9));
          btn.appendChild(ghost);
        }

        // Tile contents
        if (isWall && !isDarkened) {
          btn.appendChild(createWallIcon());
        } else if (!isDarkened && watcher) {
          const iconWrap = document.createElement('span');
          iconWrap.className = 'z-10 flex h-full w-full items-center justify-center';
          iconWrap.setAttribute('aria-hidden', 'true');
          iconWrap.appendChild(
            watcher.kind === 'guard'
              ? createGuardIcon(watcher.facing)
              : createCameraIcon(watcher.facing)
          );
          btn.appendChild(iconWrap);
        }

        if (isExit && !watcher) {
          const exitLabel = createExitContent();
          if (showPlayerHere) {
            exitLabel.classList.add('hidden');
          }
          cell.exitLabel = exitLabel;
          btn.appendChild(exitLabel);
        } else if (isExit && watcher) {
          const exitTag = document.createElement('span');
          exitTag.className = 'pointer-events-none absolute bottom-0.5 left-0.5 rounded bg-[#00FF66]/90 px-1 text-[8px] font-bold leading-tight text-[#070B14]';
          exitTag.textContent = 'EXIT';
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
        resultBoxEl.classList.remove('flex');
      } else {
        resultBoxEl.classList.remove('hidden');
        resultBoxEl.classList.add('flex');
        const won = currentChallenge.status === 'WON';
        let titleText = won ? 'Slipped through' : 'Caught on patrol';
        let detailText = '';

        if (finishedSummary) {
          const sepIndex = finishedSummary.indexOf('. ');
          if (sepIndex > 0) {
            titleText = finishedSummary.slice(0, sepIndex).trim();
            detailText = finishedSummary.slice(sepIndex + 2).trim();
          } else {
            detailText = finishedSummary.trim();
          }
        }

        if (!detailText || detailText.replace(/\.+$/, '').toLowerCase() === titleText.toLowerCase()) {
          if (won) {
            detailText = 'Room cleared.';
          } else if (Number(currentChallenge.spotted) > Number(currentChallenge.allowedSpots)) {
            titleText = 'Spotted too often';
            detailText = 'Alarm increased.';
          } else if (Number(currentChallenge.turn) >= Number(currentChallenge.turnLimit)) {
            titleText = 'Out of time';
            detailText = 'Alarm increased.';
          } else {
            detailText = 'Alarm increased.';
          }
        }

        if (resultTitleEl) {
          resultTitleEl.textContent = titleText;
          resultTitleEl.className = won
            ? 'font-display text-2xl font-semibold tracking-wide text-[#00FF66]'
            : 'font-display text-2xl font-semibold tracking-wide text-[#FF85AD]';
        }
        if (resultTextEl) {
          resultTextEl.textContent = detailText;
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
