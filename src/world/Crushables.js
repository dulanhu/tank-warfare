import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { GeometryBatch, place } from "./GeometryBatch.js";
import { resolveCircle } from "../systems/Collision.js";
import { FARM, VILLAGE, RUINS, CAMP } from "./layout.js";

// Light things a tank simply drives over: wooden fences, crates, oil
// drums and tents. They don't stop tanks or shells. When a hull rolls
// over one it falls flat or gets squashed. Each kind is one instanced
// mesh, so hundreds of them cost a handful of draw calls.

const BOX = new THREE.BoxGeometry(1, 1, 1);
const DRUM = new THREE.CylinderGeometry(1, 1, 1, 12);
const BLOB = new THREE.IcosahedronGeometry(1, 0);
const LEAFY = new THREE.IcosahedronGeometry(1, 1);
const CONE = new THREE.ConeGeometry(1, 1, 7);
const STEM = new THREE.CylinderGeometry(1, 1, 1, 6);

const HULL_HALF_WIDTH = 1.7;
const HULL_HALF_LENGTH = 3.3;
const CELL = 24;
const FALL_TIME = 0.35;

// Template shapes, built with their base at y = 0 and centred on x/z.
function fenceShape(length) {
    const b = new GeometryBatch();
    const wood = new THREE.Color(0x8a6c4c);
    const dark = new THREE.Color(0x6b5038);
    for (const z of [-length / 2 + 0.1, 0, length / 2 - 0.1]) {
        b.add(BOX, place(0, 0.65, z, 0.13, 1.3, 0.13), dark);
    }
    for (const y of [0.45, 1.0]) b.add(BOX, place(0.08, y, 0, 0.05, 0.12, length), wood);
    return b;
}

function crateShape() {
    const b = new GeometryBatch();
    const wood = new THREE.Color(0xa0825a);
    const slat = new THREE.Color(0x7c6240);
    b.add(BOX, place(0, 0.45, 0, 0.9, 0.9, 0.9), wood);
    for (const s of [-1, 1]) {
        b.add(BOX, place(s * 0.46, 0.45, 0, 0.03, 0.12, 0.92, 0, Math.PI / 4), slat);
        b.add(BOX, place(0, 0.45, s * 0.46, 0.92, 0.12, 0.03, 0, 0, Math.PI / 4), slat);
    }
    return b;
}

function drumShape() {
    const b = new GeometryBatch();
    const paint = new THREE.Color(0x5a6448);
    b.add(DRUM, place(0, 0.45, 0, 0.29, 0.88, 0.29), paint);
    for (const y of [0.3, 0.6]) b.add(DRUM, place(0, y, 0, 0.3, 0.04, 0.3), paint.clone().multiplyScalar(0.8));
    return b;
}

// A low Bedouin goat-hair tent: dark cloth over a ridge, open at the front.
function tentShape() {
    const b = new GeometryBatch();
    const cloth = new THREE.Color(0x3a332c);
    const stripe = new THREE.Color(0x6e5f4d);
    const w = 6;
    const d = 4;
    const h = 1.8;
    const slope = Math.atan2(h - 0.6, d / 2);
    const len = Math.hypot(d / 2, h - 0.6);
    for (const s of [-1, 1]) {
        b.add(BOX, place(0, (h + 0.6) / 2, s * d / 4, w, 0.06, len, 0, s * slope), cloth);
        b.add(BOX, place(0, (h + 0.6) / 2 - 0.02, s * d / 4, w * 0.98, 0.065, 0.25, 0, s * slope), stripe);
    }
    b.add(BOX, place(0, 0.3, -d / 2, w, 0.6, 0.05), cloth);
    for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) b.add(BOX, place(x, h / 2, 0, 0.08, h, 0.08), new THREE.Color(0x5b4a37));
    return b;
}

// --- Plants a tank pushes over or flattens ------------------------------

function bushShape(colour = 0x4e6a34, size = 1.3) {
    const b = new GeometryBatch();
    const c = new THREE.Color(colour);
    const parts = [[0, 0.75, 0, 1], [0.6, 0.6, 0.3, 0.8], [-0.5, 0.55, -0.4, 0.85], [-0.3, 1.1, 0.4, 0.7]];
    for (const [x, y, z, r] of parts) {
        b.add(BLOB, place(x * size, y * size, z * size, r * size, r * size * 0.8, r * size), c.clone().multiplyScalar(0.85 + (x + z + 2) * 0.06));
    }
    return b;
}

// A 3 m length of thick hedge: hawthorn, hazel and bramble. Kept to a
// few clumps, since a hedgerow map has thousands of them.
function hedgeShape() {
    const b = new GeometryBatch();
    const greens = [0x3f5a2c, 0x4a6532, 0x36502a];
    for (let i = 0; i < 3; i++) {
        const z = -1.25 + i * 1.25;
        const r = 1.15 + (i % 2) * 0.2;
        b.add(BLOB, place((i % 2) * 0.3 - 0.15, 1.05 + (i % 2) * 0.45, z, r * 0.9, r * 1.25, r * 0.95, i * 0.9), new THREE.Color(greens[i]));
    }
    return b;
}

// Young broadleaf tree, about 5 m.
function saplingShape(leaves = 0x587a36, height = 5) {
    const b = new GeometryBatch();
    b.add(STEM, place(0, height * 0.35, 0, 0.11, height * 0.7, 0.11), new THREE.Color(0x5a4a38));
    const c = new THREE.Color(leaves);
    for (const [x, y, z, r] of [[0, 0.78, 0, 1.3], [0.7, 0.62, 0.2, 0.9], [-0.6, 0.66, -0.3, 0.95], [0.1, 0.95, 0.3, 0.8]]) {
        b.add(BLOB, place(x, y * height, z, r, r * 0.85, r), c.clone().multiplyScalar(0.85 + (y - 0.6) * 0.6));
    }
    return b;
}

function sprucelingShape() {
    const b = new GeometryBatch();
    b.add(STEM, place(0, 2, 0, 0.1, 4, 0.1), new THREE.Color(0x4a3a2c));
    const c = new THREE.Color(0x2f4a2f);
    for (let i = 0; i < 4; i++) {
        const r = 1.3 - i * 0.28;
        b.add(CONE, place(0, 1.1 + i * 0.9, 0, r, 1.6, r, i * 0.7), c.clone().multiplyScalar(0.9 + i * 0.05));
    }
    return b;
}

function birchlingShape() {
    const b = new GeometryBatch();
    b.add(STEM, place(0, 2.6, 0, 0.09, 5.2, 0.09), new THREE.Color(0xddd8cc));
    for (const y of [1.1, 2.2, 3.3]) b.add(BOX, place(0.06, y, 0, 0.04, 0.12, 0.12), new THREE.Color(0x2a2724));
    const c = new THREE.Color(0x8aa64c);
    for (const [x, y, z, r] of [[0, 4.6, 0, 1.0], [0.5, 4.0, 0.2, 0.75], [-0.4, 4.2, -0.3, 0.8], [0, 5.3, 0.1, 0.6]]) {
        b.add(BLOB, place(x, y, z, r * 0.9, r * 1.2, r * 0.9), c.clone().multiplyScalar(0.9 + y * 0.03));
    }
    return b;
}

function bambooShape() {
    const b = new GeometryBatch();
    const cane = new THREE.Color(0x7d9a4a);
    const leaf = new THREE.Color(0x6c8e3a);
    const spots = [[0, 0], [0.4, 0.2], [-0.3, 0.35], [0.2, -0.4], [-0.45, -0.2], [0.55, -0.15], [-0.1, 0.6]];
    for (const [i, [x, z]] of spots.entries()) {
        const h = 5.5 + (i % 3) * 1.1;
        const lean = (x) * 0.12;
        b.add(STEM, place(x + lean * h / 2, h / 2, z, 0.06, h, 0.06, 0, 0, -lean), cane.clone().multiplyScalar(0.85 + (i % 3) * 0.08));
        b.add(BLOB, place(x + lean * h, h - 0.4, z, 0.7, 0.9, 0.7, i), leaf);
    }
    return b;
}

function bananaShape() {
    const b = new GeometryBatch();
    b.add(STEM, place(0, 1.1, 0, 0.16, 2.2, 0.16), new THREE.Color(0x6e7a3a));
    const leaf = new THREE.Color(0x5e9436);
    for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        b.add(BOX, place(Math.sin(a) * 0.9, 2.3 - (i % 2) * 0.3, Math.cos(a) * 0.9, 0.55, 0.04, 2.0, a, 0.45 + (i % 2) * 0.2), leaf.clone().multiplyScalar(0.85 + (i % 3) * 0.08));
    }
    return b;
}

function deadSaplingShape() {
    const b = new GeometryBatch();
    const char = new THREE.Color(0x2c2826);
    b.add(STEM, place(0, 2.4, 0, 0.12, 4.8, 0.12), char);
    b.add(STEM, place(0.5, 3.2, 0, 0.05, 1.6, 0.05, 0, 0, -0.7), char);
    b.add(STEM, place(-0.4, 2.6, 0.2, 0.05, 1.3, 0.05, 1, 0, 0.8), char);
    return b;
}

// A panel of chain-link fence on steel posts.
function meshFenceShape() {
    const b = new GeometryBatch();
    const steel = new THREE.Color(0x6e706c);
    for (const z of [-1.45, 1.45]) b.add(BOX, place(0, 1.1, z, 0.08, 2.2, 0.08), steel);
    b.add(BOX, place(0, 2.15, 0, 0.05, 0.05, 2.95), steel);
    b.add(BOX, place(0, 1.1, 0, 0.02, 2.0, 2.9), new THREE.Color(0x8a8c88));
    return b;
}

function geometryOf(batch) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(batch.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(batch.normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(batch.colors, 3));
    geometry.computeBoundingSphere();
    return geometry;
}

// How each kind is caught and what happens when it is crushed.
const KINDS = {
    fence: { shape: () => fenceShape(3), reach: 0.6, mode: "fall", splinter: 0x8a6c4c },
    crate: { shape: crateShape, reach: 0.6, mode: "squash", splinter: 0xa0825a },
    drum: { shape: drumShape, reach: 0.4, mode: "squash", splinter: 0x5a6448 },
    tent: { shape: tentShape, reach: 2.2, mode: "squash", splinter: 0x3a332c },
    bush: { shape: () => bushShape(), reach: 0.9, mode: "squash", splinter: 0x4e6a34, sight: { r: 1.4, h: 1.8 }, plant: true },
    shrub: { shape: () => bushShape(0x5a6e3c, 0.8), reach: 0.5, mode: "squash", splinter: 0x5a6e3c, plant: true },
    hedge: { shape: hedgeShape, reach: 0.9, mode: "squash", splinter: 0x3f5a2c, sight: { r: 1.6, h: 2.6 }, plant: true },
    sapling: { shape: () => saplingShape(), reach: 0.35, mode: "fall", tree: true, splinter: 0x587a36, sight: { r: 1.2, h: 5 }, plant: true },
    palmling: { shape: () => saplingShape(0x3f6e2c, 6), reach: 0.35, mode: "fall", tree: true, splinter: 0x3f6e2c, sight: { r: 1.2, h: 6 }, plant: true },
    spruceling: { shape: sprucelingShape, reach: 0.35, mode: "fall", tree: true, splinter: 0x2f4a2f, sight: { r: 1.1, h: 4.5 }, plant: true },
    birchling: { shape: birchlingShape, reach: 0.35, mode: "fall", tree: true, splinter: 0x8aa64c, plant: true },
    bamboo: { shape: bambooShape, reach: 0.7, mode: "fall", tree: true, splinter: 0x7d9a4a, sight: { r: 1.0, h: 6 }, plant: true },
    banana: { shape: bananaShape, reach: 0.7, mode: "squash", splinter: 0x5e9436, sight: { r: 1.2, h: 2.4 }, plant: true },
    deadsapling: { shape: deadSaplingShape, reach: 0.3, mode: "fall", tree: true, splinter: 0x2c2826 },
    meshfence: { shape: meshFenceShape, reach: 0.5, mode: "fall", splinter: 0x6e706c }
};

export class Crushables {
    constructor(world) {
        this.world = world;
        this.terrain = world.terrain;
        this.random = world.random;
        this.items = [];
        this.grid = new Map();
        this.falling = [];
        this.meshes = {};
        this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
        this.matrix = new THREE.Matrix4();
    }

    // --- Placing --------------------------------------------------------

    free(x, z, r) {
        return !resolveCircle(this.world.colliders, x, z, r).hit &&
            this.world.layout.SPAWNS.every(s => Math.hypot(x - s.x, z - s.z) > 14) &&
            this.terrain.roadDistance(x, z) > 5 &&
            (this.world.waterDepthAt?.(x, z) ?? 0) < 0.1;
    }

    add(kind, x, z, yaw, check = true) {
        if (check && !this.free(x, z, kind === "tent" ? 3.5 : 1)) return false;
        this.items.push({ kind, x, z, yaw, baseYaw: yaw, ground: this.terrain.getHeightAt(x, z), crushed: false });
        if (!KINDS[kind].plant) this.world.kit?.reserve(x, z, kind === "tent" ? 3.5 : 0.8);
        return true;
    }

    // Plants are placed without the collider test (they go where the
    // map builder says) but never on a road or in water.
    plant(kind, x, z, yaw = this.random() * Math.PI * 2) {
        if (this.terrain.roadDistance(x, z) < 4 || (this.world.waterDepthAt?.(x, z) ?? 0) > 0.05) return false;
        this.items.push({ kind, x, z, yaw, baseYaw: yaw, ground: this.terrain.getHeightAt(x, z), crushed: false });
        return true;
    }

    // A hedge along a line, in 3 m pieces.
    hedgeLine(ax, az, bx, bz, gapChance = 0) {
        const length = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        const n = Math.max(1, Math.round(length / 3.5));
        for (let i = 0; i < n; i++) {
            if (this.random() < gapChance) continue;
            const t = (i + 0.5) / n;
            this.plant("hedge", ax + (bx - ax) * t, az + (bz - az) * t, yaw);
        }
    }

    // True if an unflattened bush, hedge or young tree hides b from a.
    blocksSight(a, b) {
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 1) return false;
        const steps = Math.ceil(length / (CELL * 0.5));
        const seen = new Set();
        const dx = (b.x - a.x) / length;
        const dz = (b.z - a.z) / length;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const key = this.key(Math.floor((a.x + (b.x - a.x) * t) / CELL), Math.floor((a.z + (b.z - a.z) * t) / CELL));
            if (seen.has(key)) continue;
            seen.add(key);
            for (const item of this.grid.get(key) || []) {
                const sight = KINDS[item.kind].sight;
                if (!sight || item.crushed) continue;
                const along = (item.x - a.x) * dx + (item.z - a.z) * dz;
                if (along < 2 || along > length - 2) continue;
                const off = Math.abs((item.x - a.x) * dz - (item.z - a.z) * dx);
                if (off > sight.r) continue;
                const y = a.y + (b.y - a.y) * (along / length);
                if (y < item.ground + sight.h && y > item.ground - 0.5) return true;
            }
        }
        return false;
    }

    // A fence line from a to b, in 3 m panels, with an occasional gap.
    fence(ax, az, bx, bz, gapChance = 0.06) {
        const length = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        const n = Math.max(1, Math.round(length / 3));
        for (let i = 0; i < n; i++) {
            if (this.random() < gapChance) continue;
            const t = (i + 0.5) / n;
            this.add("fence", ax + (bx - ax) * t, az + (bz - az) * t, yaw);
        }
    }

    // A round pen of fence panels.
    pen(cx, cz, r, gate = 0) {
        const n = Math.max(6, Math.round(Math.PI * 2 * r / 3));
        for (let i = 0; i < n; i++) {
            if (i === gate) continue;
            const a0 = i / n * Math.PI * 2;
            const a1 = (i + 1) / n * Math.PI * 2;
            this.fence(cx + Math.sin(a0) * r, cz + Math.cos(a0) * r, cx + Math.sin(a1) * r, cz + Math.cos(a1) * r, 0);
        }
    }

    // A few crates and drums scattered round a point.
    pile(cx, cz, count, spread) {
        for (let i = 0; i < count; i++) {
            const a = this.random() * Math.PI * 2;
            const r = this.random() * spread;
            this.add(this.random() < 0.55 ? "crate" : "drum", cx + Math.sin(a) * r, cz + Math.cos(a) * r, this.random() * Math.PI);
        }
    }

    // Everything on the Sinai battlefield.
    populate() {
        if (this.world.map.crushables) {
            this.world.map.crushables(this, this.world);
            this.build();
            return;
        }
        const terrain = this.terrain;
        const random = this.random;

        // Paddock fences beside the farm at A.
        const fy = 0.3;
        const c = Math.cos(fy);
        const s = Math.sin(fy);
        const farm = (lx, lz) => [FARM.x + lx * c + lz * s, FARM.z - lx * s + lz * c];
        const paddocks = [[[-38, 34], [38, 34]], [[-38, 34], [-38, 60]], [[38, 34], [38, 60]], [[-38, 60], [-5, 60]], [[5, 60], [38, 60]],
            [[-3, 34], [-3, 60]]];
        for (const [a, b] of paddocks) this.fence(...farm(...a), ...farm(...b));
        this.pile(...farm(0, 2), 4, 5);

        // Fences along the road where it runs between fields.
        for (const [z0, z1, side] of [[-230, -110, 1], [-200, -120, -1], [20, 70, -1], [360, 470, 1], [380, 450, -1]]) {
            for (let z = z0; z < z1; z += 3) {
                const x0 = terrain.roadX(z) + side * 13;
                const x1 = terrain.roadX(z + 3) + side * 13;
                if (random() < 0.08) continue;
                this.add("fence", (x0 + x1) / 2, z + 1.5, Math.atan2(x1 - x0, 3));
            }
        }

        // Garden fences, crates and drums round the village at B.
        for (let i = 0; i < 16; i++) {
            const a = random() * Math.PI * 2;
            const r = 25 + random() * (VILLAGE.radius - 20);
            const x = VILLAGE.x + Math.sin(a) * r;
            const z = VILLAGE.z + Math.cos(a) * r;
            const yaw = random() * Math.PI;
            const len = 6 + random() * 9;
            this.fence(x - Math.sin(yaw) * len / 2, z - Math.cos(yaw) * len / 2, x + Math.sin(yaw) * len / 2, z + Math.cos(yaw) * len / 2);
        }
        for (let i = 0; i < 14; i++) {
            const a = random() * Math.PI * 2;
            const r = random() * VILLAGE.radius;
            this.pile(VILLAGE.x + Math.sin(a) * r, VILLAGE.z + Math.cos(a) * r, 2 + Math.floor(random() * 3), 2.5);
        }

        // An old supply dump among the ruins at C.
        for (let i = 0; i < 6; i++) {
            const a = random() * Math.PI * 2;
            const r = 10 + random() * (RUINS.radius - 5);
            this.pile(RUINS.x + Math.sin(a) * r, RUINS.z + Math.cos(a) * r, 3 + Math.floor(random() * 3), 3);
        }

        // A Bedouin camp: tents, goat pens, water drums.
        const tents = [[-12, 6, 0.4], [8, 12, -0.3], [14, -8, 1.9], [-6, -14, 2.8]];
        for (const [dx, dz, yaw] of tents) this.add("tent", CAMP.x + dx, CAMP.z + dz, yaw);
        this.pen(CAMP.x + 26, CAMP.z + 4, 8, 2);
        this.pen(CAMP.x - 24, CAMP.z - 10, 6, 5);
        this.pile(CAMP.x, CAMP.z, 6, 6);

        // Supplies at each start area.
        for (const sp of this.world.layout.SPAWNS) {
            const ahead = sp.yaw === 0 ? 1 : -1;
            this.pile(sp.x - 24, sp.z + ahead * 6, 5, 4);
            this.pile(sp.x + 26, sp.z - ahead * 4, 4, 4);
        }

        this.build();
    }

    // --- Meshes ---------------------------------------------------------

    build() {
        const counts = {};
        for (const item of this.items) counts[item.kind] = (counts[item.kind] || 0) + 1;
        for (const [kind, count] of Object.entries(counts)) {
            const mesh = new THREE.InstancedMesh(geometryOf(KINDS[kind].shape()), this.material, count);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.name = `crushable-${kind}`;
            this.meshes[kind] = mesh;
            this.world.scene.add(mesh);
        }
        const next = {};
        const tone = new THREE.Color();
        for (const item of this.items) {
            item.index = next[item.kind] = (next[item.kind] ?? -1) + 1;
            item.tone = 0.82 + this.random() * 0.25;
            tone.setScalar(item.tone);
            this.meshes[item.kind].setColorAt(item.index, tone);
            const key = this.key(Math.floor(item.x / CELL), Math.floor(item.z / CELL));
            if (!this.grid.has(key)) this.grid.set(key, []);
            this.grid.get(key).push(item);
        }
        this.reset();
    }

    key(cx, cz) {
        return cx * 100003 + cz;
    }

    // Stand everything back up, for a new battle.
    reset() {
        this.falling = [];
        for (const item of this.items) {
            item.crushed = false;
            if (item.baseYaw !== undefined) item.yaw = item.baseYaw;
            this.pose(item, 0);
        }
        for (const mesh of Object.values(this.meshes)) {
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
    }

    // Matrix for an item, t = 0 standing to t = 1 flattened.
    pose(item, t) {
        const kind = KINDS[item.kind];
        if (kind.mode === "fall") {
            // Tip over sideways about the base, away from the tank.
            const roll = -t * 1.47 * (item.side || 1);
            this.matrix.copy(place(item.x, item.ground - 0.05 * t, item.z, 1, 1, 1, item.yaw, 0, roll));
        } else {
            const squash = 1 - 0.8 * t;
            const spread = 1 + 0.35 * t;
            this.matrix.copy(place(item.x, item.ground, item.z, spread, squash, spread, item.yaw + (item.twist || 0) * t, 0, 0));
        }
        this.meshes[item.kind].setMatrixAt(item.index, this.matrix);
    }

    // --- Crushing -------------------------------------------------------

    update(dt, vehicles, effects) {
        const touched = new Set();
        for (const v of vehicles) {
            if (v.tossedTurret && !v.alive && Math.abs(v.drive?.speed || 0) < 0.2) continue;
            const p = v.hull.position;
            const yaw = v.hull.rotation.y;
            const c = Math.cos(yaw);
            const s = Math.sin(yaw);
            const cx = Math.floor(p.x / CELL);
            const cz = Math.floor(p.z / CELL);
            for (let ix = cx - 1; ix <= cx + 1; ix++) {
                for (let iz = cz - 1; iz <= cz + 1; iz++) {
                    for (const item of this.grid.get(this.key(ix, iz)) || []) {
                        if (item.crushed) continue;
                        if (Math.abs(item.ground - p.y) > 4) continue;
                        const dx = item.x - p.x;
                        const dz = item.z - p.z;
                        // Item centre in the hull's frame (+z forward, +x left).
                        const lx = dx * c - dz * s;
                        const lz = dx * s + dz * c;
                        const reach = KINDS[item.kind].reach;
                        let hit = Math.abs(lx) < HULL_HALF_WIDTH + reach && Math.abs(lz) < HULL_HALF_LENGTH + reach;
                        if (!hit && item.kind === "fence") {
                            // Check both ends of a fence panel too.
                            for (const e of [-1.3, 1.3]) {
                                const ex = dx + Math.sin(item.yaw) * e;
                                const ez = dz + Math.cos(item.yaw) * e;
                                const elx = ex * c - ez * s;
                                const elz = ex * s + ez * c;
                                if (Math.abs(elx) < HULL_HALF_WIDTH + 0.2 && Math.abs(elz) < HULL_HALF_LENGTH + 0.2) hit = true;
                            }
                        }
                        if (hit) this.crush(item, v, effects, touched);
                    }
                }
            }
        }

        for (let i = this.falling.length - 1; i >= 0; i--) {
            const f = this.falling[i];
            f.t = Math.min(1, f.t + dt / FALL_TIME);
            const eased = 1 - (1 - f.t) ** 2;
            this.pose(f.item, eased);
            touched.add(f.item.kind);
            if (f.t >= 1) this.falling.splice(i, 1);
        }
        for (const kind of touched) this.meshes[kind].instanceMatrix.needsUpdate = true;
    }

    crush(item, vehicle, effects, touched) {
        item.crushed = true;
        // Fall away from the tank's side of the panel, the way it pushes.
        const toItemX = item.x - vehicle.hull.position.x;
        const toItemZ = item.z - vehicle.hull.position.z;
        const across = toItemX * Math.cos(item.yaw) - toItemZ * Math.sin(item.yaw);
        const forwardX = Math.sin(vehicle.hull.rotation.y);
        const forwardZ = Math.cos(vehicle.hull.rotation.y);
        const push = forwardX * Math.cos(item.yaw) - forwardZ * Math.sin(item.yaw);
        item.side = Math.abs(push) > 0.2 ? Math.sign(push) : Math.sign(across) || 1;
        item.twist = (this.random() - 0.5) * 0.8;
        if (KINDS[item.kind].tree) {
            // Trees go down the way the tank is driving.
            item.yaw = vehicle.hull.rotation.y - Math.PI / 2 + (this.random() - 0.5) * 0.5;
            item.side = 1;
        }
        this.falling.push({ item, t: 0 });
        touched.add(item.kind);

        const kind = KINDS[item.kind];
        const point = new THREE.Vector3(item.x, item.ground + 0.6, item.z);
        effects?.chunks(point, item.kind === "tent" ? 4 : 6, kind.splinter, 3);
        if (!kind.plant) effects?.sprite("smoke", point, { color: 0xd7c8a8, size: 1, endSize: 3.2, life: 1.2, opacity: 0.45 });
        // A small jolt for the tank; a young tree slows it a little more.
        if (vehicle.drive && item.kind !== "tent") vehicle.drive.speed *= kind.tree ? 0.9 : 0.97;
    }

    get crushedCount() {
        return this.items.filter(i => i.crushed).length;
    }
}
