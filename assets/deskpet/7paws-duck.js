// 7paws 小黄鸭精修重塑版：手绘插画风 Soft-Toon 着色 + 视图空间均匀深棕描边 +
// 圆润胖腮帮包子头 + 精致微笑鸭嘴 + 渐变腮红 + 圆角方形邮差包与宽斜挎带 + 机械键盘鼠标。
// 对外暴露 window.createCat 与 window.createDuck，与 host.js / index-duck.html / duck-preview.html 完全兼容。
window.createCat = function (host, options = {}) {
const stageEl = host, hintEl = document.createElement('div');
const stubs = {}, $ = id => stubs[id] || (stubs[id] = document.createElement(id.startsWith('btn') ? 'button' : 'div'));
const offs = [], on = (type, fn, opt) => { window.addEventListener(type, fn, opt); offs.push(() => window.removeEventListener(type, fn, opt)); };
let dead = false, raf = 0, followKeys = false, showKeyLabels = true, lastStrikeAt = -1e9, idleTick = 0;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.localClippingEnabled = true; }
catch (e) { return null; }
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
renderer.setClearColor(0x000000, 0);
stageEl.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(29, 1, 0.1, 100);
const CAM = V(0, 4.45, 11.2), LOOK = V(0, 1.32, 0.45);
const VIEW = new URLSearchParams(location.search);

const flat = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
const onFace = (color, k) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 * k, polygonOffsetUnits: -4 * k });

const uPortalClip = { value: new THREE.Vector4(0, 0, 0, -9999) };

/* ---------- Soft-Toon illustration shader (studio-lit, never black in transparent WebView) ---------- */
function toonMat(baseHex, shadowHex, lightHex, opts = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(baseHex) },
      uShadow: { value: new THREE.Color(shadowHex) },
      uLight: { value: new THREE.Color(lightHex) },
      uRimAmt: { value: opts.rim == null ? 0.14 : opts.rim },
      uSpecAmt: { value: opts.spec == null ? 0.08 : opts.spec },
      uFlat: { value: 0 },
      uClipPlane: uPortalClip,
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vViewDir = normalize(-mv.xyz);
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uBase;
      uniform vec3 uShadow;
      uniform vec3 uLight;
      uniform float uRimAmt;
      uniform float uSpecAmt;
      uniform float uFlat;
      uniform vec4 uClipPlane;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        if (uClipPlane.w > -900.0 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < 0.0) discard;
        if (uFlat > 0.5) { gl_FragColor = vec4(uBase, 1.0); return; }
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(vViewDir);
        vec3 L = normalize(vec3(-0.32, 0.78, 0.62));
        float ndl = dot(N, L);
        // Smooth warm illustration shading: soft shadow -> main tone -> gentle sunlit highlight
        float shadeT = smoothstep(-0.62, 0.10, ndl);
        float lightT = smoothstep(0.58, 1.0, ndl);
        vec3 col = mix(uShadow, uBase, shadeT);
        col = mix(col, uLight, lightT * 0.16);
        // Subtle warm bounce on underside/edges so it looks plush, not plastic
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 22.0) * uSpecAmt;
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6) * uRimAmt;
        col += vec3(spec * 0.22) + (uLight - uBase) * fres * 0.10;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.userData.isToon = true;
  return mat;
}

// Uniform screen-consistent outline in view space (stays even on squashed/ellipsoidal meshes)
function outlineMat(colorHex, width = 0.042) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uWidth: { value: width },
      uClipPlane: uPortalClip,
    },
    vertexShader: `
      uniform float uWidth;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vec3 nV = normalize(normalMatrix * normal);
        mv.xyz += nV * uWidth;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec4 uClipPlane;
      varying vec3 vWorldPos;
      void main() {
        if (uClipPlane.w > -900.0 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < 0.0) discard;
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
  });
  return mat;
}

function makeBlushTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const M = {
  fur: toonMat('#ffe04d', '#e5a928', '#fff49c', { rim: 0.18, spec: 0.06, doubleSide: true }),
  head: toonMat('#ffe04d', '#e5a928', '#fff49c', { rim: 0.18, spec: 0.06, doubleSide: true }),
  lid: onFace('#ffe04d', 3),
  blush: new THREE.MeshBasicMaterial({ color: '#ff9c63', map: makeBlushTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
  shut: onFace('#5a3314', 1),
  eye: onFace('#1e1612', 1),
  pupil: onFace('#ffffff', 2),
  line: outlineMat('#68431f', 0.028),
  lineThin: outlineMat('#68431f', 0.017),
  lineInk: flat('#5a3314', { side: THREE.DoubleSide }),
  beak: toonMat('#ff9e34', '#d97214', '#ffc56b', { rim: 0.14, spec: 0.16 }),
  beakDark: toonMat('#eb8524', '#c2610c', '#ffb252', { rim: 0.1, spec: 0.08 }),
  foot: toonMat('#f7962b', '#cf6e12', '#ffbc63', { rim: 0.12, spec: 0.10 }),
  tongue: flat('#eb7588'),
  bag: toonMat('#b8834b', '#87572a', '#d8a66e', { rim: 0.10, spec: 0.07 }),
  bagDark: toonMat('#9d6b38', '#734820', '#bd8a54', { rim: 0.08, spec: 0.05 }),
  strap: toonMat('#a6723d', '#784c22', '#c7935c', { rim: 0.08, spec: 0.05, doubleSide: true }),
  buckle: toonMat('#f7d559', '#c4961a', '#fff0a6', { rim: 0.18, spec: 0.30 }),
};
const ALL_OUTLINES = [M.line, M.lineThin];

/* ---------- desk, keyboard (65% & 108% mechanical), mouse ---------- */
const deskMat = flat('#e9ebb6'), deskEdge = flat('#1c1d1a');
const desk = new THREE.Mesh(new THREE.BoxGeometry(40, 0.4, 7), deskMat); desk.position.set(0, -0.2, 1.2); scene.add(desk); desk.visible = false;
const horizon = new THREE.Mesh(new THREE.BoxGeometry(40, 0.05, 0.05), deskEdge); horizon.position.set(0, 0.0, -2.3); scene.add(horizon); horizon.visible = false;

const KB = { z0: 1.08 }, KEY_TOP = 0.11;
const roundedSlab = (w, d, r, hgt) => {
  const sh = new THREE.Shape(), x = w / 2, y = d / 2;
  sh.moveTo(-x + r, -y); sh.lineTo(x - r, -y); sh.quadraticCurveTo(x, -y, x, -y + r);
  sh.lineTo(x, y - r); sh.quadraticCurveTo(x, y, x - r, y); sh.lineTo(-x + r, y);
  sh.quadraticCurveTo(-x, y, -x, y - r); sh.lineTo(-x, -y + r); sh.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(sh, { depth: hgt, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); return g;
};
const KEY_TOPS = { plain: '#fffdf7', mod: '#f1e9d8', orange: '#f5a536' };
const KEY_SIDES = { plain: '#ded5c3', mod: '#cfc3ad', orange: '#c77a18' };
const hitColor = new THREE.Color('#ffbe42');
const keyTone = spec => (spec.accent === 'orange' || spec.accent === 'accent') ? 'orange' : spec.accent === 'mod' ? 'mod' : 'plain';

const K = (code, label, uStart, rowY, uWidth = 1, extra = {}) => ({ code, label, uStart, rowY, uWidth, ...extra });
const KEYS_65 = [
  K('Escape', 'Esc', 0, 0, 1, { accent: 'mod' }),
  K('Digit1', '1', 1, 0), K('Digit2', '2', 2, 0), K('Digit3', '3', 3, 0), K('Digit4', '4', 4, 0), K('Digit5', '5', 5, 0),
  K('Digit6', '6', 6, 0), K('Digit7', '7', 7, 0), K('Digit8', '8', 8, 0), K('Digit9', '9', 9, 0), K('Digit0', '0', 10, 0),
  K('Minus', '-', 11, 0), K('Equal', '=', 12, 0), K('Backspace', '⌫', 13, 0, 2, { accent: 'mod' }),
  K('Tab', '⇥', 0, 1, 1.5, { accent: 'mod' }),
  K('KeyQ', 'Q', 1.5, 1), K('KeyW', 'W', 2.5, 1, 1, { accent: 'orange' }), K('KeyE', 'E', 3.5, 1), K('KeyR', 'R', 4.5, 1), K('KeyT', 'T', 5.5, 1),
  K('KeyY', 'Y', 6.5, 1), K('KeyU', 'U', 7.5, 1), K('KeyI', 'I', 8.5, 1), K('KeyO', 'O', 9.5, 1), K('KeyP', 'P', 10.5, 1),
  K('BracketLeft', '[', 11.5, 1), K('BracketRight', ']', 12.5, 1), K('Backslash', '\\', 13.5, 1, 1.5, { accent: 'mod' }),
  K('CapsLock', '⇪', 0, 2, 1.75, { accent: 'mod' }),
  K('KeyA', 'A', 1.75, 2, 1, { accent: 'orange' }), K('KeyS', 'S', 2.75, 2, 1, { accent: 'orange' }), K('KeyD', 'D', 3.75, 2, 1, { accent: 'orange' }),
  K('KeyF', 'F', 4.75, 2), K('KeyG', 'G', 5.75, 2), K('KeyH', 'H', 6.75, 2), K('KeyJ', 'J', 7.75, 2), K('KeyK', 'K', 8.75, 2), K('KeyL', 'L', 9.75, 2),
  K('Semicolon', ';', 10.75, 2), K('Quote', "'", 11.75, 2), K('Enter', '↵', 12.75, 2, 2.25, { accent: 'orange' }),
  K('ShiftLeft', '⇧', 0, 3, 2.25, { accent: 'mod' }),
  K('KeyZ', 'Z', 2.25, 3), K('KeyX', 'X', 3.25, 3), K('KeyC', 'C', 4.25, 3), K('KeyV', 'V', 5.25, 3), K('KeyB', 'B', 6.25, 3),
  K('KeyN', 'N', 7.25, 3), K('KeyM', 'M', 8.25, 3), K('Comma', ',', 9.25, 3), K('Period', '.', 10.25, 3), K('Slash', '/', 11.25, 3),
  K('ShiftRight', '⇧', 12.25, 3, 2.75, { accent: 'mod' }),
  K('ControlLeft', 'Ctrl', 0, 4, 1.25, { accent: 'mod' }), K('MetaLeft', 'Win', 1.25, 4, 1.25, { accent: 'mod' }), K('AltLeft', 'Alt', 2.5, 4, 1.25, { accent: 'mod' }),
  K('Space', '␣', 3.75, 4, 6.25), K('AltRight', 'Alt', 10, 4, 1, { accent: 'mod' }),
  K('ArrowLeft', '←', 11, 4, 1, { accent: 'mod' }), K('ArrowDown', '↓', 12, 4, 1, { accent: 'mod' }), K('ArrowUp', '↑', 13, 4, 1, { accent: 'mod' }), K('ArrowRight', '→', 14, 4, 1, { accent: 'mod' }),
];
const F_ON_65 = { F1: 'Digit1', F2: 'Digit2', F3: 'Digit3', F4: 'Digit4', F5: 'Digit5', F6: 'Digit6', F7: 'Digit7', F8: 'Digit8', F9: 'Digit9', F10: 'Digit0', F11: 'Minus', F12: 'Equal', Backquote: 'Escape', Delete: 'Backspace' };
const NAV_X = 15.35, NUM_X = 18.7;
const KEYS_104 = [
  K('Escape', 'Esc', 0, 0, 1, { accent: 'mod' }),
  K('F1', 'F1', 2, 0), K('F2', 'F2', 3, 0), K('F3', 'F3', 4, 0), K('F4', 'F4', 5, 0),
  K('F5', 'F5', 6.5, 0), K('F6', 'F6', 7.5, 0), K('F7', 'F7', 8.5, 0), K('F8', 'F8', 9.5, 0),
  K('F9', 'F9', 11, 0), K('F10', 'F10', 12, 0), K('F11', 'F11', 13, 0), K('F12', 'F12', 14, 0),
  K('PrintScreen', 'Prt', NAV_X, 0, 1, { accent: 'mod' }), K('ScrollLock', 'Scr', NAV_X + 1, 0, 1, { accent: 'mod' }), K('Pause', 'Pau', NAV_X + 2, 0, 1, { accent: 'mod' }),
  K('AudioVolumeMute', '静', NUM_X, 0, 1, { accent: 'mod' }), K('AudioVolumeDown', '音-', NUM_X + 1, 0, 1, { accent: 'mod' }), K('AudioVolumeUp', '音+', NUM_X + 2, 0, 1, { accent: 'mod' }), K('LaunchApp2', '计', NUM_X + 3, 0, 1, { accent: 'mod' }),
  K('Backquote', '`', 0, 1.25, 1, { accent: 'plain' }),
  K('Digit1', '1', 1, 1.25), K('Digit2', '2', 2, 1.25), K('Digit3', '3', 3, 1.25), K('Digit4', '4', 4, 1.25), K('Digit5', '5', 5, 1.25),
  K('Digit6', '6', 6, 1.25), K('Digit7', '7', 7, 1.25), K('Digit8', '8', 8, 1.25), K('Digit9', '9', 9, 1.25), K('Digit0', '0', 10, 1.25),
  K('Minus', '-', 11, 1.25), K('Equal', '=', 12, 1.25), K('Backspace', '⌫', 13, 1.25, 2, { accent: 'mod' }),
  K('Insert', 'Ins', NAV_X, 1.25, 1, { accent: 'mod' }), K('Home', 'Hm', NAV_X + 1, 1.25, 1, { accent: 'mod' }), K('PageUp', 'PU', NAV_X + 2, 1.25, 1, { accent: 'mod' }),
  K('NumLock', 'Num', NUM_X, 1.25, 1, { accent: 'mod' }), K('NumpadDivide', '/', NUM_X + 1, 1.25, 1, { accent: 'mod' }), K('NumpadMultiply', '*', NUM_X + 2, 1.25, 1, { accent: 'mod' }), K('NumpadSubtract', '-', NUM_X + 3, 1.25, 1, { accent: 'mod' }),
  K('Tab', '⇥', 0, 2.25, 1.5, { accent: 'mod' }),
  K('KeyQ', 'Q', 1.5, 2.25), K('KeyW', 'W', 2.5, 2.25, 1, { accent: 'orange' }), K('KeyE', 'E', 3.5, 2.25), K('KeyR', 'R', 4.5, 2.25), K('KeyT', 'T', 5.5, 2.25),
  K('KeyY', 'Y', 6.5, 2.25), K('KeyU', 'U', 7.5, 2.25), K('KeyI', 'I', 8.5, 2.25), K('KeyO', 'O', 9.5, 2.25), K('KeyP', 'P', 10.5, 2.25),
  K('BracketLeft', '[', 11.5, 2.25), K('BracketRight', ']', 12.5, 2.25), K('Backslash', '\\', 13.5, 2.25, 1.5, { accent: 'mod' }),
  K('Delete', 'Del', NAV_X, 2.25, 1, { accent: 'mod' }), K('End', 'End', NAV_X + 1, 2.25, 1, { accent: 'mod' }), K('PageDown', 'PD', NAV_X + 2, 2.25, 1, { accent: 'mod' }),
  K('Numpad7', '7', NUM_X, 2.25), K('Numpad8', '8', NUM_X + 1, 2.25), K('Numpad9', '9', NUM_X + 2, 2.25), K('NumpadAdd', '+', NUM_X + 3, 2.25, 1, { accent: 'mod', rowSpan: 2 }),
  K('CapsLock', '⇪', 0, 3.25, 1.75, { accent: 'mod' }),
  K('KeyA', 'A', 1.75, 3.25, 1, { accent: 'orange' }), K('KeyS', 'S', 2.75, 3.25, 1, { accent: 'orange' }), K('KeyD', 'D', 3.75, 3.25, 1, { accent: 'orange' }),
  K('KeyF', 'F', 4.75, 3.25), K('KeyG', 'G', 5.75, 3.25), K('KeyH', 'H', 6.75, 3.25), K('KeyJ', 'J', 7.75, 3.25), K('KeyK', 'K', 8.75, 3.25), K('KeyL', 'L', 9.75, 3.25),
  K('Semicolon', ';', 10.75, 3.25), K('Quote', "'", 11.75, 3.25), K('Enter', '⏎', 12.75, 3.25, 2.25, { accent: 'accent' }),
  K('Numpad4', '4', NUM_X, 3.25), K('Numpad5', '5', NUM_X + 1, 3.25), K('Numpad6', '6', NUM_X + 2, 3.25),
  K('ShiftLeft', '⇧', 0, 4.25, 2.25, { accent: 'mod' }),
  K('KeyZ', 'Z', 2.25, 4.25), K('KeyX', 'X', 3.25, 4.25), K('KeyC', 'C', 4.25, 4.25), K('KeyV', 'V', 5.25, 4.25), K('KeyB', 'B', 6.25, 4.25),
  K('KeyN', 'N', 7.25, 4.25), K('KeyM', 'M', 8.25, 4.25), K('Comma', ',', 9.25, 4.25), K('Period', '.', 10.25, 4.25), K('Slash', '/', 11.25, 4.25),
  K('ShiftRight', '⇧', 12.25, 4.25, 2.75, { accent: 'mod' }),
  K('ArrowUp', '↑', NAV_X + 1, 4.25, 1, { accent: 'mod' }),
  K('Numpad1', '1', NUM_X, 4.25), K('Numpad2', '2', NUM_X + 1, 4.25), K('Numpad3', '3', NUM_X + 2, 4.25), K('NumpadEnter', '↵', NUM_X + 3, 4.25, 1, { accent: 'mod', rowSpan: 2 }),
  K('ControlLeft', 'Ctrl', 0, 5.25, 1.25, { accent: 'mod' }), K('MetaLeft', 'Win', 1.25, 5.25, 1.25, { accent: 'mod' }), K('AltLeft', 'Alt', 2.5, 5.25, 1.25, { accent: 'mod' }),
  K('Space', '␣', 3.75, 5.25, 6.25, { accent: 'plain' }),
  K('AltRight', 'Alt', 10, 5.25, 1.25, { accent: 'mod' }), K('MetaRight', 'Win', 11.25, 5.25, 1.25, { accent: 'mod' }), K('ContextMenu', '▤', 12.5, 5.25, 1.25, { accent: 'mod' }), K('ControlRight', 'Ctrl', 13.75, 5.25, 1.25, { accent: 'mod' }),
  K('ArrowLeft', '←', NAV_X, 5.25, 1, { accent: 'mod' }), K('ArrowDown', '↓', NAV_X + 1, 5.25, 1, { accent: 'mod' }), K('ArrowRight', '→', NAV_X + 2, 5.25, 1, { accent: 'mod' }),
  K('Numpad0', '0', NUM_X, 5.25, 2), K('NumpadDecimal', '.', NUM_X + 2, 5.25, 1),
];

const LAYOUTS = {};
const keyWorld = new THREE.Vector3();
function inkMaterial(text, orange) {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 64;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 128, 64);
  g.fillStyle = orange ? '#ffffff' : '#4a3520';
  g.font = '700 ' + (text.length > 2 ? 28 : text.length > 1 ? 36 : 48) + 'px "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(canvas);
  return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
}
function buildLayout(id, totalUnits, totalRows, specs) {
  const U = id === '108' ? 0.122 : 0.152;
  const capH = id === '108' ? 0.048 : 0.056;
  const boardH = 0.112;
  const width = totalUnits * U + 0.14, depth = totalRows * U + 0.14;
  const group = new THREE.Group();
  group.position.set(0.24, 0.015, 1.28);
  group.rotation.set(0.06, -0.042, 0);
  scene.add(group);
  const bezel = new THREE.Mesh(roundedSlab(width - 0.014, depth - 0.014, 0.06, 0.014), flat('#4a392c'));
  bezel.position.y = boardH - 0.008;
  const plate = new THREE.Mesh(roundedSlab(width - 0.062, depth - 0.062, 0.044, 0.008), flat('#2e231b'));
  plate.position.y = boardH + 0.004;
  group.add(new THREE.Mesh(roundedSlab(width, depth, 0.068, boardH), flat('#3a2c22')), bezel, plate);
  const restY = boardH + 0.008;
  const sideLen = 0.5 * Math.SQRT2;
  const keyMap = new Map();
  for (const spec of specs) {
    const span = spec.rowSpan || 1;
    const uCenter = spec.uStart + spec.uWidth / 2;
    const rCenter = spec.rowY + span / 2;
    const lx = (totalUnits / 2 - uCenter) * U;
    const lz = (totalRows / 2 - rCenter) * U;
    const kw = Math.max(0.05, spec.uWidth * U * 0.87);
    const kd = Math.max(0.05, span * U * 0.87);
    const sideGeo = new THREE.CylinderGeometry(0.40, 0.50, 1, 4);
    sideGeo.rotateY(Math.PI / 4);
    sideGeo.scale(kw / sideLen, capH, kd / sideLen);
    sideGeo.translate(0, capH / 2, 0);
    const tone = keyTone(spec);
    const sideBase = new THREE.Color(KEY_SIDES[tone]);
    const topBase = new THREE.Color(KEY_TOPS[tone]);
    const side = new THREE.Mesh(sideGeo, new THREE.MeshBasicMaterial({ color: sideBase }));
    const top = new THREE.Mesh(new THREE.PlaneGeometry(kw * 0.78, kd * 0.72), new THREE.MeshBasicMaterial({ color: topBase }));
    top.rotation.x = -Math.PI / 2; top.rotation.z = Math.PI; top.position.y = capH + 0.001;
    const mesh = new THREE.Group(); mesh.add(side, top);
    if (spec.label && spec.label !== '␣') {
      const ink = new THREE.Mesh(new THREE.PlaneGeometry(kw * 0.7, kd * 0.48), inkMaterial(spec.label, tone === 'orange'));
      ink.rotation.x = -Math.PI / 2; ink.rotation.z = Math.PI; ink.position.y = capH + 0.003;
      mesh.add(ink);
    }
    mesh.position.set(lx, restY, lz); group.add(mesh);
    keyMap.set(spec.code, { code: spec.code, label: spec.label, mesh, side, top, sideBase, topBase, localX: lx, x: lx, z: lz, restY, down: false, glow: 0 });
  }
  const mouseX = 0.24 - width / 2 - 0.78;
  const layout = { id, group, keys: keyMap, boardX: 0.24, mouseX, mouseZ: 1.48, mouseAt: V(mouseX, 0.02, 1.48) };
  LAYOUTS[id] = layout;
  return layout;
}
function rememberKeys(layout) {
  layout.group.updateWorldMatrix(true, true);
  layout.keys.forEach(k => { k.mesh.getWorldPosition(keyWorld); k.x = keyWorld.x; k.z = keyWorld.z; });
}
buildLayout('65', 15, 5, KEYS_65);
buildLayout('108', 22.7, 6.25, KEYS_104);
let activeLayout = LAYOUTS['65'];
let board = activeLayout.group;
let keys = activeLayout.keys;
let MOUSE_AT = activeLayout.mouseAt.clone();
let showKeyboard = true, showMouse = true;
LAYOUTS['108'].group.visible = false;
rememberKeys(LAYOUTS['65']); rememberKeys(LAYOUTS['108']);
const mouseGroup = new THREE.Group(); mouseGroup.position.copy(MOUSE_AT); scene.add(mouseGroup);
let MOUSE_PAW = 'L', DESK_DIR = 1;
function placeDesk() {
  for (const layout of Object.values(LAYOUTS)) {
    layout.group.position.x = layout.boardX * DESK_DIR;
    layout.keys.forEach(k => { k.mesh.position.x = k.localX * DESK_DIR; });
    layout.mouseAt.x = layout.mouseX * DESK_DIR;
    rememberKeys(layout);
  }
  MOUSE_AT.copy(activeLayout.mouseAt);
  mouseShape.scale.x = DESK_DIR;
}
function setHanded(leftMouse) {
  DESK_DIR = leftMouse ? -1 : 1; MOUSE_PAW = leftMouse ? 'R' : 'L';
  placeDesk();
}
function applyLayout(id) {
  const next = (id === '108' || id === '104') ? LAYOUTS['108'] : LAYOUTS['65'];
  if (next === activeLayout) { next.group.visible = showKeyboard; return; }
  [...S.down.keys()].forEach(keyUp);
  shownKeys = new Set(); downAt.clear();
  for (const layout of Object.values(LAYOUTS)) {
    layout.group.visible = layout === next && showKeyboard;
    layout.keys.forEach(k => { k.down = false; k.glow = 0; k.mesh.position.y = k.restY; k.side.material.color.copy(k.sideBase); k.top.material.color.copy(k.topBase); });
  }
  activeLayout = next;
  board = next.group;
  keys = next.keys;
  MOUSE_AT.copy(next.mouseAt);
  mouseGroup.position.set(MOUSE_AT.x, MOUSE_AT.y, MOUSE_AT.z);
  S.wigX = 0; S.wigZ = 0; S.lastMouse = -1e9;
}
const LEFT_HAND = new Set(['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Tab', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'CapsLock', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'ShiftLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'ControlLeft', 'AltLeft', 'MetaLeft']);
const pawFor = code => LEFT_HAND.has(code) ? 'R' : 'L';

const mouseShape = new THREE.Group(); mouseShape.rotation.y = -0.08; mouseGroup.add(mouseShape);
const MW = 0.30, ML = 0.40;
const oval = (w, d, h, color) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, h, 28), flat(color)); m.scale.set(w, 1, d); return m; };
mouseShape.add(oval(MW * 2.08, ML * 2.08, 0.028, '#3a2c22'));
const mouseBody = oval(MW * 1.92, ML * 1.92, 0.04, '#fffdf7'); mouseBody.position.y = 0.012; mouseShape.add(mouseBody);
const mouseLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.012, 24, 1, false, -Math.PI / 2, Math.PI), new THREE.MeshBasicMaterial({ color: '#ffbe42', transparent: true, opacity: 0, depthWrite: false }));
mouseLeft.scale.set(MW * 1.7, 1, ML * 0.85); mouseLeft.position.set(0, 0.036, ML * 0.42);
const mouseRight = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.012, 24, 1, false, Math.PI / 2, Math.PI), new THREE.MeshBasicMaterial({ color: '#ff8547', transparent: true, opacity: 0, depthWrite: false }));
mouseRight.scale.set(MW * 1.7, 1, ML * 0.85); mouseRight.position.set(0, 0.036, ML * 0.42);
mouseShape.add(mouseLeft, mouseRight);
const seamH = new THREE.Mesh(new THREE.BoxGeometry(MW * 1.85, 0.014, 0.012), flat('#4a392c')); seamH.position.set(0, 0.04, ML * 0.02);
const seamV = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, ML * 0.82), flat('#4a392c')); seamV.position.set(0, 0.042, ML * 0.42);
mouseShape.add(seamH, seamV);
const wheelSlot = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.09), flat('#4a392c')); wheelSlot.position.set(0, 0.04, ML * 0.46);
const mouseWheel = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), flat('#c2996b'));
mouseWheel.scale.set(0.018, 0.014, 0.04); mouseWheel.position.set(0, 0.05, ML * 0.46);
mouseShape.add(wheelSlot, mouseWheel);
function mouseLetter(text, x) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d'); g.clearRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(90,51,20,0.85)'; g.font = '800 42px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = Math.PI; mesh.position.set(x, 0.052, ML * 0.55);
  mouseShape.add(mesh); return mesh;
}
const markL = mouseLetter('L', 0.07), markR = mouseLetter('R', -0.07);
const BTN = { mid: new THREE.Color('#f5a536'), midIdle: new THREE.Color('#c2996b') };
let viewer = false, viewerSpin = 0, veil = false, agentMood = '', flatMode = false, wearPhones = false, ecoDraw = false, lastDraw = 0;
let musicPlaying = false, musicTrack = '', offworkMode = '', offworkDir = -1, runYaw = 0, portalStart = 0, catSlideX = 0, focusMode = '', healthMode = '';
let portalReturnEdge = 'none', portalPhase = '', portalPeekK = 0, portalTossK = 0, crawlStart = 0, climbK = 0;
let nextNoteAt = 0, notes = [], nextSparkAt = 0, sparks = [], nextSpinAt = 0;
let lastHeadTap = -1e9, teaseDir = 0, teaseFlips = 0, teaseSince = 0;
let peekEdge = 'none', peekPreview = 'none', peekShown = 'left', peekHoverWanted = false, peekAmt = 0, peekVel = 0, peekHover = 0, peekHoverVel = 0;
const peekMat = new THREE.Matrix4(), peekArmStart = V(0, 0, 0), peekArmMid = V(0, 0, 0);
function springTo(value, vel, goal, dt) {
  const acc = (goal - value) * 48 - vel * 14;
  vel += acc * dt; value += vel * dt;
  return [value, vel];
}
function frustumEdgeX(targetNdcX, worldY, worldZ) {
  camera.updateMatrixWorld();
  peekMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = peekMat.elements;
  const denom = e[0] - targetNdcX * e[3];
  if (Math.abs(denom) < 1e-6) return 0;
  return ((targetNdcX * e[7] - e[4]) * worldY + (targetNdcX * e[11] - e[8]) * worldZ + (targetNdcX * e[15] - e[12])) / denom;
}
function peekLayout(peekP, headY) {
  const edgeSign = peekShown === 'left' ? -1 : 1;
  const inward = -edgeSign;
  const goalRotZ = edgeSign * 1.28;
  const headWorldY = 1.42;
  const catZ = 0.25;
  const headBorderX = frustumEdgeX(edgeSign, headWorldY, catZ + 0.06);
  const wantHeadX = headBorderX + inward * (0.44 + 0.44 * peekHover);
  const goalRootX = wantHeadX + Math.sin(goalRotZ) * headY;
  const goalRootY = headWorldY - Math.cos(goalRotZ) * headY;
  return { edgeSign, inward, goalRotZ, headWorldY, catZ, goalRootX, goalRootY };
}
function placePeekDuck(peekP, headY) {
  if (peekP <= 0.001) {
    cat.rotation.z = 0;
    cat.position.set(0, 0, 0.04);
    hindFeet.forEach(g => { g.visible = true; });
    tail.visible = true;
    bagRoot.visible = P.bagSize > 0.01;
    return null;
  }
  const info = peekLayout(peekP, headY);
  cat.rotation.z = info.goalRotZ * peekP;
  cat.position.set(
    mix(0, info.goalRootX, peekP),
    mix(0, info.goalRootY, peekP),
    mix(0.04, info.catZ, peekP)
  );
  const showLower = peekP < 0.3;
  hindFeet.forEach(g => { g.visible = showLower; });
  tail.visible = showLower;
  bagRoot.visible = showLower && P.bagSize > 0.01;
  return info;
}

/* ---------- the duck: chubby round cheeks, sweet smiling bill, 3-tuft crown, plush belly, messenger satchel ---------- */
const cat = new THREE.Group(); cat.position.set(0, 0, 0.04); scene.add(cat);

const makePortalTexture = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d'), cx = 128, cy = 128;
  const bg = g.createRadialGradient(cx, cy, 8, cx, cy, 122);
  bg.addColorStop(0, 'rgba(22, 12, 54, 0.96)');
  bg.addColorStop(0.45, 'rgba(92, 46, 204, 0.88)');
  bg.addColorStop(0.76, 'rgba(64, 214, 255, 0.92)');
  bg.addColorStop(0.88, 'rgba(186, 120, 255, 0.55)');
  bg.addColorStop(1, 'rgba(64, 214, 255, 0)');
  g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, 122, 0, Math.PI * 2); g.fill();
  g.save(); g.translate(cx, cy);
  for (let a = 0; a < 6; a++) {
    g.save(); g.rotate((a / 6) * Math.PI * 2);
    g.beginPath();
    for (let i = 0; i <= 28; i++) {
      const f = i / 28, r = 14 + f * 88, th = f * 2.5;
      const x = Math.cos(th) * r, y = Math.sin(th) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.strokeStyle = a % 2 === 0 ? 'rgba(130, 245, 255, 0.78)' : 'rgba(216, 152, 255, 0.72)';
    g.lineWidth = 6; g.lineCap = 'round'; g.stroke();
    g.restore();
  }
  g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(215, 250, 255, 0.92)'; g.lineWidth = 5; g.stroke();
  g.restore();
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx;
};
const portalTex = makePortalTexture();
const portalGroup = new THREE.Group();
portalGroup.position.set(1.18, 1.16, 0.04);
const portalOuter = new THREE.Mesh(
  new THREE.PlaneGeometry(2.35, 2.35),
  new THREE.MeshBasicMaterial({ map: portalTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })
);
const portalInner = new THREE.Mesh(
  new THREE.PlaneGeometry(1.75, 1.75),
  new THREE.MeshBasicMaterial({ map: portalTex, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide })
);
portalInner.position.z = 0.04;
portalGroup.add(portalOuter, portalInner);
portalGroup.visible = false;
scene.add(portalGroup);
const portalGround = new THREE.Mesh(
  new THREE.PlaneGeometry(1.5, 0.85),
  new THREE.MeshBasicMaterial({ map: portalTex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
);
portalGround.rotation.x = -Math.PI / 2;
portalGround.position.set(1.18, 0.02, 0.04);
portalGround.visible = false;
scene.add(portalGround);
const portalClip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1.15);
let portalClipOn = false;
const setPortalClip = on => {
  if (on) uPortalClip.value.set(portalClip.normal.x, portalClip.normal.y, portalClip.normal.z, portalClip.constant);
  else uPortalClip.value.set(0, 0, 0, -9999);
  if (on === portalClipOn) return;
  portalClipOn = on;
  const list = on ? [portalClip] : [];
  const apply = obj => {
    if (!obj) return;
    obj.traverse(n => {
      if (!n.material) return;
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      for (const m of mats) { m.clipping = true; m.clippingPlanes = list; m.needsUpdate = true; }
    });
  };
  apply(cat);
  for (const m of Object.values(M)) { if (m && m.isMaterial) { m.clipping = true; m.clippingPlanes = list; m.needsUpdate = true; } }
  for (const sd of ['L', 'R']) { const q = paws[sd]; if (q) { apply(q.rim); apply(q.core); apply(q.foot); apply(q.root); } }
};
const ball = (r, mat, sx = 1, sy = 1, sz = 1, seg = 32) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.72)), mat); m.scale.set(sx, sy, sz); return m; };
const add = (parent, mesh, x, y, z) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
const addOutline = (mesh, mat = M.line) => { const o = new THREE.Mesh(mesh.geometry, mat); o.renderOrder = mesh.renderOrder; mesh.add(o); return o; };

const upper = new THREE.Group(); cat.add(upper);
const torso = new THREE.Group(); upper.add(torso);

// Plump pear-shaped duck body with a clear neck tuck so the head sits cleanly on top
const BODY_H = 1.34;
const BODY_PTS = [
  [0.00, 0.00], [0.05, 0.36], [0.14, 0.62], [0.28, 0.82], [0.44, 0.93],
  [0.62, 0.97], [0.80, 0.96], [0.98, 0.90], [1.14, 0.78], [1.27, 0.52],
  [1.34, 0.00],
];
const lathePts = pts => new THREE.CatmullRomCurve3(pts.map(([y, r]) => new THREE.Vector3(r, y, 0)), false, 'catmullrom', 0.5).getPoints(48).map(p => [Math.max(0, p.x), p.y]);
const BODY_PROF = lathePts(BODY_PTS);
const bodyR = y => { let k = 0; while (k < BODY_PROF.length - 2 && BODY_PROF[k + 1][1] < y) k++; const [r0, y0] = BODY_PROF[k], [r1, y1] = BODY_PROF[k + 1]; return mix(r0, r1, clamp((y - y0) / Math.max(1e-6, y1 - y0), 0, 1)); };
const bodyGeo = new THREE.LatheGeometry(BODY_PROF.map(([r, y]) => new THREE.Vector2(r, y)), 48);
const bodyMesh = new THREE.Mesh(bodyGeo, M.fur);
bodyMesh.scale.set(1.0, 1.0, 0.92);
bodyMesh.renderOrder = -3;
torso.add(bodyMesh);
addOutline(bodyMesh, M.line);
const onBody = (y, ang, extra = 0) => V((bodyR(y) + extra) * Math.cos(ang), y, (bodyR(y) * 0.92 + extra) * Math.sin(ang));

// Webbed feet: cute chunky orange flippers splayed slightly outward
function makeWebFoot(side) {
  const g = new THREE.Group();
  const pad = add(g, ball(1, M.foot, 0.25, 0.10, 0.24, 24), 0, 0.01, 0.05); pad.renderOrder = 2; addOutline(pad, M.lineThin);
  const toes = [[-0.14, 0.25, 0.34], [0, 0.29, 0], [0.14, 0.25, -0.34]];
  for (const [tx, tz, ry] of toes) {
    const toe = add(g, ball(1, M.foot, 0.115, 0.078, 0.20, 20), tx, 0.015, tz);
    toe.rotation.set(-0.22, ry, 0); toe.renderOrder = 3; addOutline(toe, M.lineThin);
  }
  g.rotation.y = side * 0.28;
  return g;
}
const hindFeet = [-1, 1].map(s => { const g = makeWebFoot(s); g.position.set(s * 0.5, 0.11, 0.48); cat.add(g); return g; });

// The reference is not an ellipsoid: a broad circular crown flows into fuller lower cheeks,
// then turns inward before a short rounded chin. This vertical radius profile preserves that S-curve.
const HEAD_R = [1.0, 0.87, 0.85];
const HEAD_Y = 1.91;
// Outline of the head from top (y = 1) to chin (y = -1). A plain ellipse would be sqrt(1 - y^2); here the crown is a
// fuller, rounder dome and the lower half stays wide for longer, so the face reads as a circle with soft cheeks.
function headRadiusAt(y) {
  y = clamp(y, -1, 1);
  const p = y > 0 ? 2.1 : 2.35;
  return Math.pow(Math.max(0, 1 - Math.pow(Math.abs(y), p)), 1 / p);
}
function headPoint(ux, uy, uz, out = V(0, 0, 0)) {
  const len = Math.hypot(ux, uy, uz) || 1;
  ux /= len; uy /= len; uz /= len;
  const radial = Math.hypot(ux, uz) || 1;
  const rr = headRadiusAt(uy);
  // Cheeks swell below the eyes; at eye height the outline draws in a touch, which is the soft bend between
  // the upper and lower half of the head in the picture.
  const cheek = Math.exp(-(((uy + 0.36) / 0.34) ** 2));
  const side = ux / radial, front = uz / radial;
  out.set(side * HEAD_R[0] * rr * (1 + cheek * 0.055),
    uy * HEAD_R[1],
    front * HEAD_R[2] * rr * (1 + cheek * 0.03));
  return out;
}
const headGeo = new THREE.ParametricGeometry((u, v, out) => {
  const theta = u * Math.PI * 2;
  const phi = v * Math.PI;
  const sp = Math.sin(phi), cp = Math.cos(phi);
  headPoint(sp * Math.cos(theta), cp, sp * Math.sin(theta), out);
}, 56, 42);
headGeo.computeVertexNormals();

upper.matrixAutoUpdate = false;
const headFix = new THREE.Group(); headFix.matrixAutoUpdate = false; upper.add(headFix);
const head = new THREE.Group(); head.position.set(0, HEAD_Y, 0.06); headFix.add(head);
const phones = new THREE.Group();
const phoneMat = new THREE.MeshBasicMaterial({ color: '#2c3036' });
const phoneBand = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.052, 8, 22, Math.PI), phoneMat);
phoneBand.position.set(0, 0.14, 0.02);
const phoneCupGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.10, 12);
phoneCupGeo.rotateZ(Math.PI / 2);
const phoneCupL = new THREE.Mesh(phoneCupGeo, phoneMat); phoneCupL.position.set(-0.98, 0.08, 0.02);
const phoneCupR = new THREE.Mesh(phoneCupGeo, phoneMat); phoneCupR.position.set(0.98, 0.08, 0.02);
phones.add(phoneBand, phoneCupL, phoneCupR);
phones.visible = false;
head.add(phones);
const headMesh = add(head, new THREE.Mesh(headGeo, M.head), 0, 0, 0);
// The head is drawn on top of the body (depth always passes), so its outline also runs under the chin
// and the head reads as one round shape resting on the body, as in the drawing.
M.head.side = THREE.FrontSide; M.head.depthFunc = THREE.AlwaysDepth;
M.lineHead = outlineMat('#68431f', 0.028); M.lineHead.depthFunc = THREE.AlwaysDepth; M.lineHead.depthWrite = false;
ALL_OUTLINES.push(M.lineHead);
headMesh.renderOrder = -1;
addOutline(headMesh, M.lineHead).renderOrder = -2;

// Soft rounded sprout-like tuft feathers on top of the crown (plump round tips leaning playfully right like the reference)
function makeFeather(w, h, d, bend) {
  const geo = new THREE.ParametricGeometry((u, v, out) => {
    const a = u * Math.PI * 2;
    const y = v * h;
    // Rounded plump tip using smooth dome at top instead of sharp spike
    const baseOpen = smooth(0, 0.18, v);
    const tipRound = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (v - 0.52) / 0.48), 2)));
    const profile = mix(0.62, 1.0, baseOpen) * tipRound;
    const rx = w * profile;
    const rz = d * profile;
    const bx = bend * v * v;
    out.set(Math.cos(a) * rx + bx, y, Math.sin(a) * rz);
  }, 24, 20);
  geo.computeVertexNormals();
  return geo;
}
const tuft = new THREE.Group(); tuft.position.set(0.02, 0.81, -0.02); head.add(tuft);
const tuftSpecs = [
  { x: -0.08, y: 0.00, z: 0.00, w: 0.085, h: 0.2, d: 0.07, bend: 0.0, rz: 0.3 },
  { x: 0.02, y: 0.02, z: 0.01, w: 0.09, h: 0.25, d: 0.075, bend: 0.03, rz: -0.08 },
  { x: 0.11, y: -0.01, z: -0.01, w: 0.08, h: 0.19, d: 0.07, bend: 0.06, rz: -0.5 },
];
const feathers = tuftSpecs.map(sp => {
  const m = add(tuft, new THREE.Mesh(makeFeather(sp.w, sp.h, sp.d, sp.bend), M.fur), sp.x, sp.y, sp.z);
  m.rotation.z = sp.rz; m.renderOrder = 2; addOutline(m, M.lineThin);
  return m;
});

// Duck bill: a low, wide dome that sits on the face (not a slab pushed forward like a snout).
// Top is gently arched with a soft bridge at the base, the underside is nearly flat, the corners
// tuck back along the cheek and lift a little, which gives the mouth line its small smile.
const beak = new THREE.Group(); beak.position.set(0, -0.14, 0.85); head.add(beak);
const BILL = { w: 0.245, up: 0.125, down: 0.04, fwd: 0.25, back: 0.03 };
function billPoint(sx, sy, sz, out) {
  const len = Math.hypot(sx, sy, sz) || 1; sx /= len; sy /= len; sz /= len;
  const bridge = 0.03 * Math.exp(-sx * sx * 10) * Math.max(0, sy) * (1 - 0.6 * Math.max(0, sz));
  out.set(
    sx * BILL.w * (1 - 0.2 * Math.max(0, sz)),
    (sy > 0 ? sy * BILL.up : sy * BILL.down) + bridge + 0.022 * sx * sx,
    (sz > 0 ? sz * BILL.fwd : sz * BILL.back) - 0.05 * sx * sx
  );
  return out;
}
const upperBillGeo = new THREE.ParametricGeometry((u, v, out) => {
  const a = u * Math.PI * 2, ph = v * Math.PI, sp = Math.sin(ph);
  billPoint(sp * Math.cos(a), Math.cos(ph), sp * Math.sin(a), out);
}, 40, 28);
upperBillGeo.computeVertexNormals();
M.beak.side = THREE.DoubleSide; M.beakDark.side = THREE.DoubleSide;
const billTop = add(beak, new THREE.Mesh(upperBillGeo, M.beak), 0, 0, 0);
billTop.renderOrder = 3; addOutline(billTop, M.lineThin);

// Lower bill: a smaller, darker lip peeking out under the upper one. The upper bill's own outline is the mouth line.
const billBot = add(beak, ball(1, M.beakDark, 0.16, 0.075, 0.17, 28), 0, -0.065, 0.02);
billBot.renderOrder = 2; addOutline(billBot, M.lineThin);

// Nostrils: two small dark dots lying on the top of the bill, close to its base.
const nostrilMat = flat('#b5651a');
const nostrils = [-1, 1].map(s => {
  const at = billPoint(s * 0.2, 0.86, 0.42, V(0, 0, 0));
  const n = add(beak, ball(1, nostrilMat, 0.021, 0.008, 0.014, 12), at.x, at.y + 0.002, at.z);
  n.rotation.set(0.55, 0, s * 0.2); n.renderOrder = 5; return n;
});
const tongue = add(beak, ball(1, M.tongue, 0.075, 0.045, 0.09, 16), 0, -0.05, 0.11); tongue.visible = false;

// Surface-wrapped patches on the exact chubby-cheeked head surface
const PR = 6, PS = 32;
function makePatch(mat, order) {
  const geo = new THREE.BufferGeometry(), index = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((1 + PR * PS) * 3), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((1 + PR * PS) * 2), 2));
  const uv = geo.attributes.uv;
  uv.setXY(0, 0.5, 0.5);
  for (let r = 1; r <= PR; r++) for (let k = 0; k < PS; k++) {
    const a = k / PS * Math.PI * 2, f = r / PR * 0.5;
    uv.setXY(1 + (r - 1) * PS + k, 0.5 + Math.cos(a) * f, 0.5 + Math.sin(a) * f);
  }
  for (let k = 0; k < PS; k++) index.push(0, 1 + k, 1 + (k + 1) % PS);
  for (let r = 0; r < PR - 1; r++) for (let k = 0; k < PS; k++) { const a = 1 + r * PS + k, b = 1 + r * PS + (k + 1) % PS, c = a + PS, d = b + PS; index.push(a, c, b, b, c, d); }
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = order; mesh.frustumCulled = false; head.add(mesh); return mesh;
}
const hpTmp = V(0, 0, 0), hpDu = V(0, 0, 0), hpDv = V(0, 0, 0), hpN = V(0, 0, 0);
const onHead = (x, y, z, lift, out, n) => {
  headPoint(x, y, z, hpTmp);
  const eps = 1e-3;
  headPoint(x + eps, y, z, hpDu).sub(hpTmp);
  headPoint(x, y + eps, z, hpDv).sub(hpTmp);
  hpN.crossVectors(hpDu, hpDv).normalize();
  if (hpN.dot(hpTmp) < 0) hpN.negate();
  out.setXYZ(n, hpTmp.x + hpN.x * lift, hpTmp.y + hpN.y * lift, hpTmp.z + hpN.z * lift);
};
function fillPatch(mesh, cx, cy, rx, ry, turn, lift) {
  cx = clamp(cx, -0.84, 0.84); cy = clamp(cy, -0.68, 0.68);
  const pos = mesh.geometry.attributes.position;
  const inside = Math.max(0.05, 1 - (cx / HEAD_R[0]) ** 2 - (cy / HEAD_R[1]) ** 2);
  const cz = HEAD_R[2] * Math.sqrt(inside);
  let ax = 1, az = -(cx / HEAD_R[0] ** 2) / (cz / HEAD_R[2] ** 2), al = Math.hypot(ax, az); ax /= al; az /= al;
  let by = 1, bz = -(cy / HEAD_R[1] ** 2) / (cz / HEAD_R[2] ** 2), bl = Math.hypot(by, bz); by /= bl; bz /= bl;
  const co = Math.cos(turn), si = Math.sin(turn);
  onHead(cx, cy, cz, lift, pos, 0);
  for (let r = 1; r <= PR; r++) for (let k = 0; k < PS; k++) {
    const a = k / PS * Math.PI * 2, u = Math.cos(a) * rx * r / PR, v = Math.sin(a) * ry * r / PR;
    const lx = u * co - v * si, ly = u * si + v * co;
    onHead(cx + ax * lx, cy + by * ly, cz + az * lx + bz * ly, lift, pos, 1 + (r - 1) * PS + k);
  }
  pos.needsUpdate = true;
}
const eyes = [-1, 1].map(s => ({
  s,
  iris: makePatch(M.eye, 3),
  pupil: makePatch(M.pupil, 4),
  lid: makePatch(M.lid, 5),
  blush: makePatch(M.blush, 2),
}));

// Tail: 3 cute upturned yellow feathers at the back
const tail = new THREE.Group(); tail.position.set(0, 0.56, -0.95); cat.add(tail);
const tailFeathers = [-1, 0, 1].map(i => {
  const f = add(tail, new THREE.Mesh(makeFeather(0.11, 0.28, 0.08, -0.04), M.fur), i * 0.08, 0.02, -0.02);
  f.rotation.set(-1.05, 0, -i * 0.34); f.renderOrder = 1; addOutline(f, M.lineThin); return f;
});
let tailDown = 0, tailWag = 0;
const poseTail = (k, wag = 0) => {
  if (Math.abs(k - tailDown) < 0.002 && Math.abs(wag - tailWag) < 0.002) return;
  tailDown = k; tailWag = wag; const e = k * k * (3 - 2 * k); tail.rotation.x = mix(0.25, -0.75, e);
};

/* ---------- wings: plush side wings with cute 3-lobed feather tips ---------- */
const SEG = 36, SIDES = 14, CAP = 5, RINGS = SEG + 1 + CAP;
function makeSausage(mat, order) {
  const geo = new THREE.BufferGeometry(), index = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3));
  for (let r = 0; r < RINGS - 1; r++) for (let k = 0; k < SIDES; k++) { const a = r * SIDES + k, b = r * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES; index.push(a, b, c, b, d, c); }
  geo.setIndex(index); const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = order; return mesh;
}
const sP = V(0, 0, 0), sT = V(0, 0, 0), sN = V(0, 0, 0), sB = V(0, 0, 0);
function shapeSausage(mesh, path, radius, ref) {
  const pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal; let n = 0, endR = 0;
  for (let r = 0; r < RINGS; r++) {
    let rad, capSin = 0;
    if (r <= SEG) { const t = r / SEG; path.getPoint(t, sP); path.getTangent(t, sT); rad = radius(t); if (r === SEG) endR = rad; }
    else { const a = (r - SEG) / CAP * Math.PI / 2; capSin = Math.sin(a); path.getPoint(1, sP); path.getTangent(1, sT); sP.addScaledVector(sT, endR * capSin); rad = endR * Math.cos(a); }
    sN.copy(ref).addScaledVector(sT, -ref.dot(sT)).normalize(); sB.crossVectors(sT, sN);
    for (let k = 0; k < SIDES; k++) {
      const a = k / SIDES * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const nx = sN.x * ca + sB.x * sa, ny = sN.y * ca + sB.y * sa, nz = sN.z * ca + sB.z * sa;
      pos.setXYZ(n, sP.x + nx * rad, sP.y + ny * rad, sP.z + nz * rad);
      const nLen = Math.hypot(nx + sT.x * capSin, ny + sT.y * capSin, nz + sT.z * capSin) || 1;
      nor.setXYZ(n, (nx + sT.x * capSin) / nLen, (ny + sT.y * capSin) / nLen, (nz + sT.z * capSin) / nLen);
      n++;
    }
  }
  pos.needsUpdate = true; nor.needsUpdate = true;
}
const AX = V(1, 0, 0);

const SHOULDER = { L: V(-0.72, 0.96, 0.16), R: V(0.72, 0.96, 0.16) };
let LEG_R = 0.2, FOOT = 1, RIM_W = 0.018;
const REST = { L: V(-1.0, 0.52, 0.3), R: V(1.0, 0.52, 0.3) };
const UP = { L: V(-0.86, 0.76, 0.80), R: V(0.86, 0.76, 0.80) };
const paws = {};
for (const side of ['L', 'R']) {
  const rim = makeSausage(M.lineInk, 1); rim.material = new THREE.MeshBasicMaterial({ color: '#5a3314', side: THREE.BackSide });
  const core = makeSausage(M.fur, 2); scene.add(rim, core);
  const root = ball(1, M.fur, 1, 1, 1, 18); scene.add(root);
  const foot = new THREE.Group(); foot.rotation.order = 'YXZ'; scene.add(foot);
  const palm = add(foot, ball(1, M.fur, 0.18, 0.12, 0.2, 22), 0, 0, 0.02); palm.renderOrder = 3; addOutline(palm, M.lineThin);
  for (const i of [-1, 0, 1]) {
    const f = add(foot, ball(1, M.fur, 0.075, 0.068, 0.145, 18), i * 0.095, -0.005, 0.155 - Math.abs(i) * 0.025);
    f.rotation.y = -i * 0.28; f.renderOrder = 4; addOutline(f, M.lineThin);
  }
  paws[side] = { side, rim, core, foot, root, pos: REST[side].clone(), to: REST[side].clone(), from: V(0, 0, 0), tapAt: -1e9, landed: true, landedAt: -1e9, pending: null, held: 0, mode: 'rest' };
}
const tmpC = V(0, 0, 0), curve = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(0, 0, 0), V(0, 0, 0));
const wingRadius = t => LEG_R * mix(1.18, 0.80, smooth(0, 0.85, t)), rimRadius = t => wingRadius(t) + RIM_W * smooth(0.22, 0.55, t);
function drawLimb(p, shoulder, peekP = 0, peekInfo = null) {
  const s = p.side === 'L' ? -1 : 1, tip = tmpC.copy(p.pos); p.foot.position.copy(p.pos);
  const dx = tip.x - shoulder.x, dz = tip.z - shoulder.z, drop = shoulder.y - tip.y, slack = clamp(1 - drop / 0.85, 0, 1), far = Math.hypot(dx, dz);
  curve.v0.copy(shoulder); curve.v2.copy(tip);
  const lifted = smooth(0.35, 0.75, p.pos.y), out = smooth(0.42, 0.9, far);
  curve.v1.set(shoulder.x + dx * 0.36 + s * (0.14 - 0.06 * out), tip.y + drop * (0.52 - 0.16 * slack) + 0.06, shoulder.z + dz * 0.48 + 0.10 - 0.05 * lifted + 0.08 * far);
  RIM_W = mix(0.018, 0.012, Math.max(out, lifted));
  if (peekInfo && peekP > 0.001) {
    const pawBorderX = frustumEdgeX(peekInfo.edgeSign, p.pos.y, p.pos.z);
    peekArmMid.set(pawBorderX + peekInfo.edgeSign * 0.06, p.pos.y, p.pos.z - 0.04);
    curve.v1.lerp(peekArmMid, peekP);
    RIM_W = mix(RIM_W, 0.016, peekP);
  }
  shapeSausage(p.core, curve, wingRadius, AX); shapeSausage(p.rim, curve, rimRadius, AX);
  p.root.visible = peekP < 0.35;
  p.root.position.copy(shoulder); p.root.scale.setScalar(wingRadius(0) * 1.02);
  if (peekInfo && peekP > 0.001) {
    p.foot.rotation.set(
      mix(-0.55 * lifted + 0.18 * (1 - out), 0, peekP),
      mix(Math.atan2(dx, dz), 0, peekP),
      mix(-s * 0.15 * (1 - out), peekInfo.goalRotZ, peekP)
    );
  } else {
    p.foot.rotation.set(-0.55 * lifted + 0.18 * (1 - out), Math.atan2(dx, dz), -s * 0.15 * (1 - out));
  }
}

/* ---------- messenger satchel: rounded rectangular leather bag + curved flap + gold square buckle + flat crossbody strap ---------- */
const bagRoot = new THREE.Group(); torso.add(bagRoot);
const bag = new THREE.Group(); bagRoot.add(bag);

function roundedRectShape(w, h, r) {
  const sh = new THREE.Shape(), x = w / 2, y = h / 2;
  sh.moveTo(-x + r, -y); sh.lineTo(x - r, -y); sh.quadraticCurveTo(x, -y, x, -y + r);
  sh.lineTo(x, y - r); sh.quadraticCurveTo(x, y, x - r, y); sh.lineTo(-x + r, y);
  sh.quadraticCurveTo(-x, y, -x, y - r); sh.lineTo(-x, -y + r); sh.quadraticCurveTo(-x, -y, -x + r, -y);
  return sh;
}
function flapShape(w, h, r) {
  const sh = new THREE.Shape(), x = w / 2, y = h / 2;
  sh.moveTo(-x + r, y); sh.lineTo(x - r, y); sh.quadraticCurveTo(x, y, x, y - r);
  sh.lineTo(x, -y + r * 1.1);
  sh.quadraticCurveTo(x, -y, x - r * 1.4, -y - 0.02);
  sh.quadraticCurveTo(0, -y - 0.065, -x + r * 1.4, -y - 0.02);
  sh.quadraticCurveTo(-x, -y, -x, -y + r * 1.1);
  sh.lineTo(-x, y - r); sh.quadraticCurveTo(-x, y, -x + r, y);
  return sh;
}

// Position on the duck's left hip (viewer's lower right, matching reference, clear of keyboard)
const BAG_Y = 0.61, BAG_ANG = 1.06;
bag.position.copy(onBody(BAG_Y, BAG_ANG, 0.06));
bag.rotation.set(0.06, Math.PI / 2 - BAG_ANG - 0.08, 0.10);

const bagBodyGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.52, 0.39, 0.09), { depth: 0.18, bevelEnabled: true, bevelThickness: 0.028, bevelSize: 0.025, bevelSegments: 4, curveSegments: 10 });
bagBodyGeo.center();
const bagBody = add(bag, new THREE.Mesh(bagBodyGeo, M.bag), 0, 0, 0.08);
bagBody.renderOrder = 3; addOutline(bagBody, M.lineThin);

const bagFlapGeo = new THREE.ExtrudeGeometry(flapShape(0.52, 0.21, 0.08), { depth: 0.048, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 3, curveSegments: 10 });
bagFlapGeo.center();
const bagFlap = add(bag, new THREE.Mesh(bagFlapGeo, M.bagDark), 0, 0.10, 0.19);
bagFlap.rotation.x = -0.08;
bagFlap.renderOrder = 4; addOutline(bagFlap, M.lineThin);

// Gold square clasp in the middle of the flap edge
const buckleGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.125, 0.125, 0.026), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 6 });
buckleGeo.center();
const buckle = add(bag, new THREE.Mesh(buckleGeo, M.buckle), 0, -0.02, 0.235);
buckle.renderOrder = 5; addOutline(buckle, M.lineThin);

// Flat crossbody leather strap hugging the chest from screen-top-left shoulder to screen-bottom-right satchel
function buildStrapRibbon(pts, halfW, halfT) {
  const curve3 = new THREE.CatmullRomCurve3(pts);
  const segs = 44, verts = [], norms = [], idx = [];
  const p = V(0, 0, 0), t = V(0, 0, 0), out = V(0, 0, 0), side = V(0, 0, 0);
  // 4-corner beveled cross section per ring
  const prof = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve3.getPoint(u, p); curve3.getTangent(u, t).normalize();
    out.set(p.x, 0.15 * (p.y - 0.6), p.z).normalize();
    side.crossVectors(t, out).normalize();
    out.crossVectors(side, t).normalize();
    for (const [sx, sy] of prof) {
      verts.push(p.x + side.x * sx * halfW + out.x * sy * halfT, p.y + side.y * sx * halfW + out.y * sy * halfT, p.z + side.z * sx * halfW + out.z * sy * halfT);
      const nx = side.x * sx * 0.5 + out.x * sy, ny = side.y * sx * 0.5 + out.y * sy, nz = side.z * sx * 0.5 + out.z * sy;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norms.push(nx / nl, ny / nl, nz / nl);
    }
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 4, n = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(b + k, b + k2, n + k, b + k2, n + k2, n + k);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  geo.setIndex(idx);
  return { geo, curve3 };
}

const strapSamples = [
  [0.54, 1.05], [0.64, 1.24], [0.76, 1.46], [0.88, 1.70], [1.00, 1.94], [1.11, 2.20], [1.18, 2.48], [1.15, 2.80],
].map(([y, a]) => onBody(y, a, 0.045));
const { geo: strapGeo, curve3: strapCurve } = buildStrapRibbon(strapSamples, 0.072, 0.022);
const strapMesh = new THREE.Mesh(strapGeo, M.strap);
strapMesh.renderOrder = 3; bagRoot.add(strapMesh);
addOutline(strapMesh, M.lineThin);

// Chunky leather strap keeper / slider loop on the upper chest (signature detail from reference!)
const keeperPos = strapCurve.getPoint(0.58);
const keeperTan = strapCurve.getTangent(0.58).normalize();
const keeperOut = V(keeperPos.x, 0.1, keeperPos.z).normalize();
const keeperSide = V(0, 0, 0).crossVectors(keeperTan, keeperOut).normalize();
keeperOut.crossVectors(keeperSide, keeperTan).normalize();
const keeperGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.20, 0.15, 0.04), { depth: 0.075, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 6 });
keeperGeo.center();
const keeper = new THREE.Mesh(keeperGeo, M.bagDark);
keeper.position.copy(keeperPos);
keeper.matrixAutoUpdate = true;
const kMat = new THREE.Matrix4().makeBasis(keeperSide, keeperTan, keeperOut);
keeper.quaternion.setFromRotationMatrix(kMat);
keeper.renderOrder = 4; bagRoot.add(keeper);
addOutline(keeper, M.lineThin);

/* ---------- coats and backgrounds ---------- */
const COATS = [
  { id: 'yellow', name: '小黄鸭', fur: '#ffdc4a', furShadow: '#f8cd41', furLight: '#ffe670', line: '#6b4218', eye: '#1e1612', pupil: '#ffffff', blush: '#f6a445', beak: '#f89b30', beakShadow: '#e58320', beakLight: '#ffc970', beakDark: '#eb8524', foot: '#f7962b', tongue: '#eb7588', bag: '#b8834b', bagDark: '#9d6b38', strap: '#a6723d', buckle: '#f7d559' },
  { id: 'white', name: '小白鸭', fur: '#faf5e8', furShadow: '#dfd5c0', furLight: '#ffffff', line: '#634d3d', eye: '#1e1612', pupil: '#ffffff', blush: '#ffaba0', beak: '#f7962e', beakShadow: '#cf6f12', beakLight: '#ffc16b', beakDark: '#e2801e', foot: '#f5922b', tongue: '#eb7588', bag: '#9e6d3d', bagDark: '#7f532a', strap: '#8c5e32', buckle: '#f7d559' },
  { id: 'khaki', name: '焦糖鸭', fur: '#dcb378', furShadow: '#b3854c', furLight: '#f5dab0', line: '#4d321c', eye: '#1e1612', pupil: '#ffffff', blush: '#f09472', beak: '#f5962e', beakShadow: '#cc6c12', beakLight: '#ffc069', beakDark: '#de7c1c', foot: '#f5962e', tongue: '#eb7588', bag: '#7d5630', bagDark: '#614020', strap: '#6e4a28', buckle: '#f7d559' },
  { id: 'mint', name: '薄荷鸭', fur: '#c2ecd4', furShadow: '#8ec9a8', furLight: '#e6fff0', line: '#3b5748', eye: '#1e1612', pupil: '#ffffff', blush: '#ff9e96', beak: '#f79a34', beakShadow: '#cf7215', beakLight: '#ffc470', beakDark: '#e38122', foot: '#f79a34', tongue: '#eb7588', bag: '#b8834b', bagDark: '#9d6b38', strap: '#a6723d', buckle: '#f7d559' },
  { id: 'pink', name: '樱花鸭', fur: '#ffd1dc', furShadow: '#e09eb0', furLight: '#fff0f4', line: '#6b3b47', eye: '#1e1612', pupil: '#ffffff', blush: '#f57e93', beak: '#f79a34', beakShadow: '#cf7215', beakLight: '#ffc470', beakDark: '#e38122', foot: '#f79a34', tongue: '#eb7588', bag: '#946d52', bagDark: '#75533c', strap: '#825e44', buckle: '#f7d559' },
  { id: 'blue', name: '蓝莓鸭', fur: '#b3d2f2', furShadow: '#80a8d4', furLight: '#e3f1ff', line: '#384c66', eye: '#1e1612', pupil: '#ffffff', blush: '#f7a19e', beak: '#f79a34', beakShadow: '#cf7215', beakLight: '#ffc470', beakDark: '#e38122', foot: '#f79a34', tongue: '#eb7588', bag: '#b8834b', bagDark: '#9d6b38', strap: '#a6723d', buckle: '#f7d559' },
];
const WALLS = [['浅色桌面', 'transparent', '#e9ebb6'], ['深色桌面', '#1f2226', '#454c57'], ['蓝色桌面', '#2f5d8a', '#454c57'], ['照片桌面', 'linear-gradient(135deg,#3b2f4a,#b8693f 55%,#e9c46a)', '#454c57']];

function setToonColor(mat, base, shadow, light) {
  mat.uniforms.uBase.value.set(base);
  if (shadow) mat.uniforms.uShadow.value.set(shadow);
  if (light) mat.uniforms.uLight.value.set(light);
}
function applyCoat(c) {
  const fS = c.furShadow || c.fur, fL = c.furLight || '#ffffff';
  setToonColor(M.fur, c.fur, fS, fL);
  setToonColor(M.head, c.fur, fS, fL);
  M.lid.color.set(c.fur);
  M.shut.color.set(c.line);
  M.lineInk.color.set(c.line);
  ALL_OUTLINES.forEach(o => o.uniforms.uColor.value.set(c.line));
  for (const side of ['L', 'R']) paws[side].rim.material.color.set(c.line);
  M.eye.color.set(c.eye);
  M.pupil.color.set(c.pupil);
  M.blush.color.set(c.blush);
  setToonColor(M.beak, c.beak, c.beakShadow || c.beakDark, c.beakLight || '#ffd080');
  setToonColor(M.beakDark, c.beakDark, c.beakShadow || c.beakDark, c.beak);
  setToonColor(M.foot, c.foot, c.beakShadow || c.beakDark, c.beakLight || '#ffc970');
  M.tongue.color.set(c.tongue);
  setToonColor(M.bag, c.bag, c.bagDark, '#ddb17c');
  setToonColor(M.bagDark, c.bagDark, '#633c18', c.bag);
  setToonColor(M.strap, c.strap, '#6d451f', c.bag);
  setToonColor(M.buckle, c.buckle, '#c4961a', '#fff3b0');
  // Subtle crisp rim fallback around transparent canvas
  renderer.domElement.style.filter = 'none';
  hitColor.set(c.beak);
}
function setCoat(i) { applyCoat(COATS[i]); [...stageEl.querySelectorAll('#coats button')].forEach((b, n) => b.setAttribute('aria-pressed', n === i)); }
function setWall(i) { stageEl.style.background = WALLS[i][1]; deskMat.color.set(WALLS[i][2]); [...stageEl.querySelectorAll('#walls button')].forEach((b, n) => b.setAttribute('aria-pressed', n === i)); }
COATS.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<span class="sw" style="background:${c.fur}"></span>${c.name}`; b.onclick = () => setCoat(i); $('coats').appendChild(b); });
WALLS.forEach((w, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<span class="sw" style="background:${w[1]}"></span>${w[0]}`; b.onclick = () => setWall(i); $('walls').appendChild(b); });

/* ---------- body shape & character presets ---------- */
const SHAPE = [
  ['headSize', '头的大小', 0.75, 1.35, 1.02], ['headW', '头的宽度', 0.8, 1.3, 1.0], ['headH', '头的高度', 0.8, 1.25, 1.0], ['neck', '头的高低', -0.3, 0.4, 0],
  ['eyeSize', '眼睛大小', 0.6, 1.8, 1.12], ['eyeSpread', '眼睛间距', 0.6, 1.5, 1.1], ['eyeY', '眼睛高低', -0.3, 0.4, 0.05], ['eyeTilt', '眼睛角度', -0.7, 0.7, 0],
  ['beakSize', '嘴巴大小', 0.6, 1.5, 1.0], ['tuftSize', '呆毛大小', 0.5, 1.6, 0.9],
  ['bodyW', '身体宽度', 0.7, 1.4, 1.0], ['bodyH', '身体高度', 0.8, 1.3, 1.0],
  ['wingThick', '翅膀粗细', 0.5, 1.7, 1.0], ['wingGap', '翅膀间距', 0.5, 1.8, 1.0], ['footSize', '脚的大小', 0.6, 1.7, 1.1], ['tailThick', '尾巴大小', 0.4, 1.7, 1.0], ['bagSize', '背包大小', 0, 1.5, 1.18]
];
const P = {}; SHAPE.forEach(([k, , , , d]) => P[k] = d);
const CHARACTERS = {
  classic: {},
  round: { headSize: 1.1, headW: 1.08, bodyW: 1.1, bodyH: 0.94, eyeSize: 1.15 },
  slim: { headSize: 0.92, bodyW: 0.86, bodyH: 1.08, wingThick: 0.85 },
  loaf: { headSize: 1.06, bodyW: 1.16, bodyH: 0.88, footSize: 1.15 },
};
function applyCharacter(id) {
  const prevBag = P.bagSize;
  SHAPE.forEach(([k, , , , d]) => { P[k] = d; const input = $('sh-' + k); if (input) input.value = d; });
  Object.assign(P, CHARACTERS[id] || CHARACTERS.classic);
  P.bagSize = prevBag;
  applyShape();
}
function applyShape() {
  head.scale.set(P.headSize * P.headW, P.headSize * P.headH, P.headSize);
  beak.scale.setScalar(P.beakSize); tuft.scale.setScalar(P.tuftSize);
  hindFeet.forEach((g, i) => { g.position.x = (i ? 1 : -1) * 0.5 * P.bodyW; g.scale.setScalar(P.footSize); });
  LEG_R = 0.2 * P.wingThick; FOOT = P.footSize; for (const side of ['L', 'R']) paws[side].foot.scale.setScalar(P.footSize);
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    SHOULDER[side].x = s * Math.min(0.72 * P.wingGap, 0.76 * P.bodyW);
    SHOULDER[side].y = 0.96 * P.bodyH;
    REST[side].x = s * 1.0 * P.wingGap;
    UP[side].x = s * 0.86 * P.wingGap;
    UP[side].y = 0.76 * P.bodyH;
  }
  tail.scale.setScalar(P.tailThick);
  bagRoot.visible = P.bagSize > 0.01;
  bag.scale.setScalar(Math.max(0.01, P.bagSize));
  $('shapeOut').value = SHAPE.filter(([k, , , , d]) => P[k] !== d).map(([k]) => `${k}=${P[k]}`).join(' ') || '默认';
}
SHAPE.forEach(([k, label, lo, hi, d]) => {
  const wrap = document.createElement('label'); wrap.style.cssText = 'display:flex;flex-direction:column;font-size:13px;color:var(--muted)'; wrap.textContent = label;
  const input = document.createElement('input'); input.type = 'range'; input.id = 'sh-' + k; input.min = lo; input.max = hi; input.step = 0.01; input.value = d;
  input.oninput = () => { P[k] = +input.value; applyShape(); }; wrap.appendChild(input); $('sliders').appendChild(wrap);
});
$('btnResetShape').onclick = () => { SHAPE.forEach(([k, , , , d]) => { P[k] = d; $('sh-' + k).value = d; }); applyShape(); };
$('btnCopy').onclick = () => { const out = $('shapeOut'), note = $('copied'); out.select();
  (navigator.clipboard ? navigator.clipboard.writeText(out.value) : Promise.reject()).then(() => note.textContent = '已复制，发给我就行', () => note.textContent = '请手动复制下面这行'); };

/* ---------- state & input ---------- */
const RISE = 30, FALL = 46, STRIKE = RISE + FALL;
const S = { last: performance.now(), lastKey: -1e9, lastMouse: -1e9, lastInput: performance.now(), sleepAt: 0, down: new Map(), thump: 0, thumpSide: 0, jolt: -1e9, rate: 0,
  turn: 0, nod: 0, tilt: 0, lid: 0, blinkAt: performance.now() + 2500, blinkUntil: 0, happyUntil: 0, bounceAt: -1e9, act: null, actUntil: 0, nextAct: performance.now() + 6000,
  gazeX: 0, gazeY: 0, pointer: null, phase: 0, lastSide: 'L', alt: 'L', spin: 0, spinning: false, mouseDown: false, wigX: 0, wigZ: 0, lidDir: 1, mouseLean: 0, sx: 0, fwd: 0, fwdGoal: 0, demoMouse: 0, chips: [] };
const sleeping = t => S.sleepAt && t > S.sleepAt;
if (VIEW.get('eyes') === 'shut') { S.blinkUntil = 1e13; S.blinkAt = 1e14; }
if (VIEW.get('eyes') === 'happy') S.happyUntil = 1e13;
if (VIEW.get('coat')) setTimeout(() => setCoat(+VIEW.get('coat')), 0);
if (VIEW.get('wall')) setTimeout(() => setWall(+VIEW.get('wall')), 0);
let SLEEP_AFTER = VIEW.get('sleep') ? +VIEW.get('sleep') * 1000 : (options.sleepMinutes || 5) * 60000;
const zzz = document.createElement('div'); zzz.className = 'zzz'; zzz.innerHTML = '<span>Z</span><span>Z</span><span>Z</span>'; stageEl.appendChild(zzz);
const wake = t => { if (S.sleepAt) { S.sleepAt = 0; S.blinkUntil = t + 320; S.blinkAt = t + 620; S.wokeAt = t; S.bounceAt = t + 150; } S.lastInput = t; };

function land(p, t) {
  p.landed = true; p.landedAt = t; S.thump = 1; S.thumpSide = p.side === 'L' ? -1 : 1; S.jolt = t;
  const k = p.pending; p.pending = null; if (!k) return;
  k.glow = 1; k.down = S.down.has(k.code); if (showKeyLabels) addChip(k); if (!k.down) { const c = S.chips[S.chips.length - 1]; if (c) setTimeout(() => c.gone = performance.now(), 160); }
}
function strike(side, x, z, t, key) {
  const p = paws[side]; if (!p.landed) land(p, t);
  if (p.mode === 'up') p.pos.copy(UP[side]);
  p.from.copy(p.pos); p.to.set(x, KEY_TOP + 0.09, z); p.tapAt = p.mode === 'up' ? t - RISE : t; p.landed = false; p.pending = key || null; p.mode = 'key';
  S.lastKey = t; lastStrikeAt = t; S.rate = Math.min(12, S.rate + 1); S.lastSide = side;
}
function shownKey(code) {
  if (keys.has(code)) return keys.get(code);
  if (activeLayout.id === '65' && F_ON_65[code]) return keys.get(F_ON_65[code]);
  return null;
}
function keyDown(code, t = performance.now()) {
  if (S.down.has(code)) return; wake(t);
  const k = shownKey(code); let side, x, z;
  side = code === 'Space' && t - S.lastMouse < 1600 ? (MOUSE_PAW === 'L' ? 'R' : 'L') : pawFor(code);
  if (k) { x = k.x; z = k.z; if (code === 'Space') x += (side === 'L' ? -1 : 1) * 0.3; } else { x = (side === 'L' ? -1 : 1) * 0.8; z = KB.z0 + 0.55; }
  S.down.set(code, side); strike(side, x, z, t, k); paws[side].held = 1;
}
function keyUp(code) {
  const side = S.down.get(code); if (!side) return; S.down.delete(code);
  const k = shownKey(code); if (k) k.down = false;
  if (![...S.down.values()].includes(side)) paws[side].held = 0;
  const c = S.chips.find(c => c.code === code && !c.gone); if (c) c.gone = performance.now();
}
function addChip(k) { if (peekAmt > 0.2) return; const el = document.createElement('div'); el.className = 'chip'; el.textContent = k.label; stageEl.appendChild(el); S.chips.push({ el, k, code: k.code, born: performance.now(), gone: 0 }); }

/* ---------- click-through hit regions ---------- */
const hitBox = new THREE.Box3(), hitV = new THREE.Vector3();
const hitRect = (box, pad) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    hitV.set(x, y, z).project(camera);
    const px = (hitV.x + 1) / 2, py = (1 - hitV.y) / 2;
    if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
  }
  x0 = clamp(x0 - pad, 0, 1); y0 = clamp(y0 - pad, 0, 1); x1 = clamp(x1 + pad, 0, 1); y1 = clamp(y1 + pad, 0, 1);
  return [x0, y0, x1 - x0, y1 - y0];
};
const hitExpand = objs => { hitBox.makeEmpty(); for (const o of objs) hitBox.expandByObject(o, true); return hitRect(hitBox, 0.012); };

let demo = false;
const stopDemo = () => { if (!demo) return; demo = false; $('btnDemo').textContent = '播放演示'; hintEl.textContent = '正在跟随你的键盘'; [...S.down.keys()].forEach(keyUp); };
let lastPointer = null;
on('pointermove', e => {
  const r = stageEl.getBoundingClientRect(); S.pointer = { x: (e.clientX - r.left) / r.width * 2 - 1, y: (e.clientY - r.top) / r.height * 2 - 1 };
  if (e.pointerType === 'touch') return;
  if (lastPointer) {
    const dx = e.clientX - lastPointer.x, dy = e.clientY - lastPointer.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) {
      const t = performance.now(); wake(t); S.lastMouse = t; S.wigX = clamp(S.wigX + dx * 0.004, -0.16, 0.16); S.wigZ = clamp(S.wigZ + dy * 0.004, -0.12, 0.12);
      if (Math.abs(dx) > 6 && S.pointer.y > -0.45 && S.pointer.y < 0.7 && !S.pet && peekAmt < 0.05 && t - S.lastKey > 900) {
        const dir = dx > 0 ? 1 : -1;
        if (t - teaseSince > 900) { teaseFlips = 0; teaseDir = dir; teaseSince = t; }
        else if (dir !== teaseDir) {
          teaseDir = dir; teaseFlips += 1; teaseSince = t;
          if (teaseFlips >= 3 && S.act !== 'pounce') { teaseFlips = 0; S.act = 'pounce'; S.actUntil = t + 1150; S.nextAct = t + 4500; }
        }
      }
    }
  }
  lastPointer = { x: e.clientX, y: e.clientY };
});
const petRay = new THREE.Raycaster(), petAt = new THREE.Vector2();
const onHeadAt = e => {
  if (!stageEl.contains(e.target) || (e.target.closest && e.target.closest('button, input, a'))) return 0;
  const r = renderer.domElement.getBoundingClientRect();
  petAt.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1));
  petRay.setFromCamera(petAt, camera);
  if (!petRay.intersectObject(head, true).length) return 0;
  proj.setFromMatrixPosition(head.matrixWorld).project(camera);
  return petAt.x > proj.x ? -1 : 1;
};
const onTailAt = e => {
  if (!tail.visible || !stageEl.contains(e.target) || (e.target.closest && e.target.closest('button, input, a'))) return false;
  const r = renderer.domElement.getBoundingClientRect();
  petAt.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1));
  petRay.setFromCamera(petAt, camera);
  return petRay.intersectObject(tail, true).length > 0;
};
on('pointerdown', e => {
  if (e.button !== 0) return;
  const t = performance.now(), side = onHeadAt(e);
  if (side) {
    wake(t);
    if (t - lastHeadTap < 360) { S.spinning = true; S.spin = 0; S.bounceAt = t; S.happyUntil = t + 1600; lastHeadTap = -1e9; }
    else lastHeadTap = t;
    S.pet = true; S.petSide = side; S.happyUntil = 1e15; return;
  }
  if (onTailAt(e)) { wake(t); S.wantTail = true; S.bounceAt = t; S.act = 'lookR'; S.actUntil = t + 750; }
});
on('pointerout', () => {});
const endPet = () => { if (S.pet) { S.pet = false; S.happyUntil = performance.now() + 900; } };
on('pointerup', endPet); on('pointercancel', endPet);
$('btnDemo').onclick = () => { if (demo) stopDemo(); else { demo = true; demoI = 0; demoNext = performance.now() + 300; $('btnDemo').textContent = '停止演示'; hintEl.textContent = '演示中，敲任意键接管'; } };
$('btnSleep').onclick = () => { stopDemo(); S.sleepAt = performance.now() + 300; S.lastKey = S.lastMouse = -1e9; };
$('btnSpin').onclick = () => { S.spinning = true; S.spin = 0; };

const DEMO = 'quack quack '; let demoI = 0, demoNext = performance.now() + 900, demoHold = null, demoRest = false;
function runDemo(t) {
  if (!demo || t < demoNext) return;
  if (demoHold) { keyUp(demoHold); demoHold = null; demoNext = t + rnd(70, 170); if (demoRest) { demoRest = false; demoNext = t + 6200; S.demoMouse = t + 4600; S.lastMouse = t; } return; }
  const ch = DEMO[demoI++], code = ch === ' ' ? 'Space' : 'Key' + ch.toUpperCase();
  keyDown(code, t); demoHold = code; demoNext = t + rnd(80, 130); if (demoI >= DEMO.length) { demoI = 0; demoRest = true; }
}

/* ---------- animation loop ---------- */
const shoulderW = V(0, 0, 0), proj = V(0, 0, 0), tmpGoal = V(0, 0, 0);
function frame() {
  const t = performance.now();
  if (ecoDraw && t - lastDraw < 33) { raf = requestAnimationFrame(frame); return; }
  lastDraw = t;
  const realDt = Math.min(1, (t - S.last) / 1000), dt = Math.min(0.05, realDt); S.last = t;
  const ease = k => 1 - Math.exp(-dt * k);
  const peekVisual = peekPreview !== 'none' ? peekPreview : peekEdge;
  if (peekVisual === 'left' || peekVisual === 'right') peekShown = peekVisual;
  const peekGoal = peekPreview !== 'none' ? 0.9 : (peekEdge !== 'none' ? 1 : 0);
  [peekAmt, peekVel] = springTo(peekAmt, peekVel, peekGoal, dt);
  const hoverGoal = peekGoal > 0 && (peekHoverWanted || peekPreview !== 'none') ? 1 : 0;
  [peekHover, peekHoverVel] = springTo(peekHover, peekHoverVel, hoverGoal, dt);
  const peekP = clamp(peekAmt, 0, 1), peekCalm = 1 - peekP;
  runDemo(t);
  if (!S.sleepAt && !demo && t - S.lastInput > SLEEP_AFTER) S.sleepAt = t;
  if (VIEW.get('pose')) { S.act = VIEW.get('pose'); S.actUntil = t + (+VIEW.get('left') || 900); }
  const typing = t - S.lastKey < 3000, hover = VIEW.has('hover') || t - S.lastKey < 900, asleep = sleeping(t);
  if (demo && t < S.demoMouse) { S.lastMouse = t; S.wigX = Math.sin(t / 170) * 0.12; S.wigZ = Math.cos(t / 230) * 0.08; S.mouseDown = S.demoMouse - t < 900 && S.demoMouse - t > 650; }
  const mouseOn = mouseGroup.visible && t - S.lastMouse < 1600 && !asleep, mousing = mouseGroup.visible && t - S.lastMouse < 2200 && S.lastMouse > S.lastKey && !asleep;
  S.wigX *= Math.exp(-dt * 5); S.wigZ *= Math.exp(-dt * 5); S.mouseLean += ((mousing ? 1 : 0) - S.mouseLean) * ease(6);
  mouseGroup.position.set(MOUSE_AT.x + (DESK_DIR > 0 ? Math.min(S.wigX, 0.05) : Math.max(S.wigX, -0.05)), MOUSE_AT.y - peekP * 2.4, MOUSE_AT.z + S.wigZ);
  mouseLeft.material.opacity = S.mouseLeft ? 0.92 : 0;
  mouseRight.material.opacity = S.mouseRight ? 0.92 : 0;
  mouseWheel.material.color.copy(S.mouseMid ? BTN.mid : BTN.midIdle);
  markL.material.opacity = S.mouseLeft ? 1 : 0.38;
  markR.material.opacity = S.mouseRight ? 1 : 0.38;
  S.rate *= Math.exp(-dt * 1.2); const fast = 0;
  S.thump *= Math.exp(-dt * 13);

  if (dead) return;
  { const now = performance.now(); const peekBusy = peekGoal > 0 || peekAmt > 0.01 || Math.abs(peekVel) > 0.02; const liveMood = musicPlaying || !!offworkMode || !!healthMode; if (!peekBusy && !liveMood && now - Math.max(S.lastKey, S.lastMouse, S.wokeAt || 0) > 2500 && !S.pet && now >= S.happyUntil && !window.yunyuBusy && (idleTick = (idleTick + 1) % (asleep ? 4 : 2))) { raf = requestAnimationFrame(frame); return; } }
  const w = stageEl.clientWidth, h = stageEl.clientHeight; if (!w || !h) { raf = requestAnimationFrame(frame); return; }
  zzz.style.fontSize = (w * 0.063) + 'px';
  if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 38 : 31; camera.updateProjectionMatrix();
  }
  if (VIEW.has('a')) S.spin = +VIEW.get('a');
  if (S.spinning) { S.spin += dt * 2.4; if (S.spin >= Math.PI * 2) { S.spin = 0; S.spinning = false; } }
  viewerSpin += ((viewer ? Math.PI : 0) - viewerSpin) * ease(4);
  const spin = (S.spin + viewerSpin) * peekCalm;
  camera.position.set(Math.sin(spin) * CAM.z, CAM.y, Math.cos(spin) * CAM.z + (1 - Math.cos(spin)) * LOOK.z); camera.lookAt(LOOK);

  // keys
  const readyRun = offworkMode === 'ready_run' && !reduceMotion;
  const sprinting = offworkMode === 'sprint' && !reduceMotion;
  const portalOut = offworkMode === 'portal_out' && !reduceMotion;
  const crawlBack = offworkMode === 'crawl_back' && !reduceMotion;
  const reluctant = portalOut || crawlBack;
  const runningAny = readyRun || sprinting || reluctant || offworkMode === 'away';
  const jolt = 0.03 * Math.exp(-(t - S.jolt) / 55); board.position.y = 0.015 - jolt - peekP * 2.4;
  board.visible = showKeyboard && peekP < 0.45 && !runningAny;
  mouseGroup.visible = showMouse && peekP < 0.45 && !runningAny;
  keys.forEach(k => {
    if (!k.down && k.glow > 0) k.glow = Math.max(0, k.glow - dt * 5);
    k.mesh.position.y = k.restY - (k.down ? 0.016 : 0);
    k.side.material.color.copy(k.sideBase).lerp(hitColor, k.glow);
    k.top.material.color.copy(k.topBase).lerp(hitColor, k.glow);
  });

  // Grounded side-facing portal (~4.85s):
  // open -> peek head w/ reluctant eyes & gripping paws -> slight retract -> VERY slowly reveal half body -> KICKED out & faceplant flat on floor -> lie flat as portal closes -> slowly get up
  const portalX = -offworkDir * 1.18;
  let portalScaleX = 0, portalScaleY = 0, portalHidden = false, portalPeekHead = false, portalStruggle = false, portalWalkOut = false;
  portalPhase = '';
  portalPeekK = 0;
  portalTossK = 0;
  let portalHalfK = 0, portalGetUpK = 0;
  if (portalOut) {
    const pt = Math.max(0, (t - portalStart) / 1000);
    if (pt < 0.35) {
      const k = smooth(0, 0.35, pt);
      portalScaleY = Math.min(1, k * 1.35);
      portalScaleX = k * k;
      portalHidden = true;
      portalPhase = 'hide';
    } else if (pt < 1.45) {
      portalScaleX = portalScaleY = 1 + Math.sin(t / 160) * 0.025;
      portalPhase = 'peek';
      portalPeekK = smooth(0.35, 1.05, pt);
      portalPeekHead = true;
    } else if (pt < 1.95) {
      portalScaleX = portalScaleY = 1 + Math.sin(t / 140) * 0.03;
      portalPhase = 'peek';
      portalPeekK = mix(1, 0.22, smooth(1.45, 1.90, pt));
      portalPeekHead = true;
    } else if (pt < 3.25) {
      portalScaleX = portalScaleY = 1 + Math.sin(t / 150) * 0.03;
      portalPhase = 'half';
      portalHalfK = smooth(1.95, 3.20, pt);
      portalWalkOut = true;
    } else if (pt < 3.80) {
      portalScaleX = portalScaleY = 1 + Math.sin(t / 60) * 0.08;
      portalPhase = 'kick';
      portalTossK = smooth(3.25, 3.75, pt);
      portalStruggle = true;
    } else if (pt < 4.35) {
      const ck = 1 - smooth(3.85, 4.30, pt);
      portalScaleX = ck * ck;
      portalScaleY = Math.min(1, ck * 1.3);
      portalPhase = 'splat';
      portalTossK = 1;
    } else if (pt < 4.85) {
      portalScaleX = portalScaleY = 0;
      portalPhase = 'getup';
      portalGetUpK = smooth(4.35, 4.85, pt);
    } else {
      portalScaleX = portalScaleY = 0;
      portalPhase = 'stand';
    }
  }
  portalGroup.visible = portalScaleY > 0.01;
  portalGround.visible = portalGroup.visible;
  if (portalGroup.visible) {
    portalGroup.position.set(portalX, 1.12 * portalScaleY, 0.04);
    portalGroup.rotation.y = offworkDir * 1.18;
    portalGroup.scale.set(Math.max(0.06, portalScaleX * 0.85), portalScaleY * 1.08, 1);
    portalOuter.rotation.z -= dt * (portalPhase === 'kick' ? 7.0 : portalStruggle ? 4.4 : 2.6);
    portalInner.rotation.z += dt * (portalPhase === 'kick' ? 8.8 : portalStruggle ? 5.8 : 3.6);
    portalGround.position.set(portalX, 0.02, 0.04);
    portalGround.scale.set(Math.max(0.06, portalScaleX), Math.max(0.06, portalScaleX), 1);
    portalClip.normal.set(offworkDir, 0, 0);
    portalClip.constant = -offworkDir * portalX;
  }
  setPortalClip(portalOut && portalScaleY > 0.01);

  // body
  const grooving = musicPlaying && !asleep && !runningAny && peekP < 0.05 && !veil && !reduceMotion;
  const offworkSoon = offworkMode === 'soon' && !asleep && !reduceMotion;
  const celebrating = (offworkMode === 'celebrate' || offworkMode === 'finale') && !asleep && !reduceMotion;
  if (celebrating && peekP < 0.05 && !S.spinning && t > nextSpinAt) {
    S.spinning = true; S.spin = 0; nextSpinAt = t + 6500;
  }
  const targetYaw = sprinting ? offworkDir * 1.22 : readyRun ? offworkDir * 1.05 : portalOut ? offworkDir * 1.32 : crawlBack ? -offworkDir * 1.15 : 0;
  runYaw += (targetYaw - runYaw) * ease(portalOut ? 18 : 10);
  const beat = t / 260;
  const grooveBob = grooving ? Math.abs(Math.sin(beat)) * 0.028 : 0;
  const hopWave = celebrating ? Math.sin(t / 105) : 0;
  const celebrateJump = celebrating && peekP < 0.05 ? Math.max(0, hopWave) * 0.42 : 0;
  const sprintJump = sprinting ? Math.abs(Math.sin(t / 68)) * 0.34 : readyRun ? Math.max(0, Math.sin(t / 130)) * 0.05 : (portalWalkOut || crawlBack) ? Math.abs(Math.sin(t / 240)) * 0.04 : 0;
  const jumpY = celebrateJump + sprintJump;
  const celebrateSquash = celebrating && hopWave < 0 ? -hopWave * 0.14 : (sprinting ? Math.max(0, -Math.sin(t / 68)) * 0.1 : 0);
  const soonBob = offworkSoon && peekP < 0.05 ? Math.abs(Math.sin(t / 180)) * 0.045 : 0;
  S.phase += dt * (asleep ? 0.9 : (sprinting ? 4.4 : celebrating ? 3.4 : readyRun || offworkSoon ? 2.8 : grooving ? 2.6 : reluctant ? 1.1 : 1.7) + Math.min(1.4, S.rate * 0.14));
  const breath = reduceMotion ? 0 : Math.sin(S.phase), bounceE = (t - S.bounceAt) / 420, bounce = bounceE < 1 ? Math.sin(Math.PI * bounceE) : 0;
  const reach = (paws.L.pos.z > 0.86 ? paws.L.pos.x - REST.L.x : 0) + (paws.R.pos.z > 0.86 ? paws.R.pos.x - REST.R.x : 0);
  if (S.wantTail) { S.wantTail = false; S.act = 'tail'; S.actUntil = t + 700; }
  const act0 = S.act, stretching = act0 === 'stretch', licking = act0 === 'lick', yawning = act0 === 'yawn', flicking = act0 === 'tail', pouncing = act0 === 'pounce', actLeft = S.actUntil - t;
  const yawn = yawning ? Math.sin(clamp(1 - actLeft / 1900, 0, 1) * Math.PI) ** 0.7 : 0, crouch = pouncing && actLeft > 520, swat = pouncing && actLeft <= 520 && actLeft > 120;
  if (pouncing && actLeft <= 520 && !S.pounced) { S.pounced = true; S.bounceAt = t; } if (!pouncing) S.pounced = false;
  S.loaf = 0; S.low = (S.low || 0) + ((stretching ? 1 : crawlBack ? 0.92 : readyRun ? 0.82 : portalOut ? 0.62 : crouch ? 0.55 : 0) - (S.low || 0)) * ease(crouch || readyRun || crawlBack ? 9 : 5);
  const loaf = S.loaf, squat = 1 - 0.4 * loaf - 0.16 * S.low * peekCalm;
  torso.scale.set(
    P.bodyW * (1 + 0.14 * loaf + breath * (0.014 + 0.012 * loaf) - bounce * 0.03 + celebrateSquash * 0.8 - jumpY * 0.16),
    P.bodyH * squat * (1 + breath * 0.014 + bounce * 0.05 + grooveBob * 0.6 + soonBob * 0.8 + jumpY * 0.24 - celebrateSquash * 0.9 - S.thump * (0.012 + 0.02 * fast)),
    1 + 0.1 * loaf + breath * 0.02 + celebrateSquash * 0.5 + (sprinting ? 0.12 : 0)
  );
  let farZ = 0; for (const sd of ['L', 'R']) { const q = paws[sd]; if (q.held || t - q.tapAt < 260) farZ = Math.max(farZ, q.to.z); }
  if (farZ) S.fwdGoal = clamp(0.14 + (farZ - KB.z0) * 0.30, 0.14, 0.38);
  const fwdTarget = sprinting ? 0.42 : readyRun || crawlBack ? 0.34 : portalOut ? (portalStruggle ? -0.14 : 0.12) : (asleep ? 0 : mousing ? 0.18 : hover ? S.fwdGoal : 0);
  S.fwd += (fwdTarget - S.fwd) * ease(sprinting || readyRun ? 11 : 7);
  S.sx += (clamp(reach * 0.13, -0.2, 0.2) - DESK_DIR * S.mouseLean * 0.22 - S.sx) * ease(9);
  const fidget = celebrating ? Math.sin(t / 110) * 0.08 : offworkSoon ? Math.sin(t / 115) * 0.09 : crawlBack ? Math.sin(t / 240) * 0.1 : portalStruggle ? Math.sin(t / 65) * 0.09 : grooving ? Math.sin(beat) * 0.022 : 0;
  const sx = ((runningAny ? 0 : S.sx) + S.thump * S.thumpSide * 0.012 + (crouch || readyRun ? Math.sin(t / 55) * 0.024 : 0) + fidget) * peekCalm, fwd = S.fwd * peekCalm;
  upper.matrix.set(1, sx, 0, 0,  0, 1 - fwd * fwd * 0.35, 0, 0,  0, fwd, 1, 0,  0, 0, 0, 1);
  S.tailDown = (S.tailDown || 0) + ((asleep ? 1 : reluctant ? 0.92 : sprinting ? 0.35 : 0) - (S.tailDown || 0)) * ease(reluctant ? 4 : 2.6);
  const tailMotion = flicking ? Math.sin(t / 85) * Math.sin(clamp(1 - actLeft / 1400, 0, 1) * Math.PI)
    : sprinting ? Math.sin(t / 48) * 1.1
    : readyRun ? Math.sin(t / 58) * 0.95
    : reluctant ? Math.sin(t / 460) * 0.12
    : celebrating ? Math.sin(t / 55) * 1.25
    : offworkSoon ? Math.sin(t / 70) * 1.15
    : crouch ? Math.sin(t / 60) * 0.5
    : grooving ? Math.sin(beat) * 0.45 : 0;
  poseTail(S.tailDown < 0.003 ? 0 : S.tailDown > 0.997 ? 1 : S.tailDown, tailMotion);
  tail.rotation.z = tailWag * 0.4 + Math.sin(t / 900) * 0.05 * (1 - S.tailDown) + (sprinting || celebrating ? Math.sin(t / 60) * 0.22 : readyRun || offworkSoon ? Math.sin(t / 95) * 0.18 : 0) + (typing && !runningAny ? Math.sin(t / (160 - 70 * fast)) * (0.02 + 0.07 * fast) : 0);

  // head
  const happy = (t < S.happyUntil || celebrating || sprinting) && !reluctant, calm = !typing && !asleep && !happy && !mousing && !celebrating && !runningAny;
  if (S.wantStretch) { S.wantStretch = false; if (calm && !reduceMotion) { S.act = 'stretch'; S.actUntil = t + 1700; S.nextAct = t + rnd(6000, 12000); } }
  if (calm && !reduceMotion && t > S.nextAct) {
    const pool = focusMode === 'work'
      ? ['lookL', 'lookR', 'ear']
      : (t - S.lastInput > 45000 ? ['yawn', 'doze', 'doze', 'stretch', 'lick', 'ear', 'tilt'] : ['lookL', 'lookR', 'stretch', 'doze', 'yawn', 'lick', 'ear', 'tilt']);
    S.act = pool[Math.floor(Math.random() * pool.length)];
    S.actUntil = t + (S.act === 'stretch' ? 1700 : S.act === 'doze' ? 2200 : S.act === 'yawn' ? 1900 : S.act === 'lick' ? 2100 : S.act === 'ear' ? 480 : S.act === 'tilt' ? 1600 : 1400);
    S.nextAct = t + rnd(5000, 11000);
  }
  if (S.act && (t > S.actUntil || (!calm && S.act !== 'tail' && S.act !== 'pounce' && S.act !== 'ear'))) S.act = null;
  const looking = typing && !runningAny && t - S.lastKey < 1000;
  const follow = mousing && !runningAny && S.pointer && !(demo && t < S.demoMouse); let pdx = 0, pdy = 0;
  if (follow) { proj.setFromMatrixPosition(head.matrixWorld).project(camera); pdx = S.pointer.x - proj.x; pdy = S.pointer.y + proj.y; }
  const turnT = asleep ? 0 : portalStruggle ? Math.sin(t / 68) * 0.38 : portalPeekHead ? Math.sin(t / 260) * 0.28 : reluctant ? Math.sin(t / 420) * 0.14 : sprinting ? 0 : readyRun ? Math.sin(t / 280) * 0.1 : celebrating ? Math.sin(t / 190) * 0.28 : follow ? clamp(pdx * 0.45, -0.38, 0.38) : mousing ? -0.32 * DESK_DIR : looking ? (S.lastSide === 'L' ? -0.26 : 0.26) : S.act === 'lookL' ? -0.42 : S.act === 'lookR' ? 0.42 : offworkSoon ? Math.sin(t / 380) * 0.34 : S.pointer && !typing ? clamp(S.pointer.x, -1, 1) * 0.2 : 0;
  const grooveNod = grooving ? Math.sin(beat * 2) * 0.08 : 0;
  const grooveTilt = grooving ? Math.sin(beat) * 0.11 : 0;
  const nodT = (portalPeekHead ? -0.06 : reluctant ? 0.42 + Math.sin(t / 290) * 0.06 : sprinting ? -0.18 + Math.sin(t / 68) * 0.1 : readyRun ? -0.14 : veil || agentMood === 'error' ? 0.38 : agentMood === 'ask' || healthMode ? -0.22 : asleep ? 0.45 : celebrating ? -0.22 + Math.sin(t / 105) * 0.14 : offworkSoon ? -0.18 + Math.sin(t / 240) * 0.14 : S.act === 'doze' ? 0.30 + Math.sin(t / 280) * 0.12 : yawning ? -0.28 * yawn : crouch ? 0.14 : happy || agentMood === 'done' ? -0.12 : licking ? 0.30 + Math.sin(t / 140) * 0.08 : stretching ? -0.16 : looking || agentMood === 'run' ? 0.26 : follow ? clamp(pdy * 0.45, -0.25, 0.35) : mousing ? 0.18 : S.pointer && !typing ? clamp(S.pointer.y * 0.18, -0.14, 0.18) : 0) + grooveNod;
  const tiltT = (reluctant ? -0.16 * offworkDir + Math.sin(t / 290) * 0.05 : sprinting ? Math.sin(t / 68) * 0.12 : readyRun ? 0 : asleep ? 0.15 : celebrating ? Math.sin(t / 150) * 0.24 : offworkSoon ? Math.sin(t / 290) * 0.14 : licking ? -0.12 : S.act === 'tilt' ? 0.20 : happy ? (S.petSide || -1) * 0.10 + Math.sin(t / 330) * 0.06 : agentMood === 'error' ? 0.16 : 0) + grooveTilt;
  S.turn += (turnT - S.turn) * ease(7); S.nod += (nodT - S.nod) * ease(6); S.tilt += (tiltT - S.tilt) * ease(5);
  { const w = (t - (S.wokeAt || -1e9)) / 750; S.shake = w > 0.15 && w < 1 ? Math.sin(w * 26) * 0.16 * (1 - w) : 0; }
  head.rotation.set(S.nod + S.thump * (0.045 + 0.04 * fast), S.turn + S.shake, S.tilt);
  head.position.z = 0.06 - fwd * 0.48 + 0.28 * loaf;
  head.position.y = (HEAD_Y * P.bodyH + P.neck) * (1 - 0.42 * loaf - 0.15 * S.low * peekCalm) + breath * 0.02 + bounce * 0.09 + grooveBob + soonBob - celebrateSquash * 0.12 - (asleep || reluctant ? 0.12 : 0) - S.thump * 0.02;
  phones.visible = wearPhones && !asleep;
  { const py = head.position.y; headFix.matrix.set(1, -sx, 0, sx * py,  0, 1, 0, 0,  0, -fwd, 1, fwd * py,  0, 0, 0, 1); }

  const flick = S.act === 'ear' ? Math.sin((S.actUntil - t) / 420 * Math.PI * 2) * 0.26 : (offworkSoon || celebrating || readyRun ? Math.sin(t / 130) * 0.16 : 0);
  const relax = reluctant ? -0.24 : (happy ? 0.22 * smooth(0.4, 1, S.lid) : 0);
  tuft.rotation.z = flick * 0.5 + Math.sin(S.phase * 1.1) * 0.03;
  tuft.rotation.x = -0.18 * relax;
  feathers.forEach((f, i) => { f.rotation.z = tuftSpecs[i].rz - flick * (i - 1) * 0.25 - relax * (i - 1) * 0.15; });

  // eyes & soft cheeks
  if (t > S.blinkAt) { S.blinkUntil = t + 130; S.blinkAt = t + rnd(2600, 5600); }
  S.lidDir = happy && !asleep && !veil && !reluctant ? -1 : 1;
  const lidT = portalPhase === 'kick' ? 0.1 : portalPhase === 'splat' ? 0.85 : reluctant ? 0.58 : (veil || agentMood === 'error' || asleep || t < S.blinkUntil || happy || licking || stretching || yawn > 0.25 || S.act === 'doze' ? 1 : 0);
  S.lid += (lidT - S.lid) * (1 - Math.exp(-realDt * (lidT > S.lid ? 34 : 16)));
  const gx = portalOut && (portalPhase === 'peek' || portalPhase === 'half') ? offworkDir * 0.85 : follow ? clamp(pdx * 2.0, -1, 1) : mousing ? -0.8 * DESK_DIR : looking ? (S.lastSide === 'L' ? -0.45 : 0.45) : S.pointer ? clamp(S.pointer.x * 1.1, -1, 1) : 0;
  const gy = portalOut && (portalPhase === 'peek' || portalPhase === 'half') ? 0.35 : follow ? clamp(pdy * 2.0, -1, 1) : looking || mousing ? 0.9 : S.pointer ? clamp(S.pointer.y * 1.2, -1, 1) : 0;
  S.gazeX += (gx - S.gazeX) * ease(9); S.gazeY += (gy - S.gazeY) * ease(9);
  const widen = (looking ? 1.15 : pouncing ? 1.5 : 1) * (1 - 0.25 * fast);
  const ex = 0.34 * P.eyeSpread, ey = P.eyeY, er = 0.088 * P.eyeSize, iry = er * 1.42, c = S.lid, dir = S.lidDir || 1;
  for (const e of eyes) {
    const pet = dir < 0, shut = c > 0.7;
    const h = iry * mix(1, pet ? 0.65 : 0.28, smooth(0, 0.8, c));
    const eyc = ey + (dir * h * (pet ? 0.82 : 0.68) - iry) * smooth(0.35, 0.7, c);
    e.iris.material = shut ? M.shut : M.eye;
    fillPatch(e.iris, e.s * ex, eyc, er * (shut ? (pet ? 0.88 : 0.94) : 1), h, e.s * P.eyeTilt, 0.014);
    const prx = er * 0.32 * widen, dx = clamp(S.gazeX * er * 0.30, -(er * 0.72 - prx), er * 0.72 - prx);
    const room = h * Math.sqrt(Math.max(0, 1 - ((Math.abs(dx) + prx * 0.65) / er) ** 2));
    const pry = Math.min(er * 0.38, room * 0.58), dy = clamp(-S.gazeY * iry * 0.24, -(room - pry), room - pry);
    fillPatch(e.pupil, e.s * ex + dx - er * 0.26, eyc + dy + h * 0.32, prx, pry, e.s * P.eyeTilt * 0.5, 0.020);
    e.pupil.visible = c < 0.45; e.lid.visible = shut;
    if (shut) fillPatch(e.lid, e.s * ex, eyc + dir * h * (pet ? 0.34 : 0.58), er * (pet ? 0.86 : 1.08), h, e.s * P.eyeTilt, 0.025);
    const joy = pet ? smooth(0.5, 1, c) : 0;
    e.blush.visible = true;
    fillPatch(e.blush, e.s * 0.66, ey - 0.2, 0.19 * (1 + 0.18 * joy), 0.14 * (1 + 0.18 * joy), 0, 0.010);
  }

  // wings
  climbK = 0;
  if (crawlBack && portalReturnEdge !== 'none') {
    const ct = Math.max(0, (t - crawlStart) / 1000);
    if (ct > 1.15) {
      climbK = smooth(1.15, 1.72, ct);
      peekShown = portalReturnEdge;
    }
  }
  const peekInfo = placePeekDuck(climbK > 0.02 ? climbK : peekP, head.position.y);
  const catHiddenInPortal = (portalOut && portalHidden) || offworkMode === 'away';
  cat.visible = !flatMode && !catHiddenInPortal;
  bodyMesh.visible = true;
  if (peekP <= 0.001 && climbK <= 0.02) {
    catSlideX = portalOut ? 0 : catSlideX + (0 - catSlideX) * ease(10);
    cat.scale.setScalar(1);
    cat.position.set(catSlideX, jumpY, 0.04);
    cat.rotation.y = runYaw;
    if (portalOut && portalPhase === 'peek') {
      // Grounded upright inside portal, leaning head out through the portal slit like edge-peek
      const edgeSign = -offworkDir;
      const inward = offworkDir;
      const tiltZ = edgeSign * mix(0.28, 0.52, portalPeekK);
      const baseX = portalX + edgeSign * mix(1.05, 0.52, portalPeekK);
      cat.position.set(baseX, 0, 0.06);
      cat.rotation.set(0, inward * 0.22, tiltZ);
      hindFeet.forEach(g => { g.visible = true; });
      tail.visible = true;
      bagRoot.visible = P.bagSize > 0.01;
    } else if (portalOut && portalPhase === 'half') {
      // Very slowly inching out on the ground to show half the body
      const edgeSign = -offworkDir;
      const inward = offworkDir;
      const slowStep = Math.abs(Math.sin(portalHalfK * Math.PI * 4)) * 0.035;
      const baseX = portalX + edgeSign * mix(0.55, 0.02, portalHalfK);
      cat.position.set(baseX, slowStep, 0.06);
      cat.rotation.set(0.06, inward * mix(0.28, 0.52, portalHalfK), edgeSign * mix(0.32, 0.06, portalHalfK));
      hindFeet.forEach(g => { g.visible = true; });
      tail.visible = true;
      bagRoot.visible = P.bagSize > 0.01;
    } else if (portalOut && portalPhase === 'kick') {
      // Kicked sideways from behind! Low arc flying in `inward` direction and landing flat on belly facing the kick direction
      const inward = offworkDir;
      const k = portalTossK;
      const arcX = mix(portalX + inward * 0.02, -0.35 * inward, 1 - Math.pow(1 - k, 2.2));
      const arcY = Math.sin(k * Math.PI) * 0.58 + mix(0, 0.52, k * k);
      cat.position.set(arcX, arcY, 0.08);
      cat.rotation.set(mix(0.06, 0.22, k), inward * mix(0.45, 0.15, k), -inward * mix(0.1, 1.38, k));
      hindFeet.forEach(g => { g.visible = true; });
      tail.visible = true;
      bagRoot.visible = P.bagSize > 0.01;
    } else if (portalOut && portalPhase === 'splat') {
      // Lying flat on the floor with head pointing in kick direction, feet back toward portal
      const twitch = Math.sin(t / 120) * 0.025;
      cat.position.set(-0.35 * offworkDir, 0.52, 0.08);
      cat.rotation.set(0.22, offworkDir * 0.15, -offworkDir * 1.38 + twitch);
      hindFeet.forEach(g => { g.visible = true; });
      tail.visible = true;
      bagRoot.visible = P.bagSize > 0.01;
    } else if (portalOut && portalPhase === 'getup') {
      // Slowly pushing back up off the floor
      const k = portalGetUpK;
      cat.position.set(mix(-0.35 * offworkDir, 0, k), mix(0.52, 0, k), 0.08);
      cat.rotation.set(mix(0.22, 0, k), mix(offworkDir * 0.15, 0, k), mix(-offworkDir * 1.38, 0, k));
      hindFeet.forEach(g => { g.visible = true; });
      tail.visible = true;
      bagRoot.visible = P.bagSize > 0.01;
    } else if (crawlBack && portalReturnEdge !== 'none' && climbK <= 0.02) {
      // Turn around toward the original edge (+edgeSign * 1.18 faces the edge!), then trudge forward to it
      const ct = Math.max(0, (t - crawlStart) / 1000);
      const edgeSign = portalReturnEdge === 'left' ? -1 : 1;
      const turnK = smooth(0, 0.28, ct);
      const w = smooth(0.24, 1.15, ct);
      const hesitate = Math.max(0, w - 0.08 * Math.max(0, Math.sin(w * Math.PI * 3)));
      const walkBob = w > 0.01 ? Math.abs(Math.sin(ct * 9)) * 0.045 : 0;
      cat.position.set(mix(0, edgeSign * 0.95, hesitate), walkBob, 0.04);
      cat.rotation.set(0.06 * turnK, edgeSign * 1.18 * turnK, 0);
    } else {
      cat.rotation.x = 0;
      cat.rotation.z = 0;
    }
    cat.updateMatrixWorld(true);
  } else {
    catSlideX = 0;
    cat.scale.setScalar(1);
    cat.rotation.x = 0;
    cat.rotation.y = 0;
  }
  const rotatedBody = peekP <= 0.001 && (Math.abs(runYaw) > 0.01 || Math.abs(catSlideX) > 0.01 || portalOut);
  const topPeekSide = peekShown === 'left' ? 'L' : 'R';
  const activePeek = climbK > 0.02 ? climbK : peekP;
  for (const side of ['L', 'R']) {
    const p = paws[side], since = t - p.tapAt;
    p.rim.visible = p.core.visible = p.foot.visible = p.root.visible = !catHiddenInPortal;
    if (catHiddenInPortal) continue;
    if (peekInfo && activePeek > 0.02) {
      const isUpper = side === topPeekSide;
      const wave = celebrating
        ? Math.sin(t / 90 + (isUpper ? 0 : Math.PI)) * 0.18
        : offworkSoon ? Math.sin(t / 130 + (isUpper ? 0 : Math.PI)) * 0.07 : 0;
      const pawY = peekInfo.headWorldY + (isUpper ? 0.78 : -0.78) + wave;
      const pawZ = peekInfo.catZ + 0.46;
      const pawBorderX = frustumEdgeX(peekInfo.edgeSign, pawY, pawZ);
      const pawX = pawBorderX + peekInfo.inward * (0.20 + 0.16 * peekHover + (celebrating ? 0.12 : 0));
      p.mode = 'peek';
      tmpGoal.set(pawX, pawY, pawZ);
      p.pos.lerp(tmpGoal, activePeek > 0.85 ? 1 : ease(22));
      shoulderW.copy(SHOULDER[side]); shoulderW.x += sx * shoulderW.y; shoulderW.z += fwd * shoulderW.y;
      shoulderW.y = shoulderW.y * (1 - fwd * fwd * 0.35) * squat + breath * 0.02 + bounce * 0.06;
      peekArmStart.set(pawBorderX + peekInfo.edgeSign * 0.42, pawY + (isUpper ? -0.05 : 0.05), pawZ - 0.14);
      shoulderW.lerp(peekArmStart, activePeek);
      drawLimb(p, shoulderW, activePeek, peekInfo);
      continue;
    }
    if (sprinting || readyRun || portalOut || crawlBack) {
      p.mode = 'run';
      const s = side === 'L' ? -1 : 1;
      if (sprinting) {
        const ph = t / 58 + (side === 'L' ? 0 : Math.PI);
        tmpGoal.set(s * 1.15, 0.95 + Math.sin(ph) * 0.48, 0.38 + Math.cos(ph) * 0.55);
      } else if (readyRun) {
        const ph = t / 115 + (side === 'L' ? 0 : Math.PI);
        tmpGoal.set(s * 0.92, 0.56 + Math.max(0, Math.sin(ph)) * 0.2, 0.82 + Math.sin(ph) * 0.18);
      } else if (portalOut) {
        if (portalPhase === 'peek') {
          // Grip the portal edge with both little paws/wings just like edge-peek!
          tmpGoal.set(s * 0.72, 0.96 + (s < 0 ? 0.12 : -0.12), 0.76);
        } else if (portalPhase === 'half') {
          const ph = t / 260 + (side === 'L' ? 0 : Math.PI);
          tmpGoal.set(s * 0.88, 0.42 + Math.max(0, Math.sin(ph)) * 0.10, 0.65 + Math.cos(ph) * 0.18);
        } else if (portalPhase === 'kick') {
          const ph = t / 55 + (side === 'L' ? 0 : Math.PI);
          tmpGoal.set(s * 1.25, 1.05 + Math.sin(ph) * 0.35, 0.65);
        } else if (portalPhase === 'splat') {
          // Splayed flat on the ground!
          tmpGoal.set(s * 1.18, 0.72, 0.55);
        } else if (portalPhase === 'getup') {
          tmpGoal.set(s * 0.82, 0.32, 0.78);
        } else {
          tmpGoal.set(s * 0.92, 0.42, 0.62);
        }
      } else {
        const ph = t / 240 + (side === 'L' ? 0 : Math.PI);
        tmpGoal.set(s * 0.86, 0.32 + Math.max(0, Math.sin(ph)) * 0.14, 0.52 + Math.cos(ph) * 0.3);
      }
      cat.localToWorld(tmpGoal);
      p.pos.lerp(tmpGoal, ease(sprinting ? 28 : 16));
    } else if (since < STRIKE) {
      const k = 1 - Math.pow(1 - Math.min(1, since / 60), 3); p.pos.lerpVectors(p.from, p.to, k);
      p.pos.y = since < RISE ? mix(p.from.y, Math.max(p.from.y, p.to.y + 0.7), since / RISE) : mix(Math.max(p.from.y, p.to.y + 0.7), p.to.y - 0.03, Math.pow((since - RISE) / FALL, 2));
    } else {
      if (!p.landed) land(p, t);
      if (p.held) { p.pos.x += (p.to.x - p.pos.x) * ease(30); p.pos.z += (p.to.z - p.pos.z) * ease(30); p.pos.y += (p.to.y - 0.04 - p.pos.y) * ease(30); }
      else if (side === MOUSE_PAW && mouseOn && since > STRIKE + 110) {
        p.mode = 'mouse'; tmpGoal.copy(mouseGroup.position);
        tmpGoal.y = mouseGroup.position.y + 0.10 - (S.mouseDown ? 0.02 : 0);
        tmpGoal.z -= 0.06;
        const shoulder = SHOULDER[side]; const reachV = tmpGoal.clone().sub(shoulder);
        if (reachV.length() > 1.35) tmpGoal.copy(shoulder).add(reachV.normalize().multiplyScalar(1.35));
        p.pos.lerp(tmpGoal, ease(16));
      }
      else if (celebrating && since > STRIKE + 110) { p.mode = 'celebrate'; const s = side === 'L' ? -1 : 1; tmpGoal.set(s * (1.28 + Math.sin(t / 85) * 0.24), 1.62 + celebrateJump + Math.sin(t / 85 + (s < 0 ? 0 : Math.PI)) * 0.28, 0.58); p.pos.lerp(tmpGoal, ease(22)); }
      else if (licking && side === 'R' && since > STRIKE + 110) { p.mode = 'lick'; head.getWorldPosition(tmpGoal); tmpGoal.x += 0.36; tmpGoal.y += -0.18 * P.headSize; tmpGoal.z += 0.72 * P.headSize; p.pos.lerp(tmpGoal, ease(12)); }
      else if (swat && side === (S.pointer && S.pointer.x > 0 ? 'R' : 'L') && since > STRIKE + 110) { p.mode = 'swat'; tmpGoal.set((side === 'L' ? -1 : 1) * 0.62, 1.25, 1.05); p.pos.lerp(tmpGoal, ease(26)); }
      else if (stretching && since > STRIKE + 110) { p.mode = 'rest'; const s = side === 'L' ? -1 : 1; tmpGoal.set(s * 1.38, 0.88, 0.55); p.pos.lerp(tmpGoal, ease(8)); }
      else if (loaf > 0.05 && since > STRIKE + 110) { p.mode = 'rest'; tmpGoal.copy(REST[side]); tmpGoal.z += 0.2 * loaf; p.pos.lerp(tmpGoal, ease(8)); }
      else if (since > STRIKE + 110) {
        p.mode = hover ? 'up' : 'rest';
        const goal = hover ? tmpGoal.copy(UP[side]) : tmpGoal.copy(REST[side]);
        if (hover) goal.z += fwd * 0.55;
        else if (offworkSoon && !mousing && !S.pet) goal.y += Math.max(0, Math.sin(t / 95 + (side === 'L' ? 0 : Math.PI))) * 0.22;
        else if (grooving && !mousing && !S.pet) goal.y += Math.max(0, Math.sin(beat + (side === 'L' ? 0 : Math.PI))) * 0.11;
        p.pos.lerp(goal, ease(hover || offworkSoon ? 22 : grooving ? 16 : 9));
        if (hover) p.pos.y += Math.sin(t / 240 + (side === 'L' ? 0 : 1.8)) * 0.005;
      }
    }
    shoulderW.copy(SHOULDER[side]); shoulderW.x += sx * shoulderW.y; shoulderW.z += fwd * shoulderW.y;
    shoulderW.y = shoulderW.y * (1 - fwd * fwd * 0.35) * squat + breath * 0.02 + bounce * 0.06 + (rotatedBody ? 0 : jumpY);
    if (rotatedBody) cat.localToWorld(shoulderW);
    drawLimb(p, shoulderW, 0, null);
  }

  if (window.yunyuMood) window.yunyuMood({ t, dt, asleep, petting: !!(S.pet || t < S.happyUntil), poseTail, tail, board, head, scene, stopAct() { S.act = null; S.nextAct = t + 8000; } });
  renderer.render(scene, camera);

  // bill yawn / preen
  const preening = licking && paws.R.mode === 'lick'; tongue.visible = preening || yawn > 0.35;
  if (tongue.visible) { const k = Math.sin(t / 140); tongue.position.y = -0.05 - 0.03 * k; tongue.scale.set(0.075, 0.045 + 0.015 * k, 0.09); }
  beak.rotation.x = -0.35 * yawn; billBot.position.y = -0.065 - 0.08 * yawn;
  zzz.style.display = asleep ? 'block' : 'none';
  if (asleep) { head.getWorldPosition(proj); proj.x += 0.52; proj.y += 0.52; proj.project(camera); zzz.style.left = ((proj.x + 1) / 2 * w) + 'px'; zzz.style.top = ((1 - proj.y) / 2 * h) + 'px'; }
  if (grooving && t > nextNoteAt && notes.length < 4) {
    nextNoteAt = t + rnd(900, 1450);
    const el = document.createElement('div');
    el.className = 'note';
    el.textContent = Math.random() < 0.5 ? '♪' : '♫';
    el.style.fontSize = Math.max(12, Math.round(w * 0.055)) + 'px';
    stageEl.appendChild(el);
    head.getWorldPosition(proj);
    proj.x += rnd(-0.45, 0.55); proj.y += 0.62; proj.project(camera);
    notes.push({ el, born: t, x: (proj.x + 1) / 2 * w, y: (1 - proj.y) / 2 * h, drift: rnd(-14, 14) });
  }
  notes = notes.filter(n => {
    const k = (t - n.born) / 1450;
    if (k >= 1 || !grooving) { n.el.remove(); return false; }
    n.el.style.left = (n.x + Math.sin(k * 5) * 6 + n.drift * k) + 'px';
    n.el.style.top = (n.y - k * 38) + 'px';
    n.el.style.opacity = String(Math.min(1, k * 4) * (1 - k));
    return true;
  });
  if ((celebrating || sprinting || reluctant) && t > nextSparkAt && sparks.length < 8) {
    nextSparkAt = t + (sprinting ? rnd(150, 260) : reluctant ? rnd(620, 980) : rnd(260, 480));
    const el = document.createElement('div');
    el.className = 'spark';
    if (sprinting) {
      el.textContent = Math.random() < 0.5 ? '💨' : '☁';
      el.style.color = '#e6eef8';
      el.style.fontSize = Math.max(13, Math.round(w * 0.06)) + 'px';
      stageEl.appendChild(el);
      head.getWorldPosition(proj);
      proj.x -= offworkDir * 0.7; proj.y -= 0.75; proj.project(camera);
      sparks.push({ el, born: t, x: clamp((proj.x + 1) / 2 * w, 12, w - 12), y: clamp((1 - proj.y) / 2 * h, 14, h - 14), vx: -offworkDir * rnd(45, 80), vy: rnd(8, 22) });
    } else if (reluctant && !portalHidden) {
      el.textContent = portalPeekHead ? '✦' : '💧';
      el.style.color = portalPeekHead ? '#b388ff' : '#7cc4ff';
      el.style.fontSize = Math.max(12, Math.round(w * 0.05)) + 'px';
      stageEl.appendChild(el);
      head.getWorldPosition(proj);
      proj.x += rnd(-0.25, 0.25); proj.y += 0.48; proj.project(camera);
      sparks.push({ el, born: t, x: clamp((proj.x + 1) / 2 * w, 14, w - 14), y: clamp((1 - proj.y) / 2 * h, 14, h - 14), vx: rnd(-8, 8), vy: -rnd(14, 24) });
    } else {
      const glyphs = ['✦', '★', '✨', '✺'];
      const colors = ['#ffd966', '#ff8c7a', '#7ce6c4', '#9ec5ff'];
      el.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
      el.style.color = colors[Math.floor(Math.random() * colors.length)];
      el.style.fontSize = Math.max(12, Math.round(w * 0.052)) + 'px';
      stageEl.appendChild(el);
      head.getWorldPosition(proj);
      proj.x += rnd(-0.6, 0.6); proj.y += rnd(0.25, 0.75); proj.project(camera);
      sparks.push({ el, born: t, x: clamp((proj.x + 1) / 2 * w, 14, w - 14), y: clamp((1 - proj.y) / 2 * h, 14, h - 14), vx: rnd(-28, 28), vy: rnd(32, 58) });
    }
  }
  sparks = sparks.filter(sp => {
    const k = (t - sp.born) / 1100;
    if (k >= 1 || !(celebrating || sprinting || reluctant)) { sp.el.remove(); return false; }
    sp.el.style.left = (sp.x + sp.vx * k) + 'px';
    sp.el.style.top = (sp.y - sp.vy * k) + 'px';
    sp.el.style.opacity = String(Math.min(1, k * 5) * (1 - k));
    return true;
  });
  S.chips = S.chips.filter(c => {
    const out = c.gone ? (t - c.gone) / 240 : 0; if (out >= 1 || peekP > 0.25) { c.el.remove(); return false; }
    proj.set(c.k.x, 0.75, c.k.z).project(camera);
    c.el.style.left = ((proj.x + 1) / 2 * w) + 'px'; c.el.style.top = ((1 - proj.y) / 2 * h - out * 8) + 'px';
    c.el.style.opacity = String(Math.min(1, (t - c.born) / 80) * (1 - out) * (1 - peekP)); return true;
  });
  raf = requestAnimationFrame(frame);
}
const coatIndex = id => Math.max(0, COATS.findIndex(c => c.id === id));
setCoat(coatIndex(options.coat)); applyShape();
raf = requestAnimationFrame(frame);

/* ---------- host API ---------- */
const plainTap = side => { const t = performance.now(), s = side === 'Left' ? 'R' : 'L'; wake(t); strike(s, (s === 'L' ? -1 : 1) * rnd(0.45, 1.0), KB.z0 + rnd(0.35, 0.7), t, null); };
let shownKeys = new Set(), buttonsDown = 0, buttonsAt = 0;
const HOLD_MAX = 1400, downAt = new Map();
const letGo = setInterval(() => {
  const t = performance.now();
  for (const [code, at] of downAt) if (t - at > HOLD_MAX) { keyUp(code); downAt.delete(code); }
  if (S.mouseDown && buttonsAt && t - buttonsAt > HOLD_MAX) S.mouseDown = S.mouseLeft = S.mouseRight = S.mouseMid = false;
}, 200);

return {
  coats: COATS.map(c => c.id),
  headSideAt(clientX, clientY) {
    return onHeadAt({ target: stageEl, clientX, clientY });
  },
  hitRegions() {
    if (!stageEl.clientWidth || !stageEl.clientHeight) return [];
    scene.updateMatrixWorld(true);
    if (peekAmt > 0.35) { const box = hitExpand([head, paws.L.foot, paws.R.foot]); return [box, box]; }
    return [
      hitExpand([head]),
      hitExpand([torso, ...hindFeet, paws.L.rim, paws.L.core, paws.L.root, paws.L.foot, paws.R.rim, paws.R.core, paws.R.root, paws.R.foot]),
      hitExpand([tail]),
      hitExpand([activeLayout.group]),
      hitExpand([mouseGroup]),
    ];
  },
  setPointerNdc(x, y) { S.pointer = { x, y }; },
  setLayout(id) { applyLayout(id); },
  setMouseActive() { const t = performance.now(); wake(t); S.lastMouse = t; },
  nudgeMouse(dx, dy) { S.wigX = clamp(S.wigX + dx, -0.16, 0.16); S.wigZ = clamp(S.wigZ + dy, -0.12, 0.12); },
  setInput(keySet, buttonSet) {
    for (const code of shownKeys) if (!keySet.has(code)) { keyUp(code); downAt.delete(code); }
    for (const code of keySet) if (!shownKeys.has(code)) { keyDown(code); downAt.set(code, performance.now()); }
    shownKeys = new Set(keySet);
    const t = performance.now(), n = buttonSet.size;
    S.mouseLeft = buttonSet.has(0); S.mouseRight = buttonSet.has(2); S.mouseMid = buttonSet.has(1);
    if (n !== buttonsDown) { wake(t); S.lastMouse = t; S.mouseDown = n > 0; buttonsDown = n; buttonsAt = n > 0 ? t : 0; }
  },
  tap(side) {
    if (!followKeys) { plainTap(side); return; }
    const at = performance.now(); setTimeout(() => { if (!dead && lastStrikeAt < at && !S.down.size && !shownKeys.size) plainTap(side); }, 45);
  },
  setOptions(o) {
    if ('showKeyboard' in o) { showKeyboard = !!o.showKeyboard; activeLayout.group.visible = showKeyboard; }
    if ('showMouse' in o) { showMouse = !!o.showMouse; mouseGroup.visible = showMouse; }
    if ('peek' in o) {
      const nextPeek = o.peek === 'left' || o.peek === 'right' ? o.peek : 'none';
      const incomingOff = ('offwork' in o) ? (o.offwork || '') : offworkMode;
      if (nextPeek === 'none' && (peekEdge === 'left' || peekEdge === 'right') && (incomingOff === 'ready_run' || incomingOff === 'sprint' || incomingOff === 'portal_out')) {
        portalReturnEdge = peekEdge;
      }
      if (nextPeek === 'none' && incomingOff === 'portal_out') {
        peekAmt = 0; peekVel = 0;
      }
      if ((nextPeek === 'left' || nextPeek === 'right') && climbK > 0.5) {
        peekShown = nextPeek;
        peekAmt = Math.max(peekAmt, climbK);
        peekVel = 0;
      }
      peekEdge = nextPeek;
    }
    if ('peekPreview' in o) peekPreview = o.peekPreview === 'left' || o.peekPreview === 'right' ? o.peekPreview : 'none';
    if ('peekHover' in o) peekHoverWanted = !!o.peekHover;
    if ('showBag' in o) { P.bagSize = o.showBag ? (P.bagSize || 1) : 0; applyShape(); }
    if ('followKeys' in o) { followKeys = !!o.followKeys; if (!followKeys) { [...S.down.keys()].forEach(keyUp); shownKeys = new Set(); downAt.clear(); } }
    if ('leftMouse' in o) setHanded(!!o.leftMouse);
    if ('coat' in o) setCoat(coatIndex(o.coat));
    if ('character' in o) applyCharacter(o.character);
    if ('flat' in o) { flatMode = !!o.flat; cat.visible = !flatMode; }
    if ('viewer' in o) viewer = !!o.viewer;
    if ('veil' in o) veil = !!o.veil;
    if ('mood' in o) agentMood = o.mood || '';
    if ('phones' in o) wearPhones = !!o.phones;
    if ('eco' in o) ecoDraw = !!o.eco;
    if ('music' in o) {
      const playing = !!o.music;
      if (!playing && musicPlaying) { notes.forEach(n => n.el.remove()); notes = []; }
      musicPlaying = playing;
    }
    if ('musicTrack' in o) {
      const tr = o.musicTrack || '';
      if (musicPlaying && tr && musicTrack && tr !== musicTrack) {
        const now = performance.now();
        S.bounceAt = now;
        S.act = 'ear'; S.actUntil = now + 480;
      }
      musicTrack = tr;
    }
    if ('offworkDir' in o) offworkDir = (+o.offworkDir >= 0 ? 1 : -1);
    if ('offwork' in o) {
      const next = o.offwork || '';
      const isCeleb = next === 'celebrate' || next === 'finale';
      const wasCeleb = offworkMode === 'celebrate' || offworkMode === 'finale';
      if (isCeleb && !wasCeleb) {
        const now = performance.now();
        wake(now);
        nextSpinAt = now + 2600;
        S.bounceAt = now;
      } else if (next !== offworkMode && (next === 'ready_run' || next === 'sprint' || next === 'portal_out' || next === 'crawl_back')) {
        const now = performance.now();
        wake(now);
        if (next === 'portal_out') { portalStart = now; peekAmt = 0; peekVel = 0; }
        if (next === 'crawl_back') crawlStart = now;
        S.bounceAt = now;
      }
      if (!next) { portalReturnEdge = 'none'; climbK = 0; }
      if (!isCeleb) nextSpinAt = 0;
      if (!isCeleb && next !== 'sprint' && next !== 'portal_out' && next !== 'crawl_back') {
        sparks.forEach(sp => sp.el.remove()); sparks = [];
      }
      offworkMode = next;
    }
    if ('focus' in o) {
      const next = o.focus || '';
      if (next === 'rest' && focusMode !== 'rest') {
        const now = performance.now();
        if (!sleeping(now)) {
          if (Math.random() < 0.5) S.wantStretch = true;
          else { S.act = 'yawn'; S.actUntil = now + 1900; }
        }
      }
      focusMode = next;
    }
    if ('health' in o) {
      const next = o.health || '';
      if (next && next !== healthMode) {
        const now = performance.now();
        wake(now);
        S.bounceAt = now;
        S.act = 'ear'; S.actUntil = now + 480;
      }
      healthMode = next;
    }
    if ('sleepMinutes' in o && !VIEW.get('sleep')) SLEEP_AFTER = (+o.sleepMinutes > 0 ? clamp(+o.sleepMinutes, 1, 120) : 1e12) * 60000;
    if ('showKeyLabels' in o) {
      showKeyLabels = !!o.showKeyLabels;
      if (!showKeyLabels) { S.chips.forEach(c => c.el.remove()); S.chips = []; }
    }
  },
  setCustomCoat(c) { applyCoat(c); },
  mouseMoved() { const t = performance.now(); wake(t); S.lastMouse = t; S.wigX = clamp(S.wigX + rnd(-0.07, 0.07), -0.16, 0.16); S.wigZ = clamp(S.wigZ + rnd(-0.06, 0.06), -0.12, 0.12); },
  clear() { [...S.down.keys()].forEach(keyUp); shownKeys = new Set(); downAt.clear(); buttonsDown = 0; buttonsAt = 0; S.mouseDown = S.mouseLeft = S.mouseRight = S.mouseMid = false; },
  patTail() { S.wantTail = true; },
  bubbleAnchor() {
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    if (!w || !h) return null;
    head.getWorldPosition(proj); proj.project(camera);
    return {
      peek: peekAmt > 0.15 ? peekShown : 'none',
      x: clamp((proj.x + 1) / 2 * w, 8, w - 8),
      y: clamp((1 - proj.y) / 2 * h, 8, h - 8),
    };
  },
  flatPose() {
    const project = obj => { obj.getWorldPosition(proj); proj.project(camera); return { x: (proj.x + 1) / 2, y: (1 - proj.y) / 2 }; };
    return { show: flatMode, head: project(head), left: project(paws.L.foot), right: project(paws.R.foot), asleep: sleeping(performance.now()) };
  },
  state() { const t = performance.now(); return sleeping(t) ? 'sleeping' : S.pet || t < S.happyUntil ? 'petting' : t - S.lastKey < 3000 ? 'typing' : mouseGroup.visible && t - S.lastMouse < 2200 ? 'mouse' : 'idle'; },
  fastForwardToSleep() { S.sleepAt = performance.now(); S.lastKey = S.lastMouse = -1e9; },
  destroy() { dead = true; clearInterval(letGo); cancelAnimationFrame(raf); offs.forEach(f => f()); S.chips.forEach(c => c.el.remove()); notes.forEach(n => n.el.remove()); notes = []; sparks.forEach(sp => sp.el.remove()); sparks = []; zzz.remove(); renderer.domElement.remove(); renderer.dispose(); },
};
};
window.createDuck = window.createCat;
