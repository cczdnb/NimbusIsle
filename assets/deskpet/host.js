'use strict';
const stage = document.getElementById('host');
if (window.createCat) window.__createCat = window.createCat;
let api = window.__createCat ? window.__createCat(stage, { coat: 'tuxedo', sleepMinutes: 5 }) : null;
let currentSpecies = 'cat';
let mounting = null;
const keys = new Set();
const buttons = new Set();
let pressedMouse = false;
const sounds = {};
function blip(name) {
  const audio = sounds[name];
  if (!audio) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
let opts = { purrPet: true, purrSleep: false, privacy: false, layout: '65', opacity: 1, engine: '3d', fur: true, character: 'classic', coat: 'tuxedo', species: 'cat', viewer: false, keySound: true, mouseSound: true, veil: false, mood: '', act: '', actText: '', eco: false, phones: false, hint: '', music: false, musicTrack: '', offwork: '', offworkRemain: 0, offworkDir: -1, focus: '', health: '' };
let prevFocus = '', restBubbleUntil = 0, restBubbleTimer = 0;
let appliedLayout = '65';
const mood = {
  enabled: true, annoy: 0, cross: false, crossSince: 0, lastPoke: -1e15,
  strokes: [], wasAsleep: false, petSince: -1, phase: 0, prevPhase: 0,
  hop: 0, hopV: 0, mark: null, spot: null,
};
const MASH_MS = 150;
const CROSS_AT = 0.6;

function poke(amount, t) {
  if (!mood.enabled || amount <= 0) return;
  mood.annoy = Math.min(1, mood.annoy + amount);
  mood.lastPoke = t;
}

function noteKey(t) {
  mood.strokes.push(t);
  if (mood.strokes.filter((at) => t - at < MASH_MS).length >= 4) poke(0.3, t);
}

function angerMark(scene) {
  if (mood.mark) return mood.mark;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.lineCap = 'round';
  g.translate(64, 64);
  g.strokeStyle = '#e23b32';
  g.lineWidth = 10;
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i * Math.PI) / 2 + 0.45);
    g.beginPath();
    g.moveTo(16, -10);
    g.lineTo(36, -22);
    g.moveTo(16, 10);
    g.lineTo(36, 22);
    g.stroke();
    g.restore();
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false,
  }));
  sprite.renderOrder = 50;
  sprite.visible = false;
  scene.add(sprite);
  mood.mark = sprite;
  mood.spot = new THREE.Vector3();
  return sprite;
}

window.yunyuMood = function (ctx) {
  const t = ctx.t;
  const dt = ctx.dt;
  while (mood.strokes.length && t - mood.strokes[0] > 2000) mood.strokes.shift();
  const rate = mood.strokes.length / 2;
  if (mood.enabled && rate > 9) poke((rate - 9) * 0.05 * dt, t);
  if (ctx.petting) {
    if (mood.petSince < 0) mood.petSince = t;
    if (mood.enabled && t - mood.petSince > 4000) poke(0.3 * dt, t);
  } else mood.petSince = -1;
  if (mood.wasAsleep && !ctx.asleep) poke(0.35, t);
  mood.wasAsleep = ctx.asleep;
  if (!mood.enabled || ctx.asleep) {
    mood.annoy = Math.max(0, mood.annoy - dt * 0.4);
    mood.cross = false;
  } else if (t - mood.lastPoke > 2000) {
    mood.annoy = Math.max(0, mood.annoy - 0.1 * dt);
  }
  if (!mood.cross && mood.annoy >= CROSS_AT) {
    mood.cross = true;
    mood.crossSince = t;
    mood.phase = 0;
    mood.prevPhase = 0;
  }
  if (mood.cross && ctx.stopAct) ctx.stopAct();
  if (mood.cross && mood.annoy < CROSS_AT * 0.42 && t - mood.crossSince > 3000) mood.cross = false;
  window.yunyuBusy = mood.cross || mood.annoy > 0.05;
  if (!mood.cross) {
    mood.hopV *= Math.exp(-dt * 6);
    mood.hop *= Math.exp(-dt * 8);
    ctx.board.position.y -= mood.hop * 0.04;
    if (mood.mark) mood.mark.visible = false;
    return;
  }
  mood.prevPhase = mood.phase;
  mood.phase += dt * 2.6;
  const beat = Math.floor(mood.phase);
  const along = mood.phase - beat;
  const resting = beat % 4 === 3;
  const prevAlong = mood.prevPhase - Math.floor(mood.prevPhase);
  const down = resting ? 0.2 : along < 0.72 ? 0.04 : Math.min(1, ((along - 0.72) / 0.28) ** 0.45);
  ctx.poseTail(down, Math.sin(mood.phase * Math.PI) * 0.35);
  ctx.tail.rotation.z += Math.sin(mood.phase * Math.PI * 2) * 0.08;
  if (!resting && prevAlong < 0.72 && along >= 0.72) mood.hopV += 7;
  mood.hopV += -mood.hop * 80 * dt;
  mood.hopV *= Math.exp(-dt * 7);
  mood.hop += mood.hopV * dt;
  ctx.board.position.y -= Math.max(0, mood.hop) * 0.05;
  const mark = angerMark(ctx.scene);
  ctx.head.getWorldPosition(mood.spot);
  mood.spot.y += 0.62;
  mood.spot.x -= 0.2;
  mark.position.copy(mood.spot);
  const pulse = 0.75 + 0.25 * Math.sin(mood.phase * Math.PI * 2);
  mark.scale.setScalar(0.42 * pulse);
  mark.material.opacity = 0.9;
  mark.visible = true;
};
let smoothX = 0.5, smoothY = 0.5;
let audio, purrSource, purrGain;

function setPurr(level) {
  const clip = sounds.purr;
  if (clip) {
    if (!level) { clip.pause(); return; }
    clip.volume = Math.max(0.05, Math.min(1, level));
    if (clip.paused) clip.play().catch(() => {});
    return;
  }
  if (!level) {
    if (purrGain) purrGain.gain.value = 0;
    return;
  }
  if (!audio) {
    audio = new AudioContext();
    const rate = audio.sampleRate;
    const buf = audio.createBuffer(1, rate, rate);
    const data = buf.getChannelData(0);
    let noise = 0;
    for (let i = 0; i < rate; i++) {
      noise = noise * 0.97 + (Math.random() * 2 - 1) * 0.03;
      const hum = Math.sin((2 * Math.PI * 26 * i) / rate);
      const breath = 0.55 + 0.45 * Math.sin((2 * Math.PI * 3.1 * i) / rate);
      data[i] = (noise * 7 + hum * 0.4) * breath;
    }
    purrSource = audio.createBufferSource();
    purrSource.buffer = buf;
    purrSource.loop = true;
    purrGain = audio.createGain();
    purrGain.gain.value = 0;
    purrSource.connect(purrGain);
    purrGain.connect(audio.destination);
    purrSource.start();
  }
  if (audio.state === 'suspended') audio.resume();
  purrGain.gain.value = level;
}

function releaseKeys() {
  keys.clear();
  virtual.clear();
  if (api) api.clear();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-pet="${src}"]`)) { resolve(); return; }
    const script = document.createElement('script');
    script.src = src;
    script.dataset.pet = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(src));
    document.body.appendChild(script);
  });
}

function mountSpecies(id) {
  if (mounting) return mounting;
  const species = id === 'duck' ? 'duck' : 'cat';
  mounting = (async () => {
    // 先留下猫的工厂。鸭子脚本会改写 window.createCat，换回去时还要用原来那只。
    if (window.createCat && !window.__createCat) window.__createCat = window.createCat;
    if (species === 'duck') await loadScript('7paws-duck.js');
    const factory = species === 'duck' ? window.createDuck : window.__createCat;
    if (!factory) return;
    if (api && api.destroy) api.destroy();
    stage.replaceChildren();
    api = factory(stage, { coat: opts.coat || 'tuxedo', sleepMinutes: opts.sleepMinutes || 5 });
    currentSpecies = species;
    framed = '';
    releaseKeys();
  })().finally(() => { mounting = null; });
  return mounting;
}

function apply(message) {
  const privacy = !!message.privacy;
  const privacyChanged = !!opts.privacy !== privacy;
  opts = Object.assign(opts, message);
  opts.privacy = privacy;
  mood.enabled = message.annoy !== false;
  stage.style.opacity = String(opts.opacity == null ? 1 : opts.opacity);
  const species = opts.species || 'cat';
  if (species !== currentSpecies) {
    mountSpecies(species).then(() => { if (currentSpecies === species) apply(opts); });
    return;
  }
  if (!api) return;
  if (privacyChanged) releaseKeys();
  api.setOptions({
    showKeyboard: true,
    showMouse: true,
    followKeys: true,
    leftMouse: !!opts.leftMouse,
    sleepMinutes: opts.sleep ? opts.sleepMinutes : 0,
    showKeyLabels: !!opts.labels && !opts.privacy,
    coat: opts.coat || 'tuxedo',
    character: opts.character || 'classic',
    fur: opts.fur !== false,
    flat: opts.engine === '2d',
    viewer: !!opts.viewer,
    veil: !!opts.veil,
    mood: opts.mood || '',
    phones: !!opts.phones,
    eco: !!opts.eco,
    peek: opts.peek || 'none',
    peekPreview: opts.peekPreview || 'none',
    peekHover: !!opts.peekHover,
    music: !!opts.music,
    musicTrack: opts.musicTrack || '',
    offwork: opts.offwork || '',
    offworkRemain: +opts.offworkRemain || 0,
    offworkDir: +opts.offworkDir || -1,
    focus: opts.focus || '',
    health: opts.health || '',
  });
  if (opts.focus === 'rest' && prevFocus !== 'rest') {
    restBubbleUntil = performance.now() + 6000;
    if (restBubbleTimer) clearTimeout(restBubbleTimer);
    restBubbleTimer = setTimeout(() => { restBubbleTimer = 0; showBubble(); }, 6100);
  } else if (opts.focus !== 'rest' && restBubbleUntil) {
    restBubbleUntil = 0;
  }
  prevFocus = opts.focus || '';
  showBubble();
  driveAct();
  const layout = (opts.layout === '108' || opts.layout === '104') ? '108' : '65';
  if (layout !== appliedLayout) {
    appliedLayout = layout;
    releaseKeys();
    api.setLayout(layout);
  }
}

const bubble = document.getElementById('bubble');
const ACT_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Space', 'Enter', 'Backspace'];
const virtual = new Set();
let yieldUntil = 0;
let actKind = '';
let typeTimer = 0;
let tailTimer = 0;
let burst = 0;
let lastNotice = 0;
let noticed = '';

function hiddenAct() {
  return !!(opts.privacy || opts.veil);
}

function positionBubble() {
  if (!bubble || bubble.hidden) return;
  const anchor = api && api.bubbleAnchor ? api.bubbleAnchor() : null;
  if (anchor && anchor.peek === 'right') {
    bubble.style.left = 'auto';
    bubble.style.right = '10px';
    bubble.style.top = Math.max(8, Math.round(anchor.y - 54)) + 'px';
    bubble.style.transform = 'none';
  } else if (anchor && anchor.peek === 'left') {
    bubble.style.right = 'auto';
    bubble.style.left = '10px';
    bubble.style.top = Math.max(8, Math.round(anchor.y - 54)) + 'px';
    bubble.style.transform = 'none';
  } else {
    bubble.style.left = '50%';
    bubble.style.right = 'auto';
    bubble.style.top = '8px';
    bubble.style.transform = 'translateX(-50%)';
  }
}

function showBubble() {
  if (!bubble) return;
  const rem = +opts.offworkRemain || 0;
  const extra = (opts.offwork === 'celebrate' || opts.offwork === 'finale') ? '快下班啦！'
    : opts.offwork === 'ready_run' ? (rem > 0 ? (rem <= 10 ? `${rem}!` : `倒数 ${rem}s`) : '准备跑路...')
    : opts.offwork === 'sprint' ? (rem > 1 ? `${rem}! 跑路！` : '下班咯！')
    : opts.offwork === 'away' ? ''
    : opts.offwork === 'portal_out' ? '不想回来...'
    : opts.offwork === 'crawl_back' ? '回去扒着...'
    : opts.health === 'drink' ? '喝口水吧'
    : opts.health === 'stand' ? '起来活动下'
    : (performance.now() < restBubbleUntil ? '休息一下' : '');
  const text = hiddenAct() ? '' : (opts.actText || opts.hint || extra);
  bubble.hidden = !text;
  bubble.textContent = text;
  if (text) positionBubble();
}

function pushInput() {
  if (!api) return;
  if (hiddenAct() || performance.now() < yieldUntil) {
    api.setInput(keys, buttons);
    return;
  }
  const merged = new Set(keys);
  virtual.forEach((code) => merged.add(code));
  api.setInput(merged, buttons);
}

function releaseVirtual() {
  virtual.clear();
  pushInput();
}

function noteReal() {
  yieldUntil = performance.now() + 2400;
  releaseVirtual();
}

function stopMotion() {
  if (typeTimer) { clearTimeout(typeTimer); typeTimer = 0; }
  if (tailTimer) { clearTimeout(tailTimer); tailTimer = 0; }
  releaseVirtual();
}

function notice(kind) {
  if (kind !== 'wait' && kind !== 'error' && kind !== 'done') return;
  const now = performance.now();
  if (kind === noticed && now - lastNotice < 1200) return;
  noticed = kind;
  lastNotice = now;
  blip(kind);
}

function scheduleType(delay) {
  if (typeTimer) clearTimeout(typeTimer);
  typeTimer = setTimeout(() => {
    typeTimer = 0;
    if (actKind !== 'type' || hiddenAct()) return;
    if (performance.now() < yieldUntil) { scheduleType(260); return; }
    const code = ACT_KEYS[Math.floor(Math.random() * ACT_KEYS.length)];
    virtual.add(code);
    pushInput();
    setTimeout(() => { virtual.delete(code); pushInput(); }, 55 + Math.floor(Math.random() * 55));
    burst -= 1;
    if (burst <= 0) {
      burst = 5 + Math.floor(Math.random() * 8);
      scheduleType(300 + Math.floor(Math.random() * 300));
    } else {
      scheduleType(75 + Math.floor(Math.random() * 105));
    }
  }, delay);
}

function scheduleTail() {
  let taps = 0;
  const step = () => {
    tailTimer = 0;
    if (actKind !== 'tail' || hiddenAct()) return;
    if (performance.now() < yieldUntil) { tailTimer = setTimeout(step, 400); return; }
    if (taps >= 2) { taps = 0; tailTimer = setTimeout(step, 800); return; }
    if (api && api.patTail) api.patTail();
    virtual.add('Enter');
    pushInput();
    setTimeout(() => { virtual.delete('Enter'); pushInput(); }, 140);
    taps += 1;
    tailTimer = setTimeout(step, 360);
  };
  tailTimer = setTimeout(step, 40);
}

function driveAct() {
  const kind = hiddenAct() ? '' : (opts.act || '');
  if (kind === actKind) return;
  stopMotion();
  actKind = kind;
  notice(kind);
  if (kind === 'type') {
    burst = 5 + Math.floor(Math.random() * 8);
    scheduleType(40);
  } else if (kind === 'tail') {
    scheduleTail();
  }
}

function gaze(nx, ny, dx, dy) {
  if (!api) return;
  const k = 1 - Math.exp(-0.033 * 14);
  smoothX += (nx - smoothX) * k;
  smoothY += (ny - smoothY) * k;
  const center = (opts.layout === '108' || opts.layout === '104') ? 0.49 : 0.47;
  api.setPointerNdc(Math.tanh((smoothX - center) * 1.1), Math.tanh((smoothY - 0.33) * 1.1));
  if (dx || dy) {
    api.nudgeMouse(Math.max(-0.16, Math.min(0.16, dx)), Math.max(-0.12, Math.min(0.12, dy)));
    api.mouseMoved();
    api.setMouseActive();
  }
}

if (window.chrome && chrome.webview) {
  chrome.webview.addEventListener('message', (event) => {
    const message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    if (!message) return;
    if (message.t === 'opt') apply(message);
    else if (message.t === 'key' && api) {
      if (opts.privacy) {
        noteReal();
        if (keys.size) releaseKeys();
        if (message.down && !message.repeat) {
          noteKey(performance.now());
          api.tap(message.side === 'L' ? 'Left' : 'Right');
        }
        return;
      }
      if (!message.code) {
        if (message.down && !message.repeat) {
          noteReal();
          noteKey(performance.now());
          api.tap(message.side === 'L' ? 'Left' : 'Right');
        }
        return;
      }
      if (message.down) {
        if (message.repeat) return;
        keys.add(message.code);
        noteKey(performance.now());
        noteReal();
        if (opts.keySound !== false) blip('key');
      } else keys.delete(message.code);
      pushInput();
    } else if (message.t === 'mouse' && api) {
      buttons.clear();
      if (message.btn & 1) buttons.add(0);
      if (message.btn & 2) buttons.add(2);
      if (message.btn & 4) buttons.add(1);
      if (opts.mouseSound !== false && buttons.size && !pressedMouse) blip('mouse');
      if (buttons.size && !pressedMouse) noteReal();
      pressedMouse = buttons.size > 0;
      pushInput();
      if (message.nx != null) gaze(message.nx, message.ny, message.dx || 0, message.dy || 0);
    }
  });
}

let framed = '';
function postFrame() {
  if (!api || !window.chrome || !chrome.webview) return;
  const sig = `${opts.layout}:${opts.leftMouse ? 1 : 0}:${opts.character || ''}:${opts.engine || ''}:${currentSpecies}:${opts.viewer ? 1 : 0}`;
  if (framed === sig) return;
  const regions = api.hitRegions();
  if (!regions.length) return;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const region of regions) {
    x0 = Math.min(x0, region[0]);
    y0 = Math.min(y0, region[1]);
    x1 = Math.max(x1, region[0] + region[2]);
    y1 = Math.max(y1, region[1] + region[3]);
  }
  const w = x1 - x0;
  const h = y1 - y0;
  if (!(w >= 0.2 && h >= 0.2 && x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1)) return;
  framed = sig;
  chrome.webview.postMessage({ t: 'frame', r: [x0, y0, w, h] });
}

const flat = document.getElementById('flat');
const flatCtx = flat.getContext('2d');
const FLAT_FUR = {
  tuxedo: '#151515', orange: '#e9973f', tabby: '#a08a6c', calico: '#f4efe4', white: '#f8f6ef', blue: '#8090a0',
  yellow: '#ffdc4a', khaki: '#dcb378', mint: '#c2ecd4', pink: '#ffd1dc',
};
function drawFlat() {
  if (!flat || !api || !api.flatPose) return;
  const pose = api.flatPose();
  const show = !!(pose && pose.show);
  flat.style.display = show ? 'block' : 'none';
  if (!show) return;
  const w = flat.clientWidth, h = flat.clientHeight;
  if (flat.width !== w || flat.height !== h) { flat.width = w; flat.height = h; }
  const g = flatCtx;
  g.clearRect(0, 0, w, h);
  const px = p => ({ x: p.x * w, y: p.y * h });
  const head = px(pose.head), left = px(pose.left), right = px(pose.right);
  const isDuck = currentSpecies === 'duck';
  const fur = isDuck
    ? (opts.coat === 'blue' ? '#b3d2f2' : (FLAT_FUR[opts.coat] || '#ffdc4a'))
    : (FLAT_FUR[opts.coat] || '#151515');
  const ink = isDuck ? '#6b4218' : (fur === '#f8f6ef' || fur === '#f4efe4' ? '#8a8676' : '#f4efe4');
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = ink;
  g.fillStyle = fur;
  const body = { x: (head.x + (left.x + right.x) / 2) / 2, y: (head.y + (left.y + right.y) / 2) / 2 + 8 };
  g.beginPath();
  g.ellipse(body.x, body.y, 46, 34, 0, 0, Math.PI * 2);
  g.fill(); g.stroke();
  if (!isDuck) {
    g.beginPath();
    g.moveTo(body.x - 30, body.y);
    g.quadraticCurveTo(body.x - 70, body.y - 36, body.x - 54, body.y - 64);
    g.stroke();
  }
  [left, right].forEach(paw => {
    g.beginPath();
    g.ellipse(paw.x, paw.y, 16, 11, 0, 0, Math.PI * 2);
    g.fill(); g.stroke();
  });
  g.beginPath();
  g.arc(head.x, head.y, 28, 0, Math.PI * 2);
  g.fill(); g.stroke();
  if (opts.phones) {
    g.strokeStyle = '#2c3036';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(head.x, head.y - 4, 30, Math.PI * 1.05, Math.PI * 1.95);
    g.stroke();
    g.strokeStyle = ink;
    g.lineWidth = 3;
  }
  if (isDuck) {
    [[-5, -28, -9, -37], [0, -29, 0, -40], [5, -28, 9, -36]].forEach(([x0, y0, x1, y1]) => {
      g.beginPath(); g.moveTo(head.x + x0, head.y + y0); g.lineTo(head.x + x1, head.y + y1); g.stroke();
    });
    g.fillStyle = '#f89b30';
    g.beginPath();
    g.ellipse(head.x, head.y + 8, 12, 6, 0, 0, Math.PI * 2);
    g.fill(); g.stroke();
    g.fillStyle = pose.asleep ? ink : '#1e1612';
  } else {
    [[-16, -22], [16, -22]].forEach(([dx, dy]) => {
      g.beginPath();
      g.moveTo(head.x + dx * 0.4, head.y + dy * 0.2);
      g.lineTo(head.x + dx, head.y + dy);
      g.lineTo(head.x + dx * 0.15, head.y + dy * 0.35);
      g.closePath();
      g.fill(); g.stroke();
    });
    g.fillStyle = pose.asleep ? ink : '#f7f3ea';
  }
  g.beginPath();
  g.arc(head.x - 10, head.y - 2, 4, 0, Math.PI * 2);
  g.arc(head.x + 10, head.y - 2, 4, 0, Math.PI * 2);
  g.fill();
}

setInterval(() => {
  if (!api || !window.chrome || !chrome.webview) return;
  postFrame();
  const regions = api.hitRegions();
  if (regions.length) chrome.webview.postMessage({ t: 'hit', r: regions });
  const state = api.state();
  const level = state === 'petting' && opts.purrPet ? 0.45 : state === 'sleeping' && opts.purrSleep ? 0.18 : 0;
  setPurr(level);
}, 180);

['key', 'mouse', 'purr', 'wait', 'error', 'done'].forEach((name) => {
  const audio = new Audio(`sfx/${name}.wav`);
  audio.preload = 'auto';
  if (name === 'purr') audio.loop = true;
  sounds[name] = audio;
});

let flatAt = 0;
(function flatFrame(t) {
  requestAnimationFrame(flatFrame);
  if (opts.eco && t - flatAt < 33) return;
  flatAt = t;
  positionBubble();
  if (opts.engine === '2d') drawFlat();
  else if (flat && flat.style.display !== 'none') flat.style.display = 'none';
})();
