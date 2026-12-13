import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeBox, makeCircle } from "../systems/Collision.js";
import { FARM, RUINS, OBJECTIVES } from "./layout.js";

// Cover for the fight between the three capture points: a walled farm
// at A, the village at B, ruins at C, and stone walls, rock outcrops,
// burnt-out wrecks, sandbags and tank traps in between.

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 10);
const SANDBAG = new THREE.CapsuleGeometry(0.22, 0.45, 2, 6).rotateZ(Math.PI / 2);

const STONE = [0xa58b6b, 0x9a7f60, 0xb39878, 0x8e7458];
const BURNT = new THREE.Color(0x2b2724);
const RUST = new THREE.Color(0x553a28);
const SAND_BAG = new THREE.Color(0xb7a27c);
const STRAW = new THREE.Color(0xc9ab5e);
const CONCRETE = new THREE.Color(0xa49e92);
const WOOD = new THREE.Color(0x6a5139);

export class Battlefield {
    constructor(world, kit, vegetation) {
        this.world = world;
        this.terrain = world.terrain;
        this.kit = kit;
        this.veg = vegetation;
        this.random = world.random;
        this.walls = world.batches.walls;
        this.trim = world.batches.trim;
        this.rocks = world.batches.rocks;
        this.colliders = world.colliders;
    }

    build() {
        this.farm();
        this.ruinsExtras();
        this.sandbagPositions();
        this.fieldWalls();
        this.outcrops();
        this.wrecks();
        this.tankTraps();
    }

    range(a, b) {
        return a + this.random() * (b - a);
    }

    ground(x, z) {
        return this.terrain.getHeightAt(x, z);
    }

    // A dry-stone or plaster wall between two world points, split into
    // short pieces so it follows the ground.
    wall(ax, az, bx, bz, height, colour, thickness = 0.6, gapChance = 0) {
        const length = Math.hypot(bx - ax, bz - az);
        const pieces = Math.max(1, Math.round(length / 4));
        const yaw = Math.atan2(bx - ax, bz - az);
        for (let i = 0; i < pieces; i++) {
            if (this.random() < gapChance) continue;
            const t = (i + 0.5) / pieces;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const g = Math.min(this.ground(x - Math.sin(yaw) * length / pieces / 2, z - Math.cos(yaw) * length / pieces / 2),
                this.ground(x + Math.sin(yaw) * length / pieces / 2, z + Math.cos(yaw) * length / pieces / 2));
            const h = height * this.range(0.85, 1.1);
            const tone = colour.clone().multiplyScalar(this.range(0.9, 1.05));
            this.walls.add(BOX, place(x, g + (h - 1) / 2, z, thickness, h + 1, length / pieces + 0.05, yaw), tone);
            this.trim.add(BOX, place(x, g + h + 0.05, z, thickness + 0.12, 0.12, length / pieces + 0.1, yaw),
                tone.clone().multiplyScalar(0.85));
            this.colliders.push(makeBox(x, z, thickness, length / pieces, yaw, g - 1, g + h + 0.1, true));
        }
    }

    // --- A: the farm ---------------------------------------------------

    farm() {
        const { x, z } = FARM;
        const yaw = 0.3;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const toWorld = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
        const colour = new THREE.Color(0xcdb894);

        // Outer compound wall, 48 x 38 m, with a gate in every side.
        const hw = 24;
        const hd = 19;
        const sides = [
            [[-hw, hd], [hw, hd]],
            [[hw, -hd], [-hw, -hd]],
            [[hw, hd], [hw, -hd]],
            [[-hw, -hd], [-hw, hd]]
        ];
        for (const [[ax, az], [bx, bz]] of sides) {
            // Leave a 9 m gate in the middle.
            const mx = (ax + bx) / 2;
            const mz = (az + bz) / 2;
            const len = Math.hypot(bx - ax, bz - az);
            const ux = (bx - ax) / len;
            const uz = (bz - az) / len;
            const gate = 4.5;
            const p1 = toWorld(ax, az);
            const g1 = toWorld(mx - ux * gate, mz - uz * gate);
            const g2 = toWorld(mx + ux * gate, mz + uz * gate);
            const p2 = toWorld(bx, bz);
            this.wall(p1[0], p1[1], g1[0], g1[1], 2.4, colour, 0.5);
            this.wall(g2[0], g2[1], p2[0], p2[1], 2.4, colour, 0.5);
        }

        // Farmhouses in two corners and a long barn along the north wall.
        const kit = this.kit;
        let [hx, hz] = toWorld(-15, -10);
        kit.house(hx, hz, yaw, { w: 10, d: 8, yard: false });
        [hx, hz] = toWorld(15, 9);
        kit.house(hx, hz, yaw + Math.PI, { w: 9, d: 8, yard: false });
        this.barn(...toWorld(-8, 13), yaw);

        // Hay stacks and a water trough in the yard.
        for (const [lx, lz] of [[4, -6], [7, -9], [10, -5], [-2, 4]]) {
            const [px, pz] = toWorld(lx, lz);
            const g = this.ground(px, pz);
            const r = this.range(1.2, 1.6);
            this.trim.add(CYLINDER, place(px, g + 0.9, pz, r, 1.8, r), STRAW.clone().multiplyScalar(this.range(0.85, 1)));
            this.colliders.push(makeCircle(px, pz, r, g - 1, g + 1.8, true));
        }

        // Irrigated fields with low stone walls outside the compound.
        const stone = new THREE.Color(STONE[1]);
        for (const lz of [-34, -48]) {
            const a = toWorld(-40, lz);
            const b = toWorld(40, lz);
            this.wall(a[0], a[1], b[0], b[1], 1.7, stone, 0.8, 0.18);
        }
        for (const lx of [-40, 40]) {
            const a = toWorld(lx, -55);
            const b = toWorld(lx, 30);
            this.wall(a[0], a[1], b[0], b[1], 1.7, stone, 0.8, 0.2);
        }

        // An orchard of acacias on the west side.
        for (let i = 0; i < 10; i++) {
            const [px, pz] = toWorld(-36 + (i % 2) * 6, -20 + Math.floor(i / 2) * 9);
            if (this.kit.isFree(px, pz, 2)) {
                this.veg.acacia(px, pz);
                this.kit.reserve(px, pz, 2);
            }
        }

        this.kit.reserve(x, z, 30);
    }

    barn(x, z, yaw) {
        const g = this.ground(x, z);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const w = 16;
        const d = 7;
        const h = 4.2;
        for (const lx of [-w / 2, -w / 6, w / 6, w / 2]) {
            for (const lz of [-d / 2, d / 2]) {
                const px = x + lx * c + lz * s;
                const pz = z - lx * s + lz * c;
                this.trim.add(BOX, place(px, g + h / 2, pz, 0.35, h, 0.35, yaw), WOOD);
                this.colliders.push(makeBox(px, pz, 0.35, 0.35, yaw, g - 1, g + h, true));
            }
        }
        // Sloping corrugated roof and a solid back wall.
        this.trim.add(BOX, place(x, g + h + 0.25, z, w + 1, 0.12, d + 1.2, yaw, 0.08), RUST);
        const bx = x - (d / 2) * s;
        const bz = z - (d / 2) * c;
        this.walls.add(BOX, place(bx, g + h / 2 - 0.5, bz, w, h + 1, 0.4, yaw), new THREE.Color(0xbfa983));
        this.colliders.push(makeBox(bx, bz, w, 0.4, yaw, g - 1, g + h, true));
        // A cart inside.
        this.trim.add(BOX, place(x + 2 * c, g + 0.9, z - 2 * s, 3.2, 0.6, 1.8, yaw), WOOD);
        this.kit.reserve(x, z, 9);
    }

    // --- C: more ruins ----------------------------------------------------

    ruinsExtras() {
        const { x, z } = RUINS;
        const kit = this.kit;

        // A gutted two-storey block in the middle.
        const g = this.ground(x + 8, z - 6);
        const plaster = new THREE.Color(0xc8b493);
        const block = [[-7, -5, 7, -5], [7, -5, 7, 5], [7, 5, -2, 5], [-7, 5, -7, -1]];
        for (const [ax, az, bx, bz] of block) {
            const len = Math.hypot(bx - ax, bz - az);
            const pieces = Math.round(len / 2.5);
            for (let i = 0; i < pieces; i++) {
                const t = (i + 0.5) / pieces;
                const px = x + 8 + ax + (bx - ax) * t;
                const pz = z - 6 + az + (bz - az) * t;
                const h = this.random() < 0.3 ? this.range(1.5, 3) : this.range(4.5, 6.5);
                const yaw = Math.atan2(bx - ax, bz - az);
                this.walls.add(BOX, place(px, g + (h - 1) / 2, pz, 0.5, h + 1, len / pieces + 0.04, yaw), plaster);
                this.colliders.push(makeBox(px, pz, 0.5, len / pieces, yaw, g - 1, g + h, true));
            }
        }
        // Fallen floor slab leaning into the middle.
        this.walls.add(BOX, place(x + 8, g + 1.6, z - 6, 9, 0.35, 5, 0.1, 0.35), plaster.clone().multiplyScalar(0.85));
        kit.reserve(x + 8, z - 6, 10);

        // Broken water tower.
        const tx = x - 22;
        const tz = z + 18;
        const tg = this.ground(tx, tz);
        for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
            this.trim.add(BOX, place(tx + lx, tg + 4.5, tz + lz, 0.3, 9, 0.3, 0, lx * 0.02), RUST);
            this.colliders.push(makeCircle(tx + lx, tz + lz, 0.3, tg - 1, tg + 9, true));
        }
        this.trim.add(CYLINDER, place(tx, tg + 10.3, tz, 2.4, 2.6, 2.4, 0, 0.12), RUST.clone().multiplyScalar(1.2));
        this.colliders.push(makeCircle(tx, tz, 2.4, tg + 9, tg + 11.6, false));
        kit.reserve(tx, tz, 4);

        // Rubble heaps.
        for (let i = 0; i < 14; i++) {
            const a = this.random() * Math.PI * 2;
            const r = this.range(6, RUINS.radius);
            const px = x + Math.sin(a) * r;
            const pz = z + Math.cos(a) * r;
            if (!kit.isFree(px, pz, 2)) continue;
            this.veg.boulder(px, pz, this.range(0.9, 1.7), 0xc2ac88);
            kit.reserve(px, pz, 2);
        }
    }

    // --- Sandbag walls at every point ------------------------------------

    sandbagPositions() {
        for (const o of OBJECTIVES) {
            const count = 3;
            for (let i = 0; i < count; i++) {
                const a = (i / count) * Math.PI * 2 + 0.4 + this.random() * 0.4;
                const r = o.r * 0.55;
                const cx = o.x + Math.sin(a) * r;
                const cz = o.z + Math.cos(a) * r;
                if (!this.kit.isFree(cx, cz, 3)) continue;
                this.sandbagArc(cx, cz, a, 4.5);
                this.kit.reserve(cx, cz, 3);
            }
        }
    }

    // Curved sandbag wall facing outwards from the point.
    sandbagArc(cx, cz, facing, radius) {
        const g = this.ground(cx, cz);
        const layers = 4;
        const bags = 9;
        for (let layer = 0; layer < layers; layer++) {
            for (let i = 0; i < bags; i++) {
                const a = facing - 0.8 + (i + (layer % 2) * 0.5) / bags * 1.6;
                const px = cx + Math.sin(a) * radius;
                const pz = cz + Math.cos(a) * radius;
                this.trim.add(SANDBAG, place(px, g + 0.2 + layer * 0.34, pz, 1.25, 1, 1.25, a + Math.PI / 2),
                    SAND_BAG.clone().multiplyScalar(this.range(0.85, 1.05)));
            }
        }
        for (let i = 0; i < 4; i++) {
            const a = facing - 0.6 + i * 0.4;
            this.colliders.push(makeCircle(cx + Math.sin(a) * radius, cz + Math.cos(a) * radius, 1.0,
                g - 1, g + 1.4, true));
        }
    }

    // --- Stone walls across the open ground ------------------------------

    fieldWalls() {
        const stone = new THREE.Color(STONE[0]);
        const lines = [
            [-150, 40, -90, 60], [-170, 220, -110, 240], [150, 30, 220, 20],
            [240, 230, 290, 250], [-40, 260, 10, 250], [-300, 120, -280, 190],
            [400, 110, 420, 190], [120, -120, 170, -110], [-70, -130, -20, -140],
            [-150, 360, -90, 370], [200, 360, 250, 350]
        ];
        for (const [ax, az, bx, bz] of lines) {
            if (this.terrain.roadDistance((ax + bx) / 2, (az + bz) / 2) < 12) continue;
            this.wall(ax, az, bx, bz, this.range(1.6, 2.0), stone, 0.8, 0.15);
        }
    }

    // --- Rock outcrops ----------------------------------------------------

    outcrops() {
        const spots = [
            [-90, -10], [190, 0], [-280, 60], [380, 60], [-20, 90], [170, 210],
            [-120, 300], [260, 330], [-250, 380], [380, 320], [40, 380], [-180, -120], [250, -140]
        ];
        for (const [sx, sz] of spots) {
            if (this.terrain.roadDistance(sx, sz) < 14 || this.terrain.wadiDistance(sx, sz) < 20) continue;
            const tone = STONE[Math.floor(this.random() * STONE.length)];
            const n = 5 + Math.floor(this.random() * 4);
            for (let i = 0; i < n; i++) {
                const px = sx + this.range(-9, 9);
                const pz = sz + this.range(-9, 9);
                this.veg.boulder(px, pz, i < 3 ? this.range(2.2, 3.4) : this.range(1, 2), tone);
            }
            this.kit.reserve(sx, sz, 12);
        }
    }

    // --- Burnt-out vehicles ---------------------------------------------

    wrecks() {
        const tanks = [
            [-60, 60, 0.6], [200, 80, 2.1], [-160, 170, 4.0], [120, 250, 1.2],
            [260, 190, 5.0], [-30, 320, 2.7], [-230, 260, 0.2], [330, 40, 3.5]
        ];
        for (const [x, z, yaw] of tanks) {
            if (!this.kit.isFree(x, z, 5)) continue;
            this.wreckTank(x, z, yaw);
            this.kit.reserve(x, z, 5);
        }
        const trucks = [[20, -60, 1.4], [-120, 90, 0.4], [250, 120, 2.6], [90, 330, 5.5]];
        for (const [x, z, yaw] of trucks) {
            if (!this.kit.isFree(x, z, 4)) continue;
            this.wreckTruck(x, z, yaw);
            this.kit.reserve(x, z, 4);
        }
    }

    wreckTank(x, z, yaw) {
        const g = this.ground(x, z);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
        const tone = () => BURNT.clone().lerp(RUST, this.random() * 0.6);

        this.trim.add(BOX, place(x, g + 1.0, z, 3.0, 1.1, 6.2, yaw, -0.03), tone());
        for (const side of [-1, 1]) {
            const [px, pz] = at(side * 1.45, 0);
            this.trim.add(BOX, place(px, g + 0.5, pz, 0.6, 1.0, 6.4, yaw), tone());
        }
        // Turret either still on or blown off beside the hull.
        if (this.random() < 0.5) {
            this.trim.add(CYLINDER, place(x, g + 1.9, z, 1.1, 0.75, 1.2, yaw + 0.7), tone());
            const [bx, bz] = at(0, 2.8);
            this.trim.add(CYLINDER, place(bx, g + 1.95, bz, 0.09, 3.2, 0.09, yaw + 0.5, Math.PI / 2 + 0.1), tone());
        } else {
            const [tx, tz] = at(this.range(3, 4) * (this.random() < 0.5 ? -1 : 1), this.range(-2, 2));
            const tg = this.ground(tx, tz);
            this.trim.add(CYLINDER, place(tx, tg + 0.5, tz, 1.1, 0.75, 1.2, yaw, 0.5, 0.9), tone());
            this.colliders.push(makeCircle(tx, tz, 1.2, tg - 1, tg + 1.2, true));
        }
        this.colliders.push(makeBox(x, z, 3.4, 6.4, yaw, g - 1, g + 2.3, true));
    }

    wreckTruck(x, z, yaw) {
        const g = this.ground(x, z);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const [cx, cz] = [x + 2.2 * s, z + 2.2 * c];
        this.trim.add(BOX, place(cx, g + 1.4, cz, 2.3, 1.8, 2.0, yaw), BURNT.clone().lerp(RUST, 0.5));
        const [bx, bz] = [x - 1.2 * s, z - 1.2 * c];
        this.trim.add(BOX, place(bx, g + 1.0, bz, 2.4, 0.9, 4.4, yaw, 0, 0.12), BURNT.clone().lerp(RUST, 0.3));
        this.colliders.push(makeBox(x, z, 2.5, 7, yaw, g - 1, g + 2.3, true));
    }

    // --- Concrete tank traps beside the road south of the village ----

    tankTraps() {
        for (let i = 0; i < 9; i++) {
            const z = 40 + i * 3.2;
            for (const side of [-1, 1]) {
                const x = this.terrain.roadX(z) + side * (9 + (i % 2) * 2.5);
                const g = this.ground(x, z);
                this.walls.add(BOX, place(x, g + 0.55, z, 1.3, 1.3, 1.3, 0.785 * (i % 2)), CONCRETE);
                this.colliders.push(makeCircle(x, z, 0.8, g - 1, g + 1.2, true));
            }
        }
    }
}
