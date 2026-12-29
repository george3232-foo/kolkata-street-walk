import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { vertex, fragment, shadowVertex, shadowFragment, skyVert, skyFrag } from './shader';
export type Pose = {
  id: number;
  name: string;
  p: [number, number, number];
  q: [number, number, number, number];
  lens: number;
  fit: string;
  shift: [number, number];
};
export type Block = [string, number, number, number, number?];
export interface Street {
  opaque: number[][];
  cameras: Pose[];
  obstacles: Block[];
  colors: number[][];
  materials: string[];
}
const url = (s: string) => new URL('data/' + s, document.baseURI).href;
const resource = async (name: string) => {
  const r = await fetch(url(name));
  if (!r.ok) throw Error(name + ' • ' + r.status);
  return r;
};
const texture = async (name: string, mips = false) => {
  const t = await new T.TextureLoader().loadAsync(url(name));
  t.flipY = false;
  t.colorSpace = T.NoColorSpace;
  t.generateMipmaps = mips;
  t.minFilter = mips ? T.LinearMipmapLinearFilter : T.LinearFilter;
  t.magFilter = T.LinearFilter;
  return t;
};
// A blocker is a solid portion of an existing masonry slab. Exclude only boxes fully behind its near face.
// A conservative margin keeps bevels, connecting gaps, doors and the roof line visible.
function occlusionTest(solids: number[][]) {
  const active: number[][] = [];
  function prepare(eye: T.Vector3) {
    active.length = 0;
    for (const [x0, y0, z0, x1, y1, z1] of solids) {
      const dir = eye.x < x0 ? 1 : eye.x > x1 ? -1 : 0;
      if (!dir) continue;
      const dx = dir * (dir > 0 ? x0 - eye.x : eye.x - x1);
      if (Math.abs(dx) < 0.04) continue;
      active.push([
        dir,
        dir === 1 ? x0 : x1,
        (y0 - eye.y) / Math.abs(dx),
        (y1 - eye.y) / Math.abs(dx),
        (z0 - eye.z) / Math.abs(dx),
        (z1 - eye.z) / Math.abs(dx),
      ]);
    }
  }
  function hidden(box: T.Box3, eye: T.Vector3) {
    for (let j = 0; j < active.length; j++) {
      const a = active[j],
        d = a[0];
      const x = d === 1 ? box.min.x : box.max.x;
      if (d * (x - a[1]) <= 0) continue;
      const near = (x - eye.x) * d,
        far = ((d === 1 ? box.max.x : box.min.x) - eye.x) * d;
      if (
        box.min.z - eye.z < Math.max(near * a[4], far * a[4]) ||
        box.max.z - eye.z > Math.min(near * a[5], far * a[5])
      )
        continue;
      if (
        box.min.y - eye.y >= Math.max(near * a[2], far * a[2]) &&
        box.max.y - eye.y <= Math.min(near * a[3], far * a[3])
      )
        return true;
    }
    return false;
  }
  return { prepare, hidden };
}
// Complete outward sightlines beyond the surveyed set with copies of its own terraced architecture.
// Reuse GPU buffers; keep far returns out of the original street daylight bake.
function returns(scene: T.Scene, meshes: T.Mesh[]) {
  const originals = new Map(meshes.map((m) => [m.name, m]));
  const add = (names: string[], x: number, z: number, rotation = 0, y = 0, sx = 1, sy = 1, sz = 1) => {
    const transform = new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), rotation),
      new T.Vector3(sx, sy, sz),
    );
    for (const key of names) {
      const src = originals.get(key);
      if (!src) throw Error('Missing return: ' + key);
      const copy = new T.Mesh(src.geometry, src.material);
      copy.applyMatrix4(transform);
      copy.name = 'Outer ' + key;
      copy.frustumCulled = false;
      scene.add(copy);
      meshes.push(copy);
    }
  };
  const far = ['B-5Wa', 'B-5Ea', 'B-5Wb', 'B-5Eb', 'B-5Ca', 'B-5Cb'];
  const front = ['B-1Ea', 'B-1Eb', 'B-2Ea', 'B-2Eb', 'B-3Ea', 'B-3Eb'];
  // The terminal lane has a rear terrace and a wing on either side.
  add(far, 0, -67, Math.PI, -0.1, 1.15, 0.88, 1);
  add(front, 1.01, -103.4, 0, -0.07, 1, 0.93, 1);
  add(front, 1.04, -82.98, Math.PI, -0.07, 1, 0.89, 0.92);
  // Close the two side approaches beyond the lateral walking limits.
  add(far, -8.3, 29.1, Math.PI * 0.5, -0.13, 0.9, 0.84, 1);
  add(far, 8.7, 28.75, -Math.PI * 0.5, -0.13, 0.93, 0.96, 1);
  add(front, -27.45, 29.33, Math.PI * 0.5, -0.11, 1, 1, 0.98);
  add(front, 8.52, 29.02, Math.PI * 0.5, -0.11, 1, 1, 0.996);
  scene.updateMatrixWorld(true);
}
export async function street(canvas: HTMLCanvasElement, report: (n: number, msg: string) => void) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: true,
    // Some hybrid-GPU browsers reject the high-performance hint even with a working
    // WebGL 2 context. Keep antialiasing and let the browser select its adapter.
    powerPreference: 'default',
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NoToneMapping;
  renderer.setClearColor(0xdee8f3);
  const ctx = renderer.getContext();
  const ext = ctx.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'WebGL 2';
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(58, 1, 0.045, 208);
  cam.rotation.order = 'YXZ';
  report(4, 'Loading the street');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [data, geo, agx, base, ground, probes, detail, panels] = await Promise.all([
    resource('street.json').then((r) => r.json()) as Promise<Street>,
    loader.loadAsync(url('Kolkata.glb'), (e) =>
      report(6 + Math.round((63 * e.loaded) / (e.total || 23600000)), 'Loading the street'),
    ),
    resource('agx.rgb').then((r) => r.arrayBuffer()),
    texture('sun.png', true),
    texture('sky.png', true),
    texture('lanes.png', true),
    texture('grain.webp', true),
    texture('panels.png'),
  ]);
  report(76, 'Preparing daylight');
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  const bytes = new Uint8Array(agx),
    rgba = new Uint8Array(48 ** 3 * 4);
  for (let i = 0; i < 48 ** 3; i++) {
    rgba.set(bytes.subarray(3 * i, 3 * i + 3), 4 * i);
    rgba[i * 4 + 3] = 255;
  }
  const lut = new T.Data3DTexture(rgba, 48, 48, 48);
  lut.format = T.RGBAFormat;
  lut.minFilter = lut.magFilter = T.LinearFilter;
  lut.needsUpdate = true;
  const palette = new T.DataTexture(
    new Float32Array(data.colors.flatMap((c) => [...c, 1])),
    data.colors.length,
    1,
    T.RGBAFormat,
    T.FloatType,
  );
  palette.needsUpdate = true;
  detail.wrapS = detail.wrapT = probes.wrapS = T.RepeatWrapping;
  detail.anisotropy = 1;
  base.anisotropy = 1;
  const maxSize = renderer.capabilities.maxTextureSize;
  const sw = Math.min(2048, maxSize),
    sh = Math.min(8192, maxSize);
  const depth = new T.DepthTexture(sw, sh, T.UnsignedIntType);
  depth.compareFunction = T.LessEqualCompare;
  depth.magFilter = depth.minFilter = T.LinearFilter;
  const target = new T.WebGLRenderTarget(sw, sh, {
    format: T.RedFormat,
    type: T.UnsignedByteType,
    depthBuffer: true,
    depthTexture: depth,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const matrix = new T.Matrix4();
  const uniforms = {
    worldToClip: { value: matrix },
    occlusion: { value: depth },
    blocker: { value: target.texture },
    grade: { value: lut },
    palette: { value: palette },
    sunMap: { value: base },
    ground: { value: ground },
    probes: { value: probes },
    detail: { value: detail },
    panels: { value: panels },
  };
  const solid = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    side: T.DoubleSide,
  });
  const vehicle = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    defines: { VEHICLE: 1 },
    side: T.DoubleSide,
  });
  const glass = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    defines: { GLASS: 1 },
    transparent: true,
    depthWrite: false,
    side: T.FrontSide,
  });
  const tree = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
    defines: { LEAVES: 1 },
    vertexColors: true,
    side: T.DoubleSide,
  });
  const mask = new T.ShaderMaterial({
    vertexShader: shadowVertex,
    fragmentShader: shadowFragment,
    side: T.DoubleSide,
  });
  const occlusion = occlusionTest(data.opaque);
  const meshes: T.Mesh[] = [];
  const leaves: {
    mesh: T.InstancedMesh;
    list: Float32Array;
    boxes: T.Box3[];
    spheres: T.Sphere[];
    active: number[];
  }[] = [];
  geo.scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const m = o as T.Mesh;
    m.frustumCulled = false;
    if (m instanceof T.InstancedMesh) {
      m.geometry.computeBoundingBox();
      m.geometry.computeBoundingSphere();
      const mm = new T.Matrix4(),
        boxes: T.Box3[] = [],
        spheres: T.Sphere[] = [];
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mm);
        spheres.push(m.geometry.boundingSphere!.clone().applyMatrix4(mm));
        boxes.push(m.geometry.boundingBox!.clone().applyMatrix4(mm));
      }
      m.material = tree;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      leaves.push({
        mesh: m,
        list: new Float32Array(m.instanceMatrix.array),
        boxes,
        spheres,
        active: [],
      });
      m.renderOrder = 2;
    } else {
      m.material = m.name.startsWith('G') ? glass : m.name.startsWith('V') ? vehicle : solid;
      m.geometry.computeBoundingBox();
      m.geometry.computeBoundingSphere();
    }
    meshes.push(m);
  });
  if (leaves.length !== 9 || meshes.length < 100) throw new Error('Missing street or canopy geometry');
  scene.add(geo.scene);
  scene.updateMatrixWorld(true);
  function bake() {
    for (const m of meshes) m.visible = m.material !== glass;
    scene.overrideMaterial = mask;
    renderer.setClearColor(0x000000);
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    renderer.setClearColor(0xd8e2e6);
    for (const m of meshes) m.visible = true;
  }
  bake();
  returns(scene, meshes);
  report(90, 'Setting the view');
  const sky = new T.Mesh(
    new T.BoxGeometry(2, 2, 2),
    new T.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      uniforms: { grade: { value: lut } },
      side: T.BackSide,
      depthWrite: false,
      depthFunc: T.LessEqualDepth,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = 3;
  scene.add(sky);
  // Only the camera moves. Keep the world transforms and the eight-corner box projections out of the frame loop.
  const frustum = new T.Frustum();
  const statics = meshes
    .filter((m) => !(m instanceof T.InstancedMesh))
    .map((mesh) => ({
      mesh,
      box: mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld),
    }));
  scene.matrixWorldAutoUpdate = false;
  let stat = { calls: 0, triangles: 0, instances: 0 };
  function draw(cull = true) {
    cam.updateMatrixWorld();
    occlusion.prepare(cam.position);
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    for (const { mesh, box } of statics) {
      mesh.visible = !cull || (frustum.intersectsBox(box) && !occlusion.hidden(box, cam.position));
    }
    let instances = 0;
    for (const batch of leaves) {
      let k = 0;
      let changed = false;
      const attr = batch.mesh.instanceMatrix;
      const ar = attr.array;
      for (let i = 0; i < batch.boxes.length; i++)
        if (
          !cull ||
          (frustum.intersectsSphere(batch.spheres[i]) &&
            frustum.intersectsBox(batch.boxes[i]) &&
            !occlusion.hidden(batch.boxes[i], cam.position))
        ) {
          if (batch.active[k] !== i) {
            changed = true;
            batch.active[k] = i;
            for (let a = 0; a < 16; a++) ar[16 * k + a] = batch.list[16 * i + a];
          }
          k++;
        }
      if (changed) attr.needsUpdate = true;
      batch.mesh.count = k;
      batch.mesh.visible = k > 0;
      instances += k;
    }
    renderer.render(scene, cam);
    stat = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, instances };
    return stat;
  }
  function resize(ratio: number) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  }
  function pose(id: number) {
    const rec = data.cameras[id - 1];
    cam.position.fromArray(rec.p);
    cam.quaternion.fromArray(rec.q);
    cam.fov =
      (2 * Math.atan(18 / rec.lens / (rec.fit === 'VERTICAL' ? 1 : cam.aspect)) * 180) / Math.PI;
    cam.updateProjectionMatrix();
    cam.projectionMatrix.elements[8] = (rec.shift[0] * 2) / cam.aspect;
    cam.projectionMatrix.elements[9] = rec.shift[1] * 2;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  return { renderer, cam, data, draw, pose, resize, gpu, stats: () => stat };
}
