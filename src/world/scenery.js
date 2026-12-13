import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeNoise } from "./noise.js";
import { makeGroundGrain } from "./MapTerrain.js";

// Pieces of landscape shared by the newer maps: road surfaces laid on the
// terrain, railway track, the water surface and a ring of distant hills.

const BOX = new THREE.BoxGeometry(1, 1, 1);

// A road surface along a polyline, draped on the ground.
// style: { colour, edge, centre, width, wear, lift }
export function roadMesh(terrain, points, style) {
    const half = style.width / 2;
    const offsets = [-half - 0.6, -half, -half * 0.45, 0, half * 0.45, half, half + 0.6];
    const noise = makeNoise(style.seed || 77);
    const base = new THREE.Color(style.colour);
    const edge = new THREE.Color(style.edge ?? style.colour);
    const wear = new THREE.Color(style.wear ?? style.colour);
    const positions = [];
    const colours = [];
    const indices = [];
    let row = 0;
    let along = 0;
    for (let i = 0; i < points.length; i++) {
        const [x, z] = points[i];
        const [px, pz] = points[Math.max(0, i - 1)];
        const [nx2, nz2] = points[Math.min(points.length - 1, i + 1)];
        const dx = nx2 - px;
        const dz = nz2 - pz;
        const len = Math.hypot(dx, dz) || 1;
        const nx = dz / len;
        const nz = -dx / len;
        if (i > 0) along += Math.hypot(x - px, z - pz);
        const patch = Math.max(0, noise.fbm(along / 30, 0.5, 3) * 1.4);
        for (const o of offsets) {
            const vx = x + nx * o;
            const vz = z + nz * o;
            positions.push(vx, terrain.getHeightAt(vx, vz) + (style.lift ?? 0.06), vz);
            const c = base.clone();
            const outer = Math.abs(o) > half - 0.01;
            if (outer) c.copy(edge);
            // Wheel ruts or worn lanes.
            if (Math.abs(Math.abs(o) - half * 0.45) < 0.01) c.lerp(wear, 0.5);
            if (style.centre && o === 0 && Math.floor(along / 10) % 2 === 0) c.set(style.centre);
            c.lerp(edge, Math.min(0.7, patch * 0.4));
            colours.push(c.r, c.g, c.b);
        }
        if (row > 0) {
            const n = offsets.length;
            const a0 = (row - 1) * n;
            const b0 = row * n;
            for (let k = 0; k < n - 1; k++) indices.push(a0 + k, b0 + k, a0 + k + 1, a0 + k + 1, b0 + k, b0 + k + 1);
        }
        row++;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    const uvs = [];
    for (let i = 0; i < positions.length / 3; i++) uvs.push(positions[i * 3] / 6, positions[i * 3 + 2] / 6);
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: makeGroundGrain(style.seed || 5),
        roughness: style.roughness ?? 0.95,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
    }));
    mesh.receiveShadow = true;
    return mesh;
}

// Railway track: sleepers and two rails along a polyline.
export function railTrack(terrain, points, batches, { sleeper = 0x4a3a2c, rail = 0x5a5248 } = {}) {
    const wood = new THREE.Color(sleeper);
    const steel = new THREE.Color(rail);
    let carry = 0;
    for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1];
        const [bx, bz] = points[i];
        const length = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        for (let d = carry; d < length; d += 0.75) {
            const t = d / length;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const g = terrain.getHeightAt(x, z);
            batches.trunks.add(BOX, place(x, g + 0.12, z, 2.5, 0.16, 0.24, yaw), wood.clone().multiplyScalar(0.85 + ((d * 7) % 1) * 0.3));
            carry = d + 0.75 - length;
        }
        // Rails in short pieces so they follow the ground.
        const pieces = Math.max(1, Math.ceil(length / 4));
        for (let p = 0; p < pieces; p++) {
            const t = (p + 0.5) / pieces;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const g = terrain.getHeightAt(x, z);
            const pitch = -Math.atan2(terrain.getHeightAt(bx, bz) - terrain.getHeightAt(ax, az), length);
            for (const side of [-0.72, 0.72]) {
                const rx = x + Math.cos(yaw) * side;
                const rz = z - Math.sin(yaw) * side;
                batches.trim.add(BOX, place(rx, g + 0.3, rz, 0.08, 0.14, length / pieces + 0.05, yaw, pitch), steel);
            }
        }
    }
}

// The water surface: one flat sheet at the water line. Rivers and lakes
// are simply where the ground dips below it.
export function waterSurface(terrain, { colour = 0x3f5a5a, deep = 0x24383c, opacity = 0.86 } = {}) {
    const size = terrain.extent;
    const segments = 160;
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    const colours = [];
    const shallow = new THREE.Color(colour);
    const dark = new THREE.Color(deep);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const z = position.getZ(i);
        const depth = terrain.waterLevel - terrain.getHeightAt(x, z);
        c.copy(shallow).lerp(dark, Math.min(1, Math.max(0, depth / 3)));
        colours.push(c.r, c.g, c.b);
    }
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity,
        roughness: 0.12,
        metalness: 0.25,
        depthWrite: false
    }));
    mesh.position.y = terrain.waterLevel;
    mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    return mesh;
}

// A ring of distant hills or mountains fading into the haze.
// rings: [{ radius, base, height, tone, haze, jag }]
export function horizon(scene, hazeColour, rings, seed = 7) {
    const noise = makeNoise(seed);
    for (const [ringIndex, ring] of rings.entries()) {
        const steps = 720;
        const positions = [];
        const colours = [];
        const indices = [];
        const base = new THREE.Color(ring.tone).lerp(new THREE.Color(hazeColour), ring.haze);
        const top = base.clone().multiplyScalar(ring.dark ?? 0.94);
        const foot = base.clone().lerp(new THREE.Color(hazeColour), 0.5);
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const x = Math.sin(a) * ring.radius;
            const z = Math.cos(a) * ring.radius;
            const u = i / steps * 40 + ringIndex * 100;
            const rolling = noise.fbm(u * 0.4, ringIndex * 3.1, 4) * 0.5 + 0.5;
            const jag = noise.ridged(u, ringIndex * 7.7, 5);
            let h = ring.base + ring.height * (rolling * (1 - (ring.jag ?? 0)) + jag * (ring.jag ?? 0));
            if (ring.peak) {
                // One tall cone (a volcano) at a given bearing.
                const da = Math.atan2(Math.sin(a - ring.peak.bearing), Math.cos(a - ring.peak.bearing));
                h = Math.max(h, ring.peak.height * Math.max(0, 1 - Math.abs(da) / ring.peak.width) ** 1.3 *
                    (Math.abs(da) < ring.peak.width * 0.08 ? 0.93 : 1));
            }
            positions.push(x, -200, z, x, h, z);
            colours.push(foot.r, foot.g, foot.b, top.r, top.g, top.b);
            if (i < steps) {
                const k = i * 2;
                indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
        geometry.setIndex(indices);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
        mesh.renderOrder = -1;
        scene.add(mesh);
    }
}

// Red and white posts along the edge of the battle area.
export function boundaryPosts(world, step = 20) {
    const a = world.playArea;
    const red = new THREE.Color(0xa8322a);
    const white = new THREE.Color(0xe6e0d2);
    const stake = (x, z) => {
        if ((world.waterDepthAt?.(x, z) ?? 0) > 0) return;
        const g = world.terrain.getHeightAt(x, z);
        const lean = (world.random() - 0.5) * 0.08;
        for (let i = 0; i < 4; i++) {
            world.batches.trim.add(BOX, place(x, g + 0.25 + i * 0.4, z, 0.14, 0.42, 0.14, 0, lean), i % 2 === 0 ? white : red);
        }
    };
    for (let x = a.minX; x <= a.maxX; x += step) { stake(x, a.minZ); stake(x, a.maxZ); }
    for (let z = a.minZ + step; z < a.maxZ; z += step) { stake(a.minX, z); stake(a.maxX, z); }
}
