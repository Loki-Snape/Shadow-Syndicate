(function () {
  const overlayEl = document.getElementById('cb-overlay');
  if (!overlayEl) return;

  const sceneTitleEl = document.getElementById('cb-scene-title');
  const roomNameEl = document.getElementById('cb-room-name');
  const agentNameEl = document.getElementById('cb-agent-name');
  const alarmEl = document.getElementById('cb-alarm');
  const attemptsEl = document.getElementById('cb-attempts');
  const hintBoxEl = document.getElementById('cb-hint');
  const errorEl = document.getElementById('cb-error');
  const slotsEl = document.getElementById('cb-slots');
  const symbolsEl = document.getElementById('cb-symbols');
  const deleteBtn = document.getElementById('cb-delete-btn');
  const submitBtn = document.getElementById('cb-submit-btn');
  const giveUpBtn = document.getElementById('cb-giveup-btn');
  const giveUpConfirmEl = document.getElementById('cb-giveup-confirm');
  const giveUpYesBtn = document.getElementById('cb-giveup-yes-btn');
  const giveUpNoBtn = document.getElementById('cb-giveup-no-btn');
  const resultBoxEl = document.getElementById('cb-result');
  const resultTitleEl = document.getElementById('cb-result-title');
  const resultTextEl = document.getElementById('cb-result-text');
  const continueBtn = document.getElementById('cb-continue-btn');
  const controlsEl = document.getElementById('cb-controls');
  const historyEl = document.getElementById('cb-history');

  let currentChallenge = null;
  let currentMeta = null;
  let draftGuess = [];
  let isPending = false;
  let confirmingGiveUp = false;
  let finishedSummary = '';
  let callbacks = {
    onSubmit: null,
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

  function canEditGuess() {
    return Boolean(currentChallenge && currentChallenge.status === 'OPEN' && !isPending);
  }

  function renderMeta() {
    const roomLabel = (currentMeta && currentMeta.roomName) || (currentChallenge && currentChallenge.roomId) || 'Hack';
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
    if (attemptsEl && currentChallenge) {
      const left = typeof currentChallenge.attemptsLeft === 'number'
        ? currentChallenge.attemptsLeft
        : Math.max(0, currentChallenge.maxAttempts - currentChallenge.guesses.length);
      attemptsEl.textContent = left + ' / ' + currentChallenge.maxAttempts + ' left';
    }
  }

  function renderHint() {
    if (!hintBoxEl || !currentChallenge) return;
    if (currentChallenge.revealed) {
      const pos = Number(currentChallenge.revealed.position) + 1;
      hintBoxEl.textContent = 'Intel hint: Slot ' + pos + ' is ' + currentChallenge.revealed.symbol + '.';
      hintBoxEl.classList.remove('hidden');
    } else {
      hintBoxEl.textContent = '';
      hintBoxEl.classList.add('hidden');
    }
  }

  function renderSlots() {
    if (!slotsEl || !currentChallenge) return;
    clearNode(slotsEl);

    for (let i = 0; i < currentChallenge.length; i++) {
      const slot = document.createElement('div');
      const val = draftGuess[i];
      const isHintSlot =
        currentChallenge.revealed &&
        Number(currentChallenge.revealed.position) === i;

      if (val) {
        slot.className = 'flex h-12 w-12 items-center justify-center rounded-md border-2 border-[#00F0FF] bg-[#00F0FF]/15 font-display text-xl font-bold text-white sm:h-14 sm:w-14';
        slot.textContent = val;
      } else if (isHintSlot) {
        slot.className = 'flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-[#00FF66]/60 bg-[#00FF66]/10 font-display text-xl font-semibold text-[#00FF66]/80 sm:h-14 sm:w-14';
        slot.textContent = currentChallenge.revealed.symbol;
        slot.setAttribute('aria-label', 'Slot ' + (i + 1) + ' hint ' + currentChallenge.revealed.symbol);
      } else {
        slot.className = 'flex h-12 w-12 items-center justify-center rounded-md border border-slate-700 bg-[#070B14] font-display text-xl font-semibold text-slate-600 sm:h-14 sm:w-14';
        slot.textContent = String(i + 1);
      }

      slotsEl.appendChild(slot);
    }
  }

  function renderSymbols() {
    if (!symbolsEl || !currentChallenge) return;
    clearNode(symbolsEl);

    const used = new Set(draftGuess);
    const full = draftGuess.length >= currentChallenge.length;

    currentChallenge.symbols.forEach(function (sym) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = sym;

      const isUsed = used.has(sym);
      const disabled = !canEditGuess() || isUsed || full;
      btn.disabled = disabled;

      if (isUsed) {
        btn.className = 'h-11 min-w-[44px] rounded-md border border-slate-800 bg-[#070B14] px-3 font-display text-base font-bold text-slate-600 opacity-45 cursor-not-allowed';
      } else {
        btn.className = 'h-11 min-w-[44px] rounded-md border border-slate-600 bg-[#070B14] px-3 font-display text-base font-bold text-white transition-colors hover:border-[#00F0FF] hover:text-[#00F0FF] disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';
      }

      btn.addEventListener('click', function () {
        addSymbol(sym);
      });

      symbolsEl.appendChild(btn);
    });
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

    if (deleteBtn) {
      deleteBtn.disabled = !canEditGuess() || draftGuess.length === 0;
    }
    if (submitBtn) {
      const ready = draftGuess.length === currentChallenge.length;
      submitBtn.disabled = !canEditGuess() || !ready;
      submitBtn.textContent = isPending ? 'Checking...' : 'Submit';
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
          resultTitleEl.textContent = won ? 'Access granted' : 'Breach failed';
          resultTitleEl.className = won
            ? 'font-display text-2xl font-semibold tracking-wide text-[#00FF66]'
            : 'font-display text-2xl font-semibold tracking-wide text-[#FF85AD]';
        }
        if (resultTextEl) {
          resultTextEl.textContent =
            finishedSummary ||
            (won ? 'Code cracked. Room cleared.' : 'Attempt failed. Alarm increased.');
        }
        if (continueBtn) {
          continueBtn.disabled = isPending;
        }
      }
    }
  }

  function renderHistory() {
    if (!historyEl || !currentChallenge) return;
    clearNode(historyEl);

    if (!Array.isArray(currentChallenge.guesses) || currentChallenge.guesses.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'rounded-md border border-slate-800 bg-[#070B14] px-3 py-2.5 text-xs text-slate-400';
      empty.textContent = 'No attempts yet.';
      historyEl.appendChild(empty);
      return;
    }

    for (let index = currentChallenge.guesses.length - 1; index >= 0; index--) {
      const entry = currentChallenge.guesses[index];
      const li = document.createElement('li');
      li.className = 'flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-[#070B14] px-3 py-2';

      const left = document.createElement('div');
      left.className = 'flex min-w-0 items-center gap-2';

      const num = document.createElement('span');
      num.className = 'w-5 shrink-0 text-xs text-slate-500';
      num.textContent = '#' + (index + 1);
      left.appendChild(num);

      const chipRow = document.createElement('div');
      chipRow.className = 'flex items-center gap-1.5';
      entry.guess.forEach(function (sym) {
        const chip = document.createElement('span');
        chip.className = 'flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-[#0E1626] font-display text-xs font-bold text-white';
        chip.textContent = sym;
        chipRow.appendChild(chip);
      });
      left.appendChild(chipRow);

      const right = document.createElement('div');
      right.className = 'flex shrink-0 items-center gap-2 text-xs font-medium';

      const lockedBadge = document.createElement('span');
      lockedBadge.className = entry.locked > 0 ? 'text-[#00FF66]' : 'text-slate-500';
      lockedBadge.textContent = entry.locked + ' locked';

      const looseBadge = document.createElement('span');
      looseBadge.className = entry.loose > 0 ? 'text-amber-300' : 'text-slate-500';
      looseBadge.textContent = entry.loose + ' loose';

      right.appendChild(lockedBadge);
      right.appendChild(looseBadge);

      li.appendChild(left);
      li.appendChild(right);
      historyEl.appendChild(li);
    }
  }

  function renderAll() {
    if (!currentChallenge) return;
    renderMeta();
    renderHint();
    renderSlots();
    renderSymbols();
    renderControls();
    renderHistory();
  }

  function addSymbol(sym) {
    if (!canEditGuess()) return;
    if (draftGuess.length >= currentChallenge.length) return;
    if (!currentChallenge.symbols.includes(sym)) return;
    if (draftGuess.includes(sym)) return;

    showError('');
    draftGuess.push(sym);
    renderSlots();
    renderSymbols();
    renderControls();
  }

  function removeSymbol() {
    if (!canEditGuess()) return;
    if (draftGuess.length === 0) return;

    showError('');
    draftGuess.pop();
    renderSlots();
    renderSymbols();
    renderControls();
  }

  function submitCurrentGuess() {
    if (!canEditGuess()) return;
    if (draftGuess.length !== currentChallenge.length) return;
    if (typeof callbacks.onSubmit === 'function') {
      showError('');
      confirmingGiveUp = false;
      callbacks.onSubmit(draftGuess.slice());
    }
  }

  function handleKeyDown(event) {
    if (!isOpen()) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;

    const tag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (event.key === 'Escape' && confirmingGiveUp && !isPending) {
      event.preventDefault();
      confirmingGiveUp = false;
      renderControls();
      return;
    }

    if (!canEditGuess()) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      removeSymbol();
      return;
    }

    if (event.key === 'Enter') {
      if (tag === 'BUTTON' || tag === 'A') return;
      if (draftGuess.length === currentChallenge.length) {
        event.preventDefault();
        submitCurrentGuess();
      }
      return;
    }

    if (event.key && event.key.length === 1) {
      const upper = event.key.toUpperCase();
      if (currentChallenge.symbols.includes(upper)) {
        event.preventDefault();
        addSymbol(upper);
      }
    }
  }

  function open(options) {
    const opts = options || {};
    callbacks = {
      onSubmit: opts.onSubmit || null,
      onAbandon: opts.onAbandon || null,
      onContinue: opts.onContinue || null,
    };
    const isNewChallenge = !currentChallenge || currentChallenge.id !== opts.challenge.id;
    currentChallenge = opts.challenge;
    currentMeta = opts.meta || currentMeta;
    finishedSummary = opts.summary || '';
    if (isNewChallenge) {
      draftGuess = [];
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
    const prevGuessCount = currentChallenge && Array.isArray(currentChallenge.guesses)
      ? currentChallenge.guesses.length
      : 0;
    const nextGuessCount = Array.isArray(opts.challenge.guesses)
      ? opts.challenge.guesses.length
      : 0;

    currentChallenge = opts.challenge;
    if (opts.meta) {
      currentMeta = opts.meta;
    }
    if (typeof opts.summary === 'string') {
      finishedSummary = opts.summary;
    }

    if (prevId !== opts.challenge.id || nextGuessCount > prevGuessCount) {
      draftGuess = [];
      confirmingGiveUp = false;
    } else {
      const allowed = new Set(opts.challenge.symbols);
      const seen = new Set();
      draftGuess = draftGuess.filter(function (sym) {
        if (!allowed.has(sym) || seen.has(sym)) return false;
        seen.add(sym);
        return true;
      }).slice(0, opts.challenge.length);
    }

    if (opts.challenge.status !== 'OPEN') {
      confirmingGiveUp = false;
    }

    overlayEl.classList.remove('hidden');
    overlayEl.classList.add('flex');
    renderAll();
  }

  function setPending(pending) {
    isPending = Boolean(pending);
    if (currentChallenge) {
      renderSymbols();
      renderControls();
    }
  }

  function setError(message) {
    showError(message);
  }

  function close() {
    currentChallenge = null;
    currentMeta = null;
    draftGuess = [];
    isPending = false;
    confirmingGiveUp = false;
    finishedSummary = '';
    showError('');
    overlayEl.classList.add('hidden');
    overlayEl.classList.remove('flex');
  }

  if (deleteBtn) {
    deleteBtn.addEventListener('click', removeSymbol);
  }
  if (submitBtn) {
    submitBtn.addEventListener('click', submitCurrentGuess);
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

  window.CodeBreakerUI = {
    open: open,
    update: update,
    setPending: setPending,
    setError: setError,
    close: close,
    isOpen: isOpen,
  };
})();
