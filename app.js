// ============================================================
//  SNAKE DIGITAL  –  Web port of Snake_2D.cpp (SFML)
//  Core logic: 30×20 grid, linked-list snake, fruit, collision
//  Enhancements: difficulty, score, effects, particles, audio
// ============================================================

// ── CONSTANTS ────────────────────────────────────────────────
const COLS = 30, ROWS = 20;
const CELL = 16;
const W = COLS * CELL, H = ROWS * CELL;   // 480 × 320

const SPEEDS = { easy: 120, normal: 80, hard: 50, insane: 28 };  // ms per tick
const SCORE_PER_FRUIT = { easy: 1, normal: 2, hard: 3, insane: 5 };

// ── STATE ─────────────────────────────────────────────────────
let snake = [];           // array of {x,y} — front = head  (like std::list<Snake>)
let dir = { x: 1, y: 0 };
let nextDir = { x: 1, y: 0 };
let fruit = { x: 0, y: 0 };
let score = 0;
let best = 0;
let difficulty = 'normal';
let gameLoop = null;
let paused = false;
let running = false;

// ── CANVAS ────────────────────────────────────────────────────
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width  = W;
canvas.height = H;

// ── DOM REFS ──────────────────────────────────────────────────
const screens = {
  menu:  document.getElementById('screen-menu'),
  game:  document.getElementById('screen-game'),
  over:  document.getElementById('screen-over'),
};

const hudScore  = document.getElementById('hud-score');
const hudBest   = document.getElementById('hud-best');
const hudDiff   = document.getElementById('hud-diff-label');
const menuBest  = document.getElementById('menu-best');
const overScore = document.getElementById('over-score');
const overBest  = document.getElementById('over-best');
const newRecord = document.getElementById('new-record');
const overEmoji = document.getElementById('over-emoji');
const overlayPause = document.getElementById('overlay-pause');

// ── PARTICLES (background decoration) ────────────────────────
(function spawnParticles() {
  const container = document.getElementById('particles');
  for (let i = 0; i < 30; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    const size = Math.random() * 3 + 1;
    p.style.cssText = `
      width:${size}px; height:${size}px;
      left:${Math.random()*100}%;
      bottom:${Math.random()*-20}%;
      animation-duration:${4 + Math.random()*8}s;
      animation-delay:${Math.random()*8}s;
    `;
    container.appendChild(p);
  }
})();

// ── AUDIO (Web Audio API — no external files needed) ──────────
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) audioCtx = new AudioCtx();
}

function playBeep(freq, type, duration, vol = 0.15) {
  try {
    ensureAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.start(); osc.stop(audioCtx.currentTime + duration);
  } catch (_) {}
}

function sfxEat()   { playBeep(880, 'square', 0.08, 0.12); }
function sfxDie()   {
  playBeep(200, 'sawtooth', 0.3, 0.2);
  setTimeout(() => playBeep(150, 'sawtooth', 0.4, 0.2), 120);
}
function sfxPause() { playBeep(440, 'sine', 0.12, 0.1); }

// ── SCREEN SWITCHER ───────────────────────────────────────────
function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle('hidden', key !== name);
  });
}

// ── PARTICLES ARRAY for canvas food-eat effect ────────────────
let particles = [];

function spawnCanvasParticles(x, y) {
  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI * 2 / 12) * i;
    particles.push({
      x: x * CELL + CELL / 2,
      y: y * CELL + CELL / 2,
      vx: Math.cos(angle) * (2 + Math.random() * 2),
      vy: Math.sin(angle) * (2 + Math.random() * 2),
      life: 1,
      color: `hsl(${80 + Math.random() * 80}, 100%, 60%)`,
      r: 3 + Math.random() * 2,
    });
  }
}

function updateParticles() {
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    p.x  += p.vx;
    p.y  += p.vy;
    p.vx *= 0.85;
    p.vy *= 0.85;
    p.life -= 0.06;
    ctx.save();
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ── FRUIT SPAWN (avoid snake body) ───────────────────────────
function spawnFruit() {
  let pos;
  do {
    pos = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
  } while (snake.some(s => s.x === pos.x && s.y === pos.y));
  fruit = pos;
}

// ── INIT GAME ────────────────────────────────────────────────
function initGame() {
  snake = [{ x: 10, y: 10 }];     // start with 1 segment like C++ version
  dir      = { x: 1, y: 0 };
  nextDir  = { x: 1, y: 0 };
  score    = 0;
  paused   = false;
  particles = [];
  spawnFruit();
  updateHUD();
  overlayPause.classList.add('hidden');
}

// ── GAME LOOP ────────────────────────────────────────────────
function startLoop() {
  if (gameLoop) clearInterval(gameLoop);
  gameLoop = setInterval(tick, SPEEDS[difficulty]);
  running = true;
}

function stopLoop() {
  clearInterval(gameLoop);
  gameLoop = null;
  running = false;
}

function tick() {
  if (paused) return;

  // Apply queued direction (prevent 180° reversal like C++ version)
  dir = { ...nextDir };

  // Move head
  const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

  // Wall collision → game over  (C++: reset; we go to game-over screen)
  if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS) {
    return endGame();
  }

  // Body collision
  if (snake.some(s => s.x === head.x && s.y === head.y)) {
    return endGame();
  }

  // Add new head
  snake.unshift(head);

  // Fruit check
  if (head.x === fruit.x && head.y === fruit.y) {
    score += SCORE_PER_FRUIT[difficulty];
    sfxEat();
    spawnCanvasParticles(fruit.x, fruit.y);
    spawnFruit();
    updateHUD();
    hudScorePop();
  } else {
    snake.pop();   // remove tail (like C++ snake.pop_back())
  }

  draw();
}

// ── DRAW ─────────────────────────────────────────────────────
function draw() {
  // Background
  ctx.fillStyle = '#0d0d12';
  ctx.fillRect(0, 0, W, H);

  // Grid dots
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      ctx.fillRect(c * CELL + CELL / 2 - 0.5, r * CELL + CELL / 2 - 0.5, 1, 1);
    }
  }

  // Snake body
  for (let i = snake.length - 1; i >= 0; i--) {
    const s = snake[i];
    const t = 1 - i / snake.length;          // gradient: head=1, tail=0
    const margin = i === 0 ? 1 : 2;

    if (i === 0) {
      // Head — brighter with glow
      ctx.shadowColor  = '#00ff88';
      ctx.shadowBlur   = 12;
      ctx.fillStyle = `hsl(${145 + t * 15}, 100%, ${45 + t * 15}%)`;
    } else {
      ctx.shadowBlur = 0;
      ctx.fillStyle = `hsl(${130 + t * 20}, 80%, ${25 + t * 20}%)`;
    }

    const rx = s.x * CELL + margin;
    const ry = s.y * CELL + margin;
    const rw = CELL - margin * 2;
    roundRect(ctx, rx, ry, rw, rw, i === 0 ? 4 : 3);
    ctx.fill();

    // Eyes on head
    if (i === 0) {
      ctx.shadowBlur = 0;
      drawEyes(s);
    }
  }

  ctx.shadowBlur = 0;

  // Fruit — pulsing red circle
  const pulse = 0.85 + 0.15 * Math.sin(Date.now() * 0.006);
  const fr = CELL / 2 * 0.75 * pulse;
  const fx = fruit.x * CELL + CELL / 2;
  const fy = fruit.y * CELL + CELL / 2;

  // Glow
  const grd = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr * 2.5);
  grd.addColorStop(0, 'rgba(255,60,80,0.5)');
  grd.addColorStop(1, 'rgba(255,60,80,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(fx, fy, fr * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Fruit body
  ctx.shadowColor = '#ff4466';
  ctx.shadowBlur  = 10;
  ctx.fillStyle   = '#ff4466';
  ctx.beginPath();
  ctx.arc(fx, fy, fr, 0, Math.PI * 2);
  ctx.fill();

  // Fruit highlight
  ctx.shadowBlur = 0;
  ctx.fillStyle  = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.arc(fx - fr * 0.25, fy - fr * 0.28, fr * 0.32, 0, Math.PI * 2);
  ctx.fill();

  // Canvas particles
  updateParticles();
}

function drawEyes(s) {
  // Choose eye offset based on direction
  let ex1, ey1, ex2, ey2;
  const c = s.x * CELL + CELL / 2;
  const r = s.y * CELL + CELL / 2;
  const o = 3;

  if (dir.x === 1)       { ex1 = c+2; ey1 = r-o; ex2 = c+2; ey2 = r+o; }
  else if (dir.x === -1) { ex1 = c-2; ey1 = r-o; ex2 = c-2; ey2 = r+o; }
  else if (dir.y === -1) { ex1 = c-o; ey1 = r-2; ex2 = c+o; ey2 = r-2; }
  else                   { ex1 = c-o; ey1 = r+2; ex2 = c+o; ey2 = r+2; }

  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(ex1, ey1, 2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(ex2, ey2, 2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(ex1-0.5, ey1-0.5, 0.7, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(ex2-0.5, ey2-0.5, 0.7, 0, Math.PI*2); ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ── HUD ───────────────────────────────────────────────────────
function updateHUD() {
  hudScore.textContent = score;
  hudBest.textContent  = best;
  menuBest.textContent = best;
}

function hudScorePop() {
  hudScore.classList.remove('pop');
  void hudScore.offsetWidth;
  hudScore.classList.add('pop');
  setTimeout(() => hudScore.classList.remove('pop'), 200);
}

// ── GAME OVER ────────────────────────────────────────────────
function endGame() {
  stopLoop();
  sfxDie();

  const isNew = score > best;
  if (isNew) best = score;

  // Save best to localStorage
  localStorage.setItem('snakeDigitalBest', best);

  overScore.textContent = score;
  overBest.textContent  = best;
  newRecord.classList.toggle('hidden', !isNew);
  overEmoji.textContent = snake.length > 15 ? '🏆' : snake.length > 8 ? '😵' : '💀';

  showScreen('over');
}

// ── PAUSE ─────────────────────────────────────────────────────
function togglePause() {
  if (!running) return;
  paused = !paused;
  sfxPause();
  overlayPause.classList.toggle('hidden', !paused);
}

// ── KEYBOARD ─────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  switch (e.key) {
    case 'ArrowLeft':  case 'a': case 'A':
      e.preventDefault();
      if (dir.x !== 1)  nextDir = { x: -1, y: 0 }; break;
    case 'ArrowRight': case 'd': case 'D':
      e.preventDefault();
      if (dir.x !== -1) nextDir = { x:  1, y: 0 }; break;
    case 'ArrowUp':    case 'w': case 'W':
      e.preventDefault();
      if (dir.y !== 1)  nextDir = { x: 0, y: -1 }; break;
    case 'ArrowDown':  case 's': case 'S':
      e.preventDefault();
      if (dir.y !== -1) nextDir = { x: 0, y:  1 }; break;
    case 'p': case 'P':
      togglePause(); break;
    case 'Escape':
      if (running) togglePause(); break;
  }
});

// ── MOBILE CONTROLS ──────────────────────────────────────────
document.getElementById('mc-up').addEventListener('click',    () => { if (dir.y !== 1)  nextDir = { x: 0, y: -1 }; });
document.getElementById('mc-down').addEventListener('click',  () => { if (dir.y !== -1) nextDir = { x: 0, y:  1 }; });
document.getElementById('mc-left').addEventListener('click',  () => { if (dir.x !== 1)  nextDir = { x: -1, y: 0 }; });
document.getElementById('mc-right').addEventListener('click', () => { if (dir.x !== -1) nextDir = { x:  1, y: 0 }; });

// Swipe support
let touchStart = null;
canvas.addEventListener('touchstart', e => {
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', e => {
  if (!touchStart) return;
  const dx = e.changedTouches[0].clientX - touchStart.x;
  const dy = e.changedTouches[0].clientY - touchStart.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    if (dx >  20 && dir.x !== -1) nextDir = { x:  1, y: 0 };
    if (dx < -20 && dir.x !==  1) nextDir = { x: -1, y: 0 };
  } else {
    if (dy >  20 && dir.y !== -1) nextDir = { x: 0, y:  1 };
    if (dy < -20 && dir.y !==  1) nextDir = { x: 0, y: -1 };
  }
  touchStart = null;
  e.preventDefault();
}, { passive: false });

// ── DIFFICULTY BUTTONS ────────────────────────────────────────
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    difficulty = btn.dataset.diff;
  });
});

// ── MENU BUTTONS ──────────────────────────────────────────────
document.getElementById('btn-play').addEventListener('click', () => {
  hudDiff.textContent = difficulty.toUpperCase();
  showScreen('game');
  initGame();
  draw();
  startLoop();
});

document.getElementById('btn-restart').addEventListener('click', () => {
  hudDiff.textContent = difficulty.toUpperCase();
  showScreen('game');
  initGame();
  draw();
  startLoop();
});

document.getElementById('btn-menu-from-over').addEventListener('click', () => {
  stopLoop();
  updateHUD();
  showScreen('menu');
});

document.getElementById('btn-resume').addEventListener('click', () => {
  paused = false;
  overlayPause.classList.add('hidden');
});

document.getElementById('btn-menu-from-pause').addEventListener('click', () => {
  stopLoop();
  paused = false;
  updateHUD();
  showScreen('menu');
});

// ── LOAD BEST SCORE ───────────────────────────────────────────
best = parseInt(localStorage.getItem('snakeDigitalBest') || '0');
updateHUD();

// ── INITIAL DRAW (menu preview) ───────────────────────────────
(function menuPreview() {
  // Just draw empty board on canvas so it's ready
  ctx.fillStyle = '#0d0d12';
  ctx.fillRect(0, 0, W, H);
})();
