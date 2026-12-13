import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { makeNoise, smoothstep } from "./noise.js";

// A height-field landscape described by a map: its natural shape comes
// from a function, then roads are levelled into it, rivers and lakes are
// cut below the water line, villages and start areas are flattened and
// earth banks are raised. The mesh is built from the same grid, so
// getHeightAt matches what you see.
//
// spec: {
//   extent, cell, seed,
//   shape(x, z, noise) -> { height, soft, rock }   natural ground
//   roads:  [{ points: [[x, z], ...], width }]    levelled road beds
//   rivers: [{ points, width, bank, depth, fords }] channels below the water line;
//                                                  fords [{ x, z, r, depth }] raise the bed
//   lakes:  [{ x, z, rx, rz, depth, angle }]
//   waterLevel                                    height of the water surface
//   levels: [{ x, z, r }]                         flattened ground
//   spawns, berms                                 from the layout
//   colour(x, z, info, colour, noise)             ground colour at a vertex
//   ground(x, z, masks) -> "grass" | "mud" | ...  what the tracks feel
// }
//
// The four masks keep the names the desert used: dune is soft ground
// (mud, ash, sand), wadi is a river bed or lake shore, rock is bare rock
// and settled is flattened, built-on ground.

export class SegmentIndex {
    constructor(cell = 64, reach = 40) {
        this.cell = cell;
        this.reach = reach;
        this.cells = new Map();
        this.segments = [];
    }

    addLine(points, data = null) {
        for (let i = 1; i < points.length; i++) {
            const [ax, az] = points[i - 1];
            const [bx, bz] = points[i];
            const seg = { ax, az, bx, bz, data };
            this.segments.push(seg);
            const r = this.reach;
            const x0 = Math.floor((Math.min(ax, bx) - r) / this.cell);
            const x1 = Math.floor((Math.max(ax, bx) + r) / this.cell);
            const z0 = Math.floor((Math.min(az, bz) - r) / this.cell);
            const z1 = Math.floor((Math.max(az, bz) + r) / this.cell);
            for (let ix = x0; ix <= x1; ix++) {
                for (let iz = z0; iz <= z1; iz++) {
                    const key = ix * 65536 + iz;
                    let list = this.cells.get(key);
                    if (!list) this.cells.set(key, list = []);
                    list.push(seg);
                }
            }
        }
    }

    // Distance to the nearest segment within reach, and that segment.
    nearest(x, z) {
        const list = this.cells.get(Math.floor(x / this.cell) * 65536 + Math.floor(z / this.cell));
        let best = Infinity;
        let bestSeg = null;
        let bestT = 0;
        if (!list) return { distance: best, seg: null, t: 0 };
        for (const s of list) {
            const dx = s.bx - s.ax;
            const dz = s.bz - s.az;
            const len2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
            const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
            if (d < best) {
                best = d;
                bestSeg = s;
                bestT = t;
            }
        }
        return { distance: best, seg: bestSeg, t: bestT };
    }

    distance(x, z) {
        return this.nearest(x, z).distance;
    }
}

// Smooth a polyline given by a few control points into a curve
// (Catmull-Rom), one point every `step` metres.
export function curve(points, step = 8) {
    const v = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    if (v.length < 3) return points.map(p => [...p]);
    const c = new THREE.CatmullRomCurve3(v, false, "centripetal");
    const n = Math.max(2, Math.ceil(c.getLength() / step));
    return c.getSpacedPoints(n).map(p => [p.x, p.z]);
}

export class MapTerrain {
    constructor(spec) {
        this.spec = spec;
        this.extent = spec.extent;
        this.half = spec.extent / 2;
        this.cell = spec.cell || 10;
        this.segments = Math.round(spec.extent / this.cell);
        this.stride = this.segments + 1;
        this.noise = makeNoise(spec.seed || 1);
        this.waterLevel = spec.waterLevel ?? null;

        this.roads = (spec.roads || []).map(r => ({ ...r, points: r.smooth === false ? r.points : curve(r.points, 6) }));
        this.rivers = (spec.rivers || []).map(r => ({ ...r, points: curve(r.points, 6) }));
        this.roadIndex = new SegmentIndex(64, 30);
        for (const r of this.roads) this.roadIndex.addLine(r.points, r);
        this.riverIndex = new SegmentIndex(64, 90);
        for (const r of this.rivers) this.riverIndex.addLine(r.points, r);

        this.build();
    }

    // --- Lines --------------------------------------------------------

    // Distance from the centre line of the nearest road (Infinity if far).
    roadDistance(x, z) {
        const hit = this.roadIndex.nearest(x, z);
        if (!hit.seg) return Infinity;
        // Measured from the road edge outwards, so wide roads count wider.
        return Math.max(0, hit.distance - (hit.seg.data.width / 2 - 3.5));
    }

    riverDistance(x, z) {
        return this.riverIndex.distance(x, z);
    }

    // The desert code calls a river bed a wadi.
    wadiDistance(x, z) {
        return this.riverDistance(x, z);
    }

    waterDepthAt(x, z) {
        if (this.waterLevel === null) return 0;
        return this.waterLevel - this.getHeightAt(x, z);
    }

    // --- Building the grid -------------------------------------------

    build() {
        const spec = this.spec;
        const n = this.stride;
        const count = n * n;
        const heights = new Float32Array(count);
        const soft = new Float32Array(count);
        const rock = new Float32Array(count);
        const wet = new Float32Array(count);
        const settled = new Float32Array(count);
        const xs = i => -this.half + (i % n) * this.cell;
        const zs = i => -this.half + Math.floor(i / n) * this.cell;

        for (let i = 0; i < count; i++) {
            const s = spec.shape(xs(i), zs(i), this.noise);
            heights[i] = s.height;
            soft[i] = s.soft || 0;
            rock[i] = s.rock || 0;
        }

        // A smoothed copy: roads and villages are levelled to this, so
        // they follow the land without its bumps.
        const smooth = blur(heights, n, Math.max(2, Math.round(24 / this.cell)));
        this.smoothHeights = smooth;
        const smoothAt = (x, z) => sampleGrid(smooth, n, this.half, this.cell, x, z);

        for (let i = 0; i < count; i++) {
            const x = xs(i);
            const z = zs(i);
            let h = heights[i];
            let flat = 0;

            for (const l of spec.levels || []) {
                const t = 1 - smoothstep(l.r, l.r + (l.blend ?? 50), Math.hypot(x - l.x, z - l.z));
                if (t <= 0) continue;
                const target = (l.height ?? smoothAt(l.x, l.z)) + 0.2 * this.noise.value(x / 30, z / 30);
                h += (target - h) * t;
                flat = Math.max(flat, t);
            }

            const road = this.roadIndex.nearest(x, z);
            if (road.seg) {
                const half = road.seg.data.width / 2;
                const t = 1 - smoothstep(half + 1, half + 9, road.distance);
                if (t > 0) {
                    let target = smoothAt(x, z);
                    // Raised embankments (railways) and sunken lanes.
                    if (road.seg.data.raise) target += road.seg.data.raise * (1 - smoothstep(half, half + 6, road.distance));
                    h += (target - h) * t;
                    flat = Math.max(flat, t * 0.6);
                }
            }

            for (const s of spec.spawns || []) {
                const t = 1 - smoothstep(40, 80, Math.hypot(x - s.x, z - s.z));
                if (t > 0) {
                    h += (smoothAt(s.x, s.z) - h) * t;
                }
            }

            heights[i] = h;
            settled[i] = flat;
        }

        // Rivers and lakes are cut after the roads, so roads cross them
        // at fords.
        if (this.waterLevel !== null) {
            for (let i = 0; i < count; i++) {
                const x = xs(i);
                const z = zs(i);
                let h = heights[i];
                let w = 0;
                const river = this.riverIndex.nearest(x, z);
                if (river.seg) {
                    const r = river.seg.data;
                    const half = r.width / 2;
                    let floor = this.waterLevel - r.depth + 0.25 * this.noise.value(x / 12, z / 12);
                    // Fords: gravel bars where the bed rises to a depth a
                    // tank can drive through.
                    for (const f of r.fords || []) {
                        const k = 1 - smoothstep(f.r * 0.55, f.r, Math.hypot(x - f.x, z - f.z));
                        if (k > 0) floor = Math.max(floor, floor + (this.waterLevel - f.depth - floor) * k);
                    }
                    const t = 1 - smoothstep(half, half + r.bank, river.distance);
                    if (t > 0) {
                        // Banks: a soft S-curve down to the bed.
                        const bed = floor + (h - floor) * (1 - t);
                        h = Math.min(h, bed);
                        w = Math.max(w, 1 - smoothstep(half, half + r.bank * 1.6, river.distance));
                    } else {
                        w = Math.max(w, 1 - smoothstep(half, half + r.bank * 1.6, river.distance));
                    }
                }
                for (const l of spec.lakes || []) {
                    const c = Math.cos(l.angle || 0);
                    const s = Math.sin(l.angle || 0);
                    const lx = ((x - l.x) * c - (z - l.z) * s) / l.rx;
                    const lz = ((x - l.x) * s + (z - l.z) * c) / l.rz;
                    const wobble = 1 + 0.12 * this.noise.value(x / 70 + l.x, z / 70);
                    const d = Math.hypot(lx, lz) * wobble;
                    if (d > 1.6) continue;
                    const floor = this.waterLevel - l.depth;
                    const shelf = this.waterLevel - 0.6;
                    const target = d < 1
                        ? floor + (shelf - floor) * smoothstep(0.7, 1.0, d)
                        : shelf + (h - shelf) * smoothstep(1.0, 1.3, d);
                    h = Math.min(h, target);
                    w = Math.max(w, 1 - smoothstep(1.0, 1.4, d));
                }
                heights[i] = h;
                wet[i] = w;
            }
        }

        // Earth banks (hedgerow banks, spawn screens, hull-down berms).
        // Indexed, since a hedgerow map has thousands of short banks.
        const berms = spec.berms || [];
        const widest = berms.reduce((w, b) => Math.max(w, b.w ?? 9), 0);
        const bermIndex = new SegmentIndex(48, widest + 1);
        for (const b of berms) bermIndex.addLine([[b.ax, b.az], [b.bx, b.bz]], b);
        for (let i = 0; i < count; i++) {
            const x = xs(i);
            const z = zs(i);
            const list = bermIndex.cells.get(Math.floor(x / 48) * 65536 + Math.floor(z / 48));
            if (!list) continue;
            let raise = 0;
            let flat = 0;
            for (const seg of list) {
                const b = seg.data;
                const dx = b.bx - b.ax;
                const dz = b.bz - b.az;
                const len2 = dx * dx + dz * dz || 1;
                const t = Math.max(0, Math.min(1, ((x - b.ax) * dx + (z - b.az) * dz) / len2));
                const d = Math.hypot(x - (b.ax + dx * t), z - (b.az + dz * t));
                const w = b.w ?? 9;
                if (d >= w) continue;
                // Overlapping banks join rather than stack.
                raise = Math.max(raise, b.h * Math.cos(Math.min(1, d / w) * Math.PI / 2) ** 2 * (1 + 0.1 * this.noise.value(x / 4, z / 4)));
                flat = Math.max(flat, 0.3 * (1 - d / w));
            }
            heights[i] += raise;
            settled[i] = Math.max(settled[i], flat);
        }

        this.heights = heights;
        this.masks = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
            this.masks[i * 4] = soft[i] * (1 - settled[i]);
            this.masks[i * 4 + 1] = wet[i];
            this.masks[i * 4 + 2] = rock[i] * (1 - settled[i]);
            this.masks[i * 4 + 3] = settled[i];
        }
    }

    // --- Queries ------------------------------------------------------

    getHeightAt(x, z) {
        const fx = (x + this.half) / this.cell;
        const fz = (z + this.half) / this.cell;
        const S = this.segments;
        const ix = Math.min(S - 1, Math.max(0, Math.floor(fx)));
        const iz = Math.min(S - 1, Math.max(0, Math.floor(fz)));
        const u = Math.min(1, Math.max(0, fx - ix));
        const v = Math.min(1, Math.max(0, fz - iz));
        const s = this.stride;
        const h00 = this.heights[iz * s + ix];
        const h10 = this.heights[iz * s + ix + 1];
        const h01 = this.heights[(iz + 1) * s + ix];
        const h11 = this.heights[(iz + 1) * s + ix + 1];
        if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
        return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    }

    vertexIndex(x, z) {
        const ix = Math.min(this.segments, Math.max(0, Math.round((x + this.half) / this.cell)));
        const iz = Math.min(this.segments, Math.max(0, Math.round((z + this.half) / this.cell)));
        return iz * this.stride + ix;
    }

    getMasks(x, z) {
        const i = this.vertexIndex(x, z) * 4;
        return { dune: this.masks[i], wadi: this.masks[i + 1], rock: this.masks[i + 2], settled: this.masks[i + 3] };
    }

    slopeAt(x, z) {
        const e = 2;
        const dx = this.getHeightAt(x + e, z) - this.getHeightAt(x - e, z);
        const dz = this.getHeightAt(x, z + e) - this.getHeightAt(x, z - e);
        return Math.hypot(dx, dz) / (2 * e);
    }

    groundAt(x, z) {
        return this.spec.ground ? this.spec.ground(x, z, this.getMasks(x, z), this) : "dirt";
    }

    // Colour for the minimap, from the ground colours.
    mapColour(x, z) {
        if (!this.colours) return [150, 150, 140];
        const i = this.vertexIndex(x, z) * 3;
        if (this.waterDepthAt(x, z) > 0.2) {
            const deep = Math.min(1, this.waterDepthAt(x, z) / 3);
            const w = this.spec.waterColour ?? [70, 96, 104];
            return [w[0] * (1 - deep * 0.3), w[1] * (1 - deep * 0.3), w[2] * (1 - deep * 0.2)];
        }
        return [this.colours[i] * 235, this.colours[i + 1] * 235, this.colours[i + 2] * 235];
    }

    // --- Mesh ---------------------------------------------------------

    buildMesh() {
        const n = this.stride;
        const count = n * n;
        const positions = new Float32Array(count * 3);
        const uvs = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
            const x = -this.half + (i % n) * this.cell;
            const z = -this.half + Math.floor(i / n) * this.cell;
            positions[i * 3] = x;
            positions[i * 3 + 1] = this.heights[i];
            positions[i * 3 + 2] = z;
            uvs[i * 2] = x / 7;
            uvs[i * 2 + 1] = z / 7;
        }
        const S = this.segments;
        const indices = new Uint32Array(S * S * 6);
        let k = 0;
        for (let iz = 0; iz < S; iz++) {
            for (let ix = 0; ix < S; ix++) {
                const a = iz * n + ix;
                const b = a + 1;
                const c = a + n;
                const d = c + 1;
                indices[k++] = a; indices[k++] = c; indices[k++] = b;
                indices[k++] = b; indices[k++] = c; indices[k++] = d;
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
        geometry.setIndex(new THREE.BufferAttribute(indices, 1));
        geometry.computeVertexNormals();

        const colours = new Float32Array(count * 3);
        const normals = geometry.attributes.normal;
        const c = new THREE.Color();
        for (let i = 0; i < count; i++) {
            const x = -this.half + (i % n) * this.cell;
            const z = -this.half + Math.floor(i / n) * this.cell;
            const info = {
                height: this.heights[i],
                soft: this.masks[i * 4],
                wet: this.masks[i * 4 + 1],
                rock: this.masks[i * 4 + 2],
                settled: this.masks[i * 4 + 3],
                ny: normals.getY(i),
                depth: this.waterLevel === null ? -99 : this.waterLevel - this.heights[i]
            };
            this.spec.colour(x, z, info, c, this.noise);
            const shade = 1 + 0.06 * this.noise.value(x / 14, z / 14);
            colours[i * 3] = c.r * shade;
            colours[i * 3 + 1] = c.g * shade;
            colours[i * 3 + 2] = c.b * shade;
        }
        this.colours = colours;
        geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
        geometry.computeBoundingSphere();

        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            vertexColors: true,
            map: makeGroundGrain(this.spec.grainSeed || 9),
            roughness: 1,
            metalness: 0
        }));
        mesh.receiveShadow = true;
        return mesh;
    }
}

function blur(src, n, radius) {
    // Two passes of a box blur, along x then z.
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    for (let iz = 0; iz < n; iz++) {
        let sum = 0;
        let cnt = 0;
        for (let ix = -radius; ix < n + radius; ix++) {
            const add = ix + radius;
            if (add < n) { sum += src[iz * n + add]; cnt++; }
            const drop = ix - radius - 1;
            if (drop >= 0) { sum -= src[iz * n + drop]; cnt--; }
            if (ix >= 0 && ix < n) tmp[iz * n + ix] = sum / cnt;
        }
    }
    for (let ix = 0; ix < n; ix++) {
        let sum = 0;
        let cnt = 0;
        for (let iz = -radius; iz < n + radius; iz++) {
            const add = iz + radius;
            if (add < n) { sum += tmp[add * n + ix]; cnt++; }
            const drop = iz - radius - 1;
            if (drop >= 0) { sum -= tmp[drop * n + ix]; cnt--; }
            if (iz >= 0 && iz < n) out[iz * n + ix] = sum / cnt;
        }
    }
    return out;
}

function sampleGrid(grid, n, half, cell, x, z) {
    const fx = Math.min(n - 1.001, Math.max(0, (x + half) / cell));
    const fz = Math.min(n - 1.001, Math.max(0, (z + half) / cell));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const a = grid[iz * n + ix];
    const b = grid[iz * n + ix + 1];
    const c = grid[(iz + 1) * n + ix];
    const d = grid[(iz + 1) * n + ix + 1];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

// Neutral fine grain that multiplies the vertex colours.
export function makeGroundGrain(seed) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    if (!canvas || !canvas.getContext) return null;
    const size = 512;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx || !ctx.createImageData) return null;
    const image = ctx.createImageData(size, size);
    if (!image || !image.data) return null;
    let state = seed * 7919 + 1;
    const random = () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
    for (let i = 0; i < size * size; i++) {
        const v = 226 + random() * 29;
        image.data[i * 4] = v;
        image.data[i * 4 + 1] = v;
        image.data[i * 4 + 2] = v;
        image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    for (let i = 0; i < 700; i++) {
        const x = random() * size;
        const y = random() * size;
        const r = 0.6 + random() * 2.4;
        const tone = 150 + random() * 90;
        ctx.fillStyle = `rgba(${tone},${tone},${tone},${0.25 + random() * 0.35})`;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.5 + random() * 0.5), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
}
