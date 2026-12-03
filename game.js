/* Brick Breaker — classic arcade breakout in plain JS + canvas. */
(() => {
  'use strict';

  // ---------- Setup ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;   // 800
  const H = canvas.height;  // 600

  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const startBtn = document.getElementById('start-btn');
  const hudScore = document.getElementById('hud-score');
  const hudLevel = document.getElementById('hud-level');
  const hudLives = document.getElementById('hud-lives');
  const hudBest = document.getElementById('hud-best');

  // ---------- Tunables ----------
  const PADDLE = { w: 110, h: 14, speed: 9, y: H - 34 };
  const BALL = { r: 7, baseSpeed: 5.2, speedPerLevel: 0.55, maxSpeed: 11 };
  const BRICK = { rows: 5, cols: 10, w: 68, h: 22, gap: 6, top: 70, side: 8 };
  const START_LIVES = 3;

  // Row color palettes per level (top row first).
  const LEVEL_PALETTES = [
    ['#ef476f', '#f78c6b', '#ffd166', '#06d6a0', '#118ab2'],
    ['#c77dff', '#e0aaff', '#ff5d8f', '#ffb703', '#8ecae6'],
    ['#ff6d00', '#ff9e00', '#ffd60a', '#06d6a0', '#4cc9f0'],
    ['#f72585', '#b5179e', '#7209b7', '#3a0ca3', '#4361ee'],
    ['#80ffdb', '#72efdd', '#64dfdf', '#48cae4', '#5390d9'],
  ];
  const MAX_LEVEL = LEVEL_PALETTES.length;

  const STATE = { MENU: 'menu', SERVING: 'serving', PLAYING: 'playing', PAUSED: 'paused', LEVEL_CLEAR: 'level_clear', GAME_OVER: 'game_over', WIN: 'win' };

  const BEST_KEY = 'brick-breaker-best';
  // localStorage can throw (sandboxed iframes, private mode) — never let it kill the game.
  const storage = {
    get() { try { return localStorage.getItem(BEST_KEY); } catch { return null; } },
    set(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* ignore */ } },
  };

  // ---------- State ----------
  let state = STATE.MENU;
  let score = 0;
  let best = Number(storage.get() || 0);
  let lives = START_LIVES;
  let level = 1;
  let muted = false;
  let shake = 0;

  const paddle = { x: (W - PADDLE.w) / 2, y: PADDLE.y, w: PADDLE.w, h: PADDLE.h };
  const ball = { x: W / 2, y: PADDLE.y - BALL.r - 1, vx: 0, vy: 0, r: BALL.r, speed: BALL.baseSpeed };
  let bricks = [];
  let particles = [];
  const keys = new Set();

  // ---------- Audio (tiny WebAudio synth) ----------
  let audioCtx = null;
  function ac() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function beep(freq, dur = 0.08, type = 'square', vol = 0.05) {
    if (muted) return;
    const a = ac();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur);
  }
  const sfx = {
    paddle: () => beep(240, 0.06, 'square'),
    brick: (row) => beep(420 + (BRICK.rows - row) * 90, 0.07, 'triangle'),
    wall: () => beep(180, 0.05, 'sine'),
    lose: () => { beep(160, 0.3, 'sawtooth', 0.08); setTimeout(() => beep(110, 0.4, 'sawtooth', 0.08), 140); },
    levelClear: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.14, 'triangle', 0.07), i * 110)),
    win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => beep(f, 0.18, 'triangle', 0.07), i * 130)),
    gameOver: () => [392, 330, 262, 196].forEach((f, i) => setTimeout(() => beep(f, 0.2, 'sawtooth', 0.06), i * 150)),
  };

  // ---------- Bricks / levels ----------
  function buildLevel(n) {
    bricks = [];
    const palette = LEVEL_PALETTES[(n - 1) % LEVEL_PALETTES.length];
    const totalW = BRICK.cols * BRICK.w + (BRICK.cols - 1) * BRICK.gap;
    const startX = (W - totalW) / 2;
    for (let row = 0; row < BRICK.rows; row++) {
      // Some levels leave gaps / armored bricks for variety.
      for (let col = 0; col < BRICK.cols; col++) {
        if (n >= 2 && row === 0 && (col + n) % 4 === 0) continue; // holes in the top row
        const hp = n >= 3 && row < 2 ? 2 : 1; // upper rows armored on later levels
        bricks.push({
          x: startX + col * (BRICK.w + BRICK.gap),
          y: BRICK.top + row * (BRICK.h + BRICK.gap),
          w: BRICK.w,
          h: BRICK.h,
          row,
          hp,
          maxHp: hp,
          color: palette[row % palette.length],
          alive: true,
        });
      }
    }
  }

  function ballSpeed() {
    return Math.min(BALL.baseSpeed + (level - 1) * BALL.speedPerLevel, BALL.maxSpeed);
  }

  function resetBallAndPaddle() {
    paddle.x = (W - paddle.w) / 2;
    ball.speed = ballSpeed();
    ball.x = paddle.x + paddle.w / 2;
    ball.y = paddle.y - ball.r - 1;
    ball.vx = 0;
    ball.vy = 0;
  }

  function launchBall() {
    if (state !== STATE.SERVING) return;
    const angle = (Math.random() * 0.6 - 0.3) - Math.PI / 2; // mostly upward
    ball.vx = Math.cos(angle) * ball.speed;
    ball.vy = Math.sin(angle) * ball.speed;
    state = STATE.PLAYING;
    hideOverlay();
    beep(880, 0.08, 'triangle');
  }

  function newGame() {
    score = 0;
    lives = START_LIVES;
    level = 1;
    particles = [];
    buildLevel(level);
    resetBallAndPaddle();
    state = STATE.SERVING;
    updateHud();
    showOverlay('LEVEL 1', 'Press Space (or click) to launch the ball.', 'LAUNCH');
  }

  function nextLevel() {
    level += 1;
    if (level > MAX_LEVEL) {
      winGame();
      return;
    }
    buildLevel(level);
    resetBallAndPaddle();
    state = STATE.SERVING;
    updateHud();
    showOverlay(`LEVEL ${level}`, 'Clear all the bricks!', 'LAUNCH');
  }

  function loseLife() {
    lives -= 1;
    updateHud();
    if (lives <= 0) {
      gameOver();
      return;
    }
    resetBallAndPaddle();
    state = STATE.SERVING;
    showOverlay('BALL LOST', `${lives} ${lives === 1 ? 'life' : 'lives'} left. Press Space to launch.`, 'LAUNCH');
  }

  function gameOver() {
    state = STATE.GAME_OVER;
    if (score > best) { best = score; storage.set(best); }
    updateHud();
    showOverlay('GAME OVER', `Final score: ${score}. Best: ${best}.`, 'PLAY AGAIN');
    sfx.gameOver();
  }

  function winGame() {
    state = STATE.WIN;
    if (score > best) { best = score; storage.set(best); }
    updateHud();
    showOverlay('YOU WIN!', `All ${MAX_LEVEL} levels cleared. Final score: ${score}. Best: ${best}.`, 'PLAY AGAIN');
    sfx.win();
  }

  function togglePause() {
    if (state === STATE.PLAYING) {
      state = STATE.PAUSED;
      showOverlay('PAUSED', 'Press Space or P to resume.', 'RESUME');
    } else if (state === STATE.PAUSED) {
      state = STATE.PLAYING;
      hideOverlay();
    }
  }

  // ---------- Overlay / HUD ----------
  function showOverlay(title, text, btn) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    startBtn.textContent = btn;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() { overlay.classList.add('hidden'); }

  function updateHud() {
    hudScore.textContent = String(score);
    hudLevel.textContent = String(Math.min(level, MAX_LEVEL));
    hudLives.textContent = String(lives);
    hudBest.textContent = String(best);
  }

  // ---------- Particles ----------
  function burst(x, y, color, n = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 3.5;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, color, size: 2 + Math.random() * 3 });
    }
  }

  // ---------- Update ----------
  function update() {
    // Paddle movement (keyboard)
    const left = keys.has('ArrowLeft') || keys.has('a') || keys.has('A');
    const right = keys.has('ArrowRight') || keys.has('d') || keys.has('D');
    if (left) paddle.x -= PADDLE.speed;
    if (right) paddle.x += PADDLE.speed;
    paddle.x = Math.max(0, Math.min(W - paddle.w, paddle.x));

    if (state === STATE.SERVING) {
      ball.x = paddle.x + paddle.w / 2;
      ball.y = paddle.y - ball.r - 1;
    }

    if (state === STATE.PLAYING) {
      ball.x += ball.vx;
      ball.y += ball.vy;

      // Walls
      if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); sfx.wall(); }
      if (ball.x + ball.r > W) { ball.x = W - ball.r; ball.vx = -Math.abs(ball.vx); sfx.wall(); }
      if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); sfx.wall(); }

      // Paddle
      if (ball.vy > 0 &&
          ball.y + ball.r >= paddle.y &&
          ball.y - ball.r <= paddle.y + paddle.h &&
          ball.x >= paddle.x - ball.r &&
          ball.x <= paddle.x + paddle.w + ball.r) {
        const hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2); // -1..1
        const angle = hit * (Math.PI / 3); // up to ±60°
        ball.vx = Math.sin(angle) * ball.speed;
        ball.vy = -Math.cos(angle) * ball.speed;
        ball.y = paddle.y - ball.r - 0.1;
        sfx.paddle();
      }

      // Bricks
      for (const b of bricks) {
        if (!b.alive) continue;
        const nearestX = Math.max(b.x, Math.min(ball.x, b.x + b.w));
        const nearestY = Math.max(b.y, Math.min(ball.y, b.y + b.h));
        const dx = ball.x - nearestX;
        const dy = ball.y - nearestY;
        if (dx * dx + dy * dy <= ball.r * ball.r) {
          // Bounce axis: compare penetration depths
          const overlapX = Math.min(ball.x + ball.r - b.x, b.x + b.w - (ball.x - ball.r));
          const overlapY = Math.min(ball.y + ball.r - b.y, b.y + b.h - (ball.y - ball.r));
          if (overlapX < overlapY) ball.vx = ball.x < b.x + b.w / 2 ? -Math.abs(ball.vx) : Math.abs(ball.vx);
          else ball.vy = ball.y < b.y + b.h / 2 ? -Math.abs(ball.vy) : Math.abs(ball.vy);

          b.hp -= 1;
          if (b.hp <= 0) {
            b.alive = false;
            score += 10 * b.row + (b.maxHp > 1 ? 25 : 0) + (level - 1) * 5;
            burst(b.x + b.w / 2, b.y + b.h / 2, b.color);
            shake = Math.max(shake, 4);
          } else {
            score += 5;
            burst(nearestX, nearestY, '#ffffff', 5);
          }
          sfx.brick(b.row);
          updateHud();
          break; // one brick per frame
        }
      }

      // Ball lost
      if (ball.y - ball.r > H) {
        sfx.lose();
        shake = 8;
        loseLife();
      }

      // Level clear?
      if (bricks.length > 0 && bricks.every(b => !b.alive)) {
        score += 250 * level;
        if (score > best) { best = score; storage.set(best); }
        updateHud();
        sfx.levelClear();
        state = STATE.LEVEL_CLEAR;
        nextLevel();
      }
    }

    // Particles always update
    for (const p of particles) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.life -= 0.025;
    }
    particles = particles.filter(p => p.life > 0);

    if (shake > 0) shake *= 0.88;
    if (shake < 0.3) shake = 0;
  }

  // ---------- Draw ----------
  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    // Background
    ctx.fillStyle = '#05070f';
    ctx.fillRect(-10, -10, W + 20, H + 20);

    // Subtle grid
    ctx.strokeStyle = 'rgba(70, 80, 140, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }

    // Bricks
    for (const b of bricks) {
      if (!b.alive) continue;
      ctx.fillStyle = b.color;
      roundRect(b.x, b.y, b.w, b.h, 4);
      ctx.fill();
      // Bevel
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      roundRect(b.x + 2, b.y + 2, b.w - 4, 5, 3);
      ctx.fill();
      if (b.hp < b.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        roundRect(b.x, b.y, b.w, b.h, 4);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.hp > 1 ? '◆◆' : '', b.x + b.w / 2, b.y + b.h - 6);
    }

    // Paddle (rounded glow bar)
    const grad = ctx.createLinearGradient(paddle.x, paddle.y, paddle.x, paddle.y + paddle.h);
    grad.addColorStop(0, '#ffe9a8');
    grad.addColorStop(0.5, '#ffd166');
    grad.addColorStop(1, '#c98f1b');
    ctx.fillStyle = grad;
    roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    roundRect(paddle.x + 6, paddle.y + 2, paddle.w - 12, 4, 2);
    ctx.fill();

    // Ball
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fillStyle = '#f4f6ff';
    ctx.shadowColor = '#9ecbff';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- Main loop ----------
  let last = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    last = t;
    update();
    draw();
  }

  // ---------- Input ----------
  window.addEventListener('keydown', (e) => {
    const k = e.key;
    if (['ArrowLeft', 'ArrowRight', ' ', 'ArrowUp', 'ArrowDown'].includes(k)) e.preventDefault();
    keys.add(k);
    if (k === ' ') {
      if (state === STATE.SERVING) launchBall();
      else if (state === STATE.PAUSED || state === STATE.PLAYING) togglePause();
      else if (state === STATE.MENU || state === STATE.GAME_OVER || state === STATE.WIN) newGame();
    } else if (k === 'p' || k === 'P') togglePause();
    else if (k === 'r' || k === 'R') newGame();
    else if (k === 'm' || k === 'M') { muted = !muted; }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key));

  function paddleTo(clientX) {
    const rect = canvas.getBoundingClientRect();
    const scale = W / rect.width;
    const x = (clientX - rect.left) * scale;
    paddle.x = Math.max(0, Math.min(W - paddle.w, x - paddle.w / 2));
  }
  canvas.addEventListener('mousemove', (e) => paddleTo(e.clientX));
  canvas.addEventListener('mousedown', () => {
    if (state === STATE.SERVING) launchBall();
  });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    paddleTo(e.touches[0].clientX);
  }, { passive: false });
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    paddleTo(e.touches[0].clientX);
    if (state === STATE.SERVING) launchBall();
  }, { passive: false });

  startBtn.addEventListener('click', () => {
    if (state === STATE.SERVING || state === STATE.LEVEL_CLEAR) launchBall();
    else if (state === STATE.PAUSED) togglePause();
    else newGame();
  });

  // ---------- Boot ----------
  buildLevel(1);
  resetBallAndPaddle();
  updateHud();
  showOverlay('BRICK BREAKER', 'Break every brick. Don\'t let the ball fall.', 'START GAME');
  requestAnimationFrame(frame);
})();
