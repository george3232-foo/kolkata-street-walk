// Independent readback. Check the compressed streams the browser receives, including
// the instance counts and index bounds the Khronos validator cannot inspect here.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import validate from 'gltf-validator';
import { MeshoptDecoder } from 'meshoptimizer';
const bytes = readFileSync('public/data/Kolkata.glb');
const { validatorVersion, issues } = await validate.validateBytes(new Uint8Array(bytes), {
  maxIssues: 0,
});
await MeshoptDecoder.ready;
assert.equal(bytes.readUInt32LE(8), bytes.length);
const end = 20 + bytes.readUInt32LE(12);
const data = JSON.parse(bytes.toString('utf8', 20, end));
const base = end + 8;
let decodedBytes = 0,
  triangles = 0,
  stored = 0,
  sprays = 0,
  vertices = 0,
  batches = 0;
// Expected counts from the evaluated street geometry.
const geom = {
  "sceneTriangles": 5204980,
  "storedTriangles": 1357276,
  "storedVertices": 1726450,
  "batches": 148,
  "sprays": 5040
};
const arrays = data.bufferViews.map((v) => {
  const a = v.extensions.EXT_meshopt_compression;
  const from = base + a.byteOffset;
  const b = new Uint8Array(a.count * a.byteStride);
  MeshoptDecoder.decodeGltfBuffer(
    b,
    a.count,
    a.byteStride,
    bytes.subarray(from, from + a.byteLength),
    a.mode,
    a.filter,
  );
  decodedBytes += b.byteLength;
  return b;
});
function read(i) {
  const a = data.accessors[i];
  const raw = arrays[a.bufferView];
  const C = {
    5126: Float32Array,
    5125: Uint32Array,
    5123: Uint16Array,
    5122: Int16Array,
    5121: Uint8Array,
  }[a.componentType];
  return new C(raw.buffer);
}
for (const node of data.nodes) {
  const inst = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
  const count = inst ? data.accessors[inst.TRANSLATION].count : 1;
  if (inst) {
    sprays += count;
    for (const i of Object.values(inst)) {
      assert.equal(data.accessors[i].count, count);
      assert(read(i).every(Number.isFinite));
    }
  }
  for (const prim of data.meshes[node.mesh].primitives) {
    const a = prim.attributes;
    const v = read(a.POSITION);
    const ix = read(prim.indices);
    assert(v.every(Number.isFinite));
    assert(ix.every((i) => i < v.length / 3));
    assert.equal(ix.length % 3, 0);
    for (const k of ['NORMAL', 'COLOR_0', '_SURF', '_GI'])
      assert.equal(data.accessors[a[k]].count, v.length / 3);
    vertices += v.length / 3;
    batches++;
    stored += ix.length / 3;
    triangles += (count * ix.length) / 3;
  }
}
for (const [actual, expected] of [
  [triangles, geom.sceneTriangles],
  [stored, geom.storedTriangles],
  [vertices, geom.storedVertices],
  [batches, geom.batches],
  [sprays, geom.sprays],
])
  assert.equal(actual, expected);
const report = {
  validatorVersion,
  errors: issues.numErrors,
  warnings: issues.numWarnings,
  information: issues.numInfos,
  notes: [...new Set(issues.messages.map((m) => m.message))].slice(0, 5),
  readback: { fileBytes: bytes.length, decodedBytes, batches, vertices, stored, triangles, sprays },
};
writeFileSync('qa/validator.json', JSON.stringify(report, null, 2) + '\n');
console.log(report);
assert.equal(report.errors + report.warnings, 0);
