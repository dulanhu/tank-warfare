import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { makeNoise, smoothstep } from "./noise.js";

// An original desert landscape inspired by the real geography of the
// Sinai: open gravel plains, a long limestone escarpment rising to a
// plateau in the north, isolated rocky hills (jebels), a dune field in
// the south-west, a dry riverbed (wadi) with an oasis, and an old road.
//
// The height field is stored on a grid and the mesh is built from the
// same grid, so getHeightAt matches what you see exactly.

export const TERRAIN_SIZE = 4000;
const CELL = 10;
const SEGMENTS = TERRAIN_SIZE / CELL;

import { VILLAGE, HAMLET, RUINS, FARM, OASIS, CAMP, SPAWNS, BERMS } from "./layout.js";
export { VILLAGE, HAMLET, RUINS, FARM, OASIS };

const JEBELS = [
    { x: -560, z: 150, h: 34, r: 120 },
    { x: 600, z: -320, h: 26, r: 100 },
    { x: -300, z: -730, h: 20, r: 90 },
    { x: 420, z: 470, h: 22, r: 85 },
    { x: -870, z: 520, h: 30, r: 140 },
    { x: 900, z: 220, h: 30, r: 130 },
    { x: 260, z: -760, h: 16, r: 70 },
    // Hills that close off the battle area to the east and west.
    { x: 660, z: 130, h: 30, r: 110 },
    { x: -590, z: -330, h: 20, r: 95 },
    { x: -600, z: 470, h: 24, r: 100 },
    { x: 640, z: 560, h: 18, r: 90 }
];

const DUNES = { x: -640, z: -560, radius: 620 };

export class DesertTerrain {
    constructor() {
        this.noise = makeNoise(5171);
        this.half = TERRAIN_SIZE / 2;
        this.stride = SEGMENTS + 1;

        this.villageHeight = this.rawHeight(VILLAGE.x, VILLAGE.z).road;
        this.hamletHeight = this.rawHeight(HAMLET.x, HAMLET.z).road;
        this.ruinsHeight = this.rawHeight(RUINS.x, RUINS.z).road;
        this.farmHeight = this.rawHeight(FARM.x, FARM.z).road;
        this.campHeight = this.rawHeight(CAMP.x, CAMP.z).road;

        this.heights = new Float32Array(this.stride * this.stride);
        this.masks = new Float32Array(this.stride * this.stride * 4);

        for (let iz = 0; iz <= SEGMENTS; iz++) {
            for (let ix = 0; ix <= SEGMENTS; ix++) {
                const x = -this.half + ix * CELL;
                const z = -this.half + iz * CELL;
                const sample = this.sample(x, z);
                const index = iz * this.stride + ix;
                this.heights[index] = sample.height;
                this.masks[index * 4] = sample.dune;
                this.masks[index * 4 + 1] = sample.wadi;
                this.masks[index * 4 + 2] = sample.rock;
                this.masks[index * 4 + 3] = sample.settled;
            }
        }
    }

    // --- Layout lines -------------------------------------------------

    roadX(z) {
        return -25 + 70 * Math.sin(z / 380) + 25 * Math.sin(z / 140 + 1);
    }

    wadiZ(x) {
        return 260 + 80 * Math.sin(x / 260) + 30 * Math.sin(x / 97 + 2);
    }

    ridgeZ(x) {
        return 720 + 100 * Math.sin(x / 420 + 1) + 40 * Math.sin(x / 150);
    }

    roadDistance(x, z) {
        return Math.abs(x - this.roadX(z));
    }

    wadiDistance(x, z) {
        return Math.abs(z - this.wadiZ(x));
    }

    // --- Height ---------------------------------------------------------

    // Separate parts of the landscape; "road" is the smooth large-scale
    // shape that the road, the village and the spawn are levelled to.
    rawHeight(x, z) {
        const n = this.noise;

        const base = 4 * n.fbm(x / 420, z / 420, 4) + 1.2 * n.fbm(x / 90, z / 90, 3);

        // Escarpment up to a plateau, with a gentler ramp where the road
        // climbs through a pass.
        const d = z - this.ridgeZ(x);
        const pass = Math.exp(-((((x - this.roadX(z)) / 90)) ** 2));
        const cliff = 28 * smoothstep(-70 - 220 * pass, 45 + 160 * pass, d);
        const crestShape = Math.exp(-(((d / (d < 0 ? 70 : 150))) ** 2));
        const rockiness = 0.55 + 0.6 * n.ridged(x / 110, z / 110, 4);
        const crest = 16 * crestShape * rockiness * (1 - 0.8 * pass);
        const plateau = 6 * smoothstep(80, 500, d) * n.fbm(x / 200, z / 200, 3);

        // Isolated rocky hills.
        let jebel = 0;
        let jebelMask = 0;
        for (const j of JEBELS) {
            const dd = Math.hypot(x - j.x, z - j.z);
            if (dd > j.r * 3) continue;
            const g = Math.exp(-(((dd / j.r)) ** 2));
            jebel += j.h * g * (0.6 + 0.65 * n.ridged((x + j.x * 3) / 55, (z - j.z) / 55, 4));
            jebelMask = Math.max(jebelMask, g);
        }

        // Dunes: long crests across the wind, bent by noise.
        const duneMask = smoothstep(DUNES.radius, DUNES.radius * 0.4,
            Math.hypot(x - DUNES.x, z - DUNES.z));
        let dunes = 0;
        if (duneMask > 0) {
            const along = x * 0.55 + z * 0.83 + 40 * n.fbm(x / 300, z / 300, 2);
            const crestLine = 1 - Math.abs(Math.sin(along / 58));
            dunes = duneMask * (8 * crestLine ** 2.4 + 4 * (n.fbm(x / 180, z / 180, 3) + 0.5));
        }

        // Dry riverbed with a flat sandy floor.
        const dw = this.wadiDistance(x, z);
        // Steep cut banks like a real wadi, with a little slope at the top.
        const wadiMask = 1 - smoothstep(13, 27, dw);
        const wadi = -4.2 * wadiMask - 1.0 * (1 - smoothstep(26, 46, dw));

        const detail = 0.14 * n.value(x / 9, z / 9);

        const smooth = base + cliff + plateau;

        return {
            road: smooth + wadi * 0.55,
            full: smooth + crest + jebel + dunes + wadi + detail * (1 - wadiMask),
            dune: duneMask,
            wadi: wadiMask,
            rock: Math.max(crestShape * (d > -40 ? 1 : 0.6) * (1 - pass * 0.7), jebelMask)
        };
    }

    sample(x, z) {
        const raw = this.rawHeight(x, z);
        let height = raw.full;
        let settled = 0;

        // Road bed.
        const road = 1 - smoothstep(5, 15, this.roadDistance(x, z));
        height += (raw.road - height) * road;

        // Level ground for the settlements and the start point.
        const level = (centre, radius, target) => {
            const t = 1 - smoothstep(radius, radius + 60, Math.hypot(x - centre.x, z - centre.z));
            if (t <= 0) return;
            const ground = target + 0.25 * this.noise.value(x / 30, z / 30);
            height += (ground - height) * t;
            settled = Math.max(settled, t);
        };
        level(VILLAGE, VILLAGE.radius, this.villageHeight);
        level(HAMLET, HAMLET.radius, this.hamletHeight);
        level(RUINS, RUINS.radius, this.ruinsHeight);
        level(FARM, FARM.radius, this.farmHeight);
        level(CAMP, CAMP.radius, this.campHeight);

        for (const s of SPAWNS) {
            const spawn = 1 - smoothstep(40, 80, Math.hypot(x - s.x, z - s.z));
            height += (raw.road - height) * spawn;
        }

        // Earth banks for hull-down cover, rounded at the ends.
        for (const b of BERMS) {
            const dx = b.bx - b.ax;
            const dz = b.bz - b.az;
            const len2 = dx * dx + dz * dz;
            const t = Math.max(0, Math.min(1, ((x - b.ax) * dx + (z - b.az) * dz) / len2));
            const d = Math.hypot(x - (b.ax + dx * t), z - (b.az + dz * t));
            if (d < 9) {
                const bump = b.h * Math.cos(Math.min(1, d / 9) * Math.PI / 2) ** 2;
                height += bump * (1 + 0.12 * this.noise.value(x / 4, z / 4));
                settled = Math.max(settled, 0.35 * (1 - d / 9));
            }
        }

        return {
            height,
            dune: raw.dune * (1 - settled),
            wadi: raw.wadi,
            rock: raw.rock * (1 - settled) * (1 - road),
            settled
        };
    }

    // Height of the drawn surface at (x, z), matching the mesh triangles.
    getHeightAt(x, z) {
        const fx = (x + this.half) / CELL;
        const fz = (z + this.half) / CELL;
        const ix = Math.min(SEGMENTS - 1, Math.max(0, Math.floor(fx)));
        const iz = Math.min(SEGMENTS - 1, Math.max(0, Math.floor(fz)));
        const u = Math.min(1, Math.max(0, fx - ix));
        const v = Math.min(1, Math.max(0, fz - iz));

        const s = this.stride;
        const h00 = this.heights[iz * s + ix];
        const h10 = this.heights[iz * s + ix + 1];
        const h01 = this.heights[(iz + 1) * s + ix];
        const h11 = this.heights[(iz + 1) * s + ix + 1];

        if (u + v <= 1) {
            return h00 + (h10 - h00) * u + (h01 - h00) * v;
        }
        return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    }

    // Masks at a point, from the nearest grid vertex.
    getMasks(x, z) {
        const ix = Math.round((x + this.half) / CELL);
        const iz = Math.round((z + this.half) / CELL);
        const i = (Math.min(SEGMENTS, Math.max(0, iz)) * this.stride +
            Math.min(SEGMENTS, Math.max(0, ix))) * 4;
        return {
            dune: this.masks[i],
            wadi: this.masks[i + 1],
            rock: this.masks[i + 2],
            settled: this.masks[i + 3]
        };
    }

    slopeAt(x, z) {
        const e = 2;
        const dx = this.getHeightAt(x + e, z) - this.getHeightAt(x - e, z);
        const dz = this.getHeightAt(x, z + e) - this.getHeightAt(x, z - e);
        return Math.hypot(dx, dz) / (2 * e);
    }

    // --- Mesh -----------------------------------------------------------

    buildMesh() {
        const count = this.stride * this.stride;
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        const uvs = new Float32Array(count * 2);

        for (let iz = 0; iz <= SEGMENTS; iz++) {
            for (let ix = 0; ix <= SEGMENTS; ix++) {
                const i = iz * this.stride + ix;
                const x = -this.half + ix * CELL;
                const z = -this.half + iz * CELL;
                positions[i * 3] = x;
                positions[i * 3 + 1] = this.heights[i];
                positions[i * 3 + 2] = z;
                uvs[i * 2] = x / 7;
                uvs[i * 2 + 1] = z / 7;
            }
        }

        const indices = new Uint32Array(SEGMENTS * SEGMENTS * 6);
        let k = 0;
        for (let iz = 0; iz < SEGMENTS; iz++) {
            for (let ix = 0; ix < SEGMENTS; ix++) {
                const a = iz * this.stride + ix;        // (x0, z0)
                const b = a + 1;                        // (x1, z0)
                const c = a + this.stride;              // (x0, z1)
                const d = c + 1;                        // (x1, z1)
                indices[k++] = a; indices[k++] = c; indices[k++] = b;
                indices[k++] = b; indices[k++] = c; indices[k++] = d;
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
        geometry.setIndex(new THREE.BufferAttribute(indices, 1));
        geometry.computeVertexNormals();

        this.colourVertices(geometry.attributes.normal, colors);
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        geometry.computeBoundingSphere();

        const material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            map: makeGroundTexture(),
            roughness: 1,
            metalness: 0
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.receiveShadow = true;
        return mesh;
    }

    colourVertices(normals, colors) {
        const palette = {
            gravel: new THREE.Color(0xb89a6d),
            pavement: new THREE.Color(0x9c7f5b),
            sand: new THREE.Color(0xd7bd8c),
            dune: new THREE.Color(0xe2c796),
            wadi: new THREE.Color(0xe4d4ae),
            rock: new THREE.Color(0x94704f),
            rockDark: new THREE.Color(0x6e523d),
            settled: new THREE.Color(0xc9b08a)
        };

        const c = new THREE.Color();
        const n = this.noise;

        for (let i = 0; i < this.stride * this.stride; i++) {
            const ix = i % this.stride;
            const iz = Math.floor(i / this.stride);
            const x = -this.half + ix * CELL;
            const z = -this.half + iz * CELL;

            const dune = this.masks[i * 4];
            const wadi = this.masks[i * 4 + 1];
            const rockMask = this.masks[i * 4 + 2];
            const settled = this.masks[i * 4 + 3];
            const ny = normals.getY(i);

            // Gravel plain with darker patches of desert pavement.
            const patches = smoothstep(0.05, 0.45, n.fbm(x / 160 + 40, z / 160, 3));
            c.copy(palette.gravel).lerp(palette.pavement, patches * 0.6);

            // Drifted sand in low places.
            const drift = smoothstep(-0.1, 0.4, n.fbm(x / 90 - 13, z / 90 + 7, 3));
            c.lerp(palette.sand, drift * 0.45);

            c.lerp(palette.dune, dune);
            c.lerp(palette.settled, settled * 0.8);
            c.lerp(palette.wadi, wadi * 0.85);

            // Bare rock on steep faces, crests and hills.
            const steep = smoothstep(0.93, 0.75, ny);
            const rock = Math.min(1, steep * (0.5 + rockMask) + rockMask * 0.35);
            const dark = smoothstep(0.2, 0.6, n.fbm(x / 40, z / 40, 2) + 0.3);
            const rockColour = palette.rock.clone().lerp(palette.rockDark, dark * 0.7);
            c.lerp(rockColour, rock * (1 - dune * 0.8));

            // Fine brightness variation.
            const shade = 1 + 0.06 * n.value(x / 14, z / 14);
            colors[i * 3] = c.r * shade;
            colors[i * 3 + 1] = c.g * shade;
            colors[i * 3 + 2] = c.b * shade;
        }
    }
}

// Neutral grain texture: sand grains and small pebbles. The vertex colours
// carry the hue, this only adds fine detail.
function makeGroundTexture() {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    if (!canvas || !canvas.getContext) return null;
    const size = 512;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx || !ctx.createImageData) return null;

    const image = ctx.createImageData(size, size);
    if (!image || !image.data) return null;

    let seed = 77;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };

    for (let i = 0; i < size * size; i++) {
        const v = 232 + random() * 23;
        image.data[i * 4] = v;
        image.data[i * 4 + 1] = v;
        image.data[i * 4 + 2] = v - 2;
        image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);

    // Pebbles: small dark and light flecks.
    for (let i = 0; i < 900; i++) {
        const x = random() * size;
        const y = random() * size;
        const r = 0.6 + random() * 2.2;
        const tone = random() < 0.6 ? 150 + random() * 50 : 245;
        ctx.fillStyle = `rgba(${tone}, ${tone - 8}, ${tone - 18}, ${0.35 + random() * 0.4})`;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.6 + random() * 0.4), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
}
