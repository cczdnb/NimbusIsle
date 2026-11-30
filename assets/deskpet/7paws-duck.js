// 7paws 小黄鸭重绘版：角色按参考图（黄鸭 + 棕色斜挎包）用 three.js 重新建模，
// 键盘 / 鼠标 / 行为状态机 / 对外接口与 7paws.js 完全一致，host.js 无需改动。
// 本文件由 7paws.js 派生而来；7paws.js 本身保持原样。对外仍暴露 window.createCat（并别名 createDuck）。
window.createCat = function (host, options = {}) {
const stageEl = host, hintEl = document.createElement('div');
// The look-development page had on-page controls; here they are detached stand-ins so the shared drawing code stays identical.
const stubs = {}, $ = id => stubs[id] || (stubs[id] = document.createElement(id.startsWith('btn') ? 'button' : 'div'));
const offs = [], on = (type, fn, opt) => { window.addEventListener(type, fn, opt); offs.push(() => window.removeEventListener(type, fn, opt)); };
let dead = false, raf = 0, followKeys = false, showKeyLabels = true, lastStrikeAt = -1e9, idleTick = 0;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
catch (e) { return null; }
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));   // [7paws] cap DPR: 2x framebuffers cost far more memory than they show
stageEl.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(29, 1, 0.1, 100);
const CAM = V(0, 4.3, 11.5), LOOK = V(0, 1.3, 0.45);   // nearly eye level, like the picture: a steep top-down view drags the face down the head
const VIEW = new URLSearchParams(location.search);
const flat = color => new THREE.MeshBasicMaterial({ color });
const back = color => new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });

/* ---------- materials that a coat preset recolours ---------- */
// Patches sit on the head's surface and are lifted a hair so they never z-fight with it.
const onFace = (color, k) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 * k, polygonOffsetUnits: -4 * k });
const M = {
  lid: onFace('#fdd24a', 3), blush: onFace('#f7a86b', 2), shut: onFace('#5a3a1a', 1), eye: onFace('#1d1a17', 1), pupil: onFace('#ffffff', 2),
  fur: flat('#fdd24a'), head: flat('#fdd24a'), line: back('#5a3a1a'),
  beak: flat('#f5a645'), beakDark: flat('#e8922f'), foot: flat('#f5a645'), tongue: flat('#e8788a'),
  bag: flat('#bd8a50'), bagDark: flat('#a3713d'), strap: flat('#a3713d'), buckle: flat('#f6d35a'),
};

/* ---------- desk, keyboard, mouse ---------- */
const deskMat = flat('#e9ebb6'), deskEdge = flat('#1c1d1a');
const desk = new THREE.Mesh(new THREE.BoxGeometry(40, 0.4, 7), deskMat); desk.position.set(0, -0.2, 1.2); scene.add(desk); desk.visible = false;
const horizon = new THREE.Mesh(new THREE.BoxGeometry(40, 0.05, 0.05), deskEdge); horizon.position.set(0, 0.0, -2.3); scene.add(horizon); horizon.visible = false;

const ROWS = [
  [['Backquote',1,'`'],['Digit1',1,'1'],['Digit2',1,'2'],['Digit3',1,'3'],['Digit4',1,'4'],['Digit5',1,'5'],['Digit6',1,'6'],['Digit7',1,'7'],['Digit8',1,'8'],['Digit9',1,'9'],['Digit0',1,'0'],['Minus',1,'-'],['Equal',1,'='],['Backspace',2,'⌫']],
  [['Tab',1.5,'⇥'],['KeyQ',1,'Q'],['KeyW',1,'W'],['KeyE',1,'E'],['KeyR',1,'R'],['KeyT',1,'T'],['KeyY',1,'Y'],['KeyU',1,'U'],['KeyI',1,'I'],['KeyO',1,'O'],['KeyP',1,'P'],['BracketLeft',1,'['],['BracketRight',1,']'],['Backslash',1.5,'\\']],
  [['CapsLock',1.75,'⇪'],['KeyA',1,'A'],['KeyS',1,'S'],['KeyD',1,'D'],['KeyF',1,'F'],['KeyG',1,'G'],['KeyH',1,'H'],['KeyJ',1,'J'],['KeyK',1,'K'],['KeyL',1,'L'],['Semicolon',1,';'],['Quote',1,"'"],['Enter',2.25,'⏎']],
  [['ShiftLeft',2.25,'⇧'],['KeyZ',1,'Z'],['KeyX',1,'X'],['KeyC',1,'C'],['KeyV',1,'V'],['KeyB',1,'B'],['KeyN',1,'N'],['KeyM',1,'M'],['Comma',1,','],['Period',1,'.'],['Slash',1,'/'],['ShiftRight',2.75,'⇧']],
  [['ControlLeft',1.25,'⌃'],['AltLeft',1.25,'⌥'],['MetaLeft',1.25,'⌘'],['Space',7.5,'space'],['MetaRight',1.25,'⌘'],['AltRight',1.25,'⌥'],['ControlRight',1.25,'⌃']]
];
const KB = { unit: 0.18, z0: 0.92, x0: 0 }, KEY_TOP = 0.2;
const DESK_DX = 0.2825;                                  // keyboard + mouse together are centred on the cat
const roundedSlab = (w, d, r, hgt) => { const sh = new THREE.Shape(), x = w / 2, y = d / 2; sh.moveTo(-x + r, -y); sh.lineTo(x - r, -y); sh.quadraticCurveTo(x, -y, x, -y + r); sh.lineTo(x, y - r); sh.quadraticCurveTo(x, y, x - r, y); sh.lineTo(-x + r, y); sh.quadraticCurveTo(-x, y, -x, y - r); sh.lineTo(-x, -y + r); sh.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(sh, { depth: hgt, bevelEnabled: false, curveSegments: 6 }); g.rotateX(-Math.PI / 2); return g; };
const KEYCAP = { plain: new THREE.Color('#fbfbf3'), mod: new THREE.Color('#e3dfce'), accent: new THREE.Color('#f2b25c') };
const capColor = new THREE.Color('#fbfbf3'), hitColor = new THREE.Color('#b9d36b');

const baseColorFor = (code, w, accent) => {
  if (accent === 'accent') return KEYCAP.accent;
  if (accent === 'mod') return KEYCAP.mod;
  if (accent === 'plain') return KEYCAP.plain;
  return (code === 'Enter' || code === 'Backquote') ? KEYCAP.accent : ((w > 1 && code !== 'Space') || /^(Alt|Meta|Control)/.test(code)) ? KEYCAP.mod : KEYCAP.plain;
};
const specsFromRows = rows => {
  const out = [];
  rows.forEach((row, r) => { let x = 0; row.forEach(([code, w, label]) => {
    out.push({ code, label, uStart: x, rowY: r, rowSpan: 1, uWidth: w });
    x += w;
  }); });
  return out;
};
const K = (code, label, uStart, rowY, uWidth = 1, extra = {}) => ({ code, label, uStart, rowY, uWidth, ...extra });
const NAV_X = 15.35, NUM_X = 18.7;
const KEYS_104 = [
  K('Escape', 'Esc', 0, 0, 1, { accent: 'accent' }),
  K('F1', 'F1', 2, 0), K('F2', 'F2', 3, 0), K('F3', 'F3', 4, 0), K('F4', 'F4', 5, 0),
  K('F5', 'F5', 6.5, 0), K('F6', 'F6', 7.5, 0), K('F7', 'F7', 8.5, 0), K('F8', 'F8', 9.5, 0),
  K('F9', 'F9', 11, 0), K('F10', 'F10', 12, 0), K('F11', 'F11', 13, 0), K('F12', 'F12', 14, 0),
  K('PrintScreen', 'Prt', NAV_X, 0, 1, { accent: 'mod' }),
  K('ScrollLock', 'Scr', NAV_X + 1, 0, 1, { accent: 'mod' }),
  K('Pause', 'Pau', NAV_X + 2, 0, 1, { accent: 'mod' }),

  K('Backquote', '`', 0, 1.25, 1, { accent: 'plain' }),
  K('Digit1', '1', 1, 1.25), K('Digit2', '2', 2, 1.25), K('Digit3', '3', 3, 1.25),
  K('Digit4', '4', 4, 1.25), K('Digit5', '5', 5, 1.25), K('Digit6', '6', 6, 1.25),
  K('Digit7', '7', 7, 1.25), K('Digit8', '8', 8, 1.25), K('Digit9', '9', 9, 1.25),
  K('Digit0', '0', 10, 1.25), K('Minus', '-', 11, 1.25), K('Equal', '=', 12, 1.25),
  K('Backspace', '⌫', 13, 1.25, 2),
  K('Insert', 'Ins', NAV_X, 1.25, 1, { accent: 'mod' }),
  K('Home', 'Hm', NAV_X + 1, 1.25, 1, { accent: 'mod' }),
  K('PageUp', 'PU', NAV_X + 2, 1.25, 1, { accent: 'mod' }),
  K('NumLock', 'Num', NUM_X, 1.25, 1, { accent: 'mod' }),
  K('NumpadDivide', '/', NUM_X + 1, 1.25, 1, { accent: 'mod' }),
  K('NumpadMultiply', '*', NUM_X + 2, 1.25, 1, { accent: 'mod' }),
  K('NumpadSubtract', '-', NUM_X + 3, 1.25, 1, { accent: 'mod' }),

  K('Tab', '⇥', 0, 2.25, 1.5),
  K('KeyQ', 'Q', 1.5, 2.25), K('KeyW', 'W', 2.5, 2.25), K('KeyE', 'E', 3.5, 2.25),
  K('KeyR', 'R', 4.5, 2.25), K('KeyT', 'T', 5.5, 2.25), K('KeyY', 'Y', 6.5, 2.25),
  K('KeyU', 'U', 7.5, 2.25), K('KeyI', 'I', 8.5, 2.25), K('KeyO', 'O', 9.5, 2.25),
  K('KeyP', 'P', 10.5, 2.25), K('BracketLeft', '[', 11.5, 2.25), K('BracketRight', ']', 12.5, 2.25),
  K('Backslash', '\\', 13.5, 2.25, 1.5),
  K('Delete', 'Del', NAV_X, 2.25, 1, { accent: 'mod' }),
  K('End', 'End', NAV_X + 1, 2.25, 1, { accent: 'mod' }),
  K('PageDown', 'PD', NAV_X + 2, 2.25, 1, { accent: 'mod' }),
  K('Numpad7', '7', NUM_X, 2.25), K('Numpad8', '8', NUM_X + 1, 2.25), K('Numpad9', '9', NUM_X + 2, 2.25),
  K('NumpadAdd', '+', NUM_X + 3, 2.25, 1, { accent: 'mod', rowSpan: 2 }),

  K('CapsLock', '⇪', 0, 3.25, 1.75),
  K('KeyA', 'A', 1.75, 3.25), K('KeyS', 'S', 2.75, 3.25), K('KeyD', 'D', 3.75, 3.25),
  K('KeyF', 'F', 4.75, 3.25), K('KeyG', 'G', 5.75, 3.25), K('KeyH', 'H', 6.75, 3.25),
  K('KeyJ', 'J', 7.75, 3.25), K('KeyK', 'K', 8.75, 3.25), K('KeyL', 'L', 9.75, 3.25),
  K('Semicolon', ';', 10.75, 3.25), K('Quote', "'", 11.75, 3.25),
  K('Enter', '⏎', 12.75, 3.25, 2.25, { accent: 'accent' }),
  K('Numpad4', '4', NUM_X, 3.25), K('Numpad5', '5', NUM_X + 1, 3.25), K('Numpad6', '6', NUM_X + 2, 3.25),

  K('ShiftLeft', '⇧', 0, 4.25, 2.25),
  K('KeyZ', 'Z', 2.25, 4.25), K('KeyX', 'X', 3.25, 4.25), K('KeyC', 'C', 4.25, 4.25),
  K('KeyV', 'V', 5.25, 4.25), K('KeyB', 'B', 6.25, 4.25), K('KeyN', 'N', 7.25, 4.25),
  K('KeyM', 'M', 8.25, 4.25), K('Comma', ',', 9.25, 4.25), K('Period', '.', 10.25, 4.25),
  K('Slash', '/', 11.25, 4.25), K('ShiftRight', '⇧', 12.25, 4.25, 2.75),
  K('ArrowUp', '↑', NAV_X + 1, 4.25, 1, { accent: 'mod' }),
  K('Numpad1', '1', NUM_X, 4.25), K('Numpad2', '2', NUM_X + 1, 4.25), K('Numpad3', '3', NUM_X + 2, 4.25),
  K('NumpadEnter', '↵', NUM_X + 3, 4.25, 1, { accent: 'accent', rowSpan: 2 }),

  K('ControlLeft', 'Ctrl', 0, 5.25, 1.25),
  K('MetaLeft', 'Win', 1.25, 5.25, 1.25),
  K('AltLeft', 'Alt', 2.5, 5.25, 1.25),
  K('Space', '␣', 3.75, 5.25, 6.25, { accent: 'plain' }),
  K('AltRight', 'Alt', 10, 5.25, 1.25),
  K('MetaRight', 'Win', 11.25, 5.25, 1.25),
  K('ContextMenu', '▤', 12.5, 5.25, 1.25),
  K('ControlRight', 'Ctrl', 13.75, 5.25, 1.25),
  K('ArrowLeft', '←', NAV_X, 5.25, 1, { accent: 'mod' }),
  K('ArrowDown', '↓', NAV_X + 1, 5.25, 1, { accent: 'mod' }),
  K('ArrowRight', '→', NAV_X + 2, 5.25, 1, { accent: 'mod' }),
  K('Numpad0', '0', NUM_X, 5.25, 2),
  K('NumpadDecimal', '.', NUM_X + 2, 5.25, 1),
];

const LAYOUTS = {};
function buildLayout(id, totalUnits, totalRows, specs) {
  const group = new THREE.Group(); scene.add(group);
  const baseCenterX = DESK_DX + (7.5 - totalUnits / 2) * KB.unit;
  const baseZ = KB.z0 + totalRows / 2 * KB.unit;
  const base = new THREE.Mesh(roundedSlab(totalUnits * KB.unit + 0.2, totalRows * KB.unit + 0.2, 0.11, 0.1), flat('#22231f'));
  base.position.set(baseCenterX, 0, baseZ); group.add(base);
  const keyMap = new Map();
  for (const spec of specs) {
    const span = spec.rowSpan || 1;
    const wx = DESK_DX + (7.5 - (spec.uStart + spec.uWidth / 2)) * KB.unit;
    const wz = KB.z0 + (totalRows - (spec.rowY + span / 2)) * KB.unit;
    const baseColor = baseColorFor(spec.code, spec.uWidth, spec.accent);
    const mesh = new THREE.Mesh(roundedSlab(spec.uWidth * KB.unit - 0.03, span * KB.unit - 0.03, 0.035, 0.09), flat('#fbfbf3'));
    mesh.geometry.translate(0, -0.045, 0);
    mesh.position.set(wx, 0.145, wz); group.add(mesh);
    keyMap.set(spec.code, { code: spec.code, label: spec.label, mesh, base: baseColor, ox: wx - baseCenterX, x: wx, z: wz, down: false, glow: 0 });
  }
  const mouseX = baseCenterX - totalUnits / 2 * KB.unit - 0.445;
  const layout = { id, totalUnits, totalRows, group, base, baseCenterX, keys: keyMap, mouseX, mouseZ: 1.08, mouseAt: V(mouseX, 0, 1.08) };
  LAYOUTS[id] = layout;
  return layout;
}
buildLayout('65', 15, 5, specsFromRows(ROWS));
buildLayout('104', 22.7, 6.25, KEYS_104);
let activeLayout = LAYOUTS['65'];
let board = activeLayout.group;
let keys = activeLayout.keys;
let MOUSE_AT = activeLayout.mouseAt.clone();
let showKeyboard = true;
LAYOUTS['104'].group.visible = false;
const mouseGroup = new THREE.Group(); mouseGroup.position.copy(MOUSE_AT); scene.add(mouseGroup);
// Which paw works the mouse, and which way the desk set is laid out. The picture mirrors its owner: a mouse in the owner's right
// hand sits on the left of the picture. For a left-handed mouse the keyboard and mouse swap sides, still centred on the cat together.
let MOUSE_PAW = 'L', DESK_DIR = 1;
function setHanded(leftMouse) {
  DESK_DIR = leftMouse ? -1 : 1; MOUSE_PAW = leftMouse ? 'R' : 'L';
  for (const layout of Object.values(LAYOUTS)) {
    layout.base.position.x = layout.baseCenterX * DESK_DIR;
    layout.keys.forEach(k => { k.x = layout.baseCenterX * DESK_DIR + k.ox; k.mesh.position.x = k.x; });
    layout.mouseAt.x = layout.mouseX * DESK_DIR;
  }
  MOUSE_AT.copy(activeLayout.mouseAt);
}
function applyLayout(id) {
  const next = id === '104' ? LAYOUTS['104'] : LAYOUTS['65'];
  if (next === activeLayout) { next.group.visible = showKeyboard; return; }
  [...S.down.keys()].forEach(keyUp);
  shownKeys = new Set(); downAt.clear();
  for (const layout of Object.values(LAYOUTS)) {
    layout.group.visible = layout === next && showKeyboard;
    layout.keys.forEach(k => { k.down = false; k.glow = 0; k.mesh.position.y = 0.145; k.mesh.material.color.copy(k.base); });
  }
  activeLayout = next;
  board = next.group;
  keys = next.keys;
  MOUSE_AT.copy(next.mouseAt);
  mouseGroup.position.set(MOUSE_AT.x, 0, MOUSE_AT.z);
  S.wigX = 0; S.wigZ = 0; S.lastMouse = -1e9;
}
// Touch-typing hands: these keys belong to the left hand, everything else to the right. The keyboard faces the cat, so the
// owner's left hand is the paw on the right of the picture.
const LEFT_HAND = new Set(['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Tab', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'CapsLock', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'ShiftLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'ControlLeft', 'AltLeft', 'MetaLeft']);
const pawFor = code => LEFT_HAND.has(code) ? 'R' : 'L';
function halfDisc(color) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.absarc(0, 0, 0.26, 0, Math.PI, false);
  const geo = new THREE.ShapeGeometry(shape, 20);
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, flat(color));
}
const mouseLeft = halfDisc('#f4f7f1'); mouseLeft.position.y = 0.08; mouseGroup.add(mouseLeft);
const mouseRight = halfDisc('#f7f4f1'); mouseRight.rotation.y = Math.PI; mouseRight.position.y = 0.08; mouseGroup.add(mouseRight);
const mouseRim = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.29, 28), flat('#1c1d1a')); mouseRim.rotation.x = -Math.PI / 2; mouseRim.position.y = 0.07; mouseGroup.add(mouseRim);
const mouseWheel = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, 0.1), flat('#f2b25c')); mouseWheel.position.set(0, 0.1, 0.02); mouseGroup.add(mouseWheel);
function letterSprite(text) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d'); g.fillStyle = '#1c1d1a'; g.font = '700 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }));
  sprite.scale.set(0.12, 0.12, 0.12); sprite.position.y = 0.12; return sprite;
}
const markL = letterSprite('L'); markL.position.x = -0.1; mouseGroup.add(markL);
const markR = letterSprite('R'); markR.position.x = 0.1; mouseGroup.add(markR);
const BTN = { left: new THREE.Color('#7dbe6a'), leftIdle: new THREE.Color('#f4f7f1'), right: new THREE.Color('#e07a62'), rightIdle: new THREE.Color('#f7f4f1'), mid: new THREE.Color('#ffd27a'), midIdle: new THREE.Color('#f2b25c') };
let viewer = false, viewerSpin = 0, veil = false, agentMood = '';
/* ---------- the duck: a round belly under one big head, small features gathered in the middle of the face,
   a little bill, a soft three-feather tuft, stubby wings, big webbed feet, and a satchel slung across the chest.
   Flat colour everywhere, with a thin dark rim. ---------- */
const cat = new THREE.Group(); cat.position.set(0, 0, 0.08); scene.add(cat);
const ball = (r, mat, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), mat); m.scale.set(sx, sy, sz); return m; };
const add = (parent, mesh, x, y, z) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
// Toon outline: the same geometry again, a little larger and drawn from the inside, so only a rim shows round the shape.
const rimOf = (mesh, k = 1.05) => { const r = new THREE.Mesh(mesh.geometry, M.line); r.scale.setScalar(k); r.renderOrder = mesh.renderOrder; mesh.add(r); return r; };
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const upper = new THREE.Group(); cat.add(upper);            // the chest and head lean; the feet and tail stay put
const torso = new THREE.Group(); upper.add(torso);
// Side profile of the body as (radius, height): a round belly, widest low, tucked in at the top where the head sits on it.
const BODY_H = 1.28;   // (height, radius) control points, smoothed: the shoulders come out from under the cheeks and the belly bulges at about half height
const BODY_PTS = [[0, 0], [0.08, 0.3], [0.18, 0.55], [0.3, 0.74], [0.44, 0.88], [0.58, 0.97], [0.72, 1.0], [0.84, 0.98], [0.95, 0.93], [1.04, 0.9], [1.12, 0.84], [1.19, 0.62], [1.25, 0.32], [1.28, 0]];
const lathe = pts => new THREE.CatmullRomCurve3(pts.map(([y, r]) => new THREE.Vector3(r, y, 0)), false, 'catmullrom', 0.5).getPoints(48).map(p => [Math.max(0, p.x), p.y]);
const PROFILE = lathe(BODY_PTS);
const bodyR = y => { let k = 0; while (k < PROFILE.length - 2 && PROFILE[k + 1][1] < y) k++; const [r0, y0] = PROFILE[k], [r1, y1] = PROFILE[k + 1]; return mix(r0, r1, clamp((y - y0) / Math.max(1e-6, y1 - y0), 0, 1)); };
const bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 48), flat('#fdd24a')); torso.add(bodyMesh); M.body = bodyMesh.material;

// Webbed feet: a fat pad with three toes that tip up a little, so they show above the keyboard's front edge.
const webFoot = g => {
  const pad = add(g, ball(1, M.foot, 0.28, 0.11, 0.26), 0, 0, 0.06); pad.renderOrder = 2; rimOf(pad, 1.1);
  for (const i of [-1, 0, 1]) { const toe = add(g, ball(1, M.foot, 0.12, 0.085, 0.24), i * 0.15, 0.01, 0.28); toe.rotation.set(-0.35, -i * 0.35, 0); toe.renderOrder = 3; rimOf(toe, 1.12); }
};
const hindFeet = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(s * 0.48, 0.16, 0.5); cat.add(g); webFoot(g); return g; });

const HEAD_R = [1.0, 1.0, 0.95], HEAD_Y = 1.85;   // the body covers the bottom third of the head, so only the round face and cheeks show, as in the picture
const HEAD_PROFILE = lathe([[-0.97, 0], [-0.95, 0.4], [-0.92, 0.58], [-0.86, 0.72], [-0.78, 0.82], [-0.68, 0.89], [-0.55, 0.95], [-0.4, 0.99], [-0.2, 1.02], [0, 1.02], [0.2, 1.0], [0.4, 0.96], [0.55, 0.9], [0.7, 0.8], [0.82, 0.64], [0.9, 0.45], [0.96, 0.22], [1.0, 0]]);   // a circle with full cheeks and a short rounded chin, as in the picture

const headR = y => { let k = 0; while (k < HEAD_PROFILE.length - 2 && HEAD_PROFILE[k + 1][1] < y) k++; const [r0, y0] = HEAD_PROFILE[k], [r1, y1] = HEAD_PROFILE[k + 1]; return mix(r0, r1, clamp((y - y0) / Math.max(1e-6, y1 - y0), 0, 1)); };
upper.matrixAutoUpdate = false;                              // the chest leans by shearing, so its base never leaves the desk
const headFix = new THREE.Group(); headFix.matrixAutoUpdate = false; upper.add(headFix);   // undoes the shear so the head keeps its shape
const head = new THREE.Group(); head.position.set(0, HEAD_Y, 0.05); headFix.add(head);
add(head, new THREE.Mesh(new THREE.LatheGeometry(HEAD_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 56), M.head), 0, 0, 0).scale.set(HEAD_R[0], HEAD_R[1], HEAD_R[2]);

// Bill: a small rounded upper lobe over a smaller lower one, tucked right under the eyes; the lower one's rim is the mouth line.
const beak = new THREE.Group(); beak.position.set(0, -0.06, 0.8); head.add(beak);
const billTop = add(beak, ball(1, M.beak, 0.27, 0.12, 0.2), 0, 0.02, 0.05); billTop.renderOrder = 2; rimOf(billTop, 1.07);
const billBot = add(beak, ball(1, M.beakDark, 0.2, 0.08, 0.15), 0, -0.08, 0.03); billBot.renderOrder = 3; rimOf(billBot, 1.08);
const tongue = add(beak, ball(1, M.tongue, 0.05, 0.04, 0.08), 0.02, -0.08, 0.1); tongue.visible = false;

// Three soft feathers on the crown, leaning slightly outward. They flick when the duck is cross and relax when it is petted.
const tuft = new THREE.Group(); tuft.position.set(0, 0.9, -0.06); head.add(tuft);
const feathers = [-1, 0, 1].map(i => { const f = add(tuft, ball(1, M.fur, 0.15, 0.22, 0.1), i * 0.09, 0.1, 0); f.rotation.z = -i * 0.4; f.renderOrder = 2; rimOf(f, 1.1); return f; });

// A patch is a small ellipse wrapped onto the head's surface, so eyes and markings sit on the face from every angle.
const PR = 6, PS = 32;
function makePatch(mat, order) {
  const geo = new THREE.BufferGeometry(), index = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((1 + PR * PS) * 3), 3));
  for (let k = 0; k < PS; k++) index.push(0, 1 + k, 1 + (k + 1) % PS);
  for (let r = 0; r < PR - 1; r++) for (let k = 0; k < PS; k++) { const a = 1 + r * PS + k, b = 1 + r * PS + (k + 1) % PS, c = a + PS, d = b + PS; index.push(a, c, b, b, c, d); }
  geo.setIndex(index); const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = order; mesh.frustumCulled = false; head.add(mesh); return mesh;
}
// Scale the point along its ray until it meets the lathed head: hypot(kx, kz / HEAD_R[2]) = headR(ky).
const onHead = (x, y, z, lift, out, n) => {
  const [sx, sy, sz] = HEAD_R, q = Math.hypot(x / sx, z / sz); let lo = 0.1, hi = 2;
  for (let i = 0; i < 18; i++) { const k = (lo + hi) / 2; if (q * k < headR(k * y / sy)) lo = k; else hi = k; }
  const k = (lo + hi) / 2; x *= k; y *= k; z *= k;
  const rho = Math.max(1e-6, Math.hypot(x / sx, z / sz)), dy = 1e-3, dr = (headR(y / sy + dy) - headR(y / sy - dy)) / (2 * dy);
  const nx = (x / sx) / rho / sx, ny = -dr / sy, nz = (z / sz) / rho / sz, nl = Math.hypot(nx, ny, nz) || 1;
  out.setXYZ(n, x + nx / nl * lift, y + ny / nl * lift, z + nz / nl * lift); };
function fillPatch(mesh, cx, cy, rx, ry, turn, lift) {
  cx = clamp(cx, -0.78, 0.78); cy = clamp(cy, -0.58, 0.58);
  const pos = mesh.geometry.attributes.position, inside = Math.max(0.03, 1 - (cx / HEAD_R[0]) ** 2 - (cy / HEAD_R[1]) ** 2), cz = HEAD_R[2] * Math.sqrt(inside);
  // tangent directions at the centre: along x and along y on the ellipsoid
  let ax = 1, az = -(cx / HEAD_R[0] ** 2) / (cz / HEAD_R[2] ** 2), al = Math.hypot(ax, az); ax /= al; az /= al;
  let by = 1, bz = -(cy / HEAD_R[1] ** 2) / (cz / HEAD_R[2] ** 2), bl = Math.hypot(by, bz); by /= bl; bz /= bl;
  const co = Math.cos(turn), si = Math.sin(turn);
  onHead(cx, cy, cz, lift, pos, 0);
  for (let r = 1; r <= PR; r++) for (let k = 0; k < PS; k++) { const a = k / PS * Math.PI * 2, u = Math.cos(a) * rx * r / PR, v = Math.sin(a) * ry * r / PR, lx = u * co - v * si, ly = u * si + v * co;
    onHead(cx + ax * lx, cy + by * ly, cz + az * lx + bz * ly, lift, pos, 1 + (r - 1) * PS + k); }
  pos.needsUpdate = true;
}
// Eyes: a small round black disc with one white highlight; the lid is a head-coloured patch that slides over it, and a blush that is always on.
const eyes = [-1, 1].map(s => ({ s, iris: makePatch(M.eye, 3), pupil: makePatch(M.pupil, 4), lid: makePatch(M.lid, 5), blush: makePatch(M.blush, 2) }));

// Tail: a few short feathers at the back that swing down onto the desk when the duck sleeps.
const tail = new THREE.Group(); tail.position.set(0, 0.6, -0.92); cat.add(tail);
const tailFeathers = [-1, 0, 1].map(i => { const f = add(tail, ball(1, M.fur, 0.1, 0.2, 0.07), i * 0.09, 0.06, -0.08); f.rotation.set(-0.9, 0, -i * 0.35); f.renderOrder = 1; rimOf(f, 1.1); return f; });
let tailDown = 0, tailWag = 0;
const poseTail = (k, wag = 0) => { if (Math.abs(k - tailDown) < 0.002 && Math.abs(wag - tailWag) < 0.002) return; tailDown = k; tailWag = wag; const e = k * k * (3 - 2 * k); tail.rotation.x = mix(0.3, -0.7, e); };

/* A limb is a "sausage": a tube whose thickness varies along its length and whose end is rounded. */
const SEG = 48, SIDES = 14, CAP = 5, RINGS = SEG + 1 + CAP;
function makeSausage(mat, order) {
  const geo = new THREE.BufferGeometry(), index = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3));
  for (let r = 0; r < RINGS - 1; r++) for (let k = 0; k < SIDES; k++) { const a = r * SIDES + k, b = r * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES; index.push(a, b, c, b, d, c); }
  geo.setIndex(index); const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = order; return mesh;
}
const sP = V(0, 0, 0), sT = V(0, 0, 0), sN = V(0, 0, 0), sB = V(0, 0, 0);
function shapeSausage(mesh, path, radius, ref) {
  const pos = mesh.geometry.attributes.position; let n = 0, endR = 0;
  for (let r = 0; r < RINGS; r++) {
    let rad;
    if (r <= SEG) { const t = r / SEG; path.getPoint(t, sP); path.getTangent(t, sT); rad = radius(t); if (r === SEG) endR = rad; }
    else { const a = (r - SEG) / CAP * Math.PI / 2; path.getPoint(1, sP); path.getTangent(1, sT); sP.addScaledVector(sT, endR * Math.sin(a)); rad = endR * Math.cos(a); }
    sN.copy(ref).addScaledVector(sT, -ref.dot(sT)).normalize(); sB.crossVectors(sT, sN);
    for (let k = 0; k < SIDES; k++) { const a = k / SIDES * Math.PI * 2, c = Math.cos(a) * rad, d = Math.sin(a) * rad; pos.setXYZ(n++, sP.x + sN.x * c + sB.x * d, sP.y + sN.y * c + sB.y * d, sP.z + sN.z * c + sB.z * d); }
  }
  pos.needsUpdate = true;
}
const AX = V(1, 0, 0);

/* ---------- wings: short stubs that hang against the body and reach out to the keys when the duck types ---------- */
const SHOULDER = { L: V(-0.62, 0.95, 0.35), R: V(0.62, 0.95, 0.35) };       // world; L is screen left = the duck's right wing
let LEG_R = 0.22, FOOT = 1, RIM_W = 0.03;
const REST = { L: V(-0.92, 0.5, 0.45), R: V(0.92, 0.5, 0.45) }, UP = { L: V(-0.95, 0.65, 0.9), R: V(0.95, 0.65, 0.9) };   // at rest the wings hang against the belly like the picture's
const paws = {};
for (const side of ['L', 'R']) {
  const rim = makeSausage(M.line, 1), core = makeSausage(M.fur, 2); scene.add(rim, core);
  const root = ball(1, M.fur); scene.add(root);                       // closes the top of the wing inside the body
  const foot = new THREE.Group(); foot.rotation.order = 'YXZ'; scene.add(foot);
  const fr = add(foot, ball(1, M.line, 0.16, 0.115, 0.2), 0, 0, 0), ff = add(foot, ball(1, M.fur, 0.14, 0.1, 0.18), 0, 0, 0);
  fr.renderOrder = 2; ff.renderOrder = 3;
  for (const i of [-1, 0, 1]) { const f = add(foot, ball(1, M.fur, 0.08, 0.075, 0.16), i * 0.1, 0, 0.19); f.rotation.y = -i * 0.3; f.renderOrder = 4; rimOf(f, 1.12); }   // three feather tips, like fingers
  paws[side] = { side, rim, core, foot, root, pos: REST[side].clone(), to: REST[side].clone(), from: V(0, 0, 0), tapAt: -1e9, landed: true, landedAt: -1e9, pending: null, held: 0, mode: 'rest' };
}
const tmpC = V(0, 0, 0), curve = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(0, 0, 0), V(0, 0, 0));
const wingRadius = t => LEG_R * mix(1.35, 1.0, smooth(0, 0.85, t)), rimRadius = t => wingRadius(t) + RIM_W * smooth(0.25, 0.6, t);
function drawLimb(p, shoulder) {
  const s = p.side === 'L' ? -1 : 1, tip = tmpC.copy(p.pos); p.foot.position.copy(p.pos);
  const dx = tip.x - shoulder.x, dz = tip.z - shoulder.z, drop = shoulder.y - tip.y, slack = clamp(1 - drop / 0.9, 0, 1), far = Math.hypot(dx, dz);
  curve.v0.copy(shoulder); curve.v2.copy(tip);
  // The stub bows slightly outward; reaching out, it straightens toward the key.
  const lifted = smooth(0.3, 0.7, p.pos.y), out = smooth(0.4, 0.9, far);
  curve.v1.set(shoulder.x + dx * 0.3 + s * (0.18 - 0.08 * out), tip.y + drop * (0.45 - 0.2 * slack) + 0.08, shoulder.z + dz * 0.5 + 0.12 - 0.06 * lifted + 0.1 * far);
  RIM_W = mix(0.035, 0.02, Math.max(out, lifted));
  shapeSausage(p.core, curve, wingRadius, AX); shapeSausage(p.rim, curve, rimRadius, AX);
  p.root.position.copy(shoulder); p.root.scale.setScalar(wingRadius(0) * 1.02);
  // the flipper lies flat and points the way the wing reaches; a lifted wing tips up
  p.foot.rotation.set(-0.75 * lifted, Math.atan2(dx, dz), 0);
}

/* ---------- satchel: a soft bag low on the duck's left flank, its strap across the chest and over the far shoulder ---------- */
const bag = new THREE.Group(); torso.add(bag);
const onBody = (y, ang, extra) => V((bodyR(y) + extra) * Math.cos(ang), y, (bodyR(y) + extra) * Math.sin(ang));
const BAG_Y = 0.52, BAG_A = 1.0;                                   // angle is measured from +x towards +z (the front)
bag.position.copy(onBody(BAG_Y, BAG_A, 0.02)); bag.rotation.y = Math.PI / 2 - BAG_A;   // the bag's front faces out from the body
const bagBody = add(bag, ball(1, M.bag, 0.42, 0.34, 0.16), 0, 0, 0.06); bagBody.renderOrder = 2; rimOf(bagBody, 1.05);
const bagFlap = add(bag, ball(1, M.bagDark, 0.43, 0.22, 0.15), 0, 0.1, 0.09);   // the flap lies over the upper half of the front, not on top like a lid bagFlap.renderOrder = 3; rimOf(bagFlap, 1.06);
const buckle = add(bag, new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.05), M.buckle), 0, -0.1, 0.2); buckle.renderOrder = 4;
const strapCurve = new THREE.CatmullRomCurve3([[0.62, 0.95], [0.8, 1.25], [0.97, 1.55], [1.12, 1.85], [1.27, 2.15], [1.4, 2.45], [1.5, 2.75]].map(([y, a]) => onBody(y, a, 0.05)));
torso.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapCurve.points), 40, 0.045, 8), M.line));   // outline first
torso.add(new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 40, 0.03, 8), M.strap));


/* ---------- coats and backgrounds ---------- */
const COATS = [
  { id: 'yellow', name: '小黄鸭', fur: '#fdd24a', line: '#5a3a1a', eye: '#1d1a17', pupil: '#ffffff', blush: '#f7a86b', beak: '#f5a645', beakDark: '#e8922f', foot: '#f5a645', tongue: '#e8788a', bag: '#c4915a', bagDark: '#a9773f', strap: '#a3713d', buckle: '#f6d35a' },
  { id: 'white', name: '小白鸭', fur: '#f8f4e8', line: '#6b5543', eye: '#1d1a17', pupil: '#ffffff', blush: '#f8b48c', beak: '#f29a3c', beakDark: '#e0832a', foot: '#f29a3c', tongue: '#e8788a', bag: '#9a6a3a', bagDark: '#7d5229', strap: '#7d5229', buckle: '#f6d35a' },
  { id: 'khaki', name: '小棕鸭', fur: '#cfa970', line: '#4a3220', eye: '#1d1a17', pupil: '#ffffff', blush: '#e9a07a', beak: '#f5a645', beakDark: '#e8922f', foot: '#f5a645', tongue: '#e8788a', bag: '#7d5a33', bagDark: '#654526', strap: '#654526', buckle: '#f6d35a' },
  { id: 'mint', name: '薄荷鸭', fur: '#bfe6cf', line: '#3f5a4a', eye: '#1d1a17', pupil: '#ffffff', blush: '#f7a8a0', beak: '#f5a645', beakDark: '#e8922f', foot: '#f5a645', tongue: '#e8788a', bag: '#bd8a50', bagDark: '#a3713d', strap: '#a3713d', buckle: '#f6d35a' },
  { id: 'pink', name: '樱花鸭', fur: '#f8c9d1', line: '#6a3a44', eye: '#1d1a17', pupil: '#ffffff', blush: '#f08a98', beak: '#f5a645', beakDark: '#e8922f', foot: '#f5a645', tongue: '#e8788a', bag: '#8c6a4a', bagDark: '#705036', strap: '#705036', buckle: '#f6d35a' },
  { id: 'blue', name: '蓝灰鸭', fur: '#a9c6e8', line: '#3a4a60', eye: '#1d1a17', pupil: '#ffffff', blush: '#f4a8a0', beak: '#f5a645', beakDark: '#e8922f', foot: '#f5a645', tongue: '#e8788a', bag: '#bd8a50', bagDark: '#a3713d', strap: '#a3713d', buckle: '#f6d35a' },
];
const WALLS = [['浅色桌面', 'transparent', '#e9ebb6'], ['深色桌面', '#1f2226', '#454c57'], ['蓝色桌面', '#2f5d8a', '#454c57'], ['照片桌面', 'linear-gradient(135deg,#3b2f4a,#b8693f 55%,#e9c46a)', '#454c57']];
function applyCoat(c) {
  for (const k of ['fur', 'head', 'lid']) M[k].color.set(c.fur);
  for (const k of ['line', 'shut']) M[k].color.set(c.line);
  for (const k of ['eye', 'pupil', 'blush', 'beak', 'beakDark', 'foot', 'tongue', 'bag', 'bagDark', 'strap', 'buckle']) M[k].color.set(c[k]);
  M.body.color.set(c.fur);
  // The silhouette outline is a drop-shadow round the canvas, the way the picture is inked.
  renderer.domElement.style.filter = [[3, 0], [-3, 0], [0, 3], [0, -3]].map(([x, y]) => `drop-shadow(${x}px ${y}px 0 ${c.line})`).join(' ');
  hitColor.set(c.beak);
}
function setCoat(i) { applyCoat(COATS[i]); [...stageEl.querySelectorAll('#coats button')].forEach((b, n) => b.setAttribute('aria-pressed', n === i)); }
function setWall(i) { stageEl.style.background = WALLS[i][1]; deskMat.color.set(WALLS[i][2]); [...stageEl.querySelectorAll('#walls button')].forEach((b, n) => b.setAttribute('aria-pressed', n === i)); }
COATS.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<span class="sw" style="background:${c.fur}"></span>${c.name}`; b.onclick = () => setCoat(i); $('coats').appendChild(b); });
WALLS.forEach((w, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<span class="sw" style="background:${w[1]}"></span>${w[0]}`; b.onclick = () => setWall(i); $('walls').appendChild(b); });

/* ---------- body shape: a handful of proportions, the same ones a custom pet would set ---------- */
const SHAPE = [
  ['headSize', '头的大小', 0.75, 1.35, 1], ['headW', '头的宽度', 0.8, 1.3, 1], ['headH', '头的高度', 0.8, 1.25, 1], ['neck', '头的高低', -0.3, 0.4, 0],
  ['eyeSize', '眼睛大小', 0.6, 1.8, 1], ['eyeSpread', '眼睛间距', 0.6, 1.5, 1], ['eyeY', '眼睛高低', -0.3, 0.4, 0.24], ['eyeTilt', '眼睛角度', -0.7, 0.7, 0],
  ['beakSize', '嘴巴大小', 0.6, 1.5, 1], ['tuftSize', '呆毛大小', 0.5, 1.6, 1],
  ['bodyW', '身体宽度', 0.7, 1.4, 1], ['bodyH', '身体高度', 0.8, 1.3, 1],
  ['wingThick', '翅膀粗细', 0.5, 1.7, 1], ['wingGap', '翅膀间距', 0.5, 1.8, 1], ['footSize', '脚的大小', 0.6, 1.7, 1.15], ['tailThick', '尾巴大小', 0.4, 1.7, 1], ['bagSize', '背包大小', 0, 1.5, 1]
];
const P = {}; SHAPE.forEach(([k, , , , d]) => P[k] = d);
function applyShape() {
  head.scale.set(P.headSize * P.headW, P.headSize * P.headH, P.headSize);
  beak.scale.setScalar(P.beakSize); tuft.scale.setScalar(P.tuftSize);
  hindFeet.forEach((g, i) => { g.position.x = (i ? 1 : -1) * 0.48 * P.bodyW; g.scale.setScalar(P.footSize); });
  LEG_R = 0.22 * P.wingThick; FOOT = P.footSize; for (const side of ['L', 'R']) paws[side].foot.scale.setScalar(P.footSize);
  for (const side of ['L', 'R']) { const s = side === 'L' ? -1 : 1; SHOULDER[side].x = s * Math.min(0.62 * P.wingGap, 0.6 * P.bodyW); SHOULDER[side].y = 0.95 * P.bodyH; REST[side].x = s * 0.92 * P.wingGap; UP[side].x = s * 0.95 * P.wingGap; UP[side].y = 0.65 * P.bodyH; }
  tail.scale.setScalar(P.tailThick);
  bag.visible = P.bagSize > 0.01; bag.scale.setScalar(Math.max(0.01, P.bagSize));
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

/* ---------- state ---------- */
const RISE = 30, FALL = 46, STRIKE = RISE + FALL;
const S = { last: performance.now(), lastKey: -1e9, lastMouse: -1e9, lastInput: performance.now(), sleepAt: 0, down: new Map(), thump: 0, thumpSide: 0, jolt: -1e9, rate: 0,
  turn: 0, nod: 0, tilt: 0, lid: 0, blinkAt: performance.now() + 2500, blinkUntil: 0, happyUntil: 0, bounceAt: -1e9, act: null, actUntil: 0, nextAct: performance.now() + 6000,
  gazeX: 0, gazeY: 0, pointer: null, phase: 0, lastSide: 'L', alt: 'L', spin: 0, spinning: false, mouseDown: false, wigX: 0, wigZ: 0, lidDir: 1, mouseLean: 0, sx: 0, fwd: 0, fwdGoal: 0, demoMouse: 0, chips: [] };
const sleeping = t => S.sleepAt && t > S.sleepAt;
if (VIEW.get('eyes') === 'shut') { S.blinkUntil = 1e13; S.blinkAt = 1e14; } if (VIEW.get('eyes') === 'happy') S.happyUntil = 1e13; if (VIEW.get('coat')) setTimeout(() => setCoat(+VIEW.get('coat')), 0); if (VIEW.get('wall')) setTimeout(() => setWall(+VIEW.get('wall')), 0);   // preview switches
let SLEEP_AFTER = VIEW.get('sleep') ? +VIEW.get('sleep') * 1000 : (options.sleepMinutes || 5) * 60000;              // falls asleep by itself after this long without keys or mouse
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
function keyDown(code, t = performance.now()) {
  if (S.down.has(code)) return; wake(t);
  const k = keys.get(code); let side, x, z;
  side = code === 'Space' && t - S.lastMouse < 1600 ? (MOUSE_PAW === 'L' ? 'R' : 'L') : pawFor(code);
  if (k) { x = k.x; z = k.z; if (code === 'Space') x += (side === 'L' ? -1 : 1) * 0.3; } else { x = (side === 'L' ? -1 : 1) * 0.8; z = KB.z0 + 0.55; }
  S.down.set(code, side); strike(side, x, z, t, k); paws[side].held = 1;
}
function keyUp(code) {
  const side = S.down.get(code); if (!side) return; S.down.delete(code);
  const k = keys.get(code); if (k) k.down = false;
  if (![...S.down.values()].includes(side)) paws[side].held = 0;
  const c = S.chips.find(c => c.code === code && !c.gone); if (c) c.gone = performance.now();
}
function addChip(k) { const el = document.createElement('div'); el.className = 'chip'; el.textContent = k.label; stageEl.appendChild(el); S.chips.push({ el, k, code: k.code, born: performance.now(), gone: 0 }); }

/* ---------- click-through hit regions ---------- */
// Hand-added on top of the generated file: the app toggles window click-through from these
// screen-space boxes. They are projected from the live pose, so they follow leans and strikes.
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
on('pointermove', e => { const r = stageEl.getBoundingClientRect(); S.pointer = { x: (e.clientX - r.left) / r.width * 2 - 1, y: (e.clientY - r.top) / r.height * 2 - 1 };
  if (e.pointerType === 'touch') return;
  if (lastPointer) { const dx = e.clientX - lastPointer.x, dy = e.clientY - lastPointer.y; if (Math.abs(dx) + Math.abs(dy) > 2) { const t = performance.now(); wake(t); S.lastMouse = t; S.wigX = clamp(S.wigX + dx * 0.004, -0.16, 0.16); S.wigZ = clamp(S.wigZ + dy * 0.004, -0.12, 0.12); } }
  lastPointer = { x: e.clientX, y: e.clientY }; });
// Only a press on the head is a pet: the eyes arch shut and the head leans into the hand for as long as it is held.
const petRay = new THREE.Raycaster(), petAt = new THREE.Vector2();
const onHeadAt = e => { if (!stageEl.contains(e.target) || (e.target.closest && e.target.closest('button, input, a'))) return 0; const r = renderer.domElement.getBoundingClientRect(); petAt.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1)); petRay.setFromCamera(petAt, camera);
  if (!petRay.intersectObject(head, true).length) return 0; proj.setFromMatrixPosition(head.matrixWorld).project(camera); return petAt.x > proj.x ? -1 : 1; };
on('pointerdown', e => { if (e.button !== 0) return; const t = performance.now(), side = onHeadAt(e); if (side) { wake(t); S.pet = true; S.petSide = side; S.happyUntil = 1e15; return; }
});
on('pointerout', e => { /* keep the last global cursor position for gaze tracking */ });
const endPet = () => { if (S.pet) { S.pet = false; S.happyUntil = performance.now() + 900; } };
on('pointerup', endPet); on('pointercancel', endPet);
$('btnDemo').onclick = () => { if (demo) stopDemo(); else { demo = true; demoI = 0; demoNext = performance.now() + 300; $('btnDemo').textContent = '停止演示'; hintEl.textContent = '演示中，敲任意键接管'; } };
$('btnSleep').onclick = () => { stopDemo(); S.sleepAt = performance.now() + 300; S.lastKey = S.lastMouse = -1e9; };
$('btnSpin').onclick = () => { S.spinning = true; S.spin = 0; };

const DEMO = 'hello 7paws '; let demoI = 0, demoNext = performance.now() + 900, demoHold = null, demoRest = false;
function runDemo(t) {
  if (!demo || t < demoNext) return;
  if (demoHold) { keyUp(demoHold); demoHold = null; demoNext = t + rnd(70, 170); if (demoRest) { demoRest = false; demoNext = t + 6200; S.demoMouse = t + 4600; S.lastMouse = t; } return; }
  const ch = DEMO[demoI++], code = ch === ' ' ? 'Space' : 'Key' + ch.toUpperCase();
  keyDown(code, t); demoHold = code; demoNext = t + rnd(80, 130); if (demoI >= DEMO.length) { demoI = 0; demoRest = true; }
}
/* ---------- frame ---------- */
const shoulderW = V(0, 0, 0), proj = V(0, 0, 0), tmpGoal = V(0, 0, 0);
function frame() {
  const t = performance.now(), realDt = Math.min(1, (t - S.last) / 1000), dt = Math.min(0.05, realDt); S.last = t;
  const ease = k => 1 - Math.exp(-dt * k);
  runDemo(t);
  if (!S.sleepAt && !demo && t - S.lastInput > SLEEP_AFTER) S.sleepAt = t;
  if (VIEW.get('pose')) { S.act = VIEW.get('pose'); S.actUntil = t + (+VIEW.get('left') || 900); }   // preview switch: hold one idle action at a chosen moment
  const typing = t - S.lastKey < 3000, hover = VIEW.has('hover') || t - S.lastKey < 900, asleep = sleeping(t);   // hover: wings stay raised only briefly after the last key
  if (demo && t < S.demoMouse) { S.lastMouse = t; S.wigX = Math.sin(t / 170) * 0.12; S.wigZ = Math.cos(t / 230) * 0.08; S.mouseDown = S.demoMouse - t < 900 && S.demoMouse - t > 650; }
  const mouseOn = mouseGroup.visible && t - S.lastMouse < 1600 && !asleep, mousing = mouseGroup.visible && t - S.lastMouse < 2200 && S.lastMouse > S.lastKey && !asleep;   // wing on the mouse / whole attention on the mouse
  S.wigX *= Math.exp(-dt * 5); S.wigZ *= Math.exp(-dt * 5); S.mouseLean += ((mousing ? 1 : 0) - S.mouseLean) * ease(6);
  mouseGroup.position.set(MOUSE_AT.x + (DESK_DIR > 0 ? Math.min(S.wigX, 0.05) : Math.max(S.wigX, -0.05)), 0, MOUSE_AT.z + S.wigZ);
  mouseLeft.material.color.copy(S.mouseLeft ? BTN.left : BTN.leftIdle);
  mouseRight.material.color.copy(S.mouseRight ? BTN.right : BTN.rightIdle);
  mouseWheel.material.color.copy(S.mouseMid ? BTN.mid : BTN.midIdle);
  S.rate *= Math.exp(-dt * 1.2); const fast = 0;   // 0 = unhurried typing, 1 = hammering away
  S.thump *= Math.exp(-dt * 13);

  if (dead) return;
  { const now = performance.now(); if (now - Math.max(S.lastKey, S.lastMouse, S.wokeAt || 0) > 2500 && !S.pet && now >= S.happyUntil && !window.yunyuBusy && (idleTick = (idleTick + 1) % (asleep ? 4 : 2))) { raf = requestAnimationFrame(frame); return; } }   // [7paws] idle: half rate; asleep: quarter rate
  const w = stageEl.clientWidth, h = stageEl.clientHeight; if (!w || !h) { raf = requestAnimationFrame(frame); return; }
  zzz.style.fontSize = (w * 0.063) + 'px';
  if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 38 : 31; camera.updateProjectionMatrix(); }
  if (VIEW.has('a')) S.spin = +VIEW.get('a');
  if (S.spinning) { S.spin += dt * 2.4; if (S.spin >= Math.PI * 2) { S.spin = 0; S.spinning = false; } }
  viewerSpin += ((viewer ? Math.PI : 0) - viewerSpin) * ease(4);
  const spin = S.spin + viewerSpin;
  camera.position.set(Math.sin(spin) * CAM.z, CAM.y, Math.cos(spin) * CAM.z + (1 - Math.cos(spin)) * LOOK.z); camera.lookAt(LOOK);

  // keys
  const jolt = 0.03 * Math.exp(-(t - S.jolt) / 55); board.position.y = -jolt;
  keys.forEach(k => { if (!k.down && k.glow > 0) k.glow = Math.max(0, k.glow - dt * 5); k.mesh.position.y = 0.145 - (k.down ? 0.045 : 0); k.mesh.material.color.copy(k.base).lerp(hitColor, k.glow); });

  // body
  S.phase += dt * (asleep ? 0.9 : 1.7 + Math.min(1.4, S.rate * 0.14));
  const breath = reduceMotion ? 0 : Math.sin(S.phase), bounceE = (t - S.bounceAt) / 420, bounce = bounceE < 1 ? Math.sin(Math.PI * bounceE) : 0;
  const reach = (paws.L.pos.z > 0.86 ? paws.L.pos.x - REST.L.x : 0) + (paws.R.pos.z > 0.86 ? paws.R.pos.x - REST.R.x : 0);
  const act0 = S.act, stretching = act0 === 'stretch', licking = act0 === 'lick', yawning = act0 === 'yawn', flicking = act0 === 'tail', pouncing = act0 === 'pounce', actLeft = S.actUntil - t;
  const yawn = yawning ? Math.sin(clamp(1 - actLeft / 1900, 0, 1) * Math.PI) ** 0.7 : 0, crouch = pouncing && actLeft > 520, swat = pouncing && actLeft <= 520 && actLeft > 120;
  if (pouncing && actLeft <= 520 && !S.pounced) { S.pounced = true; S.bounceAt = t; } if (!pouncing) S.pounced = false;
  S.loaf = 0; S.low = (S.low || 0) + ((stretching ? 1 : crouch ? 0.55 : 0) - (S.low || 0)) * ease(crouch ? 9 : 5);
  const loaf = S.loaf, squat = 1 - 0.4 * loaf - 0.16 * S.low;       // asleep the duck settles down into a ball; a stretch dips the chest
  torso.scale.set(P.bodyW * (1 + 0.14 * loaf + breath * (0.012 + 0.012 * loaf) - bounce * 0.03), P.bodyH * squat * (1 + breath * 0.012 + bounce * 0.05 - S.thump * (0.012 + 0.02 * fast)), 1 + 0.1 * loaf + breath * 0.02);
  // The body leans toward what the wings are doing, so they keep their length instead of stretching.
  let farZ = 0; for (const sd of ['L', 'R']) { const q = paws[sd]; if (q.held || t - q.tapAt < 260) farZ = Math.max(farZ, q.to.z); }
  if (farZ) S.fwdGoal = clamp(0.14 + (farZ - KB.z0) * 0.32, 0.14, 0.42);
  S.fwd += ((asleep ? 0 : mousing ? 0.2 : hover ? S.fwdGoal : 0) - S.fwd) * ease(7);
  S.sx += (clamp(reach * 0.13, -0.2, 0.2) - DESK_DIR * S.mouseLean * 0.24 - S.sx) * ease(9);
  const sx = S.sx + S.thump * S.thumpSide * 0.012 + (crouch ? Math.sin(t / 55) * 0.02 : 0), fwd = S.fwd;
  upper.matrix.set(1, sx, 0, 0,  0, 1 - fwd * fwd * 0.35, 0, 0,  0, fwd, 1, 0,  0, 0, 0, 1);
  S.tailDown = (S.tailDown || 0) + ((asleep ? 1 : 0) - (S.tailDown || 0)) * ease(2.6); poseTail(S.tailDown < 0.003 ? 0 : S.tailDown > 0.997 ? 1 : S.tailDown, flicking ? Math.sin(t / 85) * Math.sin(clamp(1 - actLeft / 1400, 0, 1) * Math.PI) : crouch ? Math.sin(t / 60) * 0.5 : 0);
  tail.rotation.z = tailWag * 0.4 + Math.sin(t / 900) * 0.05 * (1 - S.tailDown) + (typing ? Math.sin(t / (160 - 70 * fast)) * (0.02 + 0.07 * fast) : 0);

  // head
  const happy = t < S.happyUntil, calm = !typing && !asleep && !happy && !mousing;
  if (S.wantStretch) { S.wantStretch = false; if (calm && !reduceMotion) { S.act = 'stretch'; S.actUntil = t + 1700; S.nextAct = t + rnd(6000, 12000); } }
  if (calm && !reduceMotion && t > S.nextAct) { const pool = ['lookL', 'lookR', 'stretch', 'doze', 'doze']; S.act = pool[Math.floor(Math.random() * pool.length)]; S.actUntil = t + (S.act === 'stretch' ? 1700 : S.act === 'doze' ? 2200 : 1400); S.nextAct = t + rnd(5000, 11000); }
  if (S.act && (t > S.actUntil || !calm)) S.act = null;
  const looking = typing && t - S.lastKey < 1000;
  // While the real cursor is moving, the duck watches the cursor itself: direction is measured from the head's place on screen.
  const follow = mousing && S.pointer && !(demo && t < S.demoMouse); let pdx = 0, pdy = 0;
  if (follow) { proj.setFromMatrixPosition(head.matrixWorld).project(camera); pdx = S.pointer.x - proj.x; pdy = S.pointer.y + proj.y; }
  const turnT = asleep ? 0 : follow ? clamp(pdx * 0.5, -0.4, 0.4) : mousing ? -0.36 * DESK_DIR : looking ? (S.lastSide === 'L' ? -0.3 : 0.3) : S.act === 'lookL' ? -0.45 : S.act === 'lookR' ? 0.45 : S.pointer && !typing ? clamp(S.pointer.x, -1, 1) * 0.22 : 0;
  const nodT = veil || agentMood === 'error' ? 0.42 : agentMood === 'ask' ? -0.28 : asleep ? 0.5 : S.act === 'doze' ? 0.34 + Math.sin(t / 280) * 0.14 : yawning ? -0.3 * yawn : crouch ? 0.16 : happy || agentMood === 'done' ? -0.12 : licking ? 0.34 + Math.sin(t / 140) * 0.09 : stretching ? -0.18 : looking || agentMood === 'run' ? 0.3 : follow ? clamp(pdy * 0.5, -0.28, 0.4) : mousing ? 0.22 : S.pointer && !typing ? clamp(S.pointer.y * 0.2, -0.16, 0.2) : 0, tiltT = asleep ? 0.16 : licking ? -0.12 : S.act === 'tilt' ? 0.2 : happy ? (S.petSide || -1) * 0.1 + Math.sin(t / 330) * 0.06 : agentMood === 'error' ? 0.18 : 0;
  S.turn += (turnT - S.turn) * ease(7); S.nod += (nodT - S.nod) * ease(6); S.tilt += (tiltT - S.tilt) * ease(5);
  { const w = (t - (S.wokeAt || -1e9)) / 750; S.shake = w > 0.15 && w < 1 ? Math.sin(w * 26) * 0.16 * (1 - w) : 0; }
  head.rotation.set(S.nod + S.thump * (0.05 + 0.05 * fast), S.turn + S.shake, S.tilt); head.position.z = 0.05 - fwd * 0.5 + 0.3 * loaf; head.position.y = (HEAD_Y * P.bodyH + P.neck) * (1 - 0.43 * loaf - 0.16 * S.low) + breath * 0.018 + bounce * 0.09 - (asleep ? 0.14 : 0) - S.thump * 0.02;
  { const py = head.position.y; headFix.matrix.set(1, -sx, 0, sx * py,  0, 1, 0, 0,  0, -fwd, 1, fwd * py,  0, 0, 0, 1); }
  // crown feathers: a quick flick on demand, and they lean back when the duck is being petted
  const flick = S.act === 'ear' ? Math.sin((S.actUntil - t) / 420 * Math.PI * 2) * 0.28 : 0, relax = S.lidDir < 0 ? 0.2 * smooth(0.5, 1, S.lid) : 0;
  tuft.rotation.z = flick * 0.6; tuft.rotation.x = -0.2 * relax; feathers.forEach((f, i) => { f.rotation.z = -(i - 1) * 0.4 - flick * (i - 1) * 0.35 - relax * (i - 1) * 0.2; });

  // eyes
  if (t > S.blinkAt) { S.blinkUntil = t + 130; S.blinkAt = t + rnd(2600, 5600); }
  S.lidDir = 1;                      // happy: lower lid rises into an arch; blink and sleep: upper lid comes down
  const lidT = veil || agentMood === 'error' || asleep || t < S.blinkUntil || happy || licking || stretching || yawn > 0.25 || S.act === 'doze' ? 1 : 0; S.lid += (lidT - S.lid) * (1 - Math.exp(-realDt * (lidT > S.lid ? 34 : 16)));   // eyelids keep real time even if frames are dropped
  const gx = follow ? clamp(pdx * 2.2, -1, 1) : mousing ? -0.8 * DESK_DIR : looking ? (S.lastSide === 'L' ? -0.5 : 0.5) : S.pointer ? clamp(S.pointer.x * 1.2, -1, 1) : 0, gy = follow ? clamp(pdy * 2.2, -1, 1) : looking || mousing ? 1 : S.pointer ? clamp(S.pointer.y * 1.3, -1, 1) : 0;
  S.gazeX += (gx - S.gazeX) * ease(9); S.gazeY += (gy - S.gazeY) * ease(9);
  const widen = (looking ? 1.25 : pouncing ? 1.9 : 1) * (1 - 0.3 * fast);
  const ex = 0.35 * P.eyeSpread, ey = P.eyeY, er = 0.095 * P.eyeSize, iry = er * 1.15, c = S.lid, dir = S.lidDir || 1;   // eyes a little taller than wide, set wide apart as in the picture
  for (const e of eyes) {                                           // the eye keeps its shape; a head-coloured lid slides over it and leaves a thin line
    const pet = dir < 0, shut = c > 0.7, h = iry * mix(1, pet ? 0.7 : 0.3, smooth(0, 0.8, c)), eyc = ey + (dir * h * (pet ? 0.84 : 0.7) - iry) * smooth(0.35, 0.7, c);   // the closed line rests half an eye below the eye's centre
    e.iris.material = shut ? M.shut : M.eye;
    fillPatch(e.iris, e.s * ex, eyc, er * (shut ? (pet ? 0.8 : 0.92) : 1), h, e.s * P.eyeTilt, 0.008);
    const prx = er * 0.27 * widen, dx = clamp(S.gazeX * er * 0.42, -(er * 0.9 - prx), er * 0.9 - prx);
    const room = h * Math.sqrt(Math.max(0, 1 - ((Math.abs(dx) + prx * 0.7) / er) ** 2));   // how tall the eye is where the highlight sits
    const pry = Math.min(er * 0.62, room * 0.68), dy = clamp(-S.gazeY * iry * 0.34, -(room - pry), room - pry);
    fillPatch(e.pupil, e.s * ex + dx - er * 0.3, eyc + dy + h * 0.32, prx, pry, e.s * P.eyeTilt * 0.5, 0.013);   // one highlight, up and to the left as in the picture
    e.pupil.visible = c < 0.45; e.lid.visible = shut;
    if (shut) fillPatch(e.lid, e.s * ex, eyc + dir * h * (pet ? 0.32 : 0.6), er * (pet ? 0.8 : 1.08), h, e.s * P.eyeTilt, 0.018);
    const joy = pet ? smooth(0.5, 1, c) : 0;                         // being petted: the blush deepens
    e.blush.visible = true; fillPatch(e.blush, e.s * ex * 1.75, ey - er * 3.1, er * (1.3 + 0.4 * joy), er * (0.7 + 0.2 * joy), 0, 0.007);   // blush at bill height, out on the cheek
  }

  // wings
  for (const side of ['L', 'R']) {
    const p = paws[side], since = t - p.tapAt;
    if (since < STRIKE) {
      const k = 1 - Math.pow(1 - Math.min(1, since / 60), 3); p.pos.lerpVectors(p.from, p.to, k);
      p.pos.y = since < RISE ? mix(p.from.y, Math.max(p.from.y, p.to.y + 0.7), since / RISE) : mix(Math.max(p.from.y, p.to.y + 0.7), p.to.y - 0.03, Math.pow((since - RISE) / FALL, 2));
    } else {
      if (!p.landed) land(p, t);
      if (p.held) { p.pos.x += (p.to.x - p.pos.x) * ease(30); p.pos.z += (p.to.z - p.pos.z) * ease(30); p.pos.y += (p.to.y - 0.04 - p.pos.y) * ease(30); }
      else if (side === MOUSE_PAW && mouseOn && since > STRIKE + 110) {
        p.mode = 'mouse'; tmpGoal.copy(mouseGroup.position);
        const half = S.mouseLeft && !S.mouseRight ? -0.1 : S.mouseRight && !S.mouseLeft ? 0.1 : 0;
        tmpGoal.x += half; tmpGoal.y = 0.3 - (S.mouseDown ? 0.05 : 0); tmpGoal.z += 0.02;
        const shoulder = SHOULDER[side]; const reach = tmpGoal.clone().sub(shoulder);
        if (reach.length() > 1.15) tmpGoal.copy(shoulder).add(reach.normalize().multiplyScalar(1.15));
        p.pos.lerp(tmpGoal, ease(16));
      }
      else if (licking && side === 'R' && since > STRIKE + 110) { p.mode = 'lick'; head.getWorldPosition(tmpGoal); tmpGoal.x += 0.1; tmpGoal.y += -0.22 * P.headSize; tmpGoal.z += 0.78 * P.headSize; p.pos.lerp(tmpGoal, ease(12)); }   // preening: the wing tip comes up to the bill
      else if (swat && side === (S.pointer && S.pointer.x > 0 ? 'R' : 'L') && since > STRIKE + 110) { p.mode = 'swat'; tmpGoal.set((side === 'L' ? -1 : 1) * 0.62, 1.25, 1.05); p.pos.lerp(tmpGoal, ease(26)); }
      else if ((stretching || loaf > 0.05) && since > STRIKE + 110) { p.mode = 'rest'; tmpGoal.copy(REST[side]); tmpGoal.z += stretching ? 0.85 : 0.2 * loaf; p.pos.lerp(tmpGoal, ease(8)); }
      else if (since > STRIKE + 110) { p.mode = hover ? 'up' : 'rest'; const goal = hover ? tmpGoal.copy(UP[side]) : REST[side]; if (hover) goal.z += fwd * 0.6; p.pos.lerp(goal, ease(hover ? 20 : 9)); if (hover) p.pos.y += Math.sin(t / 240 + (side === 'L' ? 0 : 1.8)) * 0.004; }
    }
    shoulderW.copy(SHOULDER[side]); shoulderW.x += sx * shoulderW.y; shoulderW.z += fwd * shoulderW.y; shoulderW.y = shoulderW.y * (1 - fwd * fwd * 0.35) * squat + breath * 0.02 + bounce * 0.06; drawLimb(p, shoulderW);
  }

  if (window.yunyuMood) window.yunyuMood({ t, dt, asleep, petting: !!(S.pet || t < S.happyUntil), poseTail, tail, board, head, scene, stopAct() { S.act = null; S.nextAct = t + 8000; } });
  renderer.render(scene, camera);
  // bill: the upper lobe lifts for a yawn, the tongue shows while preening
  const preening = licking && paws.R.mode === 'lick'; tongue.visible = preening; if (preening) { const k = Math.sin(t / 140); tongue.position.y = -0.1 - 0.04 * k; tongue.scale.set(0.07, 0.05 + 0.02 * k, 0.1); }
  beak.rotation.x = -0.5 * yawn; billBot.position.y = -0.08 - 0.1 * yawn;
  zzz.style.display = asleep ? 'block' : 'none';
  if (asleep) { head.getWorldPosition(proj); proj.x += 0.5; proj.y += 0.5; proj.project(camera); zzz.style.left = ((proj.x + 1) / 2 * w) + 'px'; zzz.style.top = ((1 - proj.y) / 2 * h) + 'px'; }
  S.chips = S.chips.filter(c => { const out = c.gone ? (t - c.gone) / 240 : 0; if (out >= 1) { c.el.remove(); return false; }
    proj.set(c.k.x, 0.75, c.k.z).project(camera); c.el.style.left = ((proj.x + 1) / 2 * w) + 'px'; c.el.style.top = ((1 - proj.y) / 2 * h - out * 8) + 'px'; c.el.style.opacity = String(Math.min(1, (t - c.born) / 80) * (1 - out)); return true; });
  raf = requestAnimationFrame(frame);
}
// A coat is named by its id; an unknown id falls back to the first coat.
const coatIndex = id => Math.max(0, COATS.findIndex(c => c.id === id));
setCoat(coatIndex(options.coat)); applyShape();
raf = requestAnimationFrame(frame);

/* ---------- what the app can ask of the duck ---------- */
// A press whose key is not being shown (privacy mode, or a key off the little keyboard) still gets a wing tap, with no key attached.
// The signal names the owner's hand; the keyboard faces the duck, so the owner's left hand is the wing on the right of the picture.
const plainTap = side => { const t = performance.now(), s = side === 'Left' ? 'R' : 'L'; wake(t); strike(s, (s === 'L' ? -1 : 1) * rnd(0.45, 1.0), KB.z0 + rnd(0.35, 0.7), t, null); };
let shownKeys = new Set(), buttonsDown = 0, buttonsAt = 0;
// The system sometimes never reports a key coming back up (on macOS, any key let go while Command is held). A wing therefore
// lets go by itself after a moment instead of staying planted on a key nobody is pressing.
const HOLD_MAX = 1400, downAt = new Map();
const letGo = setInterval(() => { const t = performance.now();
  for (const [code, at] of downAt) if (t - at > HOLD_MAX) { keyUp(code); downAt.delete(code); }
  if (S.mouseDown && buttonsAt && t - buttonsAt > HOLD_MAX) S.mouseDown = false; }, 200);
return {
  coats: COATS.map(c => c.id),
  headSideAt(clientX, clientY) {
    return onHeadAt({ target: stageEl, clientX, clientY });
  },
  hitRegions() {
    if (!stageEl.clientWidth || !stageEl.clientHeight) return [];
    scene.updateMatrixWorld(true);
    return [
      hitExpand([head]),
      hitExpand([torso, ...hindFeet, paws.L.rim, paws.L.core, paws.L.root, paws.L.foot, paws.R.rim, paws.R.core, paws.R.root, paws.R.foot]),
      hitExpand([tail]),
      hitExpand([activeLayout.group]),
      hitExpand([mouseGroup]),
    ];
  },
  setPointerNdc(x, y) {
    S.pointer = { x, y };
  },
  setLayout(id) {
    applyLayout(id);
  },
  setMouseActive() {
    const t = performance.now();
    wake(t);
    S.lastMouse = t;
  },
  nudgeMouse(dx, dy) {
    S.wigX = clamp(S.wigX + dx, -0.16, 0.16);
    S.wigZ = clamp(S.wigZ + dy, -0.12, 0.12);
  },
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
    if ('showMouse' in o) mouseGroup.visible = !!o.showMouse;
    if ('showBag' in o) { P.bagSize = o.showBag ? (P.bagSize || 1) : 0; applyShape(); }   // [duck] the satchel can be taken off
    if ('followKeys' in o) { followKeys = !!o.followKeys; if (!followKeys) { [...S.down.keys()].forEach(keyUp); shownKeys = new Set(); downAt.clear(); } }
    if ('leftMouse' in o) setHanded(!!o.leftMouse);
    if ('coat' in o) setCoat(coatIndex(o.coat));
    if ('viewer' in o) viewer = !!o.viewer;
    if ('veil' in o) veil = !!o.veil;
    if ('mood' in o) agentMood = o.mood || '';
    if ('sleepMinutes' in o && !VIEW.get('sleep')) SLEEP_AFTER = (+o.sleepMinutes > 0 ? clamp(+o.sleepMinutes, 1, 120) : 1e12) * 60000;
    if ('showKeyLabels' in o) {
      showKeyLabels = !!o.showKeyLabels;
      if (!showKeyLabels) { S.chips.forEach(c => c.el.remove()); S.chips = []; }
    }
  },
  // [7paws] whole-palette coat (photo-derived); takes the same shape as a COATS entry.
  setCustomCoat(c) { applyCoat(c); },
  // The mouse is being moved somewhere on the system. No position is involved; the wing goes to the mouse and nudges it.
  mouseMoved() { const t = performance.now(); wake(t); S.lastMouse = t; S.wigX = clamp(S.wigX + rnd(-0.07, 0.07), -0.16, 0.16); S.wigZ = clamp(S.wigZ + rnd(-0.06, 0.06), -0.12, 0.12); },
  clear() { [...S.down.keys()].forEach(keyUp); shownKeys = new Set(); downAt.clear(); buttonsDown = 0; buttonsAt = 0; S.mouseDown = S.mouseLeft = S.mouseRight = S.mouseMid = false; },
  state() { const t = performance.now(); return sleeping(t) ? 'sleeping' : S.pet || t < S.happyUntil ? 'petting' : t - S.lastKey < 3000 ? 'typing' : mouseGroup.visible && t - S.lastMouse < 2200 ? 'mouse' : 'idle'; },
  fastForwardToSleep() { S.sleepAt = performance.now(); S.lastKey = S.lastMouse = -1e9; },
  destroy() { dead = true; clearInterval(letGo); cancelAnimationFrame(raf); offs.forEach(f => f()); S.chips.forEach(c => c.el.remove()); zzz.remove(); renderer.domElement.remove(); renderer.dispose(); },
};
};
window.createDuck = window.createCat;
