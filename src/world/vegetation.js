import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeCircle } from "../systems/Collision.js";

// Date palms, umbrella acacias, desert scrub, dry grass and rocks.

const TRUNK = new THREE.CylinderGeometry(1, 1, 1, 7, 1, true);
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 6);
const BLOB = new THREE.IcosahedronGeometry(1, 0);
const CANOPY = new THREE.IcosahedronGeometry(1, 1);
const BLADE = new THREE.ConeGeometry(1, 1, 3);
BLADE.translate(0, 0.5, 0);

// One palm frond: a curved, tapering strip with a slight V-fold, built
// along +Z from the crown and drooping under its own weight.
function makeFrond() {
    const segments = 7;
    const length = 1;
    const positions = [];
    const point = (t, side) => {
        const z = t * length;
        const y = -0.42 * t * t;
        const width = 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.01;
        return [side * width, y + Math.abs(side) * width * 0.35, z];
    };
    for (let i = 0; i < segments; i++) {
        const t0 = i / segments;
        const t1 = (i + 1) / segments;
        for (const side of [-1, 1]) {
            const a = point(t0, 0);
            const b = point(t1, 0);
            const c = point(t0, side);
            const d = point(t1, side);
            if (side < 0) positions.push(...a, ...c, ...b, ...b, ...c, ...d);
            else positions.push(...a, ...b, ...c, ...b, ...d, ...c);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
}
const FROND = makeFrond();

// Rock with a jittered, faceted surface. Shared vertices move together.
function makeRock(random, detail) {
    const geometry = new THREE.IcosahedronGeometry(1, detail);
    const position = geometry.attributes.position;
    const offsets = new Map();
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i);
        const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
        if (!offsets.has(key)) offsets.set(key, 0.72 + random() * 0.5);
        v.multiplyScalar(offsets.get(key));
        // Flatter underside so rocks sit on the ground.
        if (v.y < 0) v.y *= 0.55;
        position.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

export class Vegetation {
    constructor(terrain, random, batches, colliders) {
        this.terrain = terrain;
        this.random = random;
        this.batches = batches;
        this.colliders = colliders;
        this.rockShapes = [
            makeRock(random, 1), makeRock(random, 1), makeRock(random, 1), makeRock(random, 1)
        ];
        this.stoneShapes = [makeRock(random, 0), makeRock(random, 0), makeRock(random, 0)];
    }

    range(a, b) {
        return a + this.random() * (b - a);
    }

    palm(x, z, height = this.range(6, 11.5)) {
        const ground = this.terrain.getHeightAt(x, z);
        const leanYaw = this.random() * Math.PI * 2;
        const lean = this.range(0.02, 0.12);
        const trunkA = new THREE.Color(0x7a6448);
        const trunkB = new THREE.Color(0x6a553c);

        // Trunk in short stacked rings, leaning a little more higher up.
        const rings = Math.round(height / 0.55);
        let px = x;
        let py = ground - 0.3;
        let pz = z;
        for (let i = 0; i < rings; i++) {
            const t = i / rings;
            const segment = height / rings;
            const tilt = lean * (0.5 + t);
            const radius = 0.26 - 0.08 * t;
            const cx = px + Math.sin(leanYaw) * Math.sin(tilt) * segment / 2;
            const cz = pz + Math.cos(leanYaw) * Math.sin(tilt) * segment / 2;
            const cy = py + Math.cos(tilt) * segment / 2;
            this.batches.trunks.add(TRUNK,
                place(cx, cy, cz, radius + (i % 2) * 0.02, segment * 1.02, radius + (i % 2) * 0.02, leanYaw, tilt),
                i % 2 ? trunkA : trunkB);
            px += Math.sin(leanYaw) * Math.sin(tilt) * segment;
            pz += Math.cos(leanYaw) * Math.sin(tilt) * segment;
            py += Math.cos(tilt) * segment;
        }

        // Crown of fronds: young ones point up, old ones droop, a few dead
        // brown fronds hang down against the trunk.
        const green = new THREE.Color(0x56652f);
        const greenLight = new THREE.Color(0x6d7a3a);
        const dead = new THREE.Color(0x8c7449);
        const fronds = 16;
        for (let i = 0; i < fronds; i++) {
            const yaw = (i / fronds) * Math.PI * 2 + this.random() * 0.3;
            const tier = i % 3;
            const pitch = [-0.75, -0.25, 0.25][tier] + this.range(-0.12, 0.12);
            const length = this.range(3.2, 4.2);
            this.batches.fronds.add(FROND,
                place(px, py, pz, length, length, length, yaw, pitch),
                tier === 0 ? greenLight : green);
        }
        for (let i = 0; i < 4; i++) {
            const yaw = this.random() * Math.PI * 2;
            this.batches.fronds.add(FROND,
                place(px, py - 0.2, pz, 2.8, 2.8, 2.8, yaw, 1.15 + this.random() * 0.3),
                dead);
        }
        // Date clusters.
        if (this.random() < 0.6) {
            const dates = new THREE.Color(0xa4521f);
            for (let i = 0; i < 2; i++) {
                const a = this.random() * Math.PI * 2;
                this.batches.trim.add(BLOB,
                    place(px + Math.sin(a) * 0.45, py - 0.5, pz + Math.cos(a) * 0.45, 0.28, 0.45, 0.28, a),
                    dates);
            }
        }

        this.colliders.push(makeCircle(x, z, 0.4, ground - 1, ground + height, true));
    }

    acacia(x, z) {
        const ground = this.terrain.getHeightAt(x, z);
        const bark = new THREE.Color(0x4f4234);
        const leaves = new THREE.Color(0x66703f);
        const height = this.range(2.6, 4.2);
        const spread = this.range(2.5, 4.2);
        const yaw = this.random() * Math.PI * 2;

        // Short trunk splitting into three leaning limbs.
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.25, z, 0.16, height * 0.55, 0.16, yaw, 0.08), bark);
        for (let i = 0; i < 3; i++) {
            const a = yaw + i * 2.1;
            const limb = height * 0.6;
            const tilt = 0.55;
            this.batches.trunks.add(UNIT_CYLINDER,
                place(x + Math.sin(a) * (0.1 + Math.sin(tilt) * limb / 2), ground + height * 0.45 + Math.cos(tilt) * limb / 2,
                    z + Math.cos(a) * (0.1 + Math.sin(tilt) * limb / 2),
                    0.09, limb, 0.09, a, tilt),
                bark);
        }

        // Flat umbrella crown.
        for (let i = 0; i < 4; i++) {
            const a = this.random() * Math.PI * 2;
            const r = i === 0 ? 0 : spread * 0.45;
            this.batches.foliage.add(CANOPY,
                place(x + Math.sin(a) * r, ground + height + this.range(-0.2, 0.25), z + Math.cos(a) * r,
                    spread * this.range(0.55, 0.8), this.range(0.35, 0.55), spread * this.range(0.55, 0.8), a),
                leaves.clone().multiplyScalar(0.9 + this.random() * 0.2));
        }

        this.colliders.push(makeCircle(x, z, 0.3, ground - 1, ground + height + 0.5, true));
    }

    scrub(x, z) {
        const ground = this.terrain.getHeightAt(x, z);
        const tones = [0x6f6a45, 0x857a52, 0x5f5c3d, 0x8f8158, 0x77704a];
        const colour = new THREE.Color(tones[Math.floor(this.random() * tones.length)]);
        const size = this.range(0.35, 0.95);
        const clumps = 2 + Math.floor(this.random() * 3);
        for (let i = 0; i < clumps; i++) {
            const a = this.random() * Math.PI * 2;
            const r = this.random() * size * 0.7;
            const s = size * this.range(0.6, 1);
            this.batches.foliage.add(BLOB,
                place(x + Math.sin(a) * r, ground + s * 0.3, z + Math.cos(a) * r, s, s * 0.65, s, a),
                colour.clone().multiplyScalar(0.85 + this.random() * 0.3));
        }
    }

    grassTuft(x, z) {
        const ground = this.terrain.getHeightAt(x, z);
        const colour = new THREE.Color(this.random() < 0.5 ? 0xb9a46f : 0xa39060);
        const blades = 5 + Math.floor(this.random() * 4);
        for (let i = 0; i < blades; i++) {
            const a = this.random() * Math.PI * 2;
            this.batches.grass.add(BLADE,
                place(x + Math.sin(a) * 0.08, ground - 0.02, z + Math.cos(a) * 0.08,
                    0.03, this.range(0.3, 0.6), 0.03, a, this.range(0.15, 0.5)),
                colour);
        }
    }

    boulder(x, z, size, colour) {
        const ground = this.terrain.getHeightAt(x, z);
        const shape = this.rockShapes[Math.floor(this.random() * this.rockShapes.length)];
        const sx = size * this.range(0.8, 1.3);
        const sy = size * this.range(0.5, 0.9);
        const sz = size * this.range(0.8, 1.3);
        const yaw = this.random() * Math.PI * 2;
        this.batches.rocks.add(shape,
            place(x, ground + sy * 0.25, z, sx, sy, sz, yaw, this.range(-0.2, 0.2), this.range(-0.2, 0.2)),
            colour);

        if (size > 0.6) {
            this.colliders.push(makeCircle(x, z, Math.max(sx, sz) * 0.8,
                ground - 1, ground + sy * 1.1, size > 1.2));
        }
    }

    stone(x, z, size, colour) {
        const ground = this.terrain.getHeightAt(x, z);
        const shape = this.stoneShapes[Math.floor(this.random() * this.stoneShapes.length)];
        this.batches.rocks.add(shape,
            place(x, ground + size * 0.15, z, size, size * 0.6, size * this.range(0.7, 1.2), this.random() * 6.28),
            colour);
    }
}
