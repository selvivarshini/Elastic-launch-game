(() => {
  'use strict';

  // Logical simulation dimensions (single-screen pegboard)
  const W = 960;
  const H = 540;
  const BOARD = { x: 20, y: 20, w: 920, h: 500 };

  // Physics constants (shared between simulation and trajectory preview)
  const FIXED_DT = 1 / 240;
  const GRAVITY = 680;
  const AIR_DRAG = 0.14;
  const MARBLE_R = 13;
  const MAX_PULL = 115;
  const MIN_PULL = 16;
  const LAUNCH_POWER = 6.9;
  const MAX_SPEED = 1180;
  const WALL_RESTITUTION = 0.56;
  const BLOCK_RESTITUTION = 0.58;
  const GLASS_BREAK_SPEED = 175;
  const GROUND_FRICTION = 0.94;
  const STORAGE_KEY = 'loomshot_g0408_v1';
  const REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // DOM References
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const startOverlay = document.getElementById('startOverlay');
  const clearOverlay = document.getElementById('clearOverlay');
  const failOverlay = document.getElementById('failOverlay');
  const victoryOverlay = document.getElementById('victoryOverlay');

  const startBtn = document.getElementById('startBtn');
  const nextStageBtn = document.getElementById('nextStageBtn');
  const replayStageBtn = document.getElementById('replayStageBtn');
  const retryBtn = document.getElementById('retryBtn');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const restartBtn = document.getElementById('restartBtn');
  const skipShotBtn = document.getElementById('skipShotBtn');
  const muteBtn = document.getElementById('muteBtn');
  const soundOnIcon = document.getElementById('soundOnIcon');
  const soundOffIcon = document.getElementById('soundOffIcon');

  const levelNumEl = document.getElementById('levelNum');
  const levelTitleEl = document.getElementById('levelTitle');
  const shotPipsEl = document.getElementById('shotPips');
  const targetCountEl = document.getElementById('targetCount');
  const timeValEl = document.getElementById('timeVal');
  const scoreValEl = document.getElementById('scoreVal');
  const stageSelectRow = document.getElementById('stageSelectRow');
  const statusReadout = document.getElementById('statusReadout');

  const clearStarsEl = document.getElementById('clearStars');
  const clearBadgeEl = document.getElementById('clearBadge');
  const clearTitleEl = document.getElementById('clearTitle');
  const clearStageScoreEl = document.getElementById('clearStageScore');
  const clearSpareBonusEl = document.getElementById('clearSpareBonus');
  const clearTotalScoreEl = document.getElementById('clearTotalScore');
  const failDetailEl = document.getElementById('failDetail');
  const victoryStarsEl = document.getElementById('victoryStars');
  const victoryScoreEl = document.getElementById('victoryScore');
  const victoryBestEl = document.getElementById('victoryBest');

  // Synthesized Web Audio sound engine (zero external assets)
  const audio = {
    ctx: null,
    muted: false,
    lastStretchStep: 0,
    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },
    setMuted(flag) {
      this.muted = flag;
      muteBtn.setAttribute('aria-pressed', String(flag));
      soundOnIcon.hidden = flag;
      soundOffIcon.hidden = !flag;
    },
    playStretchTick(norm) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110 + norm * 130, now);
      osc.frequency.exponentialRampToValueAtTime(75 + norm * 90, now + 0.04);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    },
    playTwang(powerNorm, pitchBase = 140) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600 + powerNorm * 1400, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.28);

      const f0 = pitchBase * (0.85 + powerNorm * 0.65);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0 * 1.18, now);
      osc.frequency.exponentialRampToValueAtTime(f0, now + 0.09);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(f0 * 2.02, now);
      osc2.frequency.exponentialRampToValueAtTime(f0 * 1.98, now + 0.16);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11 + powerNorm * 0.08, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.31);
      osc2.stop(now + 0.31);
    },
    playKnock(intensity = 0.5) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190 + intensity * 120, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.075);
      gain.gain.setValueAtTime(Math.min(0.16, 0.04 + intensity * 0.11), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    },
    playGlass(breakIt = true) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const freqs = breakIt ? [1180, 1690, 2240, 2910] : [1320, 1890];
      freqs.forEach((f, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f + Math.random() * 140, now + idx * 0.012);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.16 + idx * 0.02);
        gain.gain.setValueAtTime(breakIt ? 0.05 : 0.03, now + idx * 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18 + idx * 0.025);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + idx * 0.012);
        osc.stop(now + 0.22 + idx * 0.025);
      });
    },
    playBell(isGold = false, combo = 1) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const base = (isGold ? 698.46 : 523.25) * Math.pow(1.07, Math.min(combo - 1, 7));
      const ratios = [1, 2.0, 2.756];
      ratios.forEach((r, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(base * r, now);
        const vol = (isGold ? 0.13 : 0.1) / (i + 1.1);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (isGold ? 0.85 : 0.55) / (i * 0.5 + 1));
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.9);
      });
    },
    playWarning() {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.14);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    },
    playStageClear() {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.085;
        osc.frequency.setValueAtTime(n, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    }
  };

  // Persistence (best score & stage stars)
  function loadProgress() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { bestScore: 0, stars: [0, 0, 0, 0, 0, 0] };
      const data = JSON.parse(raw);
      return {
        bestScore: Number(data.bestScore) || 0,
        stars: Array.isArray(data.stars) ? data.stars.slice(0, 6).map((v) => Math.max(0, Math.min(3, Number(v) || 0))) : [0, 0, 0, 0, 0, 0]
      };
    } catch {
      return { bestScore: 0, stars: [0, 0, 0, 0, 0, 0] };
    }
  }

  function saveProgress() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  const progress = loadProgress();

  // Handcrafted single-screen levels (960x540 playfield)
  const LEVELS = [
    {
      name: 'First Twang',
      shots: 4,
      anchor: { x: 158, y: 338 },
      targets: [
        { x: 460, y: 355, r: 20, gold: false },
        { x: 668, y: 292, r: 20, gold: false },
        { x: 796, y: 356, r: 22, gold: true }
      ],
      blocks: [
        { x: 460, y: 416, w: 118, h: 20, angle: 0, kind: 'walnut' },
        { x: 604, y: 418, w: 22, h: 120, angle: 0, kind: 'walnut' },
        { x: 796, y: 420, w: 105, h: 20, angle: 0, kind: 'walnut' }
      ],
      bands: [
        { x1: 585, y1: 118, x2: 745, y2: 156, restitution: 1.09, color: '#d97b29', thick: 7 }
      ],
      glass: [],
      bumpers: [],
      movers: []
    },
    {
      name: 'Bank Shot',
      shots: 5,
      anchor: { x: 154, y: 358 },
      targets: [
        { x: 650, y: 410, r: 20, gold: false },
        { x: 742, y: 360, r: 20, gold: false },
        { x: 826, y: 412, r: 22, gold: true }
      ],
      blocks: [
        { x: 480, y: 378, w: 26, h: 175, angle: 0, kind: 'walnut' },
        { x: 650, y: 456, w: 92, h: 18, angle: 0, kind: 'walnut' },
        { x: 826, y: 456, w: 92, h: 18, angle: 0, kind: 'walnut' }
      ],
      bands: [
        { x1: 406, y1: 108, x2: 630, y2: 100, restitution: 1.11, color: '#d97b29', thick: 7 },
        { x1: 852, y1: 140, x2: 886, y2: 310, restitution: 1.08, color: '#1d7874', thick: 7 }
      ],
      glass: [],
      bumpers: [
        { x: 562, y: 250, r: 21 }
      ],
      movers: [
        { cx: 562, cy: 345, w: 84, h: 18, axisX: 0, axisY: 1, range: 42, speed: 1.35, phase: 0 }
      ]
    },
    {
      name: 'Twin Strings',
      shots: 5,
      anchor: { x: 150, y: 342 },
      targets: [
        { x: 446, y: 164, r: 19, gold: false },
        { x: 656, y: 234, r: 19, gold: false },
        { x: 776, y: 306, r: 19, gold: false },
        { x: 832, y: 170, r: 22, gold: true }
      ],
      blocks: [
        { x: 446, y: 290, w: 128, h: 20, angle: 0, kind: 'walnut' },
        { x: 656, y: 374, w: 24, h: 140, angle: 0, kind: 'walnut' }
      ],
      bands: [
        { x1: 372, y1: 440, x2: 578, y2: 412, restitution: 1.16, color: '#1d7874', thick: 7 },
        { x1: 586, y1: 92, x2: 784, y2: 100, restitution: 1.1, color: '#d97b29', thick: 7 },
        { x1: 742, y1: 444, x2: 886, y2: 360, restitution: 1.14, color: '#c84b31', thick: 7 }
      ],
      glass: [
        { x: 556, y: 222, w: 12, h: 100, angle: 0 }
      ],
      bumpers: [],
      movers: []
    },
    {
      name: 'Glass Bridge',
      shots: 5,
      anchor: { x: 150, y: 338 },
      targets: [
        { x: 526, y: 372, r: 19, gold: false },
        { x: 664, y: 266, r: 19, gold: false },
        { x: 810, y: 238, r: 22, gold: true },
        { x: 792, y: 400, r: 19, gold: false }
      ],
      blocks: [
        { x: 526, y: 428, w: 96, h: 18, angle: 0, kind: 'walnut' },
        { x: 664, y: 322, w: 104, h: 18, angle: 0, kind: 'walnut' },
        { x: 806, y: 298, w: 100, h: 18, angle: 0, kind: 'walnut' },
        { x: 398, y: 182, w: 120, h: 18, angle: 0.42, kind: 'steel' }
      ],
      bands: [
        { x1: 566, y1: 88, x2: 810, y2: 108, restitution: 1.12, color: '#d97b29', thick: 7 }
      ],
      glass: [
        { x: 450, y: 358, w: 12, h: 124, angle: 0 },
        { x: 720, y: 210, w: 12, h: 120, angle: 0 },
        { x: 706, y: 408, w: 12, h: 100, angle: 0 }
      ],
      bumpers: [
        { x: 604, y: 186, r: 20 }
      ],
      movers: []
    },
    {
      name: 'Tension Loom',
      shots: 6,
      anchor: { x: 146, y: 354 },
      targets: [
        { x: 468, y: 140, r: 18, gold: false },
        { x: 648, y: 155, r: 18, gold: false },
        { x: 652, y: 398, r: 18, gold: false },
        { x: 826, y: 266, r: 20, gold: false },
        { x: 832, y: 136, r: 22, gold: true }
      ],
      blocks: [
        { x: 648, y: 274, w: 62, h: 62, angle: Math.PI / 4, kind: 'walnut' }
      ],
      bands: [
        { x1: 360, y1: 440, x2: 544, y2: 448, restitution: 1.17, color: '#1d7874', thick: 7 },
        { x1: 446, y1: 250, x2: 552, y2: 206, restitution: 1.13, color: '#d97b29', thick: 7 },
        { x1: 742, y1: 448, x2: 896, y2: 362, restitution: 1.18, color: '#c84b31', thick: 7 },
        { x1: 736, y1: 190, x2: 874, y2: 210, restitution: 1.09, color: '#1d7874', thick: 6 }
      ],
      glass: [
        { x: 768, y: 124, w: 12, h: 92, angle: 0.2 }
      ],
      bumpers: [
        { x: 548, y: 350, r: 18 },
        { x: 746, y: 298, r: 18 }
      ],
      movers: []
    },
    {
      name: 'Grandmaster Gate',
      shots: 6,
      anchor: { x: 142, y: 370 },
      targets: [
        { x: 450, y: 146, r: 18, gold: false },
        { x: 618, y: 214, r: 18, gold: false },
        { x: 712, y: 400, r: 18, gold: false },
        { x: 826, y: 358, r: 18, gold: false },
        { x: 826, y: 234, r: 19, gold: false },
        { x: 844, y: 120, r: 22, gold: true }
      ],
      blocks: [
        { x: 416, y: 386, w: 24, h: 132, angle: 0, kind: 'walnut' },
        { x: 596, y: 112, w: 128, h: 18, angle: 0.28, kind: 'steel' },
        { x: 762, y: 290, w: 20, h: 124, angle: 0, kind: 'walnut' }
      ],
      bands: [
        { x1: 300, y1: 460, x2: 506, y2: 472, restitution: 1.18, color: '#1d7874', thick: 7 },
        { x1: 510, y1: 338, x2: 646, y2: 310, restitution: 1.14, color: '#d97b29', thick: 7 },
        { x1: 848, y1: 448, x2: 904, y2: 298, restitution: 1.14, color: '#c84b31', thick: 7 },
        { x1: 682, y1: 92, x2: 826, y2: 74, restitution: 1.12, color: '#d97b29', thick: 7 }
      ],
      glass: [
        { x: 548, y: 214, w: 12, h: 104, angle: 0 },
        { x: 780, y: 132, w: 12, h: 96, angle: 0 }
      ],
      bumpers: [
        { x: 484, y: 246, r: 19 },
        { x: 668, y: 162, r: 17 }
      ],
      movers: [
        { cx: 612, cy: 400, w: 96, h: 18, axisX: 0, axisY: 1, range: 54, speed: 1.65, phase: 0 }
      ]
    }
  ];

  // Separate per-level rule constraints (applied only to specified stage index)
  const LEVEL_RULES = {
    1: {
      id: 'bank-required',
      requireBandBounceForGold: true,
      label: 'Bank off a ribbon to ring the gold bell'
    }
  };

  function getActiveRule() {
    return LEVEL_RULES[state.levelIdx] || null;
  }

  // Runtime state
  const state = {
    mode: 'title', // 'title' | 'playing' | 'clear' | 'fail' | 'victory'
    levelIdx: 0,
    score: 0,
    stageScore: 0,
    shotsLeft: 4,
    totalShots: 4,
    dragging: false,
    pointerId: null,
    heldKeys: new Set(),
    pullVec: { x: 0, y: 0 }, // vector from anchor to marble
    cancelArmed: false,
    anchor: { x: 185, y: 425 },
    slingshotTwang: { amp: 0, vel: 0, dirX: 1, dirY: 0 },
    marble: null,
    lastTrail: [],
    currentTrail: [],
    trailTimer: 0,
    shotCombo: 0,
    stillTime: 0,
    flightTime: 0,
    clearDelay: -1,
    hitstop: 0,
    shake: 0,
    time: 0,
    elapsedTime: 0,
    firstHintDone: false,
    targets: [],
    blocks: [],
    bands: [],
    glass: [],
    bumpers: [],
    movers: [],
    particles: [],
    rings: [],
    popups: [],
    motes: []
  };

  // Ambient floating linen dust motes
  for (let i = 0; i < 24; i++) {
    state.motes.push({
      x: BOARD.x + Math.random() * BOARD.w,
      y: BOARD.y + Math.random() * BOARD.h,
      r: 1.1 + Math.random() * 1.9,
      vx: 6 + Math.random() * 10,
      vy: -3 + Math.random() * 6,
      alpha: 0.14 + Math.random() * 0.22,
      phase: Math.random() * Math.PI * 2
    });
  }

  // Geometry / physics helpers
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function createMarble() {
    const reset = {
      x: state.anchor.x,
      y: state.anchor.y,
      vx: 0,
      vy: 0,
      r: MARBLE_R,
      spin: 0,
      state: 'idle'
    };
    return {
      ...reset,
      shape: 'circle',
      reset,
      launched: false,
      bandBounces: 0,
      lastBandIdx: -1,
      lastBandTime: -1,
      trailGlow: 0
    };
  }

  function loadLevel(idx, keepTotalScore = false) {
    const def = LEVELS[idx];
    state.levelIdx = idx;
    if (!keepTotalScore) {
      state.score = 0;
    }
    state.stageScore = 0;
    state.shotsLeft = def.shots;
    state.totalShots = def.shots;
    state.anchor = { x: def.anchor.x, y: def.anchor.y };
    state.dragging = false;
    state.pointerId = null;
    state.pullVec = { x: 0, y: 0 };
    state.cancelArmed = false;
    state.slingshotTwang = { amp: 0, vel: 0, dirX: 1, dirY: 0 };
    state.lastTrail = [];
    state.currentTrail = [];
    state.trailTimer = 0;
    state.shotCombo = 0;
    state.stillTime = 0;
    state.flightTime = 0;
    state.clearDelay = -1;
    state.hitstop = 0;
    state.shake = 0;
    state.elapsedTime = 0;
    state.firstHintDone = idx > 0;
    state.particles = [];
    state.rings = [];
    state.popups = [];

    state.targets = def.targets.map((t) => {
      const reset = { x: t.x, y: t.y, r: t.r, gold: !!t.gold, hit: false, state: 'idle' };
      return {
        ...reset,
        shape: 'circle',
        reset,
        hitAnim: 0,
        pulse: Math.random() * Math.PI * 2
      };
    });

    state.blocks = def.blocks.map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      angle: b.angle || 0,
      kind: b.kind || 'walnut',
      shape: 'rect'
    }));

    state.bands = def.bands.map((b) => {
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const len = Math.hypot(dx, dy);
      const reset = { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, amp: 0, vel: 0, hitFlash: 0, state: 'idle' };
      return {
        ...reset,
        shape: 'segment',
        reset,
        len,
        nx: -dy / len,
        ny: dx / len,
        restitution: b.restitution,
        color: b.color,
        thick: b.thick || 7
      };
    });

    state.glass = def.glass.map((g) => ({
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      angle: g.angle || 0,
      broken: false,
      cracked: false
    }));

    state.bumpers = def.bumpers.map((p) => ({
      x: p.x,
      y: p.y,
      r: p.r,
      hitFlash: 0
    }));

    state.movers = def.movers.map((m) => ({
      cx: m.cx,
      cy: m.cy,
      x: m.cx,
      y: m.cy,
      vx: 0,
      vy: 0,
      w: m.w,
      h: m.h,
      axisX: m.axisX,
      axisY: m.axisY,
      range: m.range,
      speed: m.speed,
      phase: m.phase || 0
    }));

    state.marble = createMarble();
    updateHUD();
    renderStageSelect();
  }

  function renderStageSelect() {
    stageSelectRow.innerHTML = '';
    LEVELS.forEach((_, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stage-pill';
      if (idx === state.levelIdx) btn.classList.add('active');
      if (progress.stars[idx] > 0) btn.classList.add('cleared');
      btn.textContent = String(idx + 1);
      btn.title = `Stage ${idx + 1}: ${LEVELS[idx].name}`;
      btn.addEventListener('click', () => {
        audio.unlock();
        loadLevel(idx, false);
        setOverlay('playing');
      });
      stageSelectRow.appendChild(btn);
    });
  }

  function updateHUD() {
    const def = LEVELS[state.levelIdx];
    levelNumEl.textContent = `${state.levelIdx + 1} / ${LEVELS.length}`;
    levelTitleEl.textContent = def.name;
    timeValEl.textContent = `${state.elapsedTime.toFixed(1)}s`;
    scoreValEl.textContent = String(state.score);

    const remaining = state.targets.filter((t) => !t.hit).length;
    targetCountEl.textContent = `${state.targets.length - remaining} / ${state.targets.length}`;

    shotPipsEl.innerHTML = '';
    for (let i = 0; i < state.totalShots; i++) {
      const pip = document.createElement('span');
      pip.className = i < state.shotsLeft ? 'shot-pip' : 'shot-pip used';
      shotPipsEl.appendChild(pip);
    }

    const marbleFlying = !!(state.marble && state.marble.launched && state.mode === 'playing' && state.clearDelay < 0);
    skipShotBtn.hidden = !marbleFlying;

    if (state.mode === 'title') {
      statusReadout.textContent = 'Ready to weave';
    } else if (state.dragging) {
      const pullMag = Math.hypot(state.pullVec.x, state.pullVec.y);
      const pct = Math.round((pullMag / MAX_PULL) * 100);
      statusReadout.textContent = state.cancelArmed ? 'Release to cancel' : `Tension ${pct}%`;
    } else if (marbleFlying) {
      statusReadout.textContent = state.marble.bandBounces > 0
        ? `In flight · Bank ×${Math.min(3, 1 + state.marble.bandBounces * 0.5).toFixed(1)}`
        : 'In flight';
    } else if (state.mode === 'playing') {
      const rule = getActiveRule();
      statusReadout.textContent = rule ? rule.label : 'Pull elastic band';
    } else if (state.mode === 'clear') {
      statusReadout.textContent = 'Stage Clear!';
    } else if (state.mode === 'victory') {
      statusReadout.textContent = 'All Stages Cleared!';
    } else {
      statusReadout.textContent = 'Out of marbles';
    }
  }

  function setOverlay(mode) {
    state.mode = mode;
    startOverlay.hidden = mode !== 'title';
    clearOverlay.hidden = mode !== 'clear';
    failOverlay.hidden = mode !== 'fail';
    victoryOverlay.hidden = mode !== 'victory';
    updateHUD();
  }

  function renderStars(container, count) {
    container.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const span = document.createElement('span');
      span.className = i < count ? 'star-icon lit' : 'star-icon';
      span.textContent = '★';
      container.appendChild(span);
    }
  }

  // Particle & juice helpers
  function spawnBurst(x, y, color, count, speedMin, speedMax, sizeMin = 2, sizeMax = 5, gravity = 320, life = 0.55) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        alpha: 1,
        life: life * (0.7 + Math.random() * 0.6),
        maxLife: life,
        gravity,
        shard: false
      });
    }
  }

  function spawnGlassShards(x, y, w, h, angle, dirX, dirY) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < 18; i++) {
      const ly = (Math.random() - 0.5) * h;
      const lx = (Math.random() - 0.5) * w;
      const px = x + lx * cos - ly * sin;
      const py = y + lx * sin + ly * cos;
      const spread = (Math.random() - 0.5) * 240;
      state.particles.push({
        x: px,
        y: py,
        vx: dirX * (120 + Math.random() * 240) + spread * 0.45,
        vy: dirY * (80 + Math.random() * 160) - 60 + (Math.random() - 0.5) * 210,
        r: 4 + Math.random() * 6,
        color: i % 2 === 0 ? '#f0a742' : '#fbe3b5',
        alpha: 0.92,
        life: 0.55 + Math.random() * 0.4,
        maxLife: 0.95,
        gravity: 680,
        shard: true,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 14
      });
    }
  }

  function spawnRing(x, y, color, maxR, duration = 0.42, lineWidth = 4) {
    state.rings.push({ x, y, r: 8, maxR, color, age: 0, duration, lineWidth });
  }

  function spawnPopup(x, y, text, color = '#2a211b', big = false) {
    state.popups.push({ x, y, vy: -46, text, color, age: 0, duration: big ? 1.15 : 0.85, big });
  }

  // Launch velocity from pull vector
  function computeLaunchVelocity(pullVec) {
    return {
      vx: -pullVec.x * LAUNCH_POWER,
      vy: -pullVec.y * LAUNCH_POWER
    };
  }

  // Accurate ballistic trajectory preview using the same Euler + drag step as simulation
  function computePreviewPoints(pullVec, count = 26) {
    const { vx: ivx, vy: ivy } = computeLaunchVelocity(pullVec);
    let x = state.anchor.x + pullVec.x;
    let y = state.anchor.y + pullVec.y;
    let vx = ivx;
    let vy = ivy;
    const pts = [];
    const stepDt = FIXED_DT;
    const sampleEvery = 7;
    const maxSteps = count * sampleEvery;

    for (let s = 1; s <= maxSteps; s++) {
      const drag = Math.exp(-AIR_DRAG * stepDt);
      vy += GRAVITY * stepDt;
      vx *= drag;
      vy *= drag;
      x += vx * stepDt;
      y += vy * stepDt;

      // Stop preview if hitting board edges
      if (x < BOARD.x + MARBLE_R || x > BOARD.x + BOARD.w - MARBLE_R || y < BOARD.y + MARBLE_R || y > BOARD.y + BOARD.h - MARBLE_R) {
        pts.push({ x: clamp(x, BOARD.x + MARBLE_R, BOARD.x + BOARD.w - MARBLE_R), y: clamp(y, BOARD.y + MARBLE_R, BOARD.y + BOARD.h - MARBLE_R), alpha: 0.25 });
        break;
      }

      if (s % sampleEvery === 0) {
        const idx = pts.length;
        const alpha = clamp(1 - idx / (count + 3), 0.14, 0.92);
        pts.push({ x, y, alpha });
      }
    }
    return pts;
  }

  // Collision helper: circle vs oriented rectangle (block/glass/mover)
  function collideCircleOBB(marble, rect, restitution, extraVx = 0, extraVy = 0) {
    const cos = Math.cos(-(rect.angle || 0));
    const sin = Math.sin(-(rect.angle || 0));
    const dx = marble.x - rect.x;
    const dy = marble.y - rect.y;

    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;

    const hw = rect.w * 0.5;
    const hh = rect.h * 0.5;
    const cx = clamp(lx, -hw, hw);
    const cy = clamp(ly, -hh, hh);

    const diffX = lx - cx;
    const diffY = ly - cy;
    const distSq = diffX * diffX + diffY * diffY;
    if (distSq >= marble.r * marble.r) return null;

    let dist = Math.sqrt(distSq);
    let lnx = 0;
    let lny = 0;
    let pen = 0;

    if (dist > 0.0001) {
      lnx = diffX / dist;
      lny = diffY / dist;
      pen = marble.r - dist;
    } else {
      const px = hw - Math.abs(lx);
      const py = hh - Math.abs(ly);
      if (px < py) {
        lnx = lx < 0 ? -1 : 1;
        lny = 0;
        pen = px + marble.r;
      } else {
        lnx = 0;
        lny = ly < 0 ? -1 : 1;
        pen = py + marble.r;
      }
    }

    const wCos = Math.cos(rect.angle || 0);
    const wSin = Math.sin(rect.angle || 0);
    const nx = lnx * wCos - lny * wSin;
    const ny = lnx * wSin + lny * wCos;

    const rvx = marble.vx - extraVx;
    const rvy = marble.vy - extraVy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) {
      marble.x += nx * pen;
      marble.y += ny * pen;
      return { speed: 0, nx, ny, cx: marble.x - nx * marble.r, cy: marble.y - ny * marble.r };
    }

    marble.x += nx * pen;
    marble.y += ny * pen;

    const impactSpeed = Math.abs(vn);
    marble.vx -= (1 + restitution) * vn * nx;
    marble.vy -= (1 + restitution) * vn * ny;

    // Slight tangential friction for natural spin feel
    const tx = -ny;
    const ty = nx;
    const vt = rvx * tx + rvy * ty;
    marble.vx -= vt * 0.04 * tx;
    marble.vy -= vt * 0.04 * ty;
    marble.spin += vt * 0.0014;

    return { speed: impactSpeed, nx, ny, cx: marble.x - nx * marble.r, cy: marble.y - ny * marble.r };
  }

  // Collision helper: circle vs elastic band segment
  function collideCircleBand(marble, band, bandIdx) {
    const abx = band.x2 - band.x1;
    const aby = band.y2 - band.y1;
    const apx = marble.x - band.x1;
    const apy = marble.y - band.y1;
    const t = clamp((apx * abx + apy * aby) / (band.len * band.len), 0, 1);

    const cx = band.x1 + abx * t;
    const cy = band.y1 + aby * t;
    const dx = marble.x - cx;
    const dy = marble.y - cy;
    const dist = Math.hypot(dx, dy);
    const minDist = marble.r + band.thick * 0.52;
    if (dist >= minDist) return;

    let nx = dist > 0.0001 ? dx / dist : band.nx;
    let ny = dist > 0.0001 ? dy / dist : band.ny;

    // Push marble cleanly out
    const pen = minDist - dist;
    marble.x += nx * pen;
    marble.y += ny * pen;

    const vn = marble.vx * nx + marble.vy * ny;
    if (vn >= 0) return;

    const impactSpeed = Math.abs(vn);
    marble.vx -= (1 + band.restitution) * vn * nx;
    marble.vy -= (1 + band.restitution) * vn * ny;

    // Clamp top speed for crisp readability
    const spd = Math.hypot(marble.vx, marble.vy);
    if (spd > MAX_SPEED) {
      const s = MAX_SPEED / spd;
      marble.vx *= s;
      marble.vy *= s;
    }

    // Visual twang oscillation (guitar string)
    const sign = (nx * band.nx + ny * band.ny) >= 0 ? -1 : 1;
    band.amp = sign * clamp(impactSpeed * 0.042, 6, 26);
    band.vel = sign * clamp(impactSpeed * 0.65, 90, 420);
    band.hitFlash = 1;
    band.state = 'completed';

    // Register bank multiplier cooldown per band
    if (state.flightTime - marble.lastBandTime > 0.14 || marble.lastBandIdx !== bandIdx) {
      marble.bandBounces += 1;
      marble.lastBandIdx = bandIdx;
      marble.lastBandTime = state.flightTime;
      marble.trailGlow = 1;

      const pitch = 115 + clamp(240 - band.len, 0, 140) * 0.85;
      audio.playTwang(clamp(impactSpeed / 700, 0.25, 1), pitch);
      spawnBurst(cx, cy, band.color, 9, 45, 190, 2, 4, 200, 0.36);
      spawnRing(cx, cy, band.color, 44, 0.32, 3);
      if (marble.bandBounces >= 1) {
        const mult = Math.min(3, 1 + marble.bandBounces * 0.5).toFixed(1);
        spawnPopup(cx, cy - 18, `BANK ×${mult}`, band.color, false);
      }
    }
  }

  function stepPhysics(dt) {
    // Update moving obstacles smoothly
    for (const m of state.movers) {
      const prevX = m.x;
      const prevY = m.y;
      const offset = Math.sin(state.time * m.speed + m.phase) * m.range;
      m.x = m.cx + m.axisX * offset;
      m.y = m.cy + m.axisY * offset;
      m.vx = (m.x - prevX) / dt;
      m.vy = (m.y - prevY) / dt;
    }

    const marble = state.marble;
    if (!marble || !marble.launched) return;

    state.flightTime += dt;
    const drag = Math.exp(-AIR_DRAG * dt);
    marble.vy += GRAVITY * dt;
    marble.vx *= drag;
    marble.vy *= drag;
    marble.x += marble.vx * dt;
    marble.y += marble.vy * dt;
    marble.spin += (marble.vx * dt) / marble.r;
    marble.trailGlow = Math.max(0, marble.trailGlow - dt * 1.4);

    // Record live flight trail
    state.trailTimer += dt;
    if (state.trailTimer >= 0.024 && state.currentTrail.length < 95) {
      state.trailTimer = 0;
      state.currentTrail.push({ x: marble.x, y: marble.y, bank: marble.bandBounces > 0 });
    }

    // Board boundary walls
    const minX = BOARD.x + marble.r;
    const maxX = BOARD.x + BOARD.w - marble.r;
    const minY = BOARD.y + marble.r;
    const maxY = BOARD.y + BOARD.h - marble.r;

    if (marble.x < minX) {
      marble.x = minX;
      if (marble.vx < 0) {
        const imp = Math.abs(marble.vx);
        marble.vx = -marble.vx * WALL_RESTITUTION;
        if (imp > 95) audio.playKnock(clamp(imp / 700, 0.15, 0.7));
      }
    } else if (marble.x > maxX) {
      marble.x = maxX;
      if (marble.vx > 0) {
        const imp = Math.abs(marble.vx);
        marble.vx = -marble.vx * WALL_RESTITUTION;
        if (imp > 95) audio.playKnock(clamp(imp / 700, 0.15, 0.7));
      }
    }

    if (marble.y < minY) {
      marble.y = minY;
      if (marble.vy < 0) {
        const imp = Math.abs(marble.vy);
        marble.vy = -marble.vy * WALL_RESTITUTION;
        if (imp > 95) audio.playKnock(clamp(imp / 700, 0.15, 0.7));
      }
    } else if (marble.y > maxY) {
      marble.y = maxY;
      if (marble.vy > 0) {
        const imp = Math.abs(marble.vy);
        marble.vy = -marble.vy * WALL_RESTITUTION;
        marble.vx *= GROUND_FRICTION;
        if (Math.abs(marble.vy) < 28) marble.vy = 0;
        if (imp > 110) {
          audio.playKnock(clamp(imp / 700, 0.12, 0.65));
          spawnBurst(marble.x, BOARD.y + BOARD.h - 2, '#9e8468', 4, 25, 95, 1.5, 3, 250, 0.28);
        }
      }
    }

    // Solid walnut/steel blocks
    for (const b of state.blocks) {
      const rest = b.kind === 'steel' ? 0.76 : BLOCK_RESTITUTION;
      const hit = collideCircleOBB(marble, b, rest);
      if (hit && hit.speed > 75) {
        const n = clamp(hit.speed / 650, 0.2, 0.9);
        audio.playKnock(n);
        if (hit.speed > 170) {
          spawnBurst(hit.cx, hit.cy, b.kind === 'steel' ? '#dce4ec' : '#c9a679', 6, 40, 145, 1.5, 3.2, 260, 0.3);
        }
      }
    }

    // Moving brass gates
    for (const m of state.movers) {
      const hit = collideCircleOBB(marble, { x: m.x, y: m.y, w: m.w, h: m.h, angle: 0 }, 0.72, m.vx, m.vy);
      if (hit && hit.speed > 80) {
        audio.playKnock(clamp(hit.speed / 600, 0.25, 0.9));
        spawnBurst(hit.cx, hit.cy, '#e6b653', 6, 45, 160, 2, 3.5, 220, 0.32);
      }
    }

    // Brass pin bumpers
    for (const p of state.bumpers) {
      const dx = marble.x - p.x;
      const dy = marble.y - p.y;
      const dist = Math.hypot(dx, dy);
      const minD = marble.r + p.r;
      if (dist < minD && dist > 0.0001) {
        const nx = dx / dist;
        const ny = dy / dist;
        marble.x += nx * (minD - dist);
        marble.y += ny * (minD - dist);
        const vn = marble.vx * nx + marble.vy * ny;
        if (vn < 0) {
          const boost = Math.max(260, Math.abs(vn) * 1.02);
          marble.vx += (-vn + boost) * nx;
          marble.vy += (-vn + boost) * ny;
          p.hitFlash = 1;
          audio.playKnock(0.85);
          spawnRing(p.x, p.y, '#e6b653', p.r + 24, 0.28, 3);
          spawnBurst(p.x + nx * p.r, p.y + ny * p.r, '#f3ca6d', 7, 50, 175, 2, 3.5, 180, 0.3);
        }
      }
    }

    // Breakable amber glass panes
    for (const g of state.glass) {
      if (g.broken) continue;
      const cos = Math.cos(-(g.angle || 0));
      const sin = Math.sin(-(g.angle || 0));
      const dx = marble.x - g.x;
      const dy = marble.y - g.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const hw = g.w * 0.5;
      const hh = g.h * 0.5;
      const cx = clamp(lx, -hw, hw);
      const cy = clamp(ly, -hh, hh);
      const dist = Math.hypot(lx - cx, ly - cy);
      if (dist < marble.r) {
        const spd = Math.hypot(marble.vx, marble.vy);
        if (spd >= GLASS_BREAK_SPEED || g.cracked) {
          g.broken = true;
          const dirX = marble.vx / Math.max(1, spd);
          const dirY = marble.vy / Math.max(1, spd);
          marble.vx *= 0.84;
          marble.vy *= 0.84;
          state.hitstop = Math.max(state.hitstop, 0.028);
          state.shake = Math.max(state.shake, 5.5);
          audio.playGlass(true);
          spawnGlassShards(g.x, g.y, g.w, g.h, g.angle || 0, dirX, dirY);
          state.stageScore += 25;
          state.score += 25;
          spawnPopup(g.x, g.y - 20, 'SHATTER +25', '#b9691f', false);
          updateHUD();
        } else {
          g.cracked = true;
          collideCircleOBB(marble, g, 0.55);
          audio.playGlass(false);
          spawnBurst(g.x, g.y, '#fbe3b5', 5, 30, 120, 2, 4, 280, 0.3);
        }
      }
    }

    // Elastic deflector bands
    for (let i = 0; i < state.bands.length; i++) {
      collideCircleBand(marble, state.bands[i], i);
    }

    // Brass Bell Targets
    for (const t of state.targets) {
      if (t.hit) continue;
      const dx = marble.x - t.x;
      const dy = marble.y - t.y;
      const dist = Math.hypot(dx, dy);
      if (dist < marble.r + t.r) {
        const rule = getActiveRule();
        if (rule && rule.requireBandBounceForGold && t.gold && marble.bandBounces < 1) {
          const nx = dist > 0.001 ? dx / dist : -1;
          const ny = dist > 0.001 ? dy / dist : 0;
          marble.x = t.x + nx * (marble.r + t.r + 1);
          marble.y = t.y + ny * (marble.r + t.r + 1);
          const vn = marble.vx * nx + marble.vy * ny;
          if (vn < 0) {
            marble.vx -= 1.65 * vn * nx;
            marble.vy -= 1.65 * vn * ny;
          }
          audio.playWarning();
          spawnRing(t.x, t.y, '#c84b31', t.r + 22, 0.3, 3);
          spawnPopup(t.x, t.y - t.r - 12, 'BANK FIRST!', '#c84b31', false);
          continue;
        }
        t.hit = true;
        t.state = 'completed';
        t.hitAnim = 1;
        state.firstHintDone = true;
        state.shotCombo += 1;

        const basePts = t.gold ? 250 : 100;
        const bankMult = marble.bandBounces > 0 ? Math.min(3, 1 + marble.bandBounces * 0.5) : 1;
        const pts = Math.round(basePts * bankMult);
        state.stageScore += pts;
        state.score += pts;

        state.hitstop = Math.max(state.hitstop, t.gold ? 0.05 : 0.032);
        state.shake = Math.max(state.shake, t.gold ? 7.5 : 4.5);

        audio.playBell(t.gold, state.shotCombo + marble.bandBounces);
        spawnRing(t.x, t.y, t.gold ? '#e6b653' : '#1d7874', t.r + 48, 0.48, t.gold ? 5 : 4);
        spawnBurst(t.x, t.y, t.gold ? '#f4c95d' : '#d6a442', t.gold ? 20 : 14, 70, 280, 2.2, 5.2, 240, 0.58);

        const label = bankMult > 1 ? `+${pts} BANK` : `+${pts}`;
        spawnPopup(t.x, t.y - t.r - 12, label, t.gold ? '#9e6b0c' : '#155c59', t.gold);

        // Gentle velocity deflection so shot carries throughsatisfyingly
        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;
        marble.vx = marble.vx * 0.88 + nx * 65;
        marble.vy = marble.vy * 0.88 + ny * 65;

        // Check if all targets cleared
        if (state.targets.every((tg) => tg.hit) && state.clearDelay < 0) {
          state.clearDelay = 0.72;
        }
        updateHUD();
      }
    }

    // Track settle time to advance to next marble
    const speed = Math.hypot(marble.vx, marble.vy);
    const onFloor = marble.y >= maxY - 2;
    if (speed < (onFloor ? 26 : 18)) {
      state.stillTime += dt;
    } else {
      state.stillTime = 0;
    }

    if (state.clearDelay < 0 && (state.stillTime > 0.58 || state.flightTime > 7.5)) {
      finishShot();
    }
  }

  function finishShot() {
    if (state.mode !== 'playing' || state.clearDelay >= 0) return;

    // Save last trajectory as subtle precision ghost guide
    if (state.currentTrail.length > 2) {
      state.lastTrail = state.currentTrail.slice();
    }
    state.currentTrail = [];
    state.stillTime = 0;
    state.flightTime = 0;
    state.shotCombo = 0;

    if (state.targets.every((t) => t.hit)) {
      state.clearDelay = 0.1;
      return;
    }

    if (state.shotsLeft <= 0) {
      const leftCount = state.targets.filter((t) => !t.hit).length;
      failDetailEl.textContent = leftCount === 1
        ? 'Only 1 brass bell left! Use the dotted ghost trail to dial in your shot.'
        : `${leftCount} brass bells remained. Stretch slightly differently or bank off a ribbon.`;
      setOverlay('fail');
      return;
    }

    state.marble = createMarble();
    updateHUD();
  }

  function completeStage() {
    const spareBonus = state.shotsLeft * 250;
    state.score += spareBonus;
    const totalForStage = state.stageScore + spareBonus;

    // Star thresholds based on remaining shots ratio
    let stars = 1;
    if (state.shotsLeft >= Math.max(2, Math.floor(state.totalShots * 0.45))) {
      stars = 3;
    } else if (state.shotsLeft >= 1) {
      stars = 2;
    }

    if (stars > progress.stars[state.levelIdx]) {
      progress.stars[state.levelIdx] = stars;
    }
    if (state.score > progress.bestScore) {
      progress.bestScore = state.score;
    }
    saveProgress();
    audio.playStageClear();

    if (state.levelIdx >= LEVELS.length - 1) {
      const totalStars = progress.stars.reduce((a, b) => a + b, 0);
      renderStars(victoryStarsEl, totalStars >= 15 ? 3 : totalStars >= 10 ? 2 : 1);
      victoryScoreEl.textContent = String(state.score);
      victoryBestEl.textContent = String(progress.bestScore);
      setOverlay('victory');
    } else {
      clearBadgeEl.textContent = `STAGE ${state.levelIdx + 1} CLEAR`;
      clearTitleEl.textContent = LEVELS[state.levelIdx].name;
      renderStars(clearStarsEl, stars);
      clearStageScoreEl.textContent = String(state.stageScore);
      clearSpareBonusEl.textContent = `+${spareBonus}`;
      clearTotalScoreEl.textContent = String(state.score);
      setOverlay('clear');
    }
    renderStageSelect();
    void totalForStage;
  }

  function updateVisuals(dt) {
    state.time += dt;
    if (state.mode === 'playing' && state.clearDelay < 0) {
      state.elapsedTime += dt;
      timeValEl.textContent = `${state.elapsedTime.toFixed(1)}s`;
    }

    // Slingshot band damped spring oscillation
    const st = state.slingshotTwang;
    if (Math.abs(st.amp) > 0.05 || Math.abs(st.vel) > 0.05) {
      const k = 320;
      const damp = 14;
      const acc = -k * st.amp - damp * st.vel;
      st.vel += acc * dt;
      st.amp += st.vel * dt;
    } else {
      st.amp = 0;
      st.vel = 0;
    }

    // Deflector ribbon string oscillation
    for (const b of state.bands) {
      const k = 280 + clamp(240 - b.len, 0, 120) * 1.1;
      const damp = 8.5;
      const acc = -k * b.amp - damp * b.vel;
      b.vel += acc * dt;
      b.amp += b.vel * dt;
      if (Math.abs(b.amp) < 0.04 && Math.abs(b.vel) < 0.08) {
        b.amp = 0;
        b.vel = 0;
      }
      b.hitFlash = Math.max(0, b.hitFlash - dt * 3.2);
    }

    for (const p of state.bumpers) {
      p.hitFlash = Math.max(0, p.hitFlash - dt * 4);
    }

    for (const t of state.targets) {
      t.pulse += dt * 2.4;
      if (t.hit && t.hitAnim > 0) {
        t.hitAnim = Math.max(0, t.hitAnim - dt * 2.8);
      }
    }

    // Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.shard) pt.rot += pt.vrot * dt;
      pt.alpha = clamp(pt.life / pt.maxLife, 0, 1);
    }

    // Expanding rings
    for (let i = state.rings.length - 1; i >= 0; i--) {
      const r = state.rings[i];
      r.age += dt;
      if (r.age >= r.duration) {
        state.rings.splice(i, 1);
        continue;
      }
      const prog = r.age / r.duration;
      const ease = 1 - Math.pow(1 - prog, 3);
      r.r = 10 + (r.maxR - 10) * ease;
    }

    // Floating score popups
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const p = state.popups[i];
      p.age += dt;
      if (p.age >= p.duration) {
        state.popups.splice(i, 1);
        continue;
      }
      p.y += p.vy * dt;
      p.vy *= Math.exp(-2.2 * dt);
    }

    // Ambient motes
    for (const m of state.motes) {
      m.x += m.vx * dt;
      m.y += (m.vy + Math.sin(state.time * 0.7 + m.phase) * 4) * dt;
      if (m.x > BOARD.x + BOARD.w + 4) m.x = BOARD.x - 4;
      if (m.y < BOARD.y - 4) m.y = BOARD.y + BOARD.h + 4;
      if (m.y > BOARD.y + BOARD.h + 4) m.y = BOARD.y - 4;
    }

    // Screen shake decay (suppressed when reduced motion is preferred)
    state.shake = REDUCED_MOTION ? 0 : Math.max(0, state.shake - dt * 28);

    // Stage clear countdown
    if (state.clearDelay >= 0) {
      state.clearDelay -= dt;
      if (state.clearDelay < 0) {
        completeStage();
      }
    }
  }

  // Rendering helpers
  function roundRectPath(x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function lerpColorHex(a, b, t) {
    const ca = parseInt(a.slice(1), 16);
    const cb = parseInt(b.slice(1), 16);
    const r = Math.round(((ca >> 16) & 255) + (((cb >> 16) & 255) - ((ca >> 16) & 255)) * t);
    const g = Math.round(((ca >> 8) & 255) + (((cb >> 8) & 255) - ((ca >> 8) & 255)) * t);
    const bl = Math.round((ca & 255) + ((cb & 255) - (ca & 255)) * t);
    return `rgb(${r}, ${g}, ${bl})`;
  }

  function tensionColor(norm) {
    if (norm < 0.55) {
      return lerpColorHex('#1d7874', '#d97b29', norm / 0.55);
    }
    return lerpColorHex('#d97b29', '#c84b31', (norm - 0.55) / 0.45);
  }

  function drawBoardBackground() {
    // Full outer recessed shadow edge
    ctx.fillStyle = '#362419';
    ctx.fillRect(0, 0, W, H);

    // Warm drafting-board linen interior
    const bgGrad = ctx.createRadialGradient(W * 0.42, H * 0.28, 60, W * 0.5, H * 0.5, 720);
    bgGrad.addColorStop(0, '#fcf8ef');
    bgGrad.addColorStop(0.55, '#f5eee0');
    bgGrad.addColorStop(1, '#e8dcc7');
    ctx.fillStyle = bgGrad;
    roundRectPath(BOARD.x, BOARD.y, BOARD.w, BOARD.h, 12);
    ctx.fill();

    // Subtle milled pegboard dot grid
    ctx.save();
    roundRectPath(BOARD.x, BOARD.y, BOARD.w, BOARD.h, 12);
    ctx.clip();

    ctx.fillStyle = 'rgba(110, 86, 62, 0.14)';
    const spacing = 40;
    for (let x = BOARD.x + 28; x < BOARD.x + BOARD.w - 16; x += spacing) {
      for (let y = BOARD.y + 28; y < BOARD.y + BOARD.h - 16; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle horizontal drafting guide line through cradle
    ctx.strokeStyle = 'rgba(90, 61, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(state.anchor.x, BOARD.y + 20);
    ctx.lineTo(state.anchor.x, BOARD.y + BOARD.h - 20);
    ctx.moveTo(BOARD.x + 20, state.anchor.y);
    ctx.lineTo(BOARD.x + BOARD.w - 20, state.anchor.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ambient warm sunlit floor shelf stripe
    ctx.fillStyle = 'rgba(90, 61, 42, 0.07)';
    ctx.fillRect(BOARD.x, BOARD.y + BOARD.h - 12, BOARD.w, 12);

    // Subtle low-contrast workshop ruler ticks along top & bottom edges
    ctx.strokeStyle = 'rgba(90, 61, 42, 0.12)';
    ctx.lineWidth = 1;
    for (let x = BOARD.x + 40; x < BOARD.x + BOARD.w - 20; x += 40) {
      const tall = (x - BOARD.x) % 120 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(x, BOARD.y);
      ctx.lineTo(x, BOARD.y + tall);
      ctx.moveTo(x, BOARD.y + BOARD.h);
      ctx.lineTo(x, BOARD.y + BOARD.h - tall);
      ctx.stroke();
    }

    // Floating dust motes
    for (const m of state.motes) {
      ctx.fillStyle = `rgba(218, 178, 108, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Inner recessed lip shadow & brass corner rivets
    ctx.strokeStyle = 'rgba(63, 43, 30, 0.35)';
    ctx.lineWidth = 3;
    roundRectPath(BOARD.x, BOARD.y, BOARD.w, BOARD.h, 12);
    ctx.stroke();

    const rivets = [
      [12, 12],
      [W - 12, 12],
      [12, H - 12],
      [W - 12, H - 12]
    ];
    for (const [rx, ry] of rivets) {
      const rg = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 6.5);
      rg.addColorStop(0, '#f4d27c');
      rg.addColorStop(0.7, '#b98225');
      rg.addColorStop(1, '#6e4912');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBlocksAndMovers() {
    // Static blocks
    for (const b of state.blocks) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle || 0);

      // Contact shadow
      ctx.fillStyle = 'rgba(48, 32, 20, 0.16)';
      roundRectPath(-b.w / 2 + 4, -b.h / 2 + 6, b.w, b.h, 6);
      ctx.fill();

      const grad = ctx.createLinearGradient(0, -b.h / 2, 0, b.h / 2);
      if (b.kind === 'steel') {
        grad.addColorStop(0, '#9aa7b3');
        grad.addColorStop(0.45, '#687683');
        grad.addColorStop(1, '#44505b');
      } else {
        grad.addColorStop(0, '#8f6343');
        grad.addColorStop(0.48, '#6a462d');
        grad.addColorStop(1, '#492e1d');
      }
      ctx.fillStyle = grad;
      roundRectPath(-b.w / 2, -b.h / 2, b.w, b.h, 6);
      ctx.fill();

      // Subtle bevel edge
      ctx.strokeStyle = b.kind === 'steel' ? 'rgba(235, 242, 248, 0.45)' : 'rgba(245, 206, 162, 0.25)';
      ctx.lineWidth = 1.5;
      roundRectPath(-b.w / 2 + 1, -b.h / 2 + 1, b.w - 2, b.h - 2, 5);
      ctx.stroke();

      // Decorative wood grain or steel rivets
      if (b.kind === 'steel') {
        ctx.fillStyle = 'rgba(240, 246, 250, 0.55)';
        ctx.beginPath();
        ctx.arc(-b.w * 0.36, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(b.w * 0.36, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(42, 25, 14, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-b.w * 0.38, -b.h * 0.18);
        ctx.lineTo(b.w * 0.38, -b.h * 0.18);
        ctx.moveTo(-b.w * 0.32, b.h * 0.2);
        ctx.lineTo(b.w * 0.32, b.h * 0.2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Moving brass gate rails
    for (const m of state.movers) {
      // Guide rail behind mover
      ctx.save();
      ctx.strokeStyle = 'rgba(90, 61, 42, 0.22)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(m.cx - m.axisX * m.range, m.cy - m.axisY * m.range);
      ctx.lineTo(m.cx + m.axisX * m.range, m.cy + m.axisY * m.range);
      ctx.stroke();
      ctx.setLineDash([]);

      // Moving bar
      ctx.fillStyle = 'rgba(48, 32, 20, 0.18)';
      roundRectPath(m.x - m.w / 2 + 3, m.y - m.h / 2 + 5, m.w, m.h, 7);
      ctx.fill();

      const grad = ctx.createLinearGradient(m.x, m.y - m.h / 2, m.x, m.y + m.h / 2);
      grad.addColorStop(0, '#eac165');
      grad.addColorStop(0.5, '#c48d2a');
      grad.addColorStop(1, '#845913');
      ctx.fillStyle = grad;
      roundRectPath(m.x - m.w / 2, m.y - m.h / 2, m.w, m.h, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.55)';
      ctx.lineWidth = 1.4;
      roundRectPath(m.x - m.w / 2 + 1, m.y - m.h / 2 + 1, m.w - 2, m.h - 2, 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawGlassPanes() {
    for (const g of state.glass) {
      if (g.broken) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle || 0);

      // Shadow
      ctx.fillStyle = 'rgba(130, 82, 22, 0.12)';
      roundRectPath(-g.w / 2 + 3, -g.h / 2 + 4, g.w, g.h, 3);
      ctx.fill();

      // Amber glass body
      const grad = ctx.createLinearGradient(-g.w / 2, -g.h / 2, g.w / 2, g.h / 2);
      grad.addColorStop(0, 'rgba(252, 221, 160, 0.85)');
      grad.addColorStop(0.45, 'rgba(229, 152, 54, 0.72)');
      grad.addColorStop(1, 'rgba(196, 108, 32, 0.78)');
      ctx.fillStyle = grad;
      roundRectPath(-g.w / 2, -g.h / 2, g.w, g.h, 3);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 245, 220, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Diagonal sheen stripes
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-g.w * 0.35, -g.h * 0.32);
      ctx.lineTo(g.w * 0.35, -g.h * 0.16);
      ctx.moveTo(-g.w * 0.35, g.h * 0.12);
      ctx.lineTo(g.w * 0.35, g.h * 0.28);
      ctx.stroke();

      if (g.cracked) {
        ctx.strokeStyle = 'rgba(255, 250, 238, 0.92)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-g.w * 0.45, -14);
        ctx.lineTo(0, 0);
        ctx.lineTo(g.w * 0.45, 16);
        ctx.moveTo(0, 0);
        ctx.lineTo(-g.w * 0.38, 22);
        ctx.moveTo(0, 0);
        ctx.lineTo(g.w * 0.38, -18);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawBrassPin(x, y, radius = 9.5, glow = 0) {
    if (glow > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(230, 182, 83, ${glow * 0.38})`;
      ctx.beginPath();
      ctx.arc(x, y, radius + 7 + glow * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(42, 26, 16, 0.24)';
    ctx.beginPath();
    ctx.arc(x + 2, y + 3, radius, 0, Math.PI * 2);
    ctx.fill();

    const g = ctx.createRadialGradient(x - radius * 0.32, y - radius * 0.34, radius * 0.12, x, y, radius);
    g.addColorStop(0, '#fae09a');
    g.addColorStop(0.55, '#c9922c');
    g.addColorStop(1, '#754e10');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a3b0b';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function drawElasticBands() {
    for (const b of state.bands) {
      const mx = (b.x1 + b.x2) * 0.5 + b.nx * b.amp;
      const my = (b.y1 + b.y2) * 0.5 + b.ny * b.amp;

      // Soft shadow curve
      ctx.save();
      ctx.strokeStyle = 'rgba(42, 28, 18, 0.14)';
      ctx.lineWidth = b.thick + 1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x1 + 3, b.y1 + 5);
      ctx.quadraticCurveTo(mx + 3, my + 5, b.x2 + 3, b.y2 + 5);
      ctx.stroke();

      // Main elastic woven ribbon
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.thick + b.hitFlash * 2.5;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.quadraticCurveTo(mx, my, b.x2, b.y2);
      ctx.stroke();

      // Braided center thread highlight
      ctx.strokeStyle = `rgba(255, 246, 224, ${0.42 + b.hitFlash * 0.45})`;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.quadraticCurveTo(mx, my, b.x2, b.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // End brass pins
      drawBrassPin(b.x1, b.y1, 8.5, b.hitFlash);
      drawBrassPin(b.x2, b.y2, 8.5, b.hitFlash);
    }
  }

  function drawBumpers() {
    for (const p of state.bumpers) {
      const pulse = p.hitFlash * 4;
      ctx.fillStyle = 'rgba(42, 28, 18, 0.18)';
      ctx.beginPath();
      ctx.arc(p.x + 3, p.y + 5, p.r + pulse * 0.3, 0, Math.PI * 2);
      ctx.fill();

      const g = ctx.createRadialGradient(p.x - p.r * 0.3, p.y - p.r * 0.3, 3, p.x, p.y, p.r + pulse);
      g.addColorStop(0, '#fae09e');
      g.addColorStop(0.55, p.hitFlash > 0.2 ? '#f3b742' : '#c68f2e');
      g.addColorStop(1, '#785012');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + pulse * 0.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#5c3c0d';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 244, 212, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawTargets() {
    const previewPts = state.dragging && !state.cancelArmed ? computePreviewPoints(state.pullVec, 24) : [];
    for (const t of state.targets) {
      if (!t.hit) {
        const aimed = previewPts.some((p) => Math.hypot(p.x - t.x, p.y - t.y) <= t.r + MARBLE_R);
        t.state = aimed ? 'selected' : 'idle';
      }
      if (t.hit && t.hitAnim <= 0.01) {
        // Completed state: muted green dashed ring + checkmark
        ctx.save();
        ctx.strokeStyle = 'rgba(42, 123, 88, 0.35)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(42, 123, 88, 0.65)';
        ctx.font = '800 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', t.x, t.y + 0.5);
        ctx.restore();
        continue;
      }

      const scale = t.hit ? 1 + (1 - t.hitAnim) * 0.45 : t.state === 'selected' ? 1.08 : 1 + Math.sin(t.pulse) * 0.035;
      const alpha = t.hit ? t.hitAnim : 1;
      const r = t.r * scale;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Ambient resonant halo (brighter when selected by aim preview)
      const haloColor = t.state === 'selected'
        ? 'rgba(29, 120, 116, 0.36)'
        : t.gold ? 'rgba(230, 182, 83, 0.26)' : 'rgba(29, 120, 116, 0.2)';
      ctx.fillStyle = haloColor;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r + (t.state === 'selected' ? 10 : 7) + Math.sin(t.pulse * 1.4) * 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Contact shadow
      ctx.fillStyle = 'rgba(42, 28, 18, 0.2)';
      ctx.beginPath();
      ctx.arc(t.x + 2, t.y + 4, r, 0, Math.PI * 2);
      ctx.fill();

      // Bell face
      const g = ctx.createRadialGradient(t.x - r * 0.32, t.y - r * 0.34, r * 0.1, t.x, t.y, r);
      if (t.gold) {
        g.addColorStop(0, '#fff3be');
        g.addColorStop(0.5, '#f0be46');
        g.addColorStop(1, '#a97011');
      } else {
        g.addColorStop(0, '#fdf8ea');
        g.addColorStop(0.65, '#f2e6cc');
        g.addColorStop(1, '#d3bc8d');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.fill();

      // Outer rim ring
      ctx.strokeStyle = t.gold ? '#8c5a0d' : '#1d7874';
      ctx.lineWidth = t.gold ? 3.5 : 3;
      ctx.stroke();

      // Inner bullseye ring
      ctx.strokeStyle = t.gold ? '#b37610' : '#c84b31';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r * 0.56, 0, Math.PI * 2);
      ctx.stroke();

      // Center crown star or dot
      ctx.fillStyle = t.gold ? '#8a5308' : '#1d7874';
      if (t.gold) {
        ctx.font = `900 ${Math.round(r * 0.62)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', t.x, t.y + 1);
      } else {
        ctx.beginPath();
        ctx.arc(t.x, t.y, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawTrails() {
    // Previous shot precision ghost trail
    if (state.lastTrail.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(29, 120, 116, 0.22)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 7]);
      ctx.beginPath();
      ctx.moveTo(state.lastTrail[0].x, state.lastTrail[0].y);
      for (let i = 1; i < state.lastTrail.length; i++) {
        ctx.lineTo(state.lastTrail[i].x, state.lastTrail[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Active flight trail
    if (state.currentTrail.length > 1) {
      for (let i = 1; i < state.currentTrail.length; i++) {
        const pt = state.currentTrail[i];
        const t = i / state.currentTrail.length;
        ctx.fillStyle = pt.bank
          ? `rgba(217, 123, 41, ${t * 0.55})`
          : `rgba(29, 120, 116, ${t * 0.42})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.8 + t * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawAimPreview() {
    if (!state.dragging || state.cancelArmed) return;
    const pullMag = Math.hypot(state.pullVec.x, state.pullVec.y);
    if (pullMag < MIN_PULL) return;

    const norm = clamp(pullMag / MAX_PULL, 0, 1);
    const col = tensionColor(norm);
    const pts = computePreviewPoints(state.pullVec, 24);

    // Dotted ballistic path preview
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const rad = i % 3 === 0 ? 4.2 : 2.8;
      ctx.fillStyle = col;
      ctx.globalAlpha = p.alpha * 0.85;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Diegetic tension ring around anchor
    const ringR = 54;
    const launchAngle = Math.atan2(-state.pullVec.y, -state.pullVec.x);
    ctx.save();
    ctx.strokeStyle = 'rgba(90, 61, 42, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(state.anchor.x, state.anchor.y, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(state.anchor.x, state.anchor.y, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * norm);
    ctx.stroke();

    // Small readout pill above cradle
    const deg = Math.round((-launchAngle * 180) / Math.PI);
    const pct = Math.round(norm * 100);
    const pillX = state.anchor.x;
    const pillY = state.anchor.y - 76;
    ctx.fillStyle = 'rgba(42, 33, 27, 0.88)';
    roundRectPath(pillX - 48, pillY - 12, 96, 22, 11);
    ctx.fill();
    ctx.fillStyle = '#fff9ee';
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pct}% · ${deg}°`, pillX, pillY - 0.5);
    ctx.restore();
  }

  function drawSlingshotBackAndFront(layer) {
    const ax = state.anchor.x;
    const ay = state.anchor.y;
    const pinTop = { x: ax, y: ay - 36 };
    const pinBot = { x: ax, y: ay + 36 };

    const marble = state.marble;
    const attached = marble && !marble.launched;
    let mx = ax;
    let my = ay;
    let pullNorm = 0;

    if (attached && state.dragging) {
      mx = ax + state.pullVec.x;
      my = ay + state.pullVec.y;
      pullNorm = clamp(Math.hypot(state.pullVec.x, state.pullVec.y) / MAX_PULL, 0, 1);
    } else if (!attached) {
      mx = ax + state.slingshotTwang.dirX * state.slingshotTwang.amp;
      my = ay + state.slingshotTwang.dirY * state.slingshotTwang.amp;
    } else if (state.mode === 'title') {
      // Gentle living idle breath on title screen
      const sway = Math.sin(state.time * 2.1) * 7;
      mx = ax - 24 + sway * 0.4;
      my = ay + 6 + Math.sin(state.time * 1.4) * 3;
      pullNorm = 0.22;
    }

    const bandWidth = clamp(7.5 - pullNorm * 3.1, 3.8, 7.5);
    const bandColor = state.cancelArmed ? '#9a8c7e' : tensionColor(pullNorm);

    if (layer === 'back') {
      // Subtle floor cradle pedestal base
      ctx.fillStyle = 'rgba(42, 28, 18, 0.14)';
      ctx.beginPath();
      ctx.ellipse(ax, ay + 68, 32, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wooden launch frame post connecting pins
      ctx.strokeStyle = '#5a3d2a';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax, ay + 66);
      ctx.lineTo(pinBot.x, pinBot.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(90, 61, 42, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ax, ay, MAX_PULL, 0, Math.PI * 2);
      ctx.stroke();

      // Back band strand (top pin to marble pocket)
      ctx.save();
      ctx.strokeStyle = bandColor;
      ctx.lineWidth = bandWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pinTop.x, pinTop.y);
      ctx.lineTo(mx, my);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 232, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawBrassPin(pinTop.x, pinTop.y, 10, pullNorm * 0.7);
    } else {
      // Leather pouch hugging back of marble when attached
      if (attached) {
        const dx = ax - mx;
        const dy = ay - my;
        const len = Math.hypot(dx, dy);
        const ux = len > 1 ? dx / len : 1;
        const uy = len > 1 ? dy / len : 0;
        const px = mx - ux * (MARBLE_R - 1);
        const py = my - uy * (MARBLE_R - 1);
        ctx.save();
        ctx.strokeStyle = '#4a3020';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px - uy * 9, py + ux * 9);
        ctx.lineTo(px + uy * 9, py - ux * 9);
        ctx.stroke();
        ctx.restore();
      }

      // Front band strand (bottom pin to marble pocket)
      ctx.save();
      ctx.strokeStyle = bandColor;
      ctx.lineWidth = bandWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pinBot.x, pinBot.y);
      ctx.lineTo(mx, my);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 232, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawBrassPin(pinBot.x, pinBot.y, 10, pullNorm * 0.7);

      // Gentle pulsing pull-affordance ring when idle in playing mode
      if (attached && !state.dragging && state.mode === 'playing') {
        const pulse = 0.5 + 0.5 * Math.sin(state.time * 4);
        ctx.save();
        ctx.strokeStyle = `rgba(29, 120, 116, ${0.22 + pulse * 0.25})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(ax, ay, MARBLE_R + 10 + pulse * 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawMarble() {
    const m = state.marble;
    if (!m) return;
    let mx = m.x;
    let my = m.y;

    if (!m.launched && state.mode === 'title') {
      const sway = Math.sin(state.time * 2.1) * 7;
      mx = state.anchor.x - 24 + sway * 0.4;
      my = state.anchor.y + 6 + Math.sin(state.time * 1.4) * 3;
    } else if (!m.launched && state.dragging) {
      mx = state.anchor.x + state.pullVec.x;
      my = state.anchor.y + state.pullVec.y;
    }

    // Bank-energized glow
    if (m.trailGlow > 0.05) {
      ctx.fillStyle = `rgba(217, 123, 41, ${m.trailGlow * 0.3})`;
      ctx.beginPath();
      ctx.arc(mx, my, m.r + 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Contact shadow
    ctx.fillStyle = 'rgba(38, 24, 14, 0.24)';
    ctx.beginPath();
    ctx.arc(mx + 3, my + 5, m.r, 0, Math.PI * 2);
    ctx.fill();

    // Ceramic-teal striker marble body
    const g = ctx.createRadialGradient(mx - m.r * 0.35, my - m.r * 0.36, 1.5, mx, my, m.r);
    g.addColorStop(0, '#99e3dc');
    g.addColorStop(0.38, '#28938d');
    g.addColorStop(0.82, '#145a57');
    g.addColorStop(1, '#0c3b39');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, my, m.r, 0, Math.PI * 2);
    ctx.fill();

    // Spinning inner band stripe for crisp rotation readability
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(m.spin);
    ctx.strokeStyle = 'rgba(248, 232, 186, 0.52)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, m.r * 0.62, -0.7, 0.9);
    ctx.stroke();
    ctx.restore();

    // Crisp rim & glass specular dot
    ctx.strokeStyle = 'rgba(10, 42, 40, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(mx, my, m.r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(mx - 4.5, my - 5, 4.2, 2.4, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFirstHint() {
    if (state.mode !== 'playing' || state.levelIdx !== 0 || state.firstHintDone) return;
    const ax = state.anchor.x;
    const ay = state.anchor.y;
    const hintText = state.dragging ? 'Aim & release to launch' : 'Pull band back to launch';

    ctx.save();
    if (!state.dragging) {
      const sway = Math.sin(state.time * 3.2) * 5;
      ctx.strokeStyle = 'rgba(29, 120, 116, 0.75)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax - 24, ay + 12);
      ctx.lineTo(ax - 62 + sway, ay + 34 - sway * 0.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ax - 62 + sway, ay + 34 - sway * 0.4, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(29, 120, 116, 0.85)';
      ctx.fill();
    }

    const px = ax + 8;
    const py = ay - 76;
    ctx.fillStyle = 'rgba(42, 33, 27, 0.9)';
    roundRectPath(px - 96, py - 14, 192, 26, 13);
    ctx.fill();
    ctx.fillStyle = '#fff9ee';
    ctx.font = '700 11.5px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hintText, px, py - 0.5);
    ctx.restore();
  }

  function drawEffects() {
    // Expanding shockwave rings
    for (const r of state.rings) {
      const alpha = 1 - r.age / r.duration;
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lineWidth * alpha);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles & glass shards
    for (const pt of state.particles) {
      ctx.save();
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      if (pt.shard) {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.beginPath();
        ctx.moveTo(0, -pt.r);
        ctx.lineTo(pt.r * 0.75, pt.r * 0.45);
        ctx.lineTo(-pt.r * 0.65, pt.r * 0.75);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Floating score popups
    for (const p of state.popups) {
      const alpha = clamp(1 - Math.pow(p.age / p.duration, 1.8), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = p.big ? '900 18px "Segoe UI", system-ui, sans-serif' : '800 13.5px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.9)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }

  function render() {
    ctx.save();
    if (state.shake > 0.2) {
      const sx = (Math.random() - 0.5) * state.shake * 1.4;
      const sy = (Math.random() - 0.5) * state.shake * 1.4;
      ctx.translate(sx, sy);
    }

    drawBoardBackground();
    drawTrails();
    drawAimPreview();
    drawBlocksAndMovers();
    drawGlassPanes();
    drawElasticBands();
    drawBumpers();
    drawTargets();
    drawSlingshotBackAndFront('back');
    drawMarble();
    drawSlingshotBackAndFront('front');
    drawFirstHint();
    drawEffects();

    ctx.restore();
  }

  // Pointer mapping to logical canvas coordinates
  function toBoardCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H
    };
  }

  function beginAim() {
    if (state.mode !== 'playing') return false;
    if (!state.marble || state.marble.launched || state.shotsLeft <= 0) return false;
    audio.unlock();
    state.dragging = true;
    state.marble.state = 'selected';
    canvas.classList.add('dragging');
    return true;
  }

  function setPullVector(dx, dy) {
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_PULL) {
      const s = MAX_PULL / dist;
      dx *= s;
      dy *= s;
    }
    state.pullVec = { x: dx, y: dy };
    const mag = Math.hypot(dx, dy);
    state.cancelArmed = mag < MIN_PULL;

    const step = Math.floor((mag / MAX_PULL) * 10);
    if (step !== audio.lastStretchStep && step > 0) {
      audio.lastStretchStep = step;
      audio.playStretchTick(mag / MAX_PULL);
    }
    updateHUD();
  }

  function releaseLaunch() {
    const pullMag = Math.hypot(state.pullVec.x, state.pullVec.y);
    const canLaunch = !state.cancelArmed && pullMag >= MIN_PULL && state.marble && !state.marble.launched;

    state.dragging = false;
    state.pointerId = null;
    state.cancelArmed = false;
    canvas.classList.remove('dragging');

    if (canLaunch) {
      const { vx, vy } = computeLaunchVelocity(state.pullVec);
      state.marble.x = state.anchor.x + state.pullVec.x;
      state.marble.y = state.anchor.y + state.pullVec.y;
      state.marble.vx = vx;
      state.marble.vy = vy;
      state.marble.launched = true;
      state.marble.state = 'completed';
      state.marble.bandBounces = 0;
      state.shotsLeft -= 1;
      state.currentTrail = [{ x: state.marble.x, y: state.marble.y, bank: false }];
      state.trailTimer = 0;
      state.flightTime = 0;
      state.stillTime = 0;

      const norm = clamp(pullMag / MAX_PULL, 0, 1);
      state.slingshotTwang = {
        amp: pullMag * 0.42,
        vel: -pullMag * 5.2,
        dirX: state.pullVec.x / pullMag,
        dirY: state.pullVec.y / pullMag
      };
      audio.playTwang(norm, 130);
      spawnBurst(state.marble.x, state.marble.y, tensionColor(norm), 8, 35, 130, 1.8, 3.6, 160, 0.3);
    } else if (state.marble && !state.marble.launched) {
      state.marble.state = 'idle';
    }

    state.pullVec = { x: 0, y: 0 };
    updateHUD();
  }

  function clearHeldInput() {
    state.heldKeys.clear();
    if (state.dragging) {
      state.dragging = false;
      state.pointerId = null;
      state.cancelArmed = false;
      state.pullVec = { x: 0, y: 0 };
      canvas.classList.remove('dragging');
      if (state.marble && !state.marble.launched) {
        state.marble.state = 'idle';
      }
      updateHUD();
    }
  }

  function onPointerDown(e) {
    if (state.mode !== 'playing') return;
    if (!state.marble || state.marble.launched || state.shotsLeft <= 0) return;

    const pt = toBoardCoords(e);
    const dist = Math.hypot(pt.x - state.anchor.x, pt.y - state.anchor.y);
    // Generous grab radius around the cradle/marble for smooth UX
    if (dist > 145) return;

    if (!beginAim()) return;
    state.pointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    setPullVector(pt.x - state.anchor.x, pt.y - state.anchor.y);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!state.dragging || e.pointerId !== state.pointerId) return;
    const pt = toBoardCoords(e);
    setPullVector(pt.x - state.anchor.x, pt.y - state.anchor.y);
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (!state.dragging || e.pointerId !== state.pointerId) return;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    releaseLaunch();
    e.preventDefault();
  }

  // Event listeners
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  startBtn.addEventListener('click', () => {
    audio.unlock();
    if (state.mode === 'title') {
      loadLevel(state.levelIdx, false);
    }
    setOverlay('playing');
  });

  nextStageBtn.addEventListener('click', () => {
    audio.unlock();
    if (state.levelIdx < LEVELS.length - 1) {
      loadLevel(state.levelIdx + 1, true);
      setOverlay('playing');
    }
  });

  replayStageBtn.addEventListener('click', () => {
    audio.unlock();
    loadLevel(state.levelIdx, false);
    setOverlay('playing');
  });

  retryBtn.addEventListener('click', () => {
    audio.unlock();
    loadLevel(state.levelIdx, false);
    setOverlay('playing');
  });

  playAgainBtn.addEventListener('click', () => {
    audio.unlock();
    loadLevel(0, false);
    setOverlay('playing');
  });

  restartBtn.addEventListener('click', () => {
    audio.unlock();
    loadLevel(state.levelIdx, false);
    setOverlay('playing');
  });

  skipShotBtn.addEventListener('click', () => {
    audio.unlock();
    finishShot();
  });

  muteBtn.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    if (!audio.muted) audio.unlock();
  });

  const AIM_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D']);

  window.addEventListener('keydown', (e) => {
    if (AIM_KEYS.has(e.key)) {
      if (state.mode === 'playing' && state.marble && !state.marble.launched && state.shotsLeft > 0) {
        e.preventDefault();
        state.heldKeys.add(e.key);
        if (!state.dragging) beginAim();
      }
      return;
    }
    if (e.key === 'Escape') {
      clearHeldInput();
    } else if (e.key === 'm' || e.key === 'M') {
      audio.setMuted(!audio.muted);
      if (!audio.muted) audio.unlock();
    } else if ((e.key === 'r' || e.key === 'R') && state.mode !== 'title') {
      clearHeldInput();
      loadLevel(state.levelIdx, false);
      setOverlay('playing');
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (state.mode === 'title') {
        e.preventDefault();
        startBtn.click();
      } else if (state.mode === 'clear') {
        e.preventDefault();
        nextStageBtn.click();
      } else if (state.mode === 'fail') {
        e.preventDefault();
        retryBtn.click();
      } else if (state.mode === 'victory') {
        e.preventDefault();
        playAgainBtn.click();
      } else if (state.mode === 'playing' && state.dragging && !state.cancelArmed) {
        e.preventDefault();
        state.heldKeys.clear();
        releaseLaunch();
      } else if (e.key === ' ' && state.marble && state.marble.launched && state.clearDelay < 0) {
        e.preventDefault();
        finishShot();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    state.heldKeys.delete(e.key);
  });

  window.addEventListener('blur', clearHeldInput);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHeldInput();
  });

  // HiDPI canvas scaling (maintains crisp 1120x680 logical coordinate space)
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resizeCanvas);

  // Single requestAnimationFrame game loop
  let accumulator = 0;
  let lastTs = 0;

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min((ts - lastTs) / 1000, 0.05);
    lastTs = ts;

    if (state.hitstop > 0) {
      state.hitstop = Math.max(0, state.hitstop - rawDt);
      updateVisuals(rawDt * 0.2);
    } else {
      if (state.mode === 'playing' && state.heldKeys.size > 0 && state.marble && !state.marble.launched) {
        let kx = 0;
        let ky = 0;
        if (state.heldKeys.has('ArrowLeft') || state.heldKeys.has('a') || state.heldKeys.has('A')) kx -= 1;
        if (state.heldKeys.has('ArrowRight') || state.heldKeys.has('d') || state.heldKeys.has('D')) kx += 1;
        if (state.heldKeys.has('ArrowUp') || state.heldKeys.has('w') || state.heldKeys.has('W')) ky -= 1;
        if (state.heldKeys.has('ArrowDown') || state.heldKeys.has('s') || state.heldKeys.has('S')) ky += 1;
        if (kx !== 0 || ky !== 0) {
          const len = Math.hypot(kx, ky);
          const speed = 220;
          setPullVector(
            state.pullVec.x + (kx / len) * speed * rawDt,
            state.pullVec.y + (ky / len) * speed * rawDt
          );
        }
      }
      accumulator += rawDt;
      while (accumulator >= FIXED_DT) {
        stepPhysics(FIXED_DT);
        accumulator -= FIXED_DT;
      }
      updateVisuals(rawDt);
    }

    render();
    window.requestAnimationFrame(loop);
  }

  // Boot
  resizeCanvas();
  loadLevel(0, false);
  setOverlay('title');
  console.log('[LOOMSHOT G0408] Initialized — single requestAnimationFrame loop active.');
  window.requestAnimationFrame(loop);
})();
