// Northlight Curling — an original top-down curling game.
// You (red) play four ends against the Aurora AI (teal), eight stones per team per end.
// Aim, choose a curl, charge the throw, then sweep to carry the stone farther and straighter.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const W = 1280;
const H = 720;
const SHEET = { x: 292, y: 52, w: 942, h: 616 };
const CENTER_Y = SHEET.y + SHEET.h / 2;
const HACK = { x: SHEET.x + 72, y: CENTER_Y };
const HOUSE = { x: SHEET.x + SHEET.w - 190, y: CENTER_Y };
const HOG_X = SHEET.x + 468;
const BACK_X = HOUSE.x + 172;
const STONE_R = 17;
const STONES_PER_TEAM = 8;
const TOTAL_ENDS = 4;

const TEAMS = {
  you: { name: 'YOU', color: '#e64545', dark: '#8f1f2d', light: '#ffb3a7' },
  ai: { name: 'AURORA AI', color: '#16b8b0', dark: '#076b72', light: '#a7f3ea' },
};

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = Boolean(shot);

let viewScale = 1;
let viewX = 0;
let viewY = 0;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewX = (canvas.width - W * viewScale) / 2;
  viewY = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize);
resize();

function toGame(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const px = (clientX - rect.left) * (canvas.width / rect.width);
  const py = (clientY - rect.top) * (canvas.height / rect.height);
  return { x: (px - viewX) / viewScale, y: (py - viewY) / viewScale };
}

// Deterministic pseudo-random generator so screenshot scenes and AI errors are reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(Number(params.get('seed') || 20261230));
const rand = (lo, hi) => lo + rng() * (hi - lo);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

let stoneId = 0;
function makeStone(team, x, y, vx = 0, vy = 0) {
  return {
    id: ++stoneId,
    team,
    x, y, vx, vy,
    spin: 0,
    angle: rand(0, Math.PI * 2),
    moving: Math.hypot(vx, vy) > 1,
    touched: false,
    trail: [],
    bornAt: performance.now(),
  };
}

const game = {
  mode: 'title', // title | aim | charge | slide | aiWait | endSummary | matchEnd
  end: 1,
  score: { you: 0, ai: 0 },
  endScores: [],
  hammer: 'ai',
  stones: [],
  thrown: { you: 0, ai: 0 },
  turn: 'you',
  aimAngle: 0,
  curl: 1,
  power: 0,
  chargeDir: 1,
  activeStone: null,
  sweeping: false,
  brush: { x: HACK.x + 90, y: CENTER_Y - 40, angle: 0 },
  particles: [],
  message: 'Welcome to the Northlight sheet.',
  subMessage: 'Four ends. Eight stones each. Closest to the button scores.',
  timer: 0,
  paused: false,
  muted: false,
  help: false,
  lastEndResult: null,
  aiPlan: null,
  shake: 0,
};

function announce(text) {
  statusEl.textContent = text;
}

function setMessage(message, subMessage = '') {
  game.message = message;
  game.subMessage = subMessage;
  announce(`${message} ${subMessage}`);
}

function stonesLeft(team) {
  return STONES_PER_TEAM - game.thrown[team];
}

function currentThrower() {
  const totalThrown = game.thrown.you + game.thrown.ai;
  const first = game.hammer === 'you' ? 'ai' : 'you';
  return totalThrown % 2 === 0 ? first : (first === 'you' ? 'ai' : 'you');
}

function resetEnd() {
  game.stones = [];
  game.thrown = { you: 0, ai: 0 };
  game.activeStone = null;
  game.power = 0;
  game.aimAngle = 0;
  game.curl = 1;
  game.sweeping = false;
  game.particles = [];
  game.turn = currentThrower();
  game.mode = game.turn === 'you' ? 'aim' : 'aiWait';
  game.timer = game.turn === 'ai' ? 1.1 : 0;
  game.aiPlan = null;
}

function resetMatch() {
  game.end = 1;
  game.score = { you: 0, ai: 0 };
  game.endScores = [];
  game.hammer = 'ai';
  game.lastEndResult = null;
  resetEnd();
  game.mode = 'title';
  setMessage('Northlight Curling', 'Press Enter or click to start the match.');
}

function startMatch() {
  resetMatch();
  resetEnd();
  setMessage(
    game.turn === 'you' ? 'Your first stone.' : 'Aurora AI throws first.',
    `End 1 of ${TOTAL_ENDS}. Hammer: ${TEAMS[game.hammer].name}.`,
  );
}

function houseStones() {
  return game.stones
    .filter((s) => dist(s, HOUSE) <= 150 + STONE_R)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
}

function provisionalScore() {
  const inHouse = houseStones();
  if (!inHouse.length) return { team: null, points: 0 };
  const team = inHouse[0].team;
  let points = 0;
  for (const stone of inHouse) {
    if (stone.team !== team) break;
    points++;
  }
  return { team, points };
}

function throwStone(team, angle, power, curl) {
  const speed = 248 + power * 348;
  const stone = makeStone(
    team,
    HACK.x,
    HACK.y,
    Math.cos(angle) * speed,
    Math.sin(angle) * speed,
  );
  stone.spin = curl;
  game.stones.push(stone);
  game.thrown[team]++;
  game.activeStone = stone;
  game.mode = 'slide';
  game.sweeping = false;
  playTone(team === 'you' ? 220 : 185, 0.16, 'sine', 0.05);
  setMessage(
    team === 'you' ? 'Stone away — sweep!' : 'Aurora AI delivers…',
    team === 'you' ? 'Hold Space or mouse to sweep: farther and straighter.' : 'Watch the line. The hammer matters late.',
  );
}

function planAiThrow() {
  const inHouse = houseStones();
  const best = inHouse[0];
  const lastStone = game.thrown.ai === STONES_PER_TEAM - 1;
  let target = { x: HOUSE.x + rand(-26, 30), y: HOUSE.y + rand(-42, 42) };
  let power = rand(0.34, 0.43);
  let label = 'draw to the house';

  if (best && best.team === 'you' && (lastStone || rng() < 0.72)) {
    target = { x: best.x, y: best.y };
    power = rand(0.58, 0.78);
    label = 'takeout attempt';
  } else if (best && best.team === 'ai' && rng() < 0.55) {
    target = { x: HOUSE.x - rand(118, 168), y: HOUSE.y + rand(-58, 58) };
    power = rand(0.2, 0.3);
    label = 'guard in front';
  } else if (game.thrown.ai < 2 && rng() < 0.4) {
    target = { x: HOUSE.x - rand(132, 185), y: HOUSE.y + rand(-70, 70) };
    power = rand(0.18, 0.28);
    label = 'early guard';
  }

  const curl = target.y > CENTER_Y ? 1 : -1;
  // Aim slightly against the expected curl so the stone bends back toward the target.
  const aimY = target.y - curl * rand(34, 62);
  const angle = Math.atan2(aimY - HACK.y, target.x - HACK.x) + rand(-0.012, 0.012);
  return { angle, power: clamp(power + rand(-0.035, 0.035), 0.08, 0.95), curl, label };
}

function spawnIceSpray(x, y, count, spread = 1) {
  for (let i = 0; i < count; i++) {
    game.particles.push({
      x, y,
      vx: rand(-70, 30) * spread,
      vy: rand(-85, 85) * spread,
      life: rand(0.25, 0.75),
      maxLife: 0.75,
      size: rand(1, 3.4),
    });
  }
}

function collideStones() {
  const stones = game.stones;
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i];
      const b = stones[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = STONE_R * 2;
      if (d === 0 || d >= min) continue;
      const nx = dx / d;
      const ny = dy / d;
      const overlap = (min - d) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const along = rvx * nx + rvy * ny;
      if (along < 0) {
        const impulse = -(1 + 0.92) * along / 2;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
        a.touched = true;
        b.touched = true;
        const impact = Math.abs(along);
        if (impact > 45) {
          spawnIceSpray((a.x + b.x) / 2, (a.y + b.y) / 2, Math.min(22, 6 + impact / 18));
          playTone(90 + impact * 0.35, 0.08, 'triangle', Math.min(0.09, impact / 2600));
          game.shake = Math.min(5, impact / 70);
        }
      }
    }
  }
}

function removeOutStones() {
  const before = game.stones.length;
  game.stones = game.stones.filter((s) => {
    if (s.y < SHEET.y - STONE_R || s.y > SHEET.y + SHEET.h + STONE_R) return false;
    if (s.x > BACK_X + STONE_R) return false;
    if (s.x < SHEET.x - STONE_R) return false;
    return true;
  });
  if (game.stones.length !== before && game.activeStone && !game.stones.includes(game.activeStone)) {
    setMessage('Stone out of play.', 'It crossed the boundary and is removed.');
  }
}

function updatePhysics(dt) {
  let anyMoving = false;
  for (const stone of game.stones) {
    const speed = Math.hypot(stone.vx, stone.vy);
    if (speed <= 0) continue;
    anyMoving = true;
    const isActive = stone === game.activeStone;
    const sweeping = isActive && game.sweeping && stone.team === 'you';
    const friction = sweeping ? 54 : 96;
    const newSpeed = Math.max(0, speed - friction * dt);

    if (newSpeed === 0) {
      stone.vx = 0;
      stone.vy = 0;
      stone.moving = false;
      continue;
    }

    const ux = stone.vx / speed;
    const uy = stone.vy / speed;
    // Curl grows as the stone slows; sweeping keeps it straighter.
    const curlAccel = stone.spin * 15 * clamp(1.18 - speed / 620, 0.18, 1) * (sweeping ? 0.42 : 1);
    stone.vx = ux * newSpeed + (-uy) * curlAccel * dt;
    stone.vy = uy * newSpeed + ux * curlAccel * dt;
    stone.x += stone.vx * dt;
    stone.y += stone.vy * dt;
    stone.angle += stone.spin * dt * (0.35 + speed / 420);
    stone.moving = true;

    stone.trail.push({ x: stone.x, y: stone.y, life: 1 });
    if (stone.trail.length > 90) stone.trail.shift();
    if (sweeping && rng() < 0.75) {
      spawnIceSpray(stone.x + ux * 24, stone.y + uy * 24, 2, 0.65);
    }
  }

  collideStones();
  removeOutStones();

  for (const stone of game.stones) {
    for (const point of stone.trail) point.life -= dt * 0.55;
    stone.trail = stone.trail.filter((p) => p.life > 0);
  }
  for (const p of game.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  return anyMoving || game.stones.some((s) => Math.hypot(s.vx, s.vy) > 2);
}

function finishThrow() {
  const stone = game.activeStone;
  game.sweeping = false;
  if (stone && game.stones.includes(stone) && !stone.touched && stone.x < HOG_X) {
    game.stones = game.stones.filter((s) => s !== stone);
    setMessage('Hogged stone removed.', 'It stopped before the hog line without touching another stone.');
  }
  game.activeStone = null;
  game.power = 0;

  if (game.thrown.you >= STONES_PER_TEAM && game.thrown.ai >= STONES_PER_TEAM) {
    finishEnd();
    return;
  }

  game.turn = currentThrower();
  const provisional = provisionalScore();
  const scoreText = provisional.team
    ? `${TEAMS[provisional.team].name} currently counts ${provisional.points}.`
    : 'The house is empty.';
  if (game.turn === 'you') {
    game.mode = 'aim';
    setMessage(`Your stone ${game.thrown.you + 1} of ${STONES_PER_TEAM}.`, scoreText);
  } else {
    game.mode = 'aiWait';
    game.timer = 1.05;
    game.aiPlan = planAiThrow();
    setMessage(`Aurora AI stone ${game.thrown.ai + 1} of ${STONES_PER_TEAM}.`, scoreText);
  }
}

function finishEnd() {
  const result = provisionalScore();
  if (result.team) {
    game.score[result.team] += result.points;
    game.hammer = result.team === 'you' ? 'ai' : 'you';
  }
  game.endScores.push(result);
  game.lastEndResult = result;
  game.mode = game.end >= TOTAL_ENDS ? 'matchEnd' : 'endSummary';
  const headline = result.team
    ? `${TEAMS[result.team].name} scores ${result.points} in End ${game.end}.`
    : `End ${game.end} is blank.`;
  setMessage(
    headline,
    game.mode === 'matchEnd'
      ? `Final score — You ${game.score.you}, Aurora AI ${game.score.ai}. Press Enter to play again.`
      : `Score — You ${game.score.you}, Aurora AI ${game.score.ai}. Hammer next: ${TEAMS[game.hammer].name}. Press Enter.`,
  );
  playTone(result.team === 'you' ? 660 : 330, 0.28, 'sine', 0.06);
}

function nextEnd() {
  game.end++;
  resetEnd();
  setMessage(
    `End ${game.end} of ${TOTAL_ENDS}.`,
    `${game.turn === 'you' ? 'You throw' : 'Aurora AI throws'} first. Hammer: ${TEAMS[game.hammer].name}.`,
  );
}

function update(dt) {
  if (game.paused || frozen) return;
  game.shake = Math.max(0, game.shake - dt * 14);

  if (game.mode === 'charge') {
    game.power += game.chargeDir * dt * 0.78;
    if (game.power >= 1) { game.power = 1; game.chargeDir = -1; }
    if (game.power <= 0) { game.power = 0; game.chargeDir = 1; }
  }

  if (game.mode === 'aiWait') {
    game.timer -= dt;
    if (!game.aiPlan) game.aiPlan = planAiThrow();
    if (game.timer <= 0) {
      const plan = game.aiPlan;
      game.aiPlan = null;
      throwStone('ai', plan.angle, plan.power, plan.curl);
    }
  }

  if (game.mode === 'slide') {
    // Sub-step for stable stone collisions at high speed.
    let moving = true;
    const steps = 3;
    for (let i = 0; i < steps; i++) moving = updatePhysics(dt / steps);
    const active = game.activeStone;
    if (active && game.stones.includes(active)) {
      const speed = Math.hypot(active.vx, active.vy);
      const angle = Math.atan2(active.vy, active.vx);
      game.brush.x = active.x + Math.cos(angle) * 42;
      game.brush.y = active.y + Math.sin(angle) * 42;
      game.brush.angle = angle + Math.PI / 2 + Math.sin(performance.now() / 55) * (game.sweeping ? 0.5 : 0.08);
      if (speed < 3) active.moving = false;
    }
    if (!moving) finishThrow();
  } else {
    updatePhysics(dt);
  }
}

// ---- Sound: small synthesized cues, no audio files. ----
let audioCtx = null;
function playTone(freq, duration, type = 'sine', volume = 0.05) {
  if (game.muted || frozen) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // Sound is decorative; ignore browsers that block it.
  }
}

// ---- Input ----
const keys = new Set();
let pointerDown = false;

function beginCharge() {
  if (game.mode === 'title') { startMatch(); return; }
  if (game.mode === 'endSummary') { nextEnd(); return; }
  if (game.mode === 'matchEnd') { startMatch(); return; }
  if (game.mode === 'aim' && game.turn === 'you') {
    game.mode = 'charge';
    game.power = 0;
    game.chargeDir = 1;
  } else if (game.mode === 'slide' && game.activeStone?.team === 'you') {
    game.sweeping = true;
  }
}

function releaseCharge() {
  if (game.mode === 'charge') {
    throwStone('you', game.aimAngle, Math.max(0.06, game.power), game.curl);
  }
  game.sweeping = false;
}

canvas.addEventListener('pointermove', (event) => {
  const p = toGame(event.clientX, event.clientY);
  if (game.mode === 'aim' || game.mode === 'charge') {
    game.aimAngle = clamp(Math.atan2(p.y - HACK.y, Math.max(80, p.x - HACK.x)), -0.2, 0.2);
  }
  if (game.mode === 'slide') {
    game.brush.x = p.x;
    game.brush.y = p.y;
  }
});
canvas.addEventListener('pointerdown', (event) => {
  pointerDown = true;
  canvas.setPointerCapture?.(event.pointerId);
  beginCharge();
});
canvas.addEventListener('pointerup', () => {
  pointerDown = false;
  releaseCharge();
});
canvas.addEventListener('pointercancel', () => {
  pointerDown = false;
  game.sweeping = false;
});

addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
  if (keys.has(key)) return;
  keys.add(key);

  if (key === 'm') game.muted = !game.muted;
  if (key === 'h') game.help = !game.help;
  if (key === 'p') game.paused = !game.paused;
  if (key === 'r') startMatch();
  if (key === 'a' || key === 'q') game.curl = -1;
  if (key === 'd' || key === 'e') game.curl = 1;
  if (key === 's') game.curl = 0;
  if (key === 'arrowup' || key === 'w') game.aimAngle = clamp(game.aimAngle - 0.008, -0.2, 0.2);
  if (key === 'arrowdown') game.aimAngle = clamp(game.aimAngle + 0.008, -0.2, 0.2);
  if (key === 'arrowleft') game.curl = -1;
  if (key === 'arrowright') game.curl = 1;
  if (key === 'enter') {
    if (game.mode === 'title' || game.mode === 'matchEnd') startMatch();
    else if (game.mode === 'endSummary') nextEnd();
  }
  if (key === ' ') beginCharge();
});
addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase();
  keys.delete(key);
  if (key === ' ' && !pointerDown) releaseCharge();
});

// ---- Rendering ----
const iceCanvas = document.createElement('canvas');
iceCanvas.width = SHEET.w;
iceCanvas.height = SHEET.h;
{
  const ice = iceCanvas.getContext('2d');
  const grad = ice.createLinearGradient(0, 0, SHEET.w, SHEET.h);
  grad.addColorStop(0, '#eef8ff');
  grad.addColorStop(0.45, '#d9eefb');
  grad.addColorStop(1, '#c4e2f4');
  ice.fillStyle = grad;
  ice.fillRect(0, 0, SHEET.w, SHEET.h);
  const speck = mulberry32(987654);
  for (let i = 0; i < 5200; i++) {
    ice.fillStyle = speck() > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(105,155,190,0.16)';
    ice.beginPath();
    ice.arc(speck() * SHEET.w, speck() * SHEET.h, speck() * 1.7 + 0.3, 0, Math.PI * 2);
    ice.fill();
  }
  for (let i = 0; i < 46; i++) {
    ice.strokeStyle = `rgba(255,255,255,${0.05 + speck() * 0.09})`;
    ice.lineWidth = 1 + speck() * 2;
    ice.beginPath();
    const y = speck() * SHEET.h;
    ice.moveTo(speck() * 180, y);
    ice.bezierCurveTo(SHEET.w * 0.35, y + speck() * 50 - 25, SHEET.w * 0.7, y + speck() * 50 - 25, SHEET.w, y + speck() * 30 - 15);
    ice.stroke();
  }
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

function text(str, x, y, size = 16, color = '#eaf6ff', weight = 600, align = 'left') {
  ctx.font = `${weight} ${size}px Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawBackground() {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#07111f');
  grad.addColorStop(0.55, '#0b2138');
  grad.addColorStop(1, '#12314a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Aurora ribbons behind the sheet.
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-40, 90 + i * 52);
    ctx.bezierCurveTo(300, 10 + i * 38, 620, 150 + i * 30, 1320, 30 + i * 58);
    ctx.lineTo(1320, 92 + i * 58);
    ctx.bezierCurveTo(650, 205 + i * 28, 300, 78 + i * 38, -40, 150 + i * 52);
    ctx.closePath();
    ctx.fillStyle = i === 1 ? 'rgba(45,212,191,0.10)' : 'rgba(96,165,250,0.09)';
    ctx.fill();
  }
  ctx.restore();
}

function drawSheet() {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26);
  ctx.fillStyle = '#d9eefb';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26);
  ctx.clip();
  ctx.drawImage(iceCanvas, SHEET.x, SHEET.y);

  // Centre and tee lines.
  ctx.strokeStyle = 'rgba(37,99,160,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(SHEET.x, CENTER_Y);
  ctx.lineTo(SHEET.x + SHEET.w, CENTER_Y);
  ctx.moveTo(HOUSE.x, SHEET.y);
  ctx.lineTo(HOUSE.x, SHEET.y + SHEET.h);
  ctx.stroke();

  // Hog and back lines.
  ctx.strokeStyle = 'rgba(220,38,38,0.72)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(HOG_X, SHEET.y);
  ctx.lineTo(HOG_X, SHEET.y + SHEET.h);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(15,76,129,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(BACK_X, SHEET.y);
  ctx.lineTo(BACK_X, SHEET.y + SHEET.h);
  ctx.stroke();
  text('HOG LINE', HOG_X - 8, SHEET.y + 22, 11, 'rgba(153,27,27,0.8)', 800, 'right');
  text('BACK LINE', BACK_X - 8, SHEET.y + 22, 11, 'rgba(15,76,129,0.75)', 800, 'right');

  // The house.
  const rings = [
    [150, '#2563eb'],
    [112, '#f8fafc'],
    [72, '#dc2626'],
    [34, '#f8fafc'],
  ];
  for (const [r, color] of rings) {
    ctx.beginPath();
    ctx.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.18)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(HOUSE.x, HOUSE.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  // Hack.
  ctx.fillStyle = '#334155';
  roundRect(HACK.x - 24, HACK.y - 34, 13, 68, 6);
  ctx.fill();
  roundRect(HACK.x - 24, HACK.y - 34, 44, 10, 5);
  ctx.fill();
  roundRect(HACK.x - 24, HACK.y + 24, 44, 10, 5);
  ctx.fill();
  text('HACK', HACK.x - 4, HACK.y + 58, 11, 'rgba(51,65,85,0.75)', 800, 'center');

  // Faint sheet markings so the long approach reads as a curling lane, not empty ice.
  ctx.strokeStyle = 'rgba(37,99,160,0.16)';
  ctx.lineWidth = 2;
  for (const x of [HACK.x + 150, HACK.x + 300, HOG_X + 110]) {
    ctx.beginPath();
    ctx.moveTo(x, SHEET.y + 34);
    ctx.lineTo(x, SHEET.y + SHEET.h - 34);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(SHEET.x + 330, CENTER_Y + 188);
  ctx.rotate(-0.035);
  text('NORTHLIGHT', 0, 0, 44, 'rgba(37,99,160,0.10)', 900, 'center');
  ctx.restore();
  ctx.restore();

  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 26);
  ctx.strokeStyle = 'rgba(186,230,253,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawTrail(stone) {
  if (stone.trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < stone.trail.length; i++) {
    const a = stone.trail[i - 1];
    const b = stone.trail[i];
    ctx.strokeStyle = `rgba(255,255,255,${0.34 * b.life})`;
    ctx.lineWidth = 9 * b.life + 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStone(stone) {
  const team = TEAMS[stone.team];
  ctx.save();
  ctx.translate(stone.x, stone.y);
  ctx.beginPath();
  ctx.ellipse(4, 7, STONE_R + 3, STONE_R * 0.72, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15,23,42,0.28)';
  ctx.fill();

  const body = ctx.createRadialGradient(-6, -7, 2, 0, 0, STONE_R + 3);
  body.addColorStop(0, '#f8fafc');
  body.addColorStop(0.45, '#aeb9c6');
  body.addColorStop(1, '#5b6878');
  ctx.beginPath();
  ctx.arc(0, 0, STONE_R, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, STONE_R - 4.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.rotate(stone.angle);
  ctx.fillStyle = team.dark;
  roundRect(-12, -4.5, 24, 9, 4.5);
  ctx.fill();
  ctx.fillStyle = team.color;
  roundRect(-12, -4.5, 24, 5.5, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
  ctx.fillStyle = team.light;
  ctx.fill();
  ctx.restore();
}

function drawBrush() {
  if (game.mode !== 'slide' || game.activeStone?.team !== 'you') return;
  const { x, y, angle } = game.brush;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = game.sweeping ? '#f59e0b' : 'rgba(245,158,11,0.55)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -4);
  ctx.lineTo(26, -58);
  ctx.stroke();
  ctx.fillStyle = game.sweeping ? '#fbbf24' : '#d6a94f';
  roundRect(-25, -7, 50, 14, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,53,15,0.75)';
  ctx.lineWidth = 2;
  for (let i = -20; i <= 20; i += 5) {
    ctx.beginPath();
    ctx.moveTo(i, 5);
    ctx.lineTo(i + (game.sweeping ? 4 : 1), 13);
    ctx.stroke();
  }
  ctx.restore();
  if (game.sweeping) text('SWEEP!', x, y - 42, 15, '#92400e', 900, 'center');
}

function drawAim() {
  if (!['aim', 'charge'].includes(game.mode) || game.turn !== 'you') return;
  const preview = makeStone('you', HACK.x, HACK.y);
  drawStone(preview);

  // Simulated dotted path, including curl, so the choice is readable.
  let x = HACK.x;
  let y = HACK.y;
  const speed = 248 + Math.max(game.power, 0.38) * 348;
  let vx = Math.cos(game.aimAngle) * speed;
  let vy = Math.sin(game.aimAngle) * speed;
  ctx.save();
  for (let i = 0; i < 150; i++) {
    const sp = Math.hypot(vx, vy);
    if (sp < 8) break;
    const dt = 0.055;
    const ns = Math.max(0, sp - 96 * dt);
    const ux = vx / sp;
    const uy = vy / sp;
    const curlAccel = game.curl * 15 * clamp(1.18 - sp / 620, 0.18, 1);
    vx = ux * ns + (-uy) * curlAccel * dt;
    vy = uy * ns + ux * curlAccel * dt;
    x += vx * dt;
    y += vy * dt;
    if (i % 3 === 0) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(220,38,38,${0.75 - i / 240})`;
      ctx.fill();
    }
    if (x > BACK_X || y < SHEET.y || y > SHEET.y + SHEET.h) break;
  }
  ctx.beginPath();
  ctx.arc(x, y, STONE_R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(220,38,38,0.65)';
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawStonePips(team, x, y) {
  for (let i = 0; i < STONES_PER_TEAM; i++) {
    ctx.beginPath();
    ctx.arc(x + i * 22, y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = i < stonesLeft(team) ? TEAMS[team].color : 'rgba(148,163,184,0.25)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();
  }
}

function drawHud() {
  ctx.save();
  roundRect(24, 52, 244, 616, 24);
  ctx.fillStyle = 'rgba(8,25,44,0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,0.28)';
  ctx.stroke();

  text('NORTHLIGHT', 146, 88, 27, '#f0f9ff', 900, 'center');
  text('C U R L I N G', 146, 116, 15, '#7dd3fc', 800, 'center');

  roundRect(44, 140, 204, 92, 16);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fill();
  text(`END ${game.end} / ${TOTAL_ENDS}`, 146, 164, 15, '#bae6fd', 800, 'center');
  text(`${game.score.you}  —  ${game.score.ai}`, 146, 198, 38, '#ffffff', 900, 'center');
  text('YOU        AURORA AI', 146, 222, 11, '#93c5fd', 800, 'center');

  text('HAMMER', 52, 258, 12, '#93c5fd', 800);
  text(`🔨 ${TEAMS[game.hammer].name}`, 240, 258, 15, game.hammer === 'you' ? '#fca5a5' : '#5eead4', 900, 'right');

  text('YOUR STONES', 52, 292, 12, '#fca5a5', 800);
  drawStonePips('you', 58, 318);
  text('AI STONES', 52, 350, 12, '#5eead4', 800);
  drawStonePips('ai', 58, 376);

  const provisional = provisionalScore();
  roundRect(44, 402, 204, 58, 14);
  ctx.fillStyle = provisional.team ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.045)';
  ctx.fill();
  text('COUNTING NOW', 146, 420, 11, '#93c5fd', 800, 'center');
  text(
    provisional.team ? `${TEAMS[provisional.team].name} +${provisional.points}` : 'House empty',
    146, 444, 19,
    provisional.team ? TEAMS[provisional.team].light : '#cbd5e1',
    900, 'center',
  );

  // Curl selector.
  text('CURL', 52, 486, 12, '#93c5fd', 800);
  const curlOptions = [[-1, '↩ LEFT'], [0, 'STRAIGHT'], [1, 'RIGHT ↪']];
  curlOptions.forEach(([value, label], i) => {
    const x = 44 + i * 70;
    roundRect(x, 502, 64, 34, 10);
    ctx.fillStyle = game.curl === value ? '#e64545' : 'rgba(255,255,255,0.08)';
    ctx.fill();
    text(label, x + 32, 519, value === 0 ? 10 : 11, '#ffffff', 800, 'center');
  });

  // Power meter with a draw-weight sweet zone.
  text('POWER', 52, 562, 12, '#93c5fd', 800);
  roundRect(44, 578, 204, 18, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  ctx.fillStyle = 'rgba(74,222,128,0.45)';
  ctx.fillRect(44 + 204 * 0.3, 578, 204 * 0.2, 18);
  if (game.power > 0) {
    roundRect(44, 578, 204 * game.power, 18, 9);
    const grad = ctx.createLinearGradient(44, 0, 248, 0);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.55, '#facc15');
    grad.addColorStop(1, '#ef4444');
    ctx.fillStyle = grad;
    ctx.fill();
  }
  text('draw zone', 146, 610, 11, '#86efac', 700, 'center');
  text(game.muted ? 'M sound off' : 'M sound on', 146, 640, 11, '#64748b', 700, 'center');
  ctx.restore();
}

function drawMessageBar() {
  ctx.save();
  roundRect(356, 18, 858, 30, 15);
  ctx.fillStyle = 'rgba(7,17,31,0.72)';
  ctx.fill();
  text(game.message, 785, 33, 16, '#f0f9ff', 800, 'center');
  ctx.restore();
}

function drawOverlayPanel(title, lines, footer) {
  ctx.save();
  ctx.fillStyle = 'rgba(4,12,24,0.58)';
  ctx.fillRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h);
  const x = 560;
  const y = 150;
  const w = 560;
  const h = 420;
  roundRect(x, y, w, h, 28);
  ctx.fillStyle = 'rgba(8,25,44,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125,211,252,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(title, x + w / 2, y + 62, 42, '#f0f9ff', 900, 'center');
  lines.forEach((line, i) => {
    text(line, x + w / 2, y + 128 + i * 34, 19, i === 0 ? '#bae6fd' : '#dbeafe', i === 0 ? 800 : 600, 'center');
  });
  roundRect(x + 105, y + h - 82, w - 210, 48, 24);
  ctx.fillStyle = '#e64545';
  ctx.fill();
  text(footer, x + w / 2, y + h - 58, 18, '#ffffff', 900, 'center');
  ctx.restore();
}

function drawOverlays() {
  if (game.mode === 'title') {
    drawOverlayPanel('NORTHLIGHT CURLING', [
      'Four ends against the Aurora AI',
      'Aim with mouse or ↑ ↓ · curl with A / D',
      'Hold and release Space or mouse to throw',
      'Hold again while sliding to sweep',
      'Closest stones to the button score',
    ], 'CLICK OR PRESS ENTER');
  } else if (game.mode === 'endSummary') {
    const result = game.lastEndResult;
    drawOverlayPanel(`END ${game.end} COMPLETE`, [
      result?.team ? `${TEAMS[result.team].name} scores ${result.points}` : 'Blank end — no score',
      `You ${game.score.you}  ·  Aurora AI ${game.score.ai}`,
      `Hammer next: ${TEAMS[game.hammer].name}`,
      'Guards, draws and takeouts all count.',
    ], 'PRESS ENTER FOR NEXT END');
  } else if (game.mode === 'matchEnd') {
    const won = game.score.you > game.score.ai;
    const tied = game.score.you === game.score.ai;
    drawOverlayPanel(tied ? 'MATCH DRAWN' : won ? 'YOU WIN THE SHEET' : 'AURORA AI WINS', [
      `Final score: You ${game.score.you} · Aurora AI ${game.score.ai}`,
      game.endScores.map((r, i) => `End ${i + 1}: ${r.team ? `${TEAMS[r.team].name} +${r.points}` : 'blank'}`).join('   '),
      won ? 'The button was yours when it mattered.' : 'Run it back and steal the hammer.',
    ], 'PRESS ENTER TO PLAY AGAIN');
  }

  if (game.help) {
    drawOverlayPanel('HOW TO PLAY', [
      'Mouse / ↑ ↓ — aim',
      'A / D — choose curl · S — straight',
      'Hold Space / mouse — charge power',
      'Release — throw the stone',
      'Hold while sliding — sweep',
      'P pause · R restart · M mute · H help',
    ], 'PRESS H TO CLOSE');
  }
  if (game.paused) {
    drawOverlayPanel('PAUSED', ['The ice will wait.'], 'PRESS P TO RESUME');
  }
}

function drawControlsHint() {
  if (!['aim', 'charge', 'slide'].includes(game.mode)) return;
  const hint = game.mode === 'slide'
    ? 'Hold Space / mouse to sweep'
    : 'Aim · A/D curl · hold Space / mouse, release to throw';
  ctx.save();
  roundRect(610, 676, 460, 30, 15);
  ctx.fillStyle = 'rgba(7,17,31,0.68)';
  ctx.fill();
  text(hint, 840, 691, 14, '#dbeafe', 700, 'center');
  ctx.restore();
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#07111f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const shakeX = game.shake ? rand(-game.shake, game.shake) : 0;
  const shakeY = game.shake ? rand(-game.shake, game.shake) : 0;
  ctx.setTransform(viewScale, 0, 0, viewScale, viewX + shakeX * viewScale, viewY + shakeY * viewScale);

  drawBackground();
  drawHud();
  drawSheet();
  for (const stone of game.stones) drawTrail(stone);
  drawAim();
  const sorted = [...game.stones].sort((a, b) => a.y - b.y);
  for (const stone of sorted) drawStone(stone);
  drawBrush();

  for (const p of game.particles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${clamp(p.life / p.maxLife, 0, 1) * 0.85})`;
    ctx.fill();
  }

  drawMessageBar();
  drawControlsHint();
  drawOverlays();
}

// ---- Deterministic screenshot scenes (real game state, frozen for capture) ----
function addSceneStone(team, x, y, vx = 0, vy = 0, trail = false) {
  const stone = makeStone(team, x, y, vx, vy);
  stone.angle = team === 'you' ? -0.5 : 0.7;
  if (trail) {
    for (let i = 0; i < 42; i++) {
      stone.trail.push({ x: x - i * 9, y: y - Math.sin(i / 7) * 13 - i * 0.55, life: 1 - i / 48 });
    }
  }
  game.stones.push(stone);
  return stone;
}

function setupShotScene(name) {
  resetMatch();
  game.end = 2;
  game.score = { you: 3, ai: 2 };
  game.hammer = 'you';
  game.thrown = { you: 5, ai: 5 };
  game.turn = 'you';
  game.mode = 'aim';
  game.aimAngle = -0.035;
  game.curl = 1;
  game.power = 0.34;

  addSceneStone('ai', HOUSE.x - 150, HOUSE.y - 74);
  addSceneStone('you', HOUSE.x - 24, HOUSE.y + 30);
  addSceneStone('ai', HOUSE.x + 48, HOUSE.y - 30);
  addSceneStone('you', HOUSE.x + 8, HOUSE.y - 8);
  addSceneStone('ai', HOUSE.x + 96, HOUSE.y + 66);
  addSceneStone('you', HOUSE.x - 205, HOUSE.y + 92);

  if (name === 'title') {
    game.stones = [];
    game.power = 0;
    game.mode = 'title';
    game.end = 1;
    game.score = { you: 0, ai: 0 };
    game.hammer = 'ai';
    game.thrown = { you: 0, ai: 0 };
    setMessage('Northlight Curling', 'Four ends against the Aurora AI.');
  } else if (name === 'sweep') {
    const active = addSceneStone('you', HOG_X + 18, CENTER_Y - 72, 260, 18, true);
    active.spin = 1;
    game.activeStone = active;
    game.thrown.you = 6;
    game.mode = 'slide';
    game.sweeping = true;
    game.brush = { x: active.x + 44, y: active.y + 4, angle: Math.PI / 2 + 0.35 };
    spawnIceSpray(active.x + 30, active.y, 34, 1.1);
    setMessage('Stone away — sweep!', 'Hold Space or mouse to sweep: farther and straighter.');
  } else if (name === 'score') {
    game.mode = 'endSummary';
    game.thrown = { you: 8, ai: 8 };
    game.lastEndResult = { team: 'you', points: 2 };
    game.score = { you: 5, ai: 2 };
    game.hammer = 'ai';
    setMessage('YOU scores 2 in End 2.', 'Score — You 5, Aurora AI 2. Hammer next: AURORA AI.');
  } else {
    setMessage('Your stone 6 of 8.', 'YOU currently counts 2. Hammer: YOU.');
  }
}

if (shot) setupShotScene(shot);
else resetMatch();

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
