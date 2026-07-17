/* =====================================================================
   JIKK SPACEMAN — script.js
   Two credit-only games: Spaceman (crash) and Asteroid Field (mines).
   No real money is involved anywhere in this file.
===================================================================== */
(function () {
  "use strict";

  /* --------------------------------------------------------------- *
   *  Shared constants & persisted state
   * --------------------------------------------------------------- */
  var STORAGE_KEY = "jikkSpacemanState";
  var GROWTH_RATE = 0.00014;      // spaceman multiplier growth per ms
  var MINES_SIZE = 25;            // 5x5 grid

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.balance === "number" && isFinite(parsed.balance)) {
          return {
            balance: Math.max(0, parsed.balance),
            muted: !!parsed.muted,
            spacemanHistory: Array.isArray(parsed.spacemanHistory) ? parsed.spacemanHistory : [],
            minesHistory: Array.isArray(parsed.minesHistory) ? parsed.minesHistory : []
          };
        }
      }
    } catch (e) { /* corrupted or unavailable storage — fall back to defaults */ }
    return { balance: 1000, muted: false, spacemanHistory: [], minesHistory: [] };
  }

  var state = loadState();

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  function formatCredits(n) {
    var v = Math.round(n);
    if (!isFinite(v)) v = 0;
    return v.toLocaleString("en-US");
  }

  function renderBalance() {
    document.getElementById("balance-amount").textContent = formatCredits(state.balance);
  }

  function deductBalance(amount) {
    state.balance = Math.max(0, state.balance - amount);
    renderBalance();
    saveState();
  }

  function addBalance(amount) {
    state.balance = state.balance + Math.max(0, amount);
    renderBalance();
    saveState();
  }

  /* --------------------------------------------------------------- *
   *  Sound (Web Audio, lazily created on first user gesture)
   * --------------------------------------------------------------- */
  var audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { audioCtx = null; }
    }
    return audioCtx;
  }
  function playTone(freq, duration, type, gainVal) {
    if (state.muted) return;
    var ctx = ensureAudio();
    if (!ctx) return;
    try {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      var g = gainVal || 0.07;
      var now = ctx.currentTime;
      gain.gain.setValueAtTime(g, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    } catch (e) { /* ignore audio failures */ }
  }
  function playLaunchSound() { playTone(220, 0.18, "square", 0.05); }
  function playBlip() { playTone(660, 0.09, "sine", 0.045); }
  function playWinSound() { playTone(523, 0.12, "sine", 0.06); setTimeout(function () { playTone(784, 0.18, "sine", 0.06); }, 90); }
  function playCrashSound() { playTone(150, 0.4, "sawtooth", 0.08); }

  /* --------------------------------------------------------------- *
   *  Shared bet controls
   * --------------------------------------------------------------- */
  function readBetValue(inputId) {
    var input = document.getElementById(inputId);
    var v = parseInt(input.value, 10);
    if (!isFinite(v) || isNaN(v)) v = 0;
    return v;
  }

  function setHint(hintId, message, isError) {
    var el = document.getElementById(hintId);
    el.textContent = message || "";
    el.className = "hint" + (isError ? " is-error" : "");
  }

  function validateBet(inputId, hintId) {
    var bet = readBetValue(inputId);
    if (bet <= 0) { setHint(hintId, "Enter a bet of at least 1 credit.", true); return null; }
    if (bet > state.balance) { setHint(hintId, "Not enough credits for that bet.", true); return null; }
    setHint(hintId, "", false);
    return bet;
  }

  function wireStepper(btn) {
    btn.addEventListener("click", function () {
      var input = document.getElementById(btn.dataset.target);
      if (input.disabled) return;
      var v = parseInt(input.value, 10);
      if (!isFinite(v) || isNaN(v)) v = 0;
      v += btn.dataset.step === "up" ? 5 : -5;
      v = Math.max(1, v);
      input.value = v;
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll(".step-btn"), wireStepper);

  Array.prototype.forEach.call(document.querySelectorAll(".quick-bets"), function (group) {
    var targetId = group.dataset.target;
    Array.prototype.forEach.call(group.querySelectorAll("button"), function (btn) {
      btn.addEventListener("click", function () {
        var input = document.getElementById(targetId);
        if (input.disabled) return;
        if (btn.dataset.bet === "max") {
          input.value = Math.max(1, Math.floor(state.balance) || 1);
        } else {
          input.value = btn.dataset.bet;
        }
      });
    });
  });

  /* --------------------------------------------------------------- *
   *  History chips
   * --------------------------------------------------------------- */
  function pushHistory(game, mult, won) {
    var arr = game === "spaceman" ? state.spacemanHistory : state.minesHistory;
    arr.unshift({ mult: Math.round(mult * 100) / 100, won: !!won });
    if (arr.length > 15) arr.length = 15;
    saveState();
    renderHistory(game);
  }

  function renderHistory(game) {
    var arr = game === "spaceman" ? state.spacemanHistory : state.minesHistory;
    var container = document.getElementById(game === "spaceman" ? "spaceman-history" : "mines-history");
    container.innerHTML = "";
    arr.forEach(function (item) {
      var chip = document.createElement("span");
      chip.className = "history-chip " + (item.won ? "win" : "loss");
      chip.textContent = item.mult.toFixed(2) + "x";
      container.appendChild(chip);
    });
  }

  /* --------------------------------------------------------------- *
   *  Tabs
   * --------------------------------------------------------------- */
  var tabs = document.querySelectorAll(".tab-btn");

  function updateTabAvailability() {
    var busy = spaceman.phase === "running" || mines.phase === "playing";
    Array.prototype.forEach.call(tabs, function (t) {
      if (!t.classList.contains("is-active")) {
        t.disabled = busy;
        t.style.opacity = busy ? "0.4" : "";
        t.style.cursor = busy ? "not-allowed" : "";
      }
    });
  }

  function switchTab(target) {
    Array.prototype.forEach.call(tabs, function (t) {
      var active = t.dataset.game === target;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", active ? "true" : "false");
    });
    var spacemanPanel = document.getElementById("game-spaceman");
    var minesPanel = document.getElementById("game-mines");
    spacemanPanel.hidden = target !== "spaceman";
    spacemanPanel.classList.toggle("is-active", target === "spaceman");
    minesPanel.hidden = target !== "mines";
    minesPanel.classList.toggle("is-active", target === "mines");
    if (target === "spaceman") {
      resizeCanvas();
      initStars();
    }
  }

  Array.prototype.forEach.call(tabs, function (tab) {
    tab.addEventListener("click", function () {
      if (tab.disabled) return;
      switchTab(tab.dataset.game);
    });
  });

  /* --------------------------------------------------------------- *
   *  SPACEMAN — crash game
   * --------------------------------------------------------------- */
  var canvas = document.getElementById("spaceman-canvas");
  var ctx = canvas.getContext("2d");
  var stars = [];

  var spaceman = {
    phase: "idle",         // idle | running | crashed | cashed
    bet: 0,
    startTime: 0,
    multiplier: 1,
    finalElapsed: 0,
    crashPoint: 0,
    autoCashout: null
  };

  function resizeCanvas() {
    var rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initStars() {
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    stars = [];
    var count = Math.max(24, Math.floor((rect.width * rect.height) / 8000));
    for (var i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * rect.width,
        y: Math.random() * rect.height,
        r: Math.random() * 1.4 + 0.3,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 1.5
      });
    }
  }

  function generateCrashPoint() {
    var houseEdge = 0.04;
    if (Math.random() < houseEdge) return 1.00;
    var r = Math.random();
    var raw = (1 - houseEdge) / (1 - r);
    var point = Math.round(raw * 100) / 100;
    return Math.min(Math.max(point, 1.01), 250);
  }

  function drawStarsLayer(ts, rect) {
    ctx.fillStyle = "#ffffff";
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = 0.35 + 0.55 * Math.abs(Math.sin(ts * 0.001 * s.speed + s.phase));
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawRocketAt(x, y, angleDeg, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.translate(x, y);
    ctx.rotate(((angleDeg + 45) * Math.PI) / 180);
    ctx.font = "26px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🚀", 0, 0);
    ctx.restore();
  }

  function drawSpacemanFrame(ts) {
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    ctx.clearRect(0, 0, rect.width, rect.height);
    drawStarsLayer(ts, rect);

    if (spaceman.phase === "idle") {
      drawRocketAt(rect.width * 0.14, rect.height * 0.84, -25, 1);
      return;
    }

    var elapsed = spaceman.finalElapsed || 0;
    var mult = spaceman.multiplier || 1;
    var yMax = Math.max(mult * 1.35, 2);
    var xMax = Math.max(elapsed * 1.15, 4000);
    var padL = rect.width * 0.10, padR = rect.width * 0.08;
    var padT = rect.height * 0.20, padB = rect.height * 0.12;
    var plotW = rect.width - padL - padR;
    var plotH = rect.height - padT - padB;

    function mapPoint(t, m) {
      var x = padL + (t / xMax) * plotW;
      var y = (rect.height - padB) - ((m - 1) / (yMax - 1)) * plotH;
      return [x, y];
    }

    var steps = 60;
    var pts = [];
    for (var i = 0; i <= steps; i++) {
      var t = elapsed * (i / steps);
      var m = Math.min(Math.exp(GROWTH_RATE * t), mult);
      pts.push(mapPoint(t, m));
    }

    var strokeColor = spaceman.phase === "crashed" ? "rgba(255,61,127,0.9)" : "rgba(76,243,255,0.9)";
    var glowColor = spaceman.phase === "crashed" ? "rgba(255,61,127,0.55)" : "rgba(76,243,255,0.55)";

    ctx.beginPath();
    pts.forEach(function (p, idx) { idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])});
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = strokeColor;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 14;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    var last = pts[pts.length - 1];
    var fillPath = pts.slice();
    ctx.beginPath();
    fillPath.forEach(function (p, idx) { idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])});
    ctx.lineTo(last[0], rect.height - padB);
    ctx.lineTo(padL, rect.height - padB);
    ctx.closePath();
    var grad = ctx.createLinearGradient(0, padT, 0, rect.height - padB);
    grad.addColorStop(0, spaceman.phase === "crashed" ? "rgba(255,61,127,0.18)" : "rgba(76,243,255,0.16)");
    grad.addColorStop(1, "rgba(76,243,255,0)");
    ctx.fillStyle = grad;
    ctx.fill();

    var prev = pts[pts.length - 2] || [last[0] - 10, last[1] + 10];
    var angle = Math.atan2(last[1] - prev[1], last[0] - prev[0]) * (180 / Math.PI);
    drawRocketAt(last[0], last[1], angle, spaceman.phase === "crashed" ? 0.85 : 1);
  }

  function updateSpacemanReadout() {
    var el = document.getElementById("spaceman-mult");
    el.innerHTML = spaceman.multiplier.toFixed(2) + "<small>x</small>";
    el.className = "mult-value is-winning";
    document.getElementById("spaceman-status").textContent = "Ascending — cash out any time";
    var btn = document.getElementById("spaceman-action");
    btn.textContent = "Cash out — " + formatCredits(Math.round(spaceman.bet * spaceman.multiplier)) + " credits";
  }

  function launchSpaceman() {
    if (spaceman.phase !== "idle") return;
    var bet = validateBet("spaceman-bet", "spaceman-hint");
    if (bet === null) return;

    var autoRaw = document.getElementById("spaceman-auto").value;
    var autoVal = null;
    if (autoRaw !== "") {
      var parsedAuto = parseFloat(autoRaw);
      if (isFinite(parsedAuto) && parsedAuto > 1) autoVal = parsedAuto;
    }

    deductBalance(bet);
    spaceman.bet = bet;
    spaceman.autoCashout = autoVal;
    spaceman.crashPoint = generateCrashPoint();
    spaceman.phase = "running";
    spaceman.startTime = performance.now();
    spaceman.multiplier = 1;
    spaceman.finalElapsed = 0;

    document.getElementById("spaceman-bet").disabled = true;
    document.getElementById("spaceman-auto").disabled = true;
    var btn = document.getElementById("spaceman-action");
    btn.textContent = "Cash out — " + formatCredits(bet) + " credits";
    btn.classList.add("is-live");
    btn.classList.remove("is-danger");
    btn.disabled = false;
    document.getElementById("spaceman-status").textContent = "Ascending…";
    setHint("spaceman-hint", "", false);
    playLaunchSound();
    updateTabAvailability();
  }

  function triggerCrash() {
    if (spaceman.phase !== "running") return;
    spaceman.phase = "crashed";
    pushHistory("spaceman", spaceman.multiplier, false);

    var el = document.getElementById("spaceman-mult");
    el.innerHTML = spaceman.multiplier.toFixed(2) + "<small>x</small>";
    el.className = "mult-value is-crashed";
    document.getElementById("spaceman-status").textContent = "Crashed at " + spaceman.multiplier.toFixed(2) + "x — bet lost";

    var btn = document.getElementById("spaceman-action");
    btn.textContent = "Crashed";
    btn.disabled = true;
    btn.classList.remove("is-live");
    btn.classList.add("is-danger");

    playCrashSound();
    var flash = document.getElementById("spaceman-flash");
    flash.classList.remove("is-active");
    void flash.offsetWidth;
    flash.classList.add("is-active");

    var stage = document.querySelector("#game-spaceman .game-stage");
    stage.classList.remove("is-shaking");
    void stage.offsetWidth;
    stage.classList.add("is-shaking");

    setTimeout(resetSpacemanRound, 1800);
  }

  function triggerCashout(auto) {
    if (spaceman.phase !== "running") return;
    spaceman.phase = "cashed";
    var winnings = Math.round(spaceman.bet * spaceman.multiplier);
    addBalance(winnings);
    pushHistory("spaceman", spaceman.multiplier, true);

    var el = document.getElementById("spaceman-mult");
    el.innerHTML = spaceman.multiplier.toFixed(2) + "<small>x</small>";
    el.className = "mult-value is-cashed";
    document.getElementById("spaceman-status").textContent =
      (auto ? "Auto cashed out for " : "Cashed out for ") + formatCredits(winnings) + " credits";

    var btn = document.getElementById("spaceman-action");
    btn.textContent = "Cashed out";
    btn.disabled = true;
    btn.classList.remove("is-live");

    playWinSound();
    setTimeout(resetSpacemanRound, 1800);
  }

  function resetSpacemanRound() {
    spaceman.phase = "idle";
    spaceman.multiplier = 1;
    spaceman.finalElapsed = 0;
    spaceman.autoCashout = null;

    var el = document.getElementById("spaceman-mult");
    el.innerHTML = "1.00<small>x</small>";
    el.className = "mult-value";
    document.getElementById("spaceman-status").textContent = "Set a bet and launch when ready";
    document.getElementById("spaceman-auto").value = "";
    document.getElementById("spaceman-auto").disabled = false;
    document.getElementById("spaceman-bet").disabled = false;

    var btn = document.getElementById("spaceman-action");
    btn.textContent = "Launch 🚀";
    btn.disabled = false;
    btn.classList.remove("is-live", "is-danger");

    updateTabAvailability();
  }

  document.getElementById("spaceman-action").addEventListener("click", function () {
    if (spaceman.phase === "idle") launchSpaceman();
    else if (spaceman.phase === "running") triggerCashout(false);
  });

  function spacemanTick(ts) {
    if (spaceman.phase === "running") {
      var elapsed = ts - spaceman.startTime;
      var mult = Math.exp(GROWTH_RATE * elapsed);
      spaceman.finalElapsed = elapsed;
      if (mult >= spaceman.crashPoint) {
        spaceman.multiplier = spaceman.crashPoint;
        triggerCrash();
      } else {
        spaceman.multiplier = mult;
        updateSpacemanReadout();
        if (spaceman.autoCashout && mult >= spaceman.autoCashout) {
          triggerCashout(true);
        }
      }
    }
    drawSpacemanFrame(ts);
    requestAnimationFrame(spacemanTick);
  }

  window.addEventListener("resize", function () {
    if (canvas.offsetParent !== null) {
      resizeCanvas();
      initStars();
    }
  });

  /* --------------------------------------------------------------- *
   *  ASTEROID FIELD — mines game
   * --------------------------------------------------------------- */
  var mines = {
    phase: "idle",     // idle | playing | resolved
    bet: 0,
    mineCount: 3,
    mineSet: new Set(),
    revealedSafe: 0,
    currentMultiplier: 1,
    tiles: []
  };

  function computeMinesMultiplier(k, m) {
    var n = MINES_SIZE, houseEdge = 0.96, mult = 1;
    for (var i = 0; i < k; i++) mult *= (n - i) / (n - m - i);
    return mult * houseEdge;
  }

  function generateMineSet(count) {
    var set = new Set();
    while (set.size < count) set.add(Math.floor(Math.random() * MINES_SIZE));
    return set;
  }

  function buildMinesGrid() {
    var grid = document.getElementById("mines-grid");
    grid.innerHTML = "";
    mines.tiles = [];
    for (var i = 0; i < MINES_SIZE; i++) {
      (function (index) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mine-tile";
        btn.disabled = true;
        btn.setAttribute("aria-label", "Field tile " + (index + 1));
        btn.addEventListener("click", function () { handleTileClick(index); });
        grid.appendChild(btn);
        mines.tiles.push(btn);
      })(i);
    }
  }

  function setMinesStatus(text) {
    document.getElementById("mines-status").textContent = text;
  }

  function updateMinesActionButton() {
    var btn = document.getElementById("mines-action");
    if (mines.phase === "idle") {
      btn.textContent = "Start scan 🔭";
      btn.disabled = false;
      btn.classList.remove("is-live", "is-danger");
    } else if (mines.phase === "playing") {
      if (mines.revealedSafe > 0) {
        btn.textContent = "Cash out — " + formatCredits(Math.round(mines.bet * mines.currentMultiplier)) + " credits";
        btn.disabled = false;
        btn.classList.add("is-live");
      } else {
        btn.textContent = "Reveal a tile to enable cash out";
        btn.disabled = true;
      }
    } else {
      btn.disabled = true;
    }
  }

  function updateMinesReadout() {
    document.getElementById("mines-mult").innerHTML = mines.currentMultiplier.toFixed(2) + "<small>x</small>";
    var preview = document.getElementById("mines-preview");
    preview.hidden = false;
    document.getElementById("mines-preview-amount").textContent = formatCredits(Math.round(mines.bet * mines.currentMultiplier));
    setMinesStatus(mines.revealedSafe + " safe tile" + (mines.revealedSafe === 1 ? "" : "s") + " revealed — cash out any time");
    updateMinesActionButton();
  }

  function startMinesScan() {
    if (mines.phase !== "idle") return;
    var bet = validateBet("mines-bet", "mines-hint");
    if (bet === null) return;

    var mineCount = parseInt(document.getElementById("mines-count").value, 10);
    if (!isFinite(mineCount) || mineCount < 1) mineCount = 3;

    deductBalance(bet);
    mines.bet = bet;
    mines.mineCount = mineCount;
    mines.mineSet = generateMineSet(mineCount);
    mines.revealedSafe = 0;
    mines.currentMultiplier = 1;
    mines.phase = "playing";

    buildMinesGrid();
    mines.tiles.forEach(function (t) { t.disabled = false; });

    document.getElementById("mines-bet").disabled = true;
    document.getElementById("mines-count").disabled = true;
    document.getElementById("mines-preview").hidden = true;
    document.getElementById("mines-mult").innerHTML = "1.00<small>x</small>";
    setMinesStatus("Scanning… tap a tile to reveal it");
    setHint("mines-hint", "", false);
    updateMinesActionButton();
    updateTabAvailability();
  }

  function handleTileClick(i) {
    if (mines.phase !== "playing") return;
    var tile = mines.tiles[i];
    if (!tile || tile.disabled) return;
    tile.disabled = true;

    if (mines.mineSet.has(i)) {
      tile.classList.add("is-mine");
      tile.textContent = "💥";
      endMinesRound(false, false);
    } else {
      tile.classList.add("is-safe");
      tile.textContent = "⭐";
      mines.revealedSafe++;
      mines.currentMultiplier = computeMinesMultiplier(mines.revealedSafe, mines.mineCount);
      updateMinesReadout();
      playBlip();
      if (mines.revealedSafe === MINES_SIZE - mines.mineCount) {
        endMinesRound(true, true);
      }
    }
  }

  function endMinesRound(won, isFullClear) {
    mines.phase = "resolved";
    mines.tiles.forEach(function (t, i) {
      t.disabled = true;
      if (mines.mineSet.has(i) && !t.classList.contains("is-mine")) {
        t.classList.add("is-mine-revealed");
        t.textContent = "☄️";
      }
    });

    if (won) {
      var winnings = Math.round(mines.bet * mines.currentMultiplier);
      addBalance(winnings);
      setMinesStatus((isFullClear ? "Field fully cleared! +" : "Cashed out +") + formatCredits(winnings) + " credits");
      playWinSound();
      pushHistory("mines", mines.currentMultiplier, true);
    } else {
      setMinesStatus("Asteroid hit — round lost");
      playCrashSound();
      pushHistory("mines", mines.currentMultiplier, false);
    }

    document.getElementById("mines-preview").hidden = true;
    updateMinesActionButton();
    setTimeout(resetMinesRound, 1800);
  }

  function resetMinesRound() {
    mines.phase = "idle";
    mines.revealedSafe = 0;
    mines.currentMultiplier = 1;
    buildMinesGrid();
    document.getElementById("mines-bet").disabled = false;
    document.getElementById("mines-count").disabled = false;
    document.getElementById("mines-preview").hidden = true;
    document.getElementById("mines-mult").innerHTML = "1.00<small>x</small>";
    setMinesStatus("Choose asteroids and start the scan");
    updateMinesActionButton();
    updateTabAvailability();
  }

  document.getElementById("mines-action").addEventListener("click", function () {
    if (mines.phase === "idle") startMinesScan();
    else if (mines.phase === "playing" && mines.revealedSafe > 0) endMinesRound(true, false);
  });

  /* --------------------------------------------------------------- *
   *  Mute + reset credits
   * --------------------------------------------------------------- */
  var muteBtn = document.getElementById("btn-mute");
  var muteIcon = document.getElementById("mute-icon");
  function refreshMuteIcon() {
    muteIcon.textContent = state.muted ? "🔇" : "🔊";
    muteBtn.setAttribute("aria-pressed", state.muted ? "true" : "false");
  }
  muteBtn.addEventListener("click", function () {
    state.muted = !state.muted;
    refreshMuteIcon();
    saveState();
  });

  document.getElementById("btn-reset-credits").addEventListener("click", function () {
    if (spaceman.phase === "running" || mines.phase === "playing") return;
    var ok = window.confirm("Reset your credit balance back to 1,000? This can't be undone.");
    if (ok) {
      state.balance = 1000;
      renderBalance();
      saveState();
    }
  });

  /* --------------------------------------------------------------- *
   *  Init
   * --------------------------------------------------------------- */
  renderBalance();
  refreshMuteIcon();
  renderHistory("spaceman");
  renderHistory("mines");
  buildMinesGrid();
  updateMinesActionButton();
  resizeCanvas();
  initStars();
  updateTabAvailability();
  requestAnimationFrame(spacemanTick);

})();