import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeBox, makeCircle } from "../systems/Collision.js";

// Low, flat-roofed desert buildings of plastered mud brick and stone:
// parapets, protruding roof beams, small windows, painted doors, outside
// stairs to the roof, walled yards, a village mosque and a domed tomb.

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 8);
const DOME = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);

const WALL_COLOURS = [0xe8e1cf, 0xdcd1b8, 0xd2bf98, 0xc6a77b, 0xb99a70, 0xe3d7bd];
const DOOR_COLOURS = [0x3f6f8c, 0x4c7a5c, 0x6b4a2e, 0x7a5a36, 0x5b7f9a, 0x8a3d2c];
const DARK = new THREE.Color(0x221d19);
const BEAM = new THREE.Color(0x5e4630);

export class BuildingKit {
    constructor(terrain, random, walls, trim, colliders) {
        this.terrain = terrain;
        this.random = random;
        this.walls = walls;
        this.trim = trim;
        this.colliders = colliders;
        this.footprints = [];
    }

    pick(list) {
        return list[Math.floor(this.random() * list.length)];
    }

    range(a, b) {
        return a + this.random() * (b - a);
    }

    // Free if no existing footprint overlaps a circle of radius r.
    isFree(x, z, r) {
        return this.footprints.every(f => Math.hypot(f.x - x, f.z - z) > f.r + r);
    }

    reserve(x, z, r) {
        this.footprints.push({ x, z, r });
    }

    lowestGround(x, z, halfW, halfD, yaw) {
        let lowest = Infinity;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        for (const [lx, lz] of [[-halfW, -halfD], [halfW, -halfD], [-halfW, halfD], [halfW, halfD], [0, 0]]) {
            const wx = x + lx * c + lz * s;
            const wz = z - lx * s + lz * c;
            lowest = Math.min(lowest, this.terrain.getHeightAt(wx, wz));
        }
        return lowest;
    }

    // Returns a function that places a part given in the building's own
    // frame (x right, y up from the ground, z towards the front).
    frame(x, ground, z, yaw) {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        return (batch, geometry, colour, lx, ly, lz, sx, sy, sz, extraYaw = 0, pitch = 0) => {
            batch.add(
                geometry,
                place(x + lx * c + lz * s, ground + ly, z - lx * s + lz * c, sx, sy, sz, yaw + extraYaw, pitch),
                colour
            );
        };
    }

    wallColour() {
        const c = new THREE.Color(this.pick(WALL_COLOURS));
        const shade = 0.92 + this.random() * 0.1;
        return c.multiplyScalar(shade);
    }

    // Windows, shutters and beam ends on one face of a box.
    // face: 0 front (+z), 1 back, 2 right (+x), 3 left.
    decorateFace(put, face, w, d, y0, h, doorColour, withDoor) {
        const along = face < 2 ? w : d;
        const out = (face < 2 ? d : w) / 2 + 0.03;
        const sign = face === 0 || face === 2 ? 1 : -1;
        const yaw = face < 2 ? 0 : Math.PI / 2;

        const at = (t, y, sx, sy, depth, colour, batch = this.trim) => {
            if (face < 2) put(batch, UNIT_BOX, colour, t, y, sign * out, sx, sy, depth);
            else put(batch, UNIT_BOX, colour, sign * out, y, t, sx, sy, depth, yaw);
        };

        const slots = Math.max(1, Math.floor(along / 3.1));
        const doorSlot = withDoor ? Math.floor(this.random() * slots) : -1;

        for (let i = 0; i < slots; i++) {
            const t = -along / 2 + along * (i + 0.5) / slots;
            if (i === doorSlot) {
                const doorWidth = this.range(1.0, 1.4);
                at(t, y0 + 1.05, doorWidth, 2.1, 0.1, doorColour);
                // Lintel beam over the door.
                at(t, y0 + 2.25, doorWidth + 0.5, 0.16, 0.14, BEAM);
                continue;
            }
            if (this.random() < 0.15) continue;
            const wy = y0 + Math.min(h - 0.9, 1.7);
            at(t, wy, 0.75, 0.85, 0.08, DARK);
            // Wooden frame or shutters.
            if (this.random() < 0.5) {
                at(t - 0.55, wy, 0.32, 0.9, 0.1, doorColour);
                at(t + 0.55, wy, 0.32, 0.9, 0.1, doorColour);
            } else {
                at(t, wy - 0.5, 0.95, 0.1, 0.14, BEAM);
            }
        }

        // Ends of the roof beams sticking out under the parapet.
        if (face < 2 && this.random() < 0.7) {
            const count = Math.floor(along / 0.75);
            for (let i = 0; i < count; i++) {
                const t = -along / 2 + 0.4 + i * 0.75;
                put(this.trim, UNIT_CYLINDER, BEAM, t, y0 + h - 0.32, sign * (out + 0.2),
                    0.07, 0.45, 0.07, 0, Math.PI / 2);
            }
        }
    }

    parapet(put, colour, w, d, top, height = 0.45) {
        const t = 0.22;
        put(this.walls, UNIT_BOX, colour, 0, top + height / 2, d / 2 - t / 2, w, height, t);
        put(this.walls, UNIT_BOX, colour, 0, top + height / 2, -d / 2 + t / 2, w, height, t);
        put(this.walls, UNIT_BOX, colour, w / 2 - t / 2, top + height / 2, 0, t, height, d - 2 * t);
        put(this.walls, UNIT_BOX, colour, -w / 2 + t / 2, top + height / 2, 0, t, height, d - 2 * t);
    }

    house(x, z, yaw, options = {}) {
        const w = options.w ?? this.range(6.5, 11);
        const d = options.d ?? this.range(6, 10);
        const h = this.range(2.9, 3.6);
        const ground = this.lowestGround(x, z, w / 2 + 1, d / 2 + 1, yaw);
        const put = this.frame(x, ground, z, yaw);

        const colour = this.wallColour();
        const plinth = colour.clone().multiplyScalar(0.8);
        const doorColour = new THREE.Color(this.pick(DOOR_COLOURS));

        // Body sunk into the ground so slopes never show a gap.
        put(this.walls, UNIT_BOX, colour, 0, (h - 2) / 2, 0, w, h + 2, d);
        put(this.walls, UNIT_BOX, plinth, 0, (0.55 - 2) / 2, 0, w + 0.08, 2.55, d + 0.08);

        if (this.random() < 0.8) {
            this.parapet(put, colour, w, d, h);
        } else {
            put(this.walls, UNIT_BOX, plinth, 0, h + 0.08, 0, w + 0.25, 0.16, d + 0.25);
        }

        for (let face = 0; face < 4; face++) {
            this.decorateFace(put, face, w, d, 0, h, doorColour, face === 0);
        }

        let top = h + 0.45;

        // Upper room on part of the roof.
        if (options.upper ?? this.random() < 0.22) {
            const w2 = w * this.range(0.45, 0.6);
            const d2 = d * this.range(0.5, 0.65);
            const ox = (w - w2) / 2 * (this.random() < 0.5 ? -1 : 1);
            const oz = -(d - d2) / 2;
            const h2 = this.range(2.6, 2.9);
            const putUpper = this.frame(
                x + ox * Math.cos(yaw) + oz * Math.sin(yaw),
                ground + h,
                z - ox * Math.sin(yaw) + oz * Math.cos(yaw),
                yaw
            );
            putUpper(this.walls, UNIT_BOX, colour, 0, h2 / 2, 0, w2, h2, d2);
            this.parapet(putUpper, colour, w2, d2, h2, 0.35);
            for (let face = 0; face < 4; face++) {
                this.decorateFace(putUpper, face, w2, d2, 0, h2, doorColour, face === 0);
            }
            top = h + h2 + 0.35;
        }

        // Outside stairs up the right side to the roof.
        let stairs = false;
        if (this.random() < 0.3 && d > h + 0.8) {
            stairs = true;
            const steps = Math.ceil(h / 0.3);
            const run = (d - 0.8) / steps;
            for (let i = 0; i < steps; i++) {
                const sh = (i + 1) * 0.3;
                put(this.walls, UNIT_BOX, colour, w / 2 + 0.5, (sh - 1) / 2, d / 2 - 0.4 - i * run,
                    1.0, sh + 1, run + 0.02);
            }
        }

        // Water tank or clay jars on the roof.
        if (this.random() < 0.3) {
            put(this.trim, UNIT_CYLINDER, new THREE.Color(0x8b8a83),
                -w / 4, h + 0.55, -d / 4, 0.55, 1.1, 0.55);
        }

        // Walled yard in front.
        if (options.yard ?? this.random() < 0.35) {
            const depth = this.range(3.5, 5);
            const wallHeight = 2.1;
            const gate = this.range(-w / 4, w / 4);
            const segments = [
                [-w / 2, d / 2, -w / 2, d / 2 + depth],
                [w / 2, d / 2, w / 2, d / 2 + depth],
                [-w / 2, d / 2 + depth, gate - 1.5, d / 2 + depth],
                [gate + 1.5, d / 2 + depth, w / 2, d / 2 + depth]
            ];
            for (const s of segments) this.yardWall(x, ground, z, yaw, s, wallHeight, colour);
        }

        this.colliders.push(makeBox(x, z, w + 0.2 + (stairs ? 2.2 : 0), d + 0.2, yaw,
            ground - 2, ground + top + 0.3, true));
        // makeBox centres the box on (x, z); shift is small enough to ignore.

        return { ground, w, d, h };
    }

    yardWall(x, ground, z, yaw, [ax, az, bx, bz], height, colour) {
        const length = Math.hypot(bx - ax, bz - az);
        if (length < 0.5) return;
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const angle = Math.atan2(bx - ax, bz - az);
        const put = this.frame(x, ground, z, yaw);
        put(this.walls, UNIT_BOX, colour, mx, (height - 2) / 2, mz, 0.4, height + 2, length, angle);
        put(this.walls, UNIT_BOX, colour.clone().multiplyScalar(0.9), mx, height + 0.06, mz, 0.5, 0.12, length + 0.1, angle);

        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const wx = x + mx * c + mz * s;
        const wz = z - mx * s + mz * c;
        this.colliders.push(makeBox(wx, wz, 0.4, length, yaw + angle, ground - 2, ground + height + 0.1, true));
    }

    // Abandoned house: walls of uneven height, no roof.
    ruin(x, z, yaw) {
        const w = this.range(6, 10);
        const d = this.range(5.5, 9);
        const ground = this.lowestGround(x, z, w / 2, d / 2, yaw);
        const put = this.frame(x, ground, z, yaw);
        const colour = this.wallColour().multiplyScalar(0.9);
        const t = 0.45;

        const sides = [
            { lx: 0, lz: d / 2, len: w, rot: 0 },
            { lx: 0, lz: -d / 2, len: w, rot: 0 },
            { lx: w / 2, lz: 0, len: d, rot: Math.PI / 2 },
            { lx: -w / 2, lz: 0, len: d, rot: Math.PI / 2 }
        ];

        const c = Math.cos(yaw);
        const s = Math.sin(yaw);

        for (const side of sides) {
            if (this.random() < 0.2) continue;
            const pieces = 3 + Math.floor(this.random() * 3);
            const pieceLength = side.len / pieces;
            for (let i = 0; i < pieces; i++) {
                if (this.random() < 0.18) continue;
                const along = -side.len / 2 + pieceLength * (i + 0.5);
                const height = this.range(0.6, 3.2);
                const px = side.lx + (side.rot ? 0 : along);
                const pz = side.lz + (side.rot ? along : 0);
                put(this.walls, UNIT_BOX, colour, px, (height - 1.5) / 2, pz,
                    pieceLength + 0.02, height + 1.5, t, side.rot);

                if (height > 1.2) {
                    this.colliders.push(makeBox(x + px * c + pz * s, z - px * s + pz * c,
                        pieceLength, t, yaw + side.rot, ground - 2, ground + height, true));
                }
            }
        }

        return { ground, w, d };
    }

    mosque(x, z, yaw) {
        const w = 13;
        const d = 13;
        const h = 5.4;
        const ground = this.lowestGround(x, z, w / 2 + 2, d / 2 + 2, yaw);
        const put = this.frame(x, ground, z, yaw);
        const white = new THREE.Color(0xeeeae0);
        const plinth = white.clone().multiplyScalar(0.78);
        const door = new THREE.Color(0x3f6a52);

        put(this.walls, UNIT_BOX, white, 0, (h - 2) / 2, 0, w, h + 2, d);
        put(this.walls, UNIT_BOX, plinth, 0, (0.6 - 2) / 2, 0, w + 0.1, 2.6, d + 0.1);
        this.parapet(put, white, w, d, h, 0.6);

        // Tall arched windows (shown as tall dark slots with a round head).
        for (let face = 0; face < 4; face++) {
            const sign = face === 0 || face === 2 ? 1 : -1;
            for (let i = -1; i <= 1; i++) {
                const t = i * 3.6;
                const isDoor = face === 0 && i === 0;
                const height = isDoor ? 3.0 : 2.0;
                const y = isDoor ? 1.5 : 2.9;
                const colour = isDoor ? door : DARK;
                if (face < 2) {
                    put(this.trim, UNIT_BOX, colour, t, y, sign * (d / 2 + 0.03), 1.2, height, 0.08);
                    put(this.trim, UNIT_CYLINDER, colour, t, y + height / 2, sign * (d / 2 + 0.03), 0.6, 0.08, 0.6, 0, Math.PI / 2);
                } else {
                    put(this.trim, UNIT_BOX, colour, sign * (w / 2 + 0.03), y, t, 1.2, height, 0.08, Math.PI / 2);
                    put(this.trim, UNIT_CYLINDER, colour, sign * (w / 2 + 0.03), y + height / 2, t, 0.6, 0.08, 0.6, Math.PI / 2, Math.PI / 2);
                }
            }
        }

        // Drum and dome.
        put(this.walls, UNIT_CYLINDER, white, 0, h + 0.7, 0, 4.4, 1.4, 4.4);
        put(this.walls, DOME, white, 0, h + 1.4, 0, 4.3, 3.8, 4.3);
        put(this.trim, UNIT_CYLINDER, new THREE.Color(0x9a8a5a), 0, h + 5.6, 0, 0.08, 1.2, 0.08);

        // Minaret on the front left corner.
        const mx = -w / 2 - 1.2;
        const mz = d / 2 - 1.2;
        put(this.walls, UNIT_BOX, white, mx, (11 - 2) / 2, mz, 2.6, 13, 2.6);
        put(this.walls, UNIT_CYLINDER, white, mx, 11 + 0.2, mz, 1.75, 0.4, 1.75);
        put(this.walls, UNIT_CYLINDER, white, mx, 11 + 2.2, mz, 1.05, 4, 1.05);
        put(this.walls, UNIT_CYLINDER, white, mx, 15.35, mz, 1.45, 0.3, 1.45);
        put(this.walls, UNIT_CYLINDER, white, mx, 16.4, mz, 0.85, 2, 0.85);
        put(this.walls, DOME, white, mx, 17.4, mz, 0.85, 1.4, 0.85);
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2;
            put(this.trim, UNIT_BOX, DARK, mx + Math.sin(a) * 1.06, 13.6, mz + Math.cos(a) * 1.06, 0.4, 1.1, 0.06, a);
        }

        this.colliders.push(makeBox(x, z, w + 0.2, d + 0.2, yaw, ground - 2, ground + h + 5.5, true));
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        this.colliders.push(makeCircle(x + mx * c + mz * s, z - mx * s + mz * c, 1.9, ground - 2, ground + 18.5, true));
    }

    // Small domed tomb, the kind found on hilltops and at village edges.
    tomb(x, z, yaw) {
        const size = 5.2;
        const h = 3.6;
        const ground = this.lowestGround(x, z, size / 2, size / 2, yaw);
        const put = this.frame(x, ground, z, yaw);
        const white = new THREE.Color(0xf0ece2);

        put(this.walls, UNIT_BOX, white, 0, (h - 2) / 2, 0, size, h + 2, size);
        this.parapet(put, white, size, size, h, 0.4);
        put(this.walls, UNIT_CYLINDER, white, 0, h + 0.35, 0, 2.2, 0.7, 2.2);
        put(this.walls, DOME, white, 0, h + 0.7, 0, 2.2, 2.4, 2.2);
        put(this.trim, UNIT_BOX, new THREE.Color(0x3f6a52), 0, 1.0, size / 2 + 0.03, 1.0, 2.0, 0.08);
        put(this.trim, UNIT_CYLINDER, new THREE.Color(0x3f6a52), 0, 2.0, size / 2 + 0.03, 0.5, 0.08, 0.5, 0, Math.PI / 2);

        this.colliders.push(makeBox(x, z, size + 0.2, size + 0.2, yaw, ground - 2, ground + h + 3.2, true));
    }
}
