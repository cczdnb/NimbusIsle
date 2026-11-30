// 岛外桌宠狗预览：用 Quaternius CC0 柴犬 GLB，不再手搓球体。
// 模型：assets/deskpet/models/shiba-inu.glb（见 LICENSE-shiba.txt）
// 不修改 assets/deskpet/7paws.js。
window.createDog = function (host, options = {}) {
  const status = msg => { if (options.onStatus) options.onStatus(msg); };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const flat = color => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const back = color => new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  host.appendChild(renderer.domElement);
  renderer.domElement.style.filter = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
  ].map(([x, y]) => `drop-shadow(${x}px ${y}px 0 #f1eee2)`).join(' ');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 100);
  camera.position.set(0, 5.0, 10.2);
  camera.lookAt(0, 1.35, 0.45);

  // 与 7paws 一样走无光照扁平面色，避免 MeshStandard 在透明 WebView 里发黑。

  const add = (parent, mesh, x, y, z) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };

  /* ---------- 65% keyboard + mouse（与 7paws 同摆法） ---------- */
  const ROWS = [
    [['Backquote', 1], ['Digit1', 1], ['Digit2', 1], ['Digit3', 1], ['Digit4', 1], ['Digit5', 1], ['Digit6', 1], ['Digit7', 1], ['Digit8', 1], ['Digit9', 1], ['Digit0', 1], ['Minus', 1], ['Equal', 1], ['Backspace', 2]],
    [['Tab', 1.5], ['KeyQ', 1], ['KeyW', 1], ['KeyE', 1], ['KeyR', 1], ['KeyT', 1], ['KeyY', 1], ['KeyU', 1], ['KeyI', 1], ['KeyO', 1], ['KeyP', 1], ['BracketLeft', 1], ['BracketRight', 1], ['Backslash', 1.5]],
    [['CapsLock', 1.75], ['KeyA', 1], ['KeyS', 1], ['KeyD', 1], ['KeyF', 1], ['KeyG', 1], ['KeyH', 1], ['KeyJ', 1], ['KeyK', 1], ['KeyL', 1], ['Semicolon', 1], ['Quote', 1], ['Enter', 2.25]],
    [['ShiftLeft', 2.25], ['KeyZ', 1], ['KeyX', 1], ['KeyC', 1], ['KeyV', 1], ['KeyB', 1], ['KeyN', 1], ['KeyM', 1], ['Comma', 1], ['Period', 1], ['Slash', 1], ['ShiftRight', 2.75]],
    [['ControlLeft', 1.25], ['AltLeft', 1.25], ['MetaLeft', 1.25], ['Space', 7.5], ['MetaRight', 1.25], ['AltRight', 1.25], ['ControlRight', 1.25]],
  ];
  const KB = { unit: 0.18, z0: 0.92 };
  const DESK_DX = 0.2825;
  const plain = new THREE.Color('#fbfbf3');
  const mod = new THREE.Color('#e3dfce');
  const accent = new THREE.Color('#f2b25c');
  const roundedSlab = (w, d, r, hgt) => {
    const sh = new THREE.Shape(), x = w / 2, y = d / 2;
    sh.moveTo(-x + r, -y); sh.lineTo(x - r, -y); sh.quadraticCurveTo(x, -y, x, -y + r);
    sh.lineTo(x, y - r); sh.quadraticCurveTo(x, y, x - r, y); sh.lineTo(-x + r, y);
    sh.quadraticCurveTo(-x, y, -x, y - r); sh.lineTo(-x, -y + r); sh.quadraticCurveTo(-x, -y, -x + r, -y);
    const g = new THREE.ExtrudeGeometry(sh, { depth: hgt, bevelEnabled: false, curveSegments: 6 });
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const board = new THREE.Group();
  scene.add(board);
  const totalUnits = 15, totalRows = 5;
  const base = new THREE.Mesh(roundedSlab(totalUnits * KB.unit + 0.2, totalRows * KB.unit + 0.2, 0.11, 0.1), flat('#22231f'));
  base.position.set(DESK_DX, 0, KB.z0 + totalRows / 2 * KB.unit);
  board.add(base);
  const keys = new Map();
  ROWS.forEach((row, r) => {
    let x = 0;
    row.forEach(([code, w]) => {
      const wx = DESK_DX + (7.5 - (x + w / 2)) * KB.unit;
      const wz = KB.z0 + (totalRows - (r + 0.5)) * KB.unit;
      const color = (code === 'Enter' || code === 'Backquote') ? accent : (w > 1 && code !== 'Space') ? mod : plain;
      const mesh = new THREE.Mesh(roundedSlab(w * KB.unit - 0.03, KB.unit - 0.03, 0.035, 0.09), flat('#fbfbf3'));
      mesh.geometry.translate(0, -0.045, 0);
      mesh.position.set(wx, 0.145, wz);
      mesh.material.color.copy(color);
      board.add(mesh);
      keys.set(code, { mesh, base: color.clone(), x: wx, z: wz, down: false });
      x += w;
    });
  });
  const mouseX = DESK_DX - totalUnits / 2 * KB.unit - 0.445;
  const mouseGroup = new THREE.Group();
  mouseGroup.position.set(mouseX, 0, 1.08);
  scene.add(mouseGroup);
  const mouseBody = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), flat('#fbfbf3'));
  mouseBody.scale.set(0.7, 0.42, 1.2); mouseBody.position.y = 0.1; mouseGroup.add(mouseBody);
  const mouseRim = new THREE.Mesh(mouseBody.geometry, back('#1c1d1a'));
  mouseRim.scale.set(0.77, 0.47, 1.27); mouseRim.position.y = 0.1; mouseGroup.add(mouseRim);
  add(mouseGroup, new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.02, 0.16), flat('#1c1d1a')), 0, 0.215, 0.24);
  add(mouseGroup, new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.09), flat('#f2b25c')), 0, 0.222, 0.16);

  /* ---------- Quaternius Shiba Inu（CC0） ---------- */
  const dogRoot = new THREE.Group();
  dogRoot.position.set(0.1, 0.02, 0.05);
  dogRoot.rotation.y = 0.75;
  scene.add(dogRoot);

  let mixer = null;
  const clips = {};
  let activeAction = null;
  let typingUntil = 0;
  const clock = new THREE.Clock();

  const play = (name, fade = 0.2, loop = THREE.LoopRepeat) => {
    const clip = clips[name] || clips.Idle || clips.Sit || Object.values(clips)[0];
    if (!clip || !mixer) return;
    const next = mixer.clipAction(clip);
    next.reset();
    next.setLoop(loop, Infinity);
    next.clampWhenFinished = loop === THREE.LoopOnce;
    if (activeAction && activeAction !== next) activeAction.fadeOut(fade);
    next.fadeIn(fade).play();
    activeAction = next;
  };

  const pickClip = (list, names) => {
    for (const n of names) {
      const hit = list.find(c => c.name === n || c.name.toLowerCase() === n.toLowerCase());
      if (hit) return hit;
    }
    // 模糊匹配
    for (const n of names) {
      const hit = list.find(c => c.name.toLowerCase().includes(n.toLowerCase()));
      if (hit) return hit;
    }
    return null;
  };

  new THREE.GLTFLoader().load(
    'models/shiba-inu.glb',
    gltf => {
      const model = gltf.scene;
      model.position.set(0, 0, 0);
      // Quaternius 导出偏暗，按材质名重染成可读柴犬色。
      const TINT = {
        Main: '#e09840',
        Main_Light: '#f3e2c4',
        Black: '#1a120e',
        Eyes_White: '#fff8ee',
        Eyes_Black: '#111111',
        Eyes_Pupil: '#222222',
      };
      model.traverse(obj => {
        if (!obj.isMesh) return;
        obj.castShadow = false;
        obj.receiveShadow = false;
        const src = Array.isArray(obj.material) ? obj.material : [obj.material];
        const skinned = !!obj.isSkinnedMesh;
        const next = src.map(m => {
          const name = (m && m.name) || '';
          const hex = TINT[name] || (m && m.color ? '#' + m.color.getHexString() : '#e09840');
          if (m && m.map) m.map.encoding = THREE.sRGBEncoding;
          const mat = new THREE.MeshBasicMaterial({
            color: hex,
            map: m && m.map ? m.map : null,
            side: THREE.DoubleSide,
          });
          mat.name = name;
          mat.skinning = skinned || !!(m && m.skinning);
          return mat;
        });
        obj.material = next.length === 1 ? next[0] : next;
      });
      dogRoot.add(model);
      let box = new THREE.Box3().setFromObject(model);
      let size = box.getSize(new THREE.Vector3());
      if (size.y > 0.01) model.scale.setScalar(1.05 / size.y);
      box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= box.min.y;

      mixer = new THREE.AnimationMixer(model);
      const list = gltf.animations || [];
      console.log('[dog] anims', list.map(c => c.name));
      clips.Idle = pickClip(list, ['Idle', 'AnimalArmature|Idle', 'Idle_2']);
      clips.Sit = pickClip(list, ['Sit', 'Sitting', 'Idle_2_HeadLow', 'AnimalArmature|Idle_2_HeadLow']);
      clips.Walk = pickClip(list, ['Walk', 'AnimalArmature|Walk']);
      clips.Jump = pickClip(list, ['Jump', 'AnimalArmature|Jump', 'Jump_ToIdle']);
      clips.Gallop = pickClip(list, ['Gallop', 'Run', 'AnimalArmature|Gallop']);
      list.forEach(c => { if (!clips[c.name]) clips[c.name] = c; });
      play(clips.Idle ? 'Idle' : Object.keys(clips)[0], 0);
      const hasMap = (() => {
        let ok = false;
        model.traverse(o => {
          if (o.isMesh) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            if (mats.some(m => m && m.map)) ok = true;
          }
        });
        return ok;
      })();
      status('Quaternius 柴犬（CC0）' + (hasMap ? '·有贴图' : '·纯色') + ' · 按键会晃');
    },
    undefined,
    err => {
      console.error(err);
      status('模型加载失败：' + (err && err.message ? err.message : err));
    },
  );

  const down = new Set();
  window.addEventListener('keydown', event => {
    if (event.repeat || !event.code) return;
    down.add(event.code);
    const key = keys.get(event.code);
    if (key) key.down = true;
    typingUntil = performance.now() + 450;
    // 打字时轻微前倾 + 切到 Idle 晃动，绝不拉面条腿。
    dogRoot.rotation.x = -0.06;
    if (clips.Idle) play('Idle', 0.12);
  });
  window.addEventListener('keyup', event => {
    down.delete(event.code);
    const key = keys.get(event.code);
    if (key) key.down = false;
    if (!down.size) {
      dogRoot.rotation.x = 0;
      if (performance.now() > typingUntil) play(clips.Sit ? 'Sit' : 'Idle', 0.25);
    }
  });

  let speciesMood = '';
  let viewerOn = false;
  const hitBox = new THREE.Box3();
  const hitV = new THREE.Vector3();
  function hitRect(object) {
    hitBox.setFromObject(object);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const x of [hitBox.min.x, hitBox.max.x]) for (const y of [hitBox.min.y, hitBox.max.y]) for (const z of [hitBox.min.z, hitBox.max.z]) {
      hitV.set(x, y, z).project(camera);
      const sx = (hitV.x + 1) / 2, sy = (1 - hitV.y) / 2;
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    if (!isFinite(x0)) return [0.3, 0.3, 0.4, 0.4];
    return [x0, y0, Math.max(0.05, x1 - x0), Math.max(0.05, y1 - y0)];
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const t = now || performance.now();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    if (mixer) mixer.update(clock.getDelta());
    // 打字时轻微左右晃，松手回坐姿
    if (!down.size && t > typingUntil && activeAction && clips.Sit
      && activeAction.getClip() !== clips.Sit) {
      play('Sit', 0.3);
    }
    const moodTurn = speciesMood === 'ask' ? -0.25 : speciesMood === 'error' ? 0.2 : 0;
    dogRoot.rotation.y = (viewerOn ? 0.75 + Math.PI : 0.75) + moodTurn + Math.sin(t / 1400) * 0.04
      + (down.size || speciesMood === 'run' ? Math.sin(t / 90) * 0.03 : 0);

    keys.forEach(key => {
      key.mesh.position.y = 0.145 - (key.down ? 0.045 : 0);
      key.mesh.material.color.copy(key.base);
    });
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
  return {
    keys, dogRoot, clips, scene, camera, renderer, mixer: () => mixer,
    setLayout() {},
    setPointerNdc() {},
    setMouseActive() {},
    nudgeMouse() {},
    mouseMoved() {},
    headSideAt() { return 0; },
    hitRegions() { return dogRoot.children.length ? [hitRect(dogRoot), hitRect(board), hitRect(mouseGroup)] : []; },
    setInput(keySet) {
      keys.forEach((key, code) => { key.down = keySet.has(code); });
      if (keySet.size) {
        typingUntil = performance.now() + 450;
        dogRoot.rotation.x = -0.06;
        if (clips.Idle) play('Idle', 0.12);
      }
    },
    tap() { typingUntil = performance.now() + 280; },
    setOptions(o) {
      if ('mood' in o) speciesMood = o.mood || '';
      if ('viewer' in o) viewerOn = !!o.viewer;
      if (o.mood === 'done' && clips.Jump) play('Jump', 0.15, THREE.LoopOnce);
      else if (o.mood === 'error' && clips.Sit) play('Sit', 0.2);
      else if (o.mood === 'run' && clips.Walk) play('Walk', 0.2);
    },
    clear() { keys.forEach(key => { key.down = false; }); },
    state() { return speciesMood === 'error' ? 'petting' : down.size ? 'typing' : 'idle'; },
    flatPose() { return { show: false, head: { x: 0.5, y: 0.4 }, left: { x: 0.4, y: 0.6 }, right: { x: 0.6, y: 0.6 }, asleep: false }; },
    destroy() { renderer.domElement.remove(); renderer.dispose(); },
  };
};
