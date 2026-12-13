import { MapTerrain, curve } from "../world/MapTerrain.js";
import { roadMesh, railTrack, waterSurface, horizon, boundaryPosts } from "../world/scenery.js";
import { BuildingKit } from "../world/buildings.js";
import { Structures } from "../world/structures.js";
import { Vegetation } from "../world/vegetation.js";
import { Crushables } from "../world/Crushables.js";
import { makeNoise } from "../world/noise.js";

// Shared steps for building one of the newer maps. A map file gives:
//   terrain: the MapTerrain spec (shape, roads, rivers, lakes, colour...)
//            roads may carry a style for their surface, or rail: true
//   horizon: rings of distant hills (see scenery.horizon)
//   water:   colours of the water surface
//   build(world, tools): buildings, trees and rocks
//   crushables(cr, world): things tanks can drive over
//   finish(world, tools): undergrowth and other small things, last

export function buildMapWorld(world, def) {
    const layout = world.layout;
    const terrain = new MapTerrain({ ...def.terrain, spawns: layout.SPAWNS, berms: layout.BERMS });
    world.terrain = terrain;
    horizon(world.scene, world.haze, def.horizon, def.terrain.seed);
    world.scene.add(terrain.buildMesh());
    if (terrain.waterLevel !== null) world.scene.add(waterSurface(terrain, def.water));

    for (const road of terrain.roads) {
        if (road.rail) {
            world.scene.add(roadMesh(terrain, road.points, { colour: 0x6e6860, edge: 0x7a7468, width: 3.6, lift: 0.08, seed: 31 }));
            railTrack(terrain, road.points, world.batches);
        } else if (road.style) {
            world.scene.add(roadMesh(terrain, road.points, { width: road.width, ...road.style }));
        }
    }

    const kit = new BuildingKit(terrain, world.random, world.batches.walls, world.batches.trim, world.colliders);
    world.kit = kit;
    for (const s of layout.SPAWNS) kit.reserve(s.x, s.z, 40);
    for (const o of layout.OBJECTIVES) kit.reserve(o.x, o.z, o.clear ?? 9);

    const tools = makeTools(world, kit);
    world.vegetation = tools.veg;
    def.build(world, tools);

    world.crushables = new Crushables(world);
    world.crushables.populate();

    def.finish?.(world, tools);
    boundaryPosts(world);
}

function makeTools(world, kit) {
    const random = world.random;
    const terrain = world.terrain;
    const layout = world.layout;
    const range = (a, b) => a + random() * (b - a);
    const pick = list => list[Math.floor(random() * list.length)];
    const noise = makeNoise(4711);

    // Is this a good place for something solid of radius r?
    const spot = (x, z, r, { road = 6, water = 0.05, spawn = 55, point = 0.55, free = true } = {}) => {
        if (terrain.roadDistance(x, z) < road + r) return false;
        if (world.waterDepthAt(x, z) > water) return false;
        for (const s of layout.SPAWNS) if (Math.hypot(x - s.x, z - s.z) < spawn) return false;
        for (const o of layout.OBJECTIVES) if (Math.hypot(x - o.x, z - o.z) < o.r * point) return false;
        if (free && !kit.isFree(x, z, r)) return false;
        return true;
    };

    // Calls fn(x, z) at jittered grid points inside a rectangle where
    // density(x, z) beats a random draw.
    const scatter = (area, step, density, fn) => {
        for (let z = area.minZ; z < area.maxZ; z += step) {
            for (let x = area.minX; x < area.maxX; x += step) {
                const px = x + random() * step;
                const pz = z + random() * step;
                if (random() < density(px, pz)) fn(px, pz);
            }
        }
    };

    // Places count things round a centre.
    const around = (cx, cz, r, count, fn) => {
        for (let i = 0; i < count; i++) {
            const a = random() * Math.PI * 2;
            const d = Math.sqrt(random()) * r;
            fn(cx + Math.sin(a) * d, cz + Math.cos(a) * d, a);
        }
    };

    // Direction of a road at the point nearest to (x, z).
    const roadYaw = (x, z) => {
        const hit = terrain.roadIndex.nearest(x, z);
        if (!hit.seg) return 0;
        return Math.atan2(hit.seg.bx - hit.seg.ax, hit.seg.bz - hit.seg.az);
    };

    // Lots facing a road on both sides, for villages along a street.
    const street = (points, spacing, setback, fn, chance = 0.8) => {
        const line = curve(points, 4);
        let carry = 0;
        for (let i = 1; i < line.length; i++) {
            const [ax, az] = line[i - 1];
            const [bx, bz] = line[i];
            const len = Math.hypot(bx - ax, bz - az);
            const yaw = Math.atan2(bx - ax, bz - az);
            for (let d = carry; d < len; d += spacing) {
                const t = d / len;
                const x = ax + (bx - ax) * t;
                const z = az + (bz - az) * t;
                for (const side of [-1, 1]) {
                    if (random() > chance) continue;
                    const px = x + Math.cos(yaw) * side * setback;
                    const pz = z - Math.sin(yaw) * side * setback;
                    // Face the street.
                    fn(px, pz, yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2));
                }
                carry = d + spacing - len;
            }
        }
    };

    return {
        random, range, pick, noise, spot, scatter, around, roadYaw, street,
        terrain, kit,
        build: new Structures(world, kit),
        veg: new Vegetation(terrain, random, world.batches, world.colliders),
        area: world.playArea
    };
}

// Square play area of a given size centred on the origin.
export function squareArea(size) {
    return { minX: -size / 2, maxX: size / 2, minZ: -size / 2, maxZ: size / 2 };
}
