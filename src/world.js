import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { DesertTerrain, TERRAIN_SIZE } from "./world/DesertTerrain.js";
import { VILLAGE, HAMLET, RUINS, OASIS, OBJECTIVES, SPAWNS, PLAY_AREA } from "./world/layout.js";
import { Battlefield } from "./world/Battlefield.js";
import { GeometryBatch, place } from "./world/GeometryBatch.js";
import { BuildingKit } from "./world/buildings.js";
import { Vegetation } from "./world/vegetation.js";
import { Crushables } from "./world/Crushables.js";
import { makeRandom, makeNoise } from "./world/noise.js";
import { makeCircle, indexColliders } from "./systems/Collision.js";
import { getMap } from "./maps/maps.js";
import { NavGrid } from "./game/NavGrid.js";
import { getWeather, WeatherParticles } from "./world/weather.js";

// The world for one battle: the renderer and camera, the weather, and the
// map's terrain and everything on it. A new World is made for each map;
// the renderer is handed on so the canvas stays the same.

export class World {
    constructor(container, options = {}) {
        this.container = container;
        this.map = getMap(options.map);
        this.layout = this.map.layout;
        this.weather = getWeather(options.weather || this.map.weathers?.[0], this.map);
        const weather = this.weather;
        this.haze = weather.fog;
        this.sunDirection = new THREE.Vector3(...weather.sunDirection).normalize();

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(weather.fog);
        this.scene.fog = new THREE.Fog(weather.fog, weather.fogNear, weather.fogFar);

        this.camera = new THREE.PerspectiveCamera(
            65,
            window.innerWidth / window.innerHeight,
            0.1,
            6000
        );

        if (options.renderer) {
            this.renderer = options.renderer;
        } else {
            this.renderer = new THREE.WebGLRenderer({
                antialias: true,
                powerPreference: "high-performance"
            });
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
            this.renderer.shadowMap.enabled = true;
            this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
            this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
            container.appendChild(this.renderer.domElement);
        }
        this.renderer.toneMappingExposure = weather.exposure;

        // Solid objects that tanks and shells can hit.
        this.colliders = [];

        // Scenery is placed out to this distance from the centre.
        this.mapLimit = this.map.mapLimit ?? 950;
        // Tanks cannot leave the battle area.
        this.playArea = this.layout.PLAY_AREA;

        // The shadow-casting light follows this point (the player).
        this.followTarget = null;

        this.random = makeRandom(90210);

        this.makeMaterials();
        this.addLighting();
        this.addSky();
        this.map.build(this);
        this.buildBatches();
        // A grid over the colliders so tanks, shells and sight checks only
        // test the ones nearby (the newer maps have thousands of trees).
        indexColliders(this.colliders);

        this.particles = weather.particles ? new WeatherParticles(this.scene, weather.particles) : null;
        this.lastRender = 0;

        this.onResize = () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        };
        window.addEventListener("resize", this.onResize);
    }

    // The Sinai map: an original desert battlefield inspired by the real
    // landscape, not a copy of any game's map.
    buildSinai() {
        this.terrain = new DesertTerrain();
        this.addMountains();
        this.scene.add(this.terrain.buildMesh());
        this.addRoad();
        this.addSettlements();
        this.addBattlefield();
        this.addTelegraphLine();
        this.addBoundary();
        this.crushables = new Crushables(this);
        this.crushables.populate();
        this.addNature();
    }

    // Free the GPU memory of this map before the next one is built.
    dispose() {
        window.removeEventListener("resize", this.onResize);
        this.particles?.dispose();
        const textures = new Set();
        this.scene.traverse(object => {
            object.geometry?.dispose?.();
            const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
            for (const m of materials) {
                for (const key of ["map", "normalMap", "roughnessMap", "alphaMap", "emissiveMap"]) if (m[key]) textures.add(m[key]);
                m.dispose?.();
            }
        });
        for (const t of textures) t.dispose?.();
        this.scene.clear();
    }

    getHeightAt(x, z) {
        return this.terrain.getHeightAt(x, z);
    }

    // Route finding for the bots, made the first time one asks.
    getNav() {
        if (!this.nav) this.nav = new NavGrid(this);
        return this.nav;
    }

    // How deep the water is here (0 on dry land).
    waterDepthAt(x, z) {
        return this.terrain.waterDepthAt ? this.terrain.waterDepthAt(x, z) : 0;
    }

    // ------------------------------------------------------------------

    makeMaterials() {
        const plaster = makeGrainTexture(256, 34, 7);
        const stone = makeGrainTexture(256, 60, 3);

        this.materials = {
            walls: new THREE.MeshStandardMaterial({ vertexColors: true, map: plaster, roughness: 0.95 }),
            trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
            rocks: new THREE.MeshStandardMaterial({ vertexColors: true, map: stone, roughness: 0.95, flatShading: true }),
            trunks: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
            fronds: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
            foliage: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }),
            grass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
        };

        this.batches = {
            walls: new GeometryBatch({ worldUV: 3 }),
            trim: new GeometryBatch(),
            rocks: new GeometryBatch({ worldUV: 2 }),
            trunks: new GeometryBatch(),
            fronds: new GeometryBatch(),
            foliage: new GeometryBatch(),
            grass: new GeometryBatch()
        };
    }

    buildBatches() {
        for (const [name, batch] of Object.entries(this.batches)) {
            if (batch.vertexCount === 0) continue;
            const mesh = batch.build(this.materials[name], {
                castShadow: name !== "grass",
                receiveShadow: true
            });
            mesh.name = name;
            this.scene.add(mesh);
        }
    }

    addLighting() {
        const w = this.weather;
        const hemisphere = new THREE.HemisphereLight(w.hemiSky, w.hemiGround, w.hemiIntensity);
        this.scene.add(hemisphere);

        const sun = new THREE.DirectionalLight(w.sun, w.sunIntensity);
        sun.position.copy(this.sunDirection).multiplyScalar(250);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = 0.05;
        const extent = 110;
        sun.shadow.camera.left = -extent;
        sun.shadow.camera.right = extent;
        sun.shadow.camera.top = extent;
        sun.shadow.camera.bottom = -extent;
        sun.shadow.camera.near = 10;
        sun.shadow.camera.far = 600;
        this.scene.add(sun);
        this.scene.add(sun.target);
        this.sun = sun;
    }

    // Hazy desert sky: dusty near the horizon, deeper blue overhead.
    addSky() {
        const geometry = new THREE.SphereGeometry(5000, 48, 24);
        const colours = [];
        const [h, m, z] = this.weather.sky;
        const horizon = new THREE.Color(h);
        const middle = new THREE.Color(m);
        const zenith = new THREE.Color(z);
        const sunGlow = new THREE.Color(this.weather.glow);
        const c = new THREE.Color();
        const position = geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
            const t = Math.max(0, position.getY(i) / 5000);
            if (t < 0.18) c.copy(horizon).lerp(middle, t / 0.18);
            else c.copy(middle).lerp(zenith, Math.min(1, (t - 0.18) / 0.6));

            // Brighter glow around the sun.
            const glow = Math.max(0, new THREE.Vector3().fromBufferAttribute(position, i)
                .normalize().dot(this.sunDirection));
            c.lerp(sunGlow, Math.pow(glow, 24) * 0.8);
            colours.push(c.r, c.g, c.b);
        }
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));

        this.sky = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
            vertexColors: true,
            side: THREE.BackSide,
            fog: false,
            depthWrite: false
        }));
        this.sky.renderOrder = -1;
        this.scene.add(this.sky);
    }

    // Two rings of distant mountains: tall, jagged granite peaks to the
    // south and lower flat-topped ranges elsewhere, fading into the haze.
    addMountains() {
        const noise = makeNoise(31337);
        const rings = [
            { radius: 3300, height: 1, tone: 0xa28a73, haze: 0.45 },
            { radius: 4200, height: 1.5, tone: 0x9f8f86, haze: 0.62 }
        ];

        for (const [ringIndex, ring] of rings.entries()) {
            const steps = 900;
            const positions = [];
            const colours = [];
            const indices = [];
            const base = new THREE.Color(ring.tone).lerp(new THREE.Color(this.haze), ring.haze);
            const top = base.clone().multiplyScalar(0.92);
            const foot = base.clone().lerp(new THREE.Color(this.haze), 0.5);

            for (let i = 0; i <= steps; i++) {
                const a = (i / steps) * Math.PI * 2;
                const x = Math.sin(a) * ring.radius;
                const z = Math.cos(a) * ring.radius;

                // South is -Z: the high mountains are there.
                const south = Math.max(0, -Math.cos(a));
                const u = i / steps * 40 + ringIndex * 100;
                const jagged = noise.ridged(u, ringIndex * 7.7, 5);
                const mesa = Math.min(1, Math.max(0, noise.fbm(u * 0.35, 3.3, 3) * 2 + 0.6));
                let h = 60 + 160 * mesa + south * (120 + 520 * jagged);
                h *= ring.height;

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

            const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
                vertexColors: true,
                fog: false,
                side: THREE.DoubleSide
            }));
            mesh.renderOrder = -1;
            this.scene.add(mesh);
        }
    }

    // A narrow, worn asphalt road with sand blown across it in places.
    addRoad() {
        const terrain = this.terrain;
        const noise = makeNoise(4242);
        const offsets = [-3.85, -3.45, -1.2, 0, 1.2, 3.45, 3.85];
        const asphalt = new THREE.Color(0x67625a);
        const worn = new THREE.Color(0x7a7266);
        const sand = new THREE.Color(0xc4aa80);
        const line = new THREE.Color(0xb8b09a);

        const positions = [];
        const colours = [];
        const indices = [];
        const step = 4;
        const half = TERRAIN_SIZE / 2 - 20;
        let row = 0;

        for (let z = -half; z <= half; z += step) {
            const x = terrain.roadX(z);
            const dx = terrain.roadX(z + 1) - terrain.roadX(z - 1);
            const length = Math.hypot(dx, 2);
            const nx = 2 / length;
            const nz = -dx / length;

            const drift = Math.max(0, noise.fbm(z / 40, 0.5, 3) * 1.6 - 0.15);

            for (const offset of offsets) {
                const px = x + nx * offset;
                const pz = z + nz * offset;
                positions.push(px, terrain.getHeightAt(px, pz) + 0.07, pz);

                const edge = Math.abs(offset) > 3.6;
                const c = asphalt.clone().lerp(worn, Math.abs(offset) / 3.45 * 0.5);
                if (offset === 0 && Math.floor(z / 12) % 2 === 0) c.copy(line).lerp(asphalt, 0.35);
                if (edge) c.copy(sand);
                c.lerp(sand, Math.min(0.85, drift * (0.6 + Math.abs(offset) / 5)));
                colours.push(c.r, c.g, c.b);
            }

            if (row > 0) {
                const n = offsets.length;
                const a0 = (row - 1) * n;
                const b0 = row * n;
                for (let k = 0; k < n - 1; k++) {
                    indices.push(a0 + k, b0 + k, a0 + k + 1, a0 + k + 1, b0 + k, b0 + k + 1);
                }
            }
            row++;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            vertexColors: true,
            map: makeGrainTexture(256, 40, 11),
            roughness: 0.95,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
        }));
        mesh.receiveShadow = true;
        this.scene.add(mesh);
    }

    addSettlements() {
        const terrain = this.terrain;
        const random = this.random;
        const kit = new BuildingKit(terrain, random, this.batches.walls, this.batches.trim, this.colliders);
        this.kit = kit;

        // Keep the team start areas and the capture point centres clear.
        for (const spawn of SPAWNS) kit.reserve(spawn.x, spawn.z, 45);
        for (const o of OBJECTIVES) kit.reserve(o.x, o.z, o.id === "B" ? 14 : 8);

        // Village mosque near the middle.
        const mosque = { x: VILLAGE.x - 8, z: VILLAGE.z + 18 };
        kit.mosque(mosque.x, mosque.z, 0.12);
        kit.reserve(mosque.x - 3, mosque.z, 13);

        // Village houses on a loose grid of lots, with lanes between.
        const yaw = 0.12;
        const spacing = 17;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        for (let gz = -7; gz <= 7; gz++) {
            for (let gx = -7; gx <= 7; gx++) {
                const lx = gx * spacing + (random() - 0.5) * 3;
                const lz = gz * spacing + (random() - 0.5) * 3;
                const x = VILLAGE.x + lx * c + lz * s;
                const z = VILLAGE.z - lx * s + lz * c;

                if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) > VILLAGE.radius) continue;
                if (terrain.roadDistance(x, z) < 13) continue;
                if (terrain.wadiDistance(x, z) < 42) continue;
                if (random() < 0.24) continue;
                if (!kit.isFree(x, z, 7)) continue;

                const facing = yaw + [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(random() * 4)];
                kit.house(x, z, facing);
                kit.reserve(x, z, 7);
            }
        }

        // A few houses strung along the road at the village edge.
        for (let z = VILLAGE.z - 110; z < VILLAGE.z + 80; z += 22) {
            for (const side of [-1, 1]) {
                if (random() < 0.35) continue;
                const roadX = terrain.roadX(z);
                const x = roadX + side * (13 + random() * 3);
                if (terrain.wadiDistance(x, z) < 42 || !kit.isFree(x, z, 6.5)) continue;
                const along = Math.atan2(terrain.roadX(z + 1) - terrain.roadX(z - 1), 2);
                kit.house(x, z, along + (side > 0 ? -Math.PI / 2 : Math.PI / 2), { w: 8 + random() * 3, d: 7 + random() * 2 });
                kit.reserve(x, z, 6.5);
            }
        }

        // Hamlet below the western hill, with a domed tomb.
        for (let i = 0; i < 9; i++) {
            const a = random() * Math.PI * 2;
            const r = 10 + random() * (HAMLET.radius - 15);
            const x = HAMLET.x + Math.sin(a) * r;
            const z = HAMLET.z + Math.cos(a) * r;
            if (!kit.isFree(x, z, 7)) continue;
            kit.house(x, z, random() * Math.PI * 2);
            kit.reserve(x, z, 7);
        }
        kit.tomb(HAMLET.x - 40, HAMLET.z + 35, 0.4);
        kit.reserve(HAMLET.x - 40, HAMLET.z + 35, 5);

        // Abandoned buildings to the east.
        for (let i = 0; i < 16; i++) {
            const a = random() * Math.PI * 2;
            const r = random() * RUINS.radius;
            const x = RUINS.x + Math.sin(a) * r;
            const z = RUINS.z + Math.cos(a) * r;
            if (!kit.isFree(x, z, 6)) continue;
            kit.ruin(x, z, 0.5 + (random() - 0.5) * 0.3);
            kit.reserve(x, z, 6);
        }

        // A lone tomb on the eastern hill top.
        kit.tomb(600, -320, 1.1);
    }

    addBattlefield() {
        const veg = new Vegetation(this.terrain, this.random, this.batches, this.colliders);
        new Battlefield(this, this.kit, veg).build();
    }

    addTelegraphLine() {
        const terrain = this.terrain;
        const wood = new THREE.Color(0x5b4a37);
        const ceramic = new THREE.Color(0xd8d4c8);
        const pole = new THREE.CylinderGeometry(1, 1, 1, 6);
        const tops = [];

        for (let z = -this.mapLimit - 200; z <= this.mapLimit + 200; z += 48) {
            const x = terrain.roadX(z) + 9.5;
            if (terrain.wadiDistance(x, z) < 18) continue;
            const ground = terrain.getHeightAt(x, z);
            const lean = (this.random() - 0.5) * 0.05;
            this.batches.trunks.add(pole, place(x, ground + 3.6, z, 0.12, 7.6, 0.12, 0, lean), wood);
            const along = Math.atan2(terrain.roadX(z + 1) - terrain.roadX(z - 1), 2);
            this.batches.trunks.add(new THREE.BoxGeometry(1, 1, 1),
                place(x, ground + 7.0, z, 1.7, 0.12, 0.12, along), wood);
            const wires = [];
            for (const o of [-0.7, 0, 0.7]) {
                const wx = x + Math.cos(along) * o;
                const wz = z - Math.sin(along) * o;
                const wy = ground + 7.25 + (o === 0 ? 0.35 : 0);
                this.batches.trim.add(pole, place(wx, wy - 0.12, wz, 0.05, 0.2, 0.05), ceramic);
                wires.push(new THREE.Vector3(wx, wy, wz));
            }
            tops.push(wires);
            this.colliders.push(makeCircle(x, z, 0.2, ground - 1, ground + 7.4, false));
        }

        // Sagging wires between neighbouring poles.
        const points = [];
        for (let i = 1; i < tops.length; i++) {
            const a = tops[i - 1];
            const b = tops[i];
            if (a[0].distanceTo(b[0]) > 60) continue;
            for (let w = 0; w < 3; w++) {
                const steps = 8;
                for (let k = 0; k < steps; k++) {
                    for (const t of [k / steps, (k + 1) / steps]) {
                        const p = a[w].clone().lerp(b[w], t);
                        p.y -= Math.sin(Math.PI * t) * 0.9;
                        points.push(p);
                    }
                }
            }
        }
        const wires = new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({ color: 0x2c2a26, transparent: true, opacity: 0.7 })
        );
        this.scene.add(wires);
    }

    // Red and white survey stakes marking the edge of the battle area.
    addBoundary() {
        const a = this.playArea;
        const red = new THREE.Color(0xa8322a);
        const white = new THREE.Color(0xe6e0d2);
        const box = new THREE.BoxGeometry(1, 1, 1);
        const stake = (x, z) => {
            const g = this.terrain.getHeightAt(x, z);
            const lean = (this.random() - 0.5) * 0.08;
            for (let i = 0; i < 4; i++) {
                this.batches.trim.add(box, place(x, g + 0.25 + i * 0.4, z, 0.14, 0.42, 0.14, 0, lean),
                    i % 2 === 0 ? white : red);
            }
        };
        const step = 20;
        for (let x = a.minX; x <= a.maxX; x += step) { stake(x, a.minZ); stake(x, a.maxZ); }
        for (let z = a.minZ + step; z < a.maxZ; z += step) { stake(a.minX, z); stake(a.maxX, z); }
    }

    addNature() {
        const terrain = this.terrain;
        const random = this.random;
        const kit = this.kit;
        const veg = new Vegetation(terrain, random, this.batches, this.colliders);
        const limit = this.mapLimit + 250;
        const clearOfStart = (x, z, r) => SPAWNS.every(sp => Math.hypot(x - sp.x, z - sp.z) > r);
        const clearOfRoad = (x, z, r) => terrain.roadDistance(x, z) > r;
        // Most of the scatter goes inside the battle area, where it matters.
        const spotX = () => random() < 0.7
            ? PLAY_AREA.minX + random() * (PLAY_AREA.maxX - PLAY_AREA.minX) : (random() - 0.5) * 2 * limit;
        const spotZ = () => random() < 0.7
            ? PLAY_AREA.minZ + random() * (PLAY_AREA.maxZ - PLAY_AREA.minZ) : (random() - 0.5) * 2 * limit;

        // Date palms: the oasis along the wadi banks, plus village yards.
        let planted = 0;
        for (let tries = 0; tries < 4000 && planted < 95; tries++) {
            const x = OASIS.x + (random() - 0.5) * 460;
            const z = terrain.wadiZ(x) + (random() - 0.5) * 70;
            const dw = terrain.wadiDistance(x, z);
            if (dw < 6 || dw > 36) continue;
            if (!clearOfRoad(x, z, 9) || !kit.isFree(x, z, 2.5)) continue;
            // Thicker groves near the oasis centre.
            if (random() > 1.2 - Math.abs(x - OASIS.x) / 260) continue;
            veg.palm(x, z);
            kit.reserve(x, z, 2.5);
            planted++;
        }
        for (let tries = 0; tries < 600 && planted < 130; tries++) {
            const a = random() * Math.PI * 2;
            const r = random() * VILLAGE.radius;
            const x = VILLAGE.x + Math.sin(a) * r;
            const z = VILLAGE.z + Math.cos(a) * r;
            if (!clearOfRoad(x, z, 9) || !kit.isFree(x, z, 3)) continue;
            veg.palm(x, z, 5 + random() * 5);
            kit.reserve(x, z, 3);
            planted++;
        }
        for (let i = 0; i < 12; i++) {
            const a = random() * Math.PI * 2;
            const r = random() * (HAMLET.radius + 20);
            const x = HAMLET.x + Math.sin(a) * r;
            const z = HAMLET.z + Math.cos(a) * r;
            if (!kit.isFree(x, z, 3)) continue;
            veg.palm(x, z);
            kit.reserve(x, z, 3);
        }

        // Umbrella acacias in the wadi and scattered on the plain.
        for (let tries = 0, count = 0; tries < 3000 && count < 90; tries++) {
            const x = spotX();
            const inWadi = random() < 0.5;
            const z = inWadi ? terrain.wadiZ(x) + (random() - 0.5) * 30 : spotZ();
            if (!clearOfStart(x, z, 45) || !clearOfRoad(x, z, 8) || !kit.isFree(x, z, 4)) continue;
            if (terrain.slopeAt(x, z) > 0.25) continue;
            veg.acacia(x, z);
            kit.reserve(x, z, 4);
            count++;
        }

        // Rocks: boulder fields on the escarpment and hills, scattered
        // stones everywhere else.
        const rockTones = [0x9a7657, 0x86664b, 0xa98a69, 0x7a5d46, 0xb09474];
        const rockColour = () => new THREE.Color(rockTones[Math.floor(random() * rockTones.length)])
            .multiplyScalar(0.9 + random() * 0.2);

        for (let tries = 0, count = 0; tries < 40000 && count < 1100; tries++) {
            const x = spotX();
            const z = spotZ();
            const masks = terrain.getMasks(x, z);
            const slope = terrain.slopeAt(x, z);
            // Boulders gather on rocky ground, steep slopes and the cut
            // banks of the wadi.
            const dw = terrain.wadiDistance(x, z);
            const bank = dw > 11 && dw < 30 ? 0.35 : 0;
            const chance = masks.rock * 0.8 + Math.min(1, slope * 1.5) * 0.5 + bank + 0.02;
            if (random() > chance) continue;
            if (!clearOfStart(x, z, 40) || !clearOfRoad(x, z, 7) || masks.settled > 0.3) continue;
            if (!kit.isFree(x, z, 1)) continue;
            const size = 0.4 + Math.pow(random(), 2.2) * 3.8;
            veg.boulder(x, z, size, rockColour());
            count++;
        }

        for (let i = 0; i < 3200; i++) {
            const x = spotX();
            const z = spotZ();
            if (!clearOfRoad(x, z, 5)) continue;
            if (terrain.getMasks(x, z).dune > 0.5) continue;
            veg.stone(x, z, 0.12 + random() * 0.35, rockColour());
        }

        // Scrub and dry grass; most of it in the wadi, sparse on dunes.
        for (let i = 0; i < 6000; i++) {
            const x = spotX();
            const inWadi = random() < 0.3;
            const z = inWadi ? terrain.wadiZ(x) + (random() - 0.5) * 60 : spotZ();
            if (!clearOfRoad(x, z, 5) || !clearOfStart(x, z, 8)) continue;
            const masks = terrain.getMasks(x, z);
            if (masks.dune > 0.4 && random() < 0.8) continue;
            if (masks.rock > 0.6 && random() < 0.6) continue;
            if (!kit.isFree(x, z, 0.5)) continue;
            if (random() < 0.45) veg.scrub(x, z);
            else veg.grassTuft(x, z);
        }
    }

    render() {
        if (this.followTarget) {
            const t = this.followTarget;
            // Snap to whole shadow texels so shadows don't shimmer.
            const texel = 220 / 2048;
            const fx = Math.round(t.x / texel) * texel;
            const fz = Math.round(t.z / texel) * texel;
            this.sun.target.position.set(fx, t.y, fz);
            this.sun.position.set(fx, t.y, fz).addScaledVector(this.sunDirection, 250);
            this.sun.target.updateMatrixWorld();
        }
        this.sky.position.copy(this.camera.position);
        if (this.particles) {
            const now = performance.now();
            const dt = this.lastRender ? Math.min(0.05, (now - this.lastRender) / 1000) : 0;
            this.lastRender = now;
            this.particles.update(dt, this.camera);
        }
        this.renderer.render(this.scene, this.camera);
    }
}

// Neutral grain texture that multiplies the vertex colours.
function makeGrainTexture(size, spread, seed) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    if (!canvas || !canvas.getContext) return null;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx || !ctx.createImageData) return null;
    const image = ctx.createImageData(size, size);
    if (!image || !image.data) return null;

    const random = makeRandom(seed * 7919);
    const noise = makeNoise(seed);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = y * size + x;
            // Tileable blotches plus fine grain.
            const u = x / size * 8;
            const v = y / size * 8;
            const blotch = (noise.value(u, v) * 0.5 + noise.value(u * 2.3, v * 2.3) * 0.3);
            const value = 238 + blotch * spread * 0.4 - random() * spread * 0.5;
            image.data[i * 4] = value;
            image.data[i * 4 + 1] = value;
            image.data[i * 4 + 2] = value - 3;
            image.data[i * 4 + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}
