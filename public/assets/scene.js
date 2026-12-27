import * as T from './vendor/three.js';
import { buildings } from './field.js';

export function scene3D(container, texture) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 1, 4400);
  scene.background = new T.Color(0x102538);
  const map = new T.CanvasTexture(texture);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const ground = new T.Mesh(new T.PlaneGeometry(1600, 960), new T.MeshBasicMaterial({ map }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(550, 0, 240);
  scene.add(ground);
  scene.add(new T.HemisphereLight(0xf4faff, 0x748caa, 2));
  const sun = new T.DirectionalLight(0xfff2dc, 2);
  sun.position.set(-50, 300, 120);
  scene.add(sun);
  const materials = new Map();
  function material(color) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.65 }));
    return materials.get(color);
  }
  const cube = new T.BoxGeometry(),
    sphere = new T.SphereGeometry(1, 18, 12);
  function part(parent, geo, x, y, z, w, h, d, color) {
    const mesh = new T.Mesh(geo, material(color));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  for (const b of buildings) {
    const { x, y, w, h, height } = b,
      X = x + w / 2,
      Z = y + h / 2;
    part(scene, cube, X, height / 2, Z, w, height, h, '#7994ad');
    part(scene, cube, X, height * 0.62, Z, w + 1, 5, h + 1, '#1c4970');
    part(scene, cube, X, height, Z, w + 4, 2, h + 4, '#bed1db');
    for (let i = 8; i < w - 5; i += 15) part(scene, cube, x + i, height + 1, Z, 2, 1, h, '#829cb2');
  }
  part(scene, cube, 805, 26, 240, 13, 52, 13, 0xd7e6f0);
  part(scene, new T.CylinderGeometry(17, 10, 10, 8), 805, 55, 240, 1, 1, 1, 0x296086);
  part(scene, cube, 805, 62, 240, 28, 3, 28, 0xf6f8ff);
  part(scene, cube, 805, 71, 240, 1, 18, 1, 0xf45646);
  const models = new Map();
  function aircraft() {
    const a = new T.Group();
    const white = 0xe9f2fc,
      blue = 0x2467ec;
    part(a, sphere, 0, 0, 0, 24, 3.7, 3.7, white);
    part(a, sphere, 18, 1.5, 0, 3, 1.15, 2.4, 0x213752);
    part(a, cube, -17, 4, 0, 6, 10, 1, blue).rotation.z = 0.45;
    for (const side of [-1, 1]) {
      part(a, cube, -2, 0, 11 * side, 6, 1, 22, white).rotation.y = -0.41 * side;
      part(a, cube, -17, 1, 5 * side, 4, 0.8, 11, white).rotation.y = -0.36 * side;
      part(a, sphere, 2, -1.8, 10 * side, 4.5, 1.8, 1.8, blue);
      part(a, sphere, -6, 0.8, 21 * side, 2, 0.8, 0.7, side === 1 ? 0x36f378 : 0xff5030);
    }
    scene.add(a);
    return a;
  }
  let yaw = 0,
    pitch = 0.93,
    zoom = 1,
    drag = null;
  const canvas = renderer.domElement;
  container.append(canvas);
  canvas.onpointerdown = (e) => (drag = [e.clientX, e.clientY, yaw, pitch]);
  function move(e) {
    if (!drag) return;
    yaw = drag[2] - (e.clientX - drag[0]) * 0.009;
    pitch = Math.max(0.19, Math.min(1.55, drag[3] + (e.clientY - drag[1]) * 0.008));
  }
  function end() {
    drag = null;
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  let lastKey;
  function draw(pl) {
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!w || !h) return;
    const key = [
      w,
      h,
      zoom,
      yaw,
      pitch,
      ...pl.map((p) => [p.f.id, p.x.toFixed(1), p.y.toFixed(1), p.alt.toFixed(1)]),
    ].join('|');
    if (key === lastKey) return;
    lastKey = key;
    if (
      w !== canvas.clientWidth ||
      h !== canvas.clientHeight ||
      !canvas.width ||
      canvas.dataset.size !== w + 'x' + h
    ) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      canvas.dataset.size = w + 'x' + h;
    }
    const r = Math.max(795, 1800 / camera.aspect) / zoom;
    camera.position.set(
      530 + r * Math.cos(pitch) * Math.sin(yaw),
      r * Math.sin(pitch),
      240 + r * Math.cos(pitch) * Math.cos(yaw),
    );
    camera.lookAt(530, 0, 240);
    for (const [id, obj] of models)
      if (!pl.some((p) => p.f.id === id)) {
        scene.remove(obj);
        models.delete(id);
      }
    for (const p of pl) {
      if (!models.has(p.f.id)) models.set(p.f.id, aircraft());
      const a = models.get(p.f.id);
      a.position.set(p.x, 5 + p.alt, p.y);
      a.rotation.y = -p.a;
      a.children[0].material = material(p.active ? 0x65e5ff : 0xe9f2fc);
    }
    renderer.render(scene, camera);
  }
  return {
    draw,
    zoom: (m) => (zoom = Math.max(0.7, Math.min(4, zoom * m))),
    reset() {
      yaw = 0;
      pitch = 0.93;
      zoom = 1;
    },
    pick(x, y) {
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2((x / container.clientWidth) * 2 - 1, 1 - (y / container.clientHeight) * 2),
        camera,
      );
      const hit = ray.intersectObjects([...models.values()], true)[0]?.object.parent;
      return [...models.entries()].find(([, obj]) => obj === hit)?.[0];
    },
    dispose() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      scene.traverse((o) => o.geometry?.dispose());
      map.dispose();
      ground.material.dispose();
      cube.dispose();
      sphere.dispose();
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
