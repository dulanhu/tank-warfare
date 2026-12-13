import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeCircle } from "../systems/Collision.js";

// Date palms, umbrella acacias, desert scrub, dry grass and rocks.

const TRUNK = new THREE.CylinderGeometry(1, 1, 1, 7, 1, true);
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 6);
const BLOB = new THREE.IcosahedronGeometry(1, 0);
const CANOPY = new THREE.IcosahedronGeometry(1, 1);
// Twenty-sided leaf clump for the forest maps, which have thousands of trees.
const LEAF = new THREE.IcosahedronGeometry(1, 0);
const BLADE = new THREE.ConeGeometry(1, 1, 3);
BLADE.translate(0, 0.5, 0);
const CONE = new THREE.ConeGeometry(1, 1, 8);
const FAR_CONE = new THREE.ConeGeometry(1, 1, 5, 1, true);
const BOX = new THREE.BoxGeometry(1, 1, 1);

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

    // --- Trees of the greener maps ---------------------------------------

    // Tree trunks block tanks; the flag keeps them off the minimap.
    addTree(collider) {
        collider.tree = true;
        this.colliders.push(collider);
    }

    // A grown broadleaf tree (oak, ash, beech, rain-forest canopy tree):
    // a trunk, a couple of big limbs and a crown of leafy clumps.
    broadleaf(x, z, o = {}) {
        const ground = this.terrain.getHeightAt(x, z);
        const height = o.height ?? this.range(9, 15);
        const spread = o.spread ?? height * this.range(0.32, 0.45);
        const bark = new THREE.Color(o.bark ?? 0x4e4236);
        const leaves = new THREE.Color(o.leaves ?? 0x4d6a2e);
        const trunkR = o.trunk ?? Math.max(0.22, height * 0.028);
        const yaw = this.random() * Math.PI * 2;
        const bole = height * (o.bole ?? 0.45);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + bole / 2 - 0.3, z, trunkR, bole + 0.6, trunkR, yaw), bark);
        for (let i = 0; i < 2; i++) {
            const a = yaw + i * 3.1 + this.range(-0.4, 0.4);
            const limb = height * 0.35;
            const tilt = this.range(0.45, 0.7);
            this.batches.trunks.add(TRUNK,
                place(x + Math.sin(a) * Math.sin(tilt) * limb / 2, ground + bole + Math.cos(tilt) * limb / 2 - 0.2, z + Math.cos(a) * Math.sin(tilt) * limb / 2,
                    trunkR * 0.55, limb, trunkR * 0.55, a, tilt), bark);
        }
        const clumps = o.clumps ?? 6;
        const crownY = ground + bole + (height - bole) * 0.5;
        for (let i = 0; i < clumps; i++) {
            const a = this.random() * Math.PI * 2;
            const r = i === 0 ? 0 : spread * this.range(0.35, 0.7);
            const y = crownY + (i === 0 ? (height - bole) * 0.15 : this.range(-0.25, 0.3) * (height - bole));
            const size = spread * this.range(0.45, 0.65);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * r, y, z + Math.cos(a) * r,
                size, size * (o.flat ?? 0.75), size, a), leaves.clone().multiplyScalar(this.range(0.82, 1.08)));
        }
        if (o.collider !== false) {
            this.addTree(makeCircle(x, z, trunkR + 0.25, ground - 1, ground + height, true));
        }
        return { ground, height };
    }

    // A tall rain-forest tree: a pale straight trunk on buttress roots,
    // a wide crown high up and creepers hanging down.
    jungleTree(x, z, height = this.range(18, 28)) {
        const ground = this.terrain.getHeightAt(x, z);
        const bark = new THREE.Color(this.random() < 0.5 ? 0x8a8072 : 0x6e6558);
        const yaw = this.random() * Math.PI * 2;
        const r = this.range(0.45, 0.7);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.42, z, r, height * 0.86, r, yaw), bark);
        for (let i = 0; i < 3; i++) {
            const a = yaw + i * Math.PI * 2 / 3 + this.range(-0.3, 0.3);
            const len = this.range(1.8, 2.8);
            this.batches.trunks.add(BOX, place(x + Math.sin(a) * len / 2, ground + 0.9, z + Math.cos(a) * len / 2,
                0.18, 2.4, len, a, 0, 0), bark.clone().multiplyScalar(0.9));
        }
        const leaves = new THREE.Color([0x2f4f24, 0x36592a, 0x2b4a26, 0x3d5f2c][Math.floor(this.random() * 4)]);
        const spread = this.range(5, 8);
        for (let i = 0; i < 5; i++) {
            const a = this.random() * Math.PI * 2;
            const d = i === 0 ? 0 : spread * this.range(0.4, 0.8);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * d, ground + height * this.range(0.86, 0.97), z + Math.cos(a) * d,
                spread * this.range(0.45, 0.65), this.range(1.6, 2.4), spread * this.range(0.45, 0.65), a), leaves.clone().multiplyScalar(this.range(0.85, 1.1)));
        }
        // A lower side branch with leaves.
        for (let i = 0; i < 1; i++) {
            const a = this.random() * Math.PI * 2;
            const y = ground + height * this.range(0.5, 0.7);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * 2.2, y, z + Math.cos(a) * 2.2, 2.2, 1.2, 2.2, a), leaves);
        }
        // Creepers.
        const vine = new THREE.Color(0x3c5a2a);
        for (let i = 0; i < 2; i++) {
            const a = this.random() * Math.PI * 2;
            const d = spread * this.range(0.3, 0.7);
            const len = this.range(4, 9);
            this.batches.trunks.add(BOX, place(x + Math.sin(a) * d, ground + height * 0.88 - len / 2, z + Math.cos(a) * d, 0.06, len, 0.06, a), vine);
        }
        this.addTree(makeCircle(x, z, r + 0.6, ground - 1, ground + height, true));
    }

    // A plantation rubber tree: a slim grey trunk, often leaning, with a
    // light crown. Planted in straight rows.
    rubberTree(x, z, height = this.range(11, 15)) {
        const ground = this.terrain.getHeightAt(x, z);
        const yaw = this.random() * Math.PI * 2;
        const lean = this.range(-0.06, 0.06);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.4, z, 0.2, height * 0.8, 0.2, yaw, lean), new THREE.Color(0x8e8a80));
        // The tapping cut and cup on the trunk.
        this.batches.trim.add(BOX, place(x + Math.sin(yaw) * 0.2, ground + 1.1, z + Math.cos(yaw) * 0.2, 0.3, 0.12, 0.06, yaw), new THREE.Color(0xe8e2d0));
        const leaves = new THREE.Color(0x3e6a2c);
        for (let i = 0; i < 4; i++) {
            const a = this.random() * Math.PI * 2;
            const d = i === 0 ? 0 : this.range(1, 2);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * d + lean * height * 0.8, ground + height * this.range(0.75, 0.95), z + Math.cos(a) * d,
                this.range(1.8, 2.6), this.range(1.3, 1.8), this.range(1.8, 2.6), a), leaves.clone().multiplyScalar(this.range(0.85, 1.12)));
        }
        this.addTree(makeCircle(x, z, 0.35, ground - 1, ground + height, true));
    }

    // Jungle canopy outside the battle area: two big leaf clumps on a
    // plain post, no collider.
    farCanopy(x, z, height = this.range(18, 28)) {
        const ground = this.terrain.getHeightAt(x, z);
        const leaves = new THREE.Color([0x2f4f24, 0x36592a, 0x2b4a26][Math.floor(this.random() * 3)]);
        this.batches.trunks.add(BOX, place(x, ground + height * 0.4, z, 0.7, height * 0.8, 0.7), new THREE.Color(0x7a7266));
        for (let i = 0; i < 2; i++) {
            const a = this.random() * Math.PI * 2;
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * 2.5 * i, ground + height * 0.9, z + Math.cos(a) * 2.5 * i,
                this.range(4.5, 6.5), this.range(2, 3), this.range(4.5, 6.5), a), leaves.clone().multiplyScalar(this.range(0.85, 1.1)));
        }
    }

    // Norway spruce: a narrow dark cone down to the ground.
    spruce(x, z, height = this.range(12, 20)) {
        const ground = this.terrain.getHeightAt(x, z);
        const dark = new THREE.Color(this.random() < 0.5 ? 0x26402a : 0x2d4a2e);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.45, z, 0.2, height * 0.9, 0.2), new THREE.Color(0x4a3a2c));
        const tiers = 3;
        for (let i = 0; i < tiers; i++) {
            const t = i / tiers;
            const r = height * 0.2 * (1 - t * 0.85);
            const h = height * 0.46;
            this.batches.foliage.add(CONE, place(x, ground + 1.2 + t * height * 0.72 + h / 2, z, r, h, r, i * 0.9),
                dark.clone().multiplyScalar(0.9 + t * 0.18));
        }
        this.addTree(makeCircle(x, z, 0.5, ground - 1, ground + height, true));
    }

    // A distant conifer outside the battle area: two open cones and no
    // trunk or collider, so a far forest stays cheap to draw.
    farConifer(x, z, height = this.range(14, 22), pine = false) {
        const ground = this.terrain.getHeightAt(x, z);
        const colour = new THREE.Color(pine ? 0x3a5430 : (this.random() < 0.5 ? 0x26402a : 0x2d4a2e));
        if (pine) {
            this.batches.trunks.add(BOX, place(x, ground + height * 0.4, z, 0.4, height * 0.8, 0.4), new THREE.Color(0x6e4e36));
            this.batches.foliage.add(LEAF, place(x, ground + height * 0.88, z, 2.6, 1.6, 2.6, this.random() * 6), colour);
            return;
        }
        this.batches.foliage.add(FAR_CONE, place(x, ground + height * 0.32, z, height * 0.21, height * 0.64, height * 0.21), colour);
        this.batches.foliage.add(FAR_CONE, place(x, ground + height * 0.68, z, height * 0.12, height * 0.5, height * 0.12, 0.6), colour.clone().multiplyScalar(1.1));
    }

    // Scots pine: a tall bare orange trunk and a rounded crown on top.
    pine(x, z, height = this.range(15, 24)) {
        const ground = this.terrain.getHeightAt(x, z);
        const yaw = this.random() * Math.PI * 2;
        const lean = this.range(-0.04, 0.04);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.4, z, 0.26, height * 0.8, 0.26, yaw, lean), new THREE.Color(0x6e4e36));
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.82, z, 0.16, height * 0.3, 0.16, yaw, lean), new THREE.Color(0xa0603a));
        const leaves = new THREE.Color(0x3a5430);
        for (let i = 0; i < 5; i++) {
            const a = this.random() * Math.PI * 2;
            const d = i === 0 ? 0 : this.range(1.2, 2.4);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * d, ground + height * this.range(0.82, 0.96), z + Math.cos(a) * d,
                this.range(1.8, 2.6), this.range(1.0, 1.5), this.range(1.8, 2.6), a), leaves.clone().multiplyScalar(this.range(0.85, 1.1)));
        }
        this.addTree(makeCircle(x, z, 0.55, ground - 1, ground + height, true));
    }

    birch(x, z, height = this.range(10, 16)) {
        const ground = this.terrain.getHeightAt(x, z);
        const yaw = this.random() * Math.PI * 2;
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height * 0.45, z, 0.18, height * 0.9, 0.18, yaw, this.range(-0.05, 0.05)), new THREE.Color(0xdcd8cc));
        for (let i = 0; i < 5; i++) {
            const y = ground + 1 + i * height * 0.12;
            this.batches.trim.add(BOX, place(x + 0.16 * Math.sin(yaw + i), y, z + 0.16 * Math.cos(yaw + i), 0.06, 0.12, 0.18, yaw + i), new THREE.Color(0x2a2724));
        }
        const leaves = new THREE.Color(0x7d9a46);
        for (let i = 0; i < 5; i++) {
            const a = this.random() * Math.PI * 2;
            const d = i === 0 ? 0 : this.range(0.8, 1.8);
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * d, ground + height * this.range(0.65, 0.92), z + Math.cos(a) * d,
                this.range(1.4, 2.1), this.range(1.8, 2.6), this.range(1.4, 2.1), a), leaves.clone().multiplyScalar(this.range(0.85, 1.12)));
        }
        this.addTree(makeCircle(x, z, 0.45, ground - 1, ground + height, true));
    }

    // A burnt, leafless tree.
    deadTree(x, z, height = this.range(6, 12)) {
        const ground = this.terrain.getHeightAt(x, z);
        const char = new THREE.Color(this.random() < 0.5 ? 0x2a2624 : 0x3a3430);
        const yaw = this.random() * Math.PI * 2;
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + height / 2, z, 0.25, height, 0.25, yaw, this.range(-0.08, 0.08)), char);
        for (let i = 0; i < 3; i++) {
            const a = yaw + i * 2.2 + this.range(-0.4, 0.4);
            const len = height * this.range(0.25, 0.45);
            const tilt = this.range(0.6, 1.0);
            const y = ground + height * this.range(0.5, 0.85);
            this.batches.trunks.add(UNIT_CYLINDER, place(x + Math.sin(a) * Math.sin(tilt) * len / 2, y + Math.cos(tilt) * len / 2,
                z + Math.cos(a) * Math.sin(tilt) * len / 2, 0.08, len, 0.08, a, tilt), char);
        }
        this.addTree(makeCircle(x, z, 0.4, ground - 1, ground + height, true));
    }

    // An orchard apple tree: short trunk, round crown, a few apples.
    appleTree(x, z) {
        const ground = this.terrain.getHeightAt(x, z);
        const h = this.range(4, 5.5);
        this.batches.trunks.add(UNIT_CYLINDER, place(x, ground + h * 0.25, z, 0.17, h * 0.5, 0.17, 0, this.range(-0.1, 0.1)), new THREE.Color(0x4e4034));
        const leaves = new THREE.Color(0x5a7834);
        for (let i = 0; i < 4; i++) {
            const a = this.random() * Math.PI * 2;
            const d = i === 0 ? 0 : 1.1;
            this.batches.foliage.add(LEAF, place(x + Math.sin(a) * d, ground + h * 0.7, z + Math.cos(a) * d, 1.8, 1.4, 1.8, a), leaves.clone().multiplyScalar(this.range(0.85, 1.1)));
        }
        for (let i = 0; i < 6; i++) {
            const a = this.random() * Math.PI * 2;
            this.batches.trim.add(BOX, place(x + Math.sin(a) * 2.1, ground + h * this.range(0.55, 0.8), z + Math.cos(a) * 2.1, 0.14, 0.14, 0.14), new THREE.Color(0xa8322a));
        }
        this.addTree(makeCircle(x, z, 0.35, ground - 1, ground + h, true));
    }

    // Leafy undergrowth that doesn't block anything: ferns and low plants.
    fern(x, z, colour = 0x4c7a34) {
        const ground = this.terrain.getHeightAt(x, z);
        const c = new THREE.Color(colour);
        const blades = 6 + Math.floor(this.random() * 4);
        for (let i = 0; i < blades; i++) {
            const a = this.random() * Math.PI * 2;
            this.batches.grass.add(BLADE, place(x + Math.sin(a) * 0.1, ground - 0.02, z + Math.cos(a) * 0.1,
                0.16, this.range(0.6, 1.1), 0.05, a, this.range(0.6, 1.0)), c.clone().multiplyScalar(this.range(0.85, 1.1)));
        }
    }

    // A tuft of green grass (the desert grassTuft is dry).
    greenTuft(x, z, colour = 0x6a8a3e) {
        const ground = this.terrain.getHeightAt(x, z);
        const c = new THREE.Color(colour);
        for (let i = 0; i < 6; i++) {
            const a = this.random() * Math.PI * 2;
            this.batches.grass.add(BLADE, place(x + Math.sin(a) * 0.08, ground - 0.02, z + Math.cos(a) * 0.08,
                0.03, this.range(0.3, 0.7), 0.03, a, this.range(0.1, 0.45)), c.clone().multiplyScalar(this.range(0.85, 1.12)));
        }
    }
}
