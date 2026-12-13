import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { GeometryBatch } from "../world/GeometryBatch.js";

// T-54 (1951 production) built from procedural geometry.
//
// Proportions follow public figures for the real tank: hull length 6.04 m,
// width 3.27 m over the tracks, height 2.4 m, 9.0 m long with the gun
// forward, ground clearance 0.425 m, 580 mm single-pin tracks, five large
// road wheels a side with a wider gap behind the first, no return rollers,
// rear drive sprocket, front idler, hemispherical cast turret, and the
// 100 mm D-10T gun. The 1951 gun has no fume extractor (that arrived with
// the D-10TG in 1955), only a small counterweight band near the muzzle.
//
// Axes: +Z is the front of the tank, +Y is up, +X is the tank's left side.
// The hull origin sits on the ground under the centre of the hull.

const TRACK_X = 1.345;          // track centreline from the middle
const TRACK_WIDTH = 0.58;
const TRACK_THICKNESS = 0.08;
const WHEEL_RADIUS = 0.415;     // 830 mm road wheels
const WHEEL_Y = TRACK_THICKNESS + WHEEL_RADIUS;
const WHEEL_Z = [1.88, 0.78, -0.08, -0.94, -1.80];
const SPROCKET = { z: -2.62, y: 0.64, r: 0.33 };
const IDLER = { z: 2.62, y: 0.60, r: 0.30 };
const LINK_PITCH = 0.137;

const HULL_ROOF_Y = 1.48;

const PAINT_SCHEMES = {
    green: { paint: 0x4f5c3d, dark: 0x3a4630, cast: 0x4b5839 },
    sand: { paint: 0x9c8a63, dark: 0x7a6b4d, cast: 0x938260 }
};

// Noise textures are the same for every tank, so make each size once.
const noiseTextureCache = new Map();
const FENDER_Y = 1.05;

export class Tank3D {
    // options.paint: "green" (default) or "sand".
    // options.light: give the muzzle flash a real light (costly; only for
    // the player's own tank).
    constructor(scene, options = {}) {
        this.scene = scene;
        this.options = { paint: "green", light: true, ...options };
        this.speed = 0;
        this.trackSystems = [];
        this.wheels = [];
        this.sprockets = [];
        this.idlers = [];

        // Gun depression and elevation of the real T-54 (degrees from level).
        // Positive means up.
        this.minGunElevation = THREE.MathUtils.degToRad(-5);
        this.maxGunElevation = THREE.MathUtils.degToRad(18);

        this.makeMaterials();

        this.hull = new THREE.Group();
        // Yaw first, then pitch and roll around the tank's own axes,
        // so the hull can tilt to follow the ground.
        this.hull.rotation.order = "YXZ";
        this.scene.add(this.hull);

        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.buildHull();
        this.buildFenderStowage();
        this.buildRunningGear();
        this.buildTracks();
        this.buildTurret();
        this.buildGun();
        this.buildMuzzleFlash();

        // Gunner's sight aperture, in turret space (left of the gun).
        this.sightOffset = new THREE.Vector3(0.42, 0.5, 1.02);

        this.hull.position.set(0, 0, 0);

        // Hundreds of small parts would cost a draw call each; merge the
        // parts that never move relative to each other.
        this.bake();
    }

    // Merges the plain mesh children of every rigid group (hull, turret,
    // gun, barrel and each wheel) into one mesh per material.
    bake() {
        const groups = [
            this.hull, this.turret, this.gun, this.barrel,
            ...this.wheels, ...this.sprockets, ...this.idlers
        ].filter(Boolean);

        for (const group of groups) {
            const byMaterial = new Map();

            for (const child of [...group.children]) {
                if (!child.isMesh || child.isInstancedMesh || child.children.length) continue;
                if (Array.isArray(child.material)) continue;

                child.updateMatrix();
                if (!byMaterial.has(child.material)) byMaterial.set(child.material, []);
                byMaterial.get(child.material).push(child);
            }

            for (const [material, meshes] of byMaterial) {
                if (meshes.length < 2) continue;

                const batch = new GeometryBatch();
                const white = new THREE.Color(1, 1, 1);
                let casts = false;

                for (const mesh of meshes) {
                    batch.add(mesh.geometry, mesh.matrix, white);
                    casts = casts || mesh.castShadow;
                    group.remove(mesh);
                    mesh.geometry.dispose();
                }

                const merged = batch.build(material, { castShadow: casts, receiveShadow: true });
                group.add(merged);
            }
        }
    }

    // Burnt-out look after the tank is knocked out.
    setDestroyed() {
        const burnt = new THREE.Color(0x24211d);
        for (const material of [this.paint, this.paintDark, this.castSteel, this.canvas, this.rubber]) {
            material.color.lerp(burnt, 0.82);
            material.roughness = 1;
        }
        this.muzzleFlash.visible = false;
        this.speed = 0;
    }

    // -----------------------------------------------------------------
    // Materials

    makeMaterials() {
        const paintTexture = this.makeNoiseTexture(256, 18);
        if (paintTexture) paintTexture.repeat.set(2, 2);

        const scheme = PAINT_SCHEMES[this.options.paint] || PAINT_SCHEMES.green;

        this.paint = new THREE.MeshStandardMaterial({
            color: scheme.paint,
            map: paintTexture,
            roughness: 0.82,
            metalness: 0.08
        });

        this.paintDark = new THREE.MeshStandardMaterial({
            color: scheme.dark,
            roughness: 0.86,
            metalness: 0.08
        });

        this.castSteel = new THREE.MeshStandardMaterial({
            color: scheme.cast,
            map: this.makeNoiseTexture(256, 30),
            roughness: 0.9,
            metalness: 0.06
        });

        this.metal = new THREE.MeshStandardMaterial({
            color: 0x6d6d66,
            metalness: 0.6,
            roughness: 0.55
        });

        this.darkMetal = new THREE.MeshStandardMaterial({
            color: 0x2a2b28,
            metalness: 0.5,
            roughness: 0.75
        });

        this.trackSteel = new THREE.MeshStandardMaterial({
            color: 0x4a443c,
            metalness: 0.55,
            roughness: 0.85
        });

        this.rubber = new THREE.MeshStandardMaterial({
            color: 0x1c1c1a,
            roughness: 1
        });

        this.glass = new THREE.MeshStandardMaterial({
            color: 0x1d2a2c,
            metalness: 0.2,
            roughness: 0.15
        });

        this.lamp = new THREE.MeshStandardMaterial({
            color: 0xd8d4c0,
            emissive: 0x222018,
            roughness: 0.3
        });

        this.canvas = new THREE.MeshStandardMaterial({
            color: 0x6f6047,
            roughness: 1
        });
    }

    // Fine mottling so large painted panels don't look flat.
    makeNoiseTexture(size, spread) {
        if (typeof document === "undefined") return null;

        const key = `${size}:${spread}`;
        if (noiseTextureCache.has(key)) return noiseTextureCache.get(key).clone();
        const made = this.buildNoiseTexture(size, spread);
        if (made) noiseTextureCache.set(key, made);
        return made;
    }

    buildNoiseTexture(size, spread) {
        const canvas = document.createElement("canvas");
        if (!canvas || !canvas.getContext) return null;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        if (!ctx || !ctx.createImageData) return null;

        const image = ctx.createImageData(size, size);
        if (!image || !image.data) return null;

        let seed = 9187;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };

        for (let i = 0; i < size * size; i++) {
            const n = 255 - random() * spread;
            image.data[i * 4] = n;
            image.data[i * 4 + 1] = n;
            image.data[i * 4 + 2] = n;
            image.data[i * 4 + 3] = 255;
        }

        ctx.putImageData(image, 0, 0);

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    // -----------------------------------------------------------------
    // Helpers

    addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    box(parent, w, h, l, material, x = 0, y = 0, z = 0) {
        return this.addMesh(parent, new THREE.BoxGeometry(w, h, l), material, x, y, z);
    }

    // Cylinder lying along the X axis (axles, wheels).
    cylinderX(parent, radius, length, material, x = 0, y = 0, z = 0, segments = 32) {
        const mesh = this.addMesh(
            parent,
            new THREE.CylinderGeometry(radius, radius, length, segments),
            material, x, y, z
        );
        mesh.rotation.z = Math.PI / 2;
        return mesh;
    }

    // Cylinder lying along the Z axis (barrel, fuel tanks).
    cylinderZ(parent, radiusFront, radiusBack, length, material, x = 0, y = 0, z = 0, segments = 32) {
        const mesh = this.addMesh(
            parent,
            new THREE.CylinderGeometry(radiusFront, radiusBack, length, segments),
            material, x, y, z
        );
        mesh.rotation.x = Math.PI / 2;
        return mesh;
    }

    // Side profile given as [z, y] points, extruded across the X axis.
    profileX(parent, points, width, material, x = 0) {
        const shape = new THREE.Shape();
        shape.moveTo(points[0][0], points[0][1]);
        for (const [z, y] of points.slice(1)) shape.lineTo(z, y);
        shape.closePath();

        const geometry = new THREE.ExtrudeGeometry(shape, {
            depth: width,
            bevelEnabled: true,
            bevelThickness: 0.015,
            bevelSize: 0.015,
            bevelSegments: 1
        });

        // Shape X becomes tank Z, shape Y stays Y, extrusion becomes X.
        geometry.rotateY(-Math.PI / 2);
        geometry.translate(width / 2, 0, 0);
        geometry.computeVertexNormals();

        return this.addMesh(parent, geometry, material, x, 0, 0);
    }

    tube(parent, points, radius, material) {
        const curve = new THREE.CatmullRomCurve3(
            points.map(p => new THREE.Vector3(p[0], p[1], p[2]))
        );
        return this.addMesh(
            parent,
            new THREE.TubeGeometry(curve, 24, radius, 6, false),
            material
        );
    }

    // -----------------------------------------------------------------
    // Hull

    buildHull() {
        const hull = this.hull;

        // Lower hull between the tracks: belly, lower glacis, upper glacis
        // at 60° from vertical, flat roof, and a slightly raked rear plate.
        this.profileX(hull, [
            [-2.82, 0.43],
            [2.70, 0.43],
            [3.02, 0.82],
            [1.88, HULL_ROOF_Y],
            [-2.86, HULL_ROOF_Y - 0.02],
            [-3.02, 1.36],
            [-3.02, 0.60]
        ], 2.03, this.paint);

        // Sponsons over the tracks, as wide as the fenders' inner edge.
        this.profileX(hull, [
            [-3.0, FENDER_Y],
            [2.64, FENDER_Y],
            [1.88, HULL_ROOF_Y],
            [-2.86, HULL_ROOF_Y - 0.02],
            [-3.0, 1.36]
        ], 2.8, this.paint);

        // Weld seams along the glacis edges.
        for (const side of [-1, 1]) {
            this.tube(hull, [
                [side * 1.4, FENDER_Y + 0.01, 2.64],
                [side * 1.4, 1.27, 2.26],
                [side * 1.4, HULL_ROOF_Y + 0.01, 1.88]
            ], 0.018, this.paintDark);
        }

        // Splash board across the upper glacis.
        const splash = this.box(hull, 2.1, 0.16, 0.04, this.paint, 0, 1.23, 2.38);
        splash.rotation.x = -0.52;
        for (const side of [-1, 1]) {
            const wing = this.box(hull, 0.7, 0.14, 0.04, this.paint, side * 0.8, 1.22, 2.3);
            wing.rotation.set(-0.52, side * 0.45, 0);
        }

        // Tow hooks and nose details.
        for (const side of [-1, 1]) {
            const hook = this.addMesh(
                hull,
                new THREE.TorusGeometry(0.09, 0.03, 8, 16, Math.PI * 1.3),
                this.darkMetal,
                side * 0.75, 0.72, 2.92
            );
            hook.rotation.set(0, Math.PI / 2, Math.PI / 2);
        }

        // Driver's hatch, front left of the roof, with two vision blocks.
        this.cylinderX(hull, 0.21, 0.05, this.paint, 0.66, HULL_ROOF_Y + 0.02, 1.64, 24)
            .rotation.set(0, 0, 0);
        this.box(hull, 0.14, 0.07, 0.07, this.glass, 0.56, HULL_ROOF_Y + 0.05, 1.83);
        this.box(hull, 0.14, 0.07, 0.07, this.glass, 0.78, HULL_ROOF_Y + 0.05, 1.82);

        // Headlight with guard on the left of the glacis.
        const lampBody = this.cylinderZ(hull, 0.09, 0.1, 0.16, this.darkMetal, 1.25, 1.3, 2.44, 16);
        lampBody.rotation.x = Math.PI / 2 - 0.2;
        this.cylinderZ(hull, 0.075, 0.075, 0.02, this.lamp, 1.25, 1.32, 2.52, 16);
        this.box(hull, 0.06, 0.12, 0.06, this.darkMetal, 1.25, 1.2, 2.42);
        this.tube(hull, [
            [1.38, 1.18, 2.42], [1.38, 1.44, 2.52], [1.12, 1.44, 2.52], [1.12, 1.18, 2.42]
        ], 0.012, this.darkMetal);

        // Engine deck: two louvred grilles and an access hatch.
        for (const side of [-1, 1]) {
            this.box(hull, 0.9, 0.04, 1.1, this.paintDark, side * 0.55, HULL_ROOF_Y + 0.01, -2.1);
            for (let i = 0; i < 9; i++) {
                this.box(hull, 0.84, 0.03, 0.05, this.paint,
                    side * 0.55, HULL_ROOF_Y + 0.04, -2.6 + i * 0.12);
            }
        }
        this.box(hull, 1.3, 0.05, 0.6, this.paint, 0, HULL_ROOF_Y + 0.02, -1.2);
        for (let i = 0; i < 4; i++) {
            this.cylinderX(hull, 0.02, 0.1, this.darkMetal, -0.55 + i * 0.37, HULL_ROOF_Y + 0.06, -1.47, 8);
        }

        // Rear plate details: exhaust deflector on the left side.
        this.box(hull, 0.45, 0.28, 0.06, this.darkMetal, 1.35, 1.2, -3.02);

        // Fenders, full length over the tracks, with front mudguards.
        for (const side of [-1, 1]) {
            const x = side * (TRACK_X + 0.01);
            this.box(hull, TRACK_WIDTH + 0.02, 0.025, 5.9, this.paint, x, FENDER_Y, -0.05);

            const front = this.box(hull, TRACK_WIDTH + 0.02, 0.025, 0.42, this.paint, x, FENDER_Y - 0.12, 3.02);
            front.rotation.x = 0.55;

            // Fender edge lip.
            this.box(hull, 0.02, 0.06, 5.9, this.paint, side * (TRACK_X + TRACK_WIDTH / 2 + 0.02), FENDER_Y - 0.02, -0.05);
        }

        // Grab handles and lifting eyes on the roof.
        for (const [x, z] of [[1.2, 1.7], [-1.2, 1.7], [1.25, -2.7], [-1.25, -2.7]]) {
            const eye = this.addMesh(
                hull,
                new THREE.TorusGeometry(0.06, 0.018, 6, 12),
                this.darkMetal,
                x, HULL_ROOF_Y + 0.06, z
            );
            eye.rotation.y = Math.PI / 2;
        }
    }

    buildFenderStowage() {
        const hull = this.hull;

        // Right fender (-X): three external fuel tanks towards the rear,
        // stowage boxes forward of them.
        const rightX = -(TRACK_X + 0.02);
        for (let i = 0; i < 3; i++) {
            const z = -0.9 - i * 0.68;
            this.cylinderZ(hull, 0.21, 0.21, 0.6, this.paint, rightX, FENDER_Y + 0.23, z, 20);
            this.cylinderZ(hull, 0.215, 0.215, 0.03, this.paintDark, rightX, FENDER_Y + 0.23, z + 0.31, 20);
            this.box(hull, 0.06, 0.05, 0.06, this.darkMetal, rightX, FENDER_Y + 0.45, z + 0.18);
        }
        // Fuel pipe connecting the tanks.
        this.tube(hull, [
            [rightX + 0.18, FENDER_Y + 0.3, -0.6],
            [rightX + 0.18, FENDER_Y + 0.3, -2.6]
        ], 0.015, this.darkMetal);

        for (const [z, l] of [[1.9, 0.9], [0.75, 1.0]]) {
            this.box(hull, 0.46, 0.36, l, this.paint, rightX, FENDER_Y + 0.19, z);
            this.box(hull, 0.48, 0.03, l + 0.02, this.paintDark, rightX, FENDER_Y + 0.37, z);
        }

        // Left fender (+X): tool and spares boxes, an oil tank at the rear.
        const leftX = TRACK_X + 0.02;
        for (const [z, l, h] of [[1.95, 0.8, 0.3], [0.9, 1.1, 0.34], [-0.4, 0.9, 0.3]]) {
            this.box(hull, 0.46, h, l, this.paint, leftX, FENDER_Y + h / 2, z);
            this.box(hull, 0.48, 0.03, l + 0.02, this.paintDark, leftX, FENDER_Y + h, z);
        }
        this.cylinderZ(hull, 0.2, 0.2, 0.62, this.paint, leftX, FENDER_Y + 0.22, -1.55, 20);

        // Unditching log carried across the rear.
        this.cylinderX(hull, 0.11, 2.9, this.canvas, 0, 1.25, -3.18, 12);
        for (const side of [-1, 1]) {
            this.box(hull, 0.06, 0.26, 0.2, this.darkMetal, side * 1.2, 1.2, -3.12);
        }

        // Two spare fuel drums on brackets at the rear.
        for (const side of [-1, 1]) {
            this.cylinderX(hull, 0.29, 0.86, this.paint, side * 0.7, 0.82, -3.42, 24);
            for (const offset of [-0.25, 0.25]) {
                this.cylinderX(hull, 0.295, 0.03, this.paintDark, side * 0.7 + offset, 0.82, -3.42, 24);
            }
            this.box(hull, 0.06, 0.08, 0.5, this.darkMetal, side * 0.7, 0.5, -3.25);
        }
    }

    // -----------------------------------------------------------------
    // Running gear

    makeRoadWheel(side) {
        const wheel = new THREE.Group();

        // Paired wheel: two rubber-tyred discs with the track horns between.
        for (const offset of [-0.15, 0.15]) {
            const x = offset;
            this.cylinderX(wheel, WHEEL_RADIUS, 0.12, this.rubber, x, 0, 0, 36);
            this.cylinderX(wheel, WHEEL_RADIUS - 0.06, 0.13, this.paint, x, 0, 0, 36);

            // "Starfish" pressed disc: five ribs from hub to rim.
            for (let i = 0; i < 5; i++) {
                const a = i * Math.PI * 2 / 5;
                const rib = this.box(wheel, 0.03, 0.06, 0.3, this.paint,
                    x + Math.sign(offset) * 0.07,
                    Math.sin(a) * 0.17, Math.cos(a) * 0.17);
                rib.rotation.x = -a;
            }
        }

        // Hub cap on the outside.
        this.cylinderX(wheel, 0.1, 0.06, this.paintDark, side * 0.24, 0, 0, 20);
        this.cylinderX(wheel, 0.05, 0.04, this.darkMetal, side * 0.28, 0, 0, 16);

        // Bolt ring.
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            this.cylinderX(wheel, 0.015, 0.03, this.darkMetal, side * 0.22,
                Math.sin(a) * 0.075, Math.cos(a) * 0.075, 6);
        }

        return wheel;
    }

    buildRunningGear() {
        for (const side of [-1, 1]) {
            const x = side * TRACK_X;

            for (const z of WHEEL_Z) {
                const wheel = this.makeRoadWheel(side);
                wheel.position.set(x, WHEEL_Y, z);
                this.hull.add(wheel);
                this.wheels.push(wheel);

                // Swing arm from the hull side to the hub (torsion bars).
                const arm = this.box(this.hull, 0.1, 0.12, 0.46, this.darkMetal,
                    side * (TRACK_X - 0.36), WHEEL_Y + 0.1, z - 0.2);
                arm.rotation.x = 0.4;
            }

            // Rear drive sprocket: 13 teeth per ring, two rings.
            const sprocket = new THREE.Group();
            sprocket.position.set(x, SPROCKET.y, SPROCKET.z);
            this.cylinderX(sprocket, SPROCKET.r * 0.85, 0.42, this.paint, 0, 0, 0, 28);
            this.cylinderX(sprocket, 0.12, 0.5, this.paintDark, 0, 0, 0, 20);
            for (const ring of [-0.13, 0.13]) {
                for (let i = 0; i < 13; i++) {
                    const a = i * Math.PI * 2 / 13;
                    const tooth = this.box(sprocket, 0.06, 0.1, 0.09, this.metal,
                        ring, Math.sin(a) * (SPROCKET.r - 0.01), Math.cos(a) * (SPROCKET.r - 0.01));
                    tooth.rotation.x = -a;
                }
            }
            this.hull.add(sprocket);
            this.sprockets.push(sprocket);

            // Front idler.
            const idler = new THREE.Group();
            idler.position.set(x, IDLER.y, IDLER.z);
            for (const offset of [-0.15, 0.15]) {
                this.cylinderX(idler, IDLER.r, 0.12, this.paint, offset, 0, 0, 28);
            }
            this.cylinderX(idler, 0.09, 0.5, this.paintDark, 0, 0, 0, 16);
            for (let i = 0; i < 6; i++) {
                const a = i * Math.PI / 3;
                this.cylinderX(idler, 0.05, 0.42, this.darkMetal, 0,
                    Math.sin(a) * 0.17, Math.cos(a) * 0.17, 10);
            }
            this.hull.add(idler);
            this.idlers.push(idler);
        }
    }

    // Closed track path in the hull's Y/Z plane, sampled evenly by length.
    buildTrackPath() {
        const points = [];
        const arc = (cz, cy, r, from, to, steps) => {
            for (let i = 0; i <= steps; i++) {
                const a = from + (to - from) * i / steps;
                points.push(new THREE.Vector3(0, cy + Math.sin(a) * r, cz + Math.cos(a) * r));
            }
        };

        const centre = TRACK_THICKNESS / 2;
        const linkR = r => r + TRACK_THICKNESS / 2;

        // Bottom run, front to back, under the road wheels.
        points.push(new THREE.Vector3(0, centre, WHEEL_Z[0] + 0.2));
        for (const z of WHEEL_Z) points.push(new THREE.Vector3(0, centre, z));
        points.push(new THREE.Vector3(0, centre, WHEEL_Z[4] - 0.2));

        // Round the rear sprocket, from below to the top.
        arc(SPROCKET.z, SPROCKET.y, linkR(SPROCKET.r), -Math.PI * 0.62, -Math.PI * 1.5, 14);

        // Top run, rear to front, resting on the road wheels with sag.
        const topY = WHEEL_Y + WHEEL_RADIUS + TRACK_THICKNESS / 2;
        for (let i = WHEEL_Z.length - 1; i >= 0; i--) {
            points.push(new THREE.Vector3(0, topY, WHEEL_Z[i]));
            if (i > 0) {
                const mid = (WHEEL_Z[i] + WHEEL_Z[i - 1]) / 2;
                points.push(new THREE.Vector3(0, topY - 0.035, mid));
            }
        }

        // Round the front idler, from the top down to the bottom run.
        arc(IDLER.z, IDLER.y, linkR(IDLER.r), Math.PI * 0.5, -Math.PI * 0.45, 12);

        const curve = new THREE.CatmullRomCurve3(points, true, "centripetal", 0.3);
        const length = curve.getLength();

        const samples = 720;
        const positions = [];
        const tangents = [];
        for (let i = 0; i < samples; i++) {
            const u = i / samples;
            positions.push(curve.getPointAt(u));
            tangents.push(curve.getTangentAt(u));
        }

        // Average point, to tell which side of each link faces outward.
        const middle = new THREE.Vector3();
        for (const p of positions) middle.add(p);
        middle.divideScalar(positions.length);

        return { positions, tangents, length, middle, samples };
    }

    buildTracks() {
        const path = this.buildTrackPath();
        const count = Math.round(path.length / LINK_PITCH);

        // Each link: a shoe with a raised grouser bar and a centre guide horn.
        const shoeGeometry = new THREE.BoxGeometry(TRACK_WIDTH, TRACK_THICKNESS * 0.6, LINK_PITCH * 0.92);
        const grouserGeometry = new THREE.BoxGeometry(TRACK_WIDTH * 0.95, 0.03, 0.03);
        grouserGeometry.translate(0, -TRACK_THICKNESS * 0.42, 0);
        const hornGeometry = new THREE.BoxGeometry(0.05, 0.1, 0.07);
        hornGeometry.translate(0, 0.08, 0);

        for (const side of [-1, 1]) {
            const shoes = new THREE.InstancedMesh(shoeGeometry, this.trackSteel, count);
            const grousers = new THREE.InstancedMesh(grouserGeometry, this.trackSteel, count);
            const horns = new THREE.InstancedMesh(hornGeometry, this.metal, count);

            for (const mesh of [shoes, grousers, horns]) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.frustumCulled = false;
                this.hull.add(mesh);
            }

            const system = {
                side,
                x: side * TRACK_X,
                path,
                count,
                meshes: [shoes, grousers, horns],
                phase: 0
            };

            this.trackSystems.push(system);
            this.positionTrackLinks(system);
        }
    }

    positionTrackLinks(system) {
        const { path, count, meshes, x } = system;
        const matrix = new THREE.Matrix4();
        const quaternion = new THREE.Quaternion();
        const position = new THREE.Vector3();
        const scale = new THREE.Vector3(1, 1, 1);
        const basis = new THREE.Matrix4();
        const right = new THREE.Vector3();
        const up = new THREE.Vector3();
        const toPoint = new THREE.Vector3();

        for (let i = 0; i < count; i++) {
            const u = ((i / count + system.phase) % 1 + 1) % 1;
            const index = Math.floor(u * path.samples) % path.samples;

            const p = path.positions[index];
            const t = path.tangents[index];

            // Outward normal: perpendicular to the tangent, away from the
            // middle of the loop. The horns point inward, shoes outward.
            up.set(0, -t.z, t.y);
            toPoint.copy(p).sub(path.middle);
            if (up.dot(toPoint) < 0) up.negate();

            // Local Y points inward (towards the wheels).
            const inward = up.clone().negate();
            right.crossVectors(inward, t).normalize();
            basis.makeBasis(right, inward, t);
            quaternion.setFromRotationMatrix(basis);

            position.set(x, p.y, p.z);
            matrix.compose(position, quaternion, scale);

            for (const mesh of meshes) mesh.setMatrixAt(i, matrix);
        }

        for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    }

    // -----------------------------------------------------------------
    // Turret

    buildTurret() {
        // The turret ring sits forward of the hull's middle.
        this.turret.position.set(0, HULL_ROOF_Y, 0.4);
        this.hull.add(this.turret);

        // Turret ring collar.
        this.addMesh(this.turret, new THREE.CylinderGeometry(1.0, 1.04, 0.08, 48), this.paintDark, 0, 0.03, 0);

        // Hemispherical cast dome: wide at the base, rounding over to a
        // flatter roof, slightly longer than it is wide.
        const profile = [
            [0.0, 0.0],
            [1.12, 0.0],
            [1.17, 0.1],
            [1.16, 0.22],
            [1.1, 0.38],
            [0.98, 0.54],
            [0.8, 0.68],
            [0.55, 0.78],
            [0.25, 0.82],
            [0.0, 0.83]
        ].map(([r, y]) => new THREE.Vector2(r, y));

        const domeGeometry = new THREE.LatheGeometry(profile, 56);
        domeGeometry.scale(1.0, 1.0, 1.05);
        domeGeometry.translate(0, 0.04, -0.02);
        this.addMesh(this.turret, domeGeometry, this.castSteel);

        // Casting seam around the dome.
        const seam = this.addMesh(this.turret, new THREE.TorusGeometry(1.15, 0.012, 6, 64), this.paintDark, 0, 0.28, -0.02);
        seam.rotation.x = Math.PI / 2;
        seam.scale.set(1, 1.05, 1);

        // Opening in the dome front where the mantlet sits.
        this.box(this.turret, 0.7, 0.5, 0.2, this.paintDark, 0, 0.36, 1.02);

        // Gunner's sight aperture (left) and coaxial MG port (right).
        this.box(this.turret, 0.14, 0.12, 0.1, this.paintDark, 0.42, 0.5, 1.05);
        this.box(this.turret, 0.1, 0.06, 0.02, this.glass, 0.42, 0.5, 1.1);
        this.cylinderZ(this.turret, 0.035, 0.035, 0.22, this.darkMetal, -0.38, 0.33, 1.27, 10);

        // Ventilator dome, front right of the turret roof.
        const vent = this.addMesh(this.turret, new THREE.SphereGeometry(0.16, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.paint, -0.42, 0.72, 0.42);
        vent.scale.set(1, 0.6, 1);

        // Commander's cupola, rear left, with vision blocks and hatch.
        const cupola = new THREE.Group();
        cupola.position.set(0.42, 0.78, -0.22);
        this.turret.add(cupola);
        this.addMesh(cupola, new THREE.CylinderGeometry(0.37, 0.4, 0.2, 32), this.castSteel, 0, 0.08, 0);
        for (let i = 0; i < 5; i++) {
            const a = -0.9 + i * 0.45;
            const block = this.box(cupola, 0.12, 0.08, 0.06, this.glass,
                Math.sin(a) * 0.37, 0.1, Math.cos(a) * 0.37);
            block.rotation.y = a;
        }
        this.addMesh(cupola, new THREE.CylinderGeometry(0.3, 0.3, 0.05, 28), this.paint, 0, 0.2, 0);
        this.addMesh(cupola, new THREE.SphereGeometry(0.035, 8, 8), this.darkMetal, 0.1, 0.24, 0);
        // TPK-1 commander's sight head.
        this.box(cupola, 0.12, 0.12, 0.14, this.paintDark, -0.08, 0.27, 0.16);

        // Loader's hatch, right, with the 12.7 mm DShK anti-aircraft mount.
        const loader = new THREE.Group();
        loader.position.set(-0.45, 0.76, -0.25);
        this.turret.add(loader);
        this.addMesh(loader, new THREE.CylinderGeometry(0.3, 0.32, 0.06, 28), this.paint, 0, 0.02, 0);
        this.addMesh(loader, new THREE.TorusGeometry(0.34, 0.025, 6, 32), this.darkMetal, 0, 0.07, 0).rotation.x = Math.PI / 2;
        const post = this.addMesh(loader, new THREE.CylinderGeometry(0.03, 0.03, 0.32, 10), this.darkMetal, 0.25, 0.22, 0.1);
        post.rotation.z = 0.1;
        const dshk = new THREE.Group();
        dshk.position.set(0.25, 0.4, 0.12);
        loader.add(dshk);
        this.cylinderZ(dshk, 0.022, 0.03, 1.1, this.darkMetal, 0, 0, 0.55, 10);
        this.box(dshk, 0.1, 0.12, 0.4, this.darkMetal, 0, 0, -0.05);
        this.box(dshk, 0.12, 0.16, 0.18, this.paintDark, -0.1, -0.06, 0.0);
        this.cylinderZ(dshk, 0.04, 0.04, 0.06, this.darkMetal, 0, 0, 0.95, 10);
        // The ring turns and the gun tips up and down to follow the aim.
        this.mgRing = loader;
        this.mg = dshk;
        this.mgFlashMesh = new THREE.Mesh(
            new THREE.ConeGeometry(0.06, 0.32, 6).rotateX(Math.PI / 2).translate(0, 0, 1.16),
            new THREE.MeshBasicMaterial({ color: 0xffc061, transparent: true, opacity: 0.9 })
        );
        this.mgFlashMesh.visible = false;
        dshk.add(this.mgFlashMesh);
        this.mgFlashTime = 0;

        // Hand rails around the turret sides.
        for (const side of [-1, 1]) {
            this.tube(this.turret, [
                [side * 1.08, 0.42, 0.55],
                [side * 1.15, 0.42, 0.2],
                [side * 1.17, 0.4, -0.25],
                [side * 1.12, 0.38, -0.7]
            ], 0.016, this.darkMetal);
        }

        // Stowage boxes on the turret rear.
        this.box(this.turret, 0.7, 0.28, 0.24, this.paint, 0, 0.28, -1.22);
        this.box(this.turret, 0.72, 0.03, 0.26, this.paintDark, 0, 0.43, -1.22);

        // Lifting hooks on the dome.
        for (const [x, z] of [[0.75, 0.5], [-0.75, 0.5], [0, -0.95]]) {
            const hook = this.addMesh(this.turret, new THREE.TorusGeometry(0.05, 0.015, 6, 12), this.darkMetal, x, 0.62, z);
            hook.rotation.x = Math.PI / 2;
        }
    }

    // -----------------------------------------------------------------
    // Gun

    buildGun() {
        // Trunnions near the front of the turret ring.
        this.gun.position.set(0, 0.36, 0.55);
        this.turret.add(this.gun);

        // Mantlet: a narrow rounded casting that elevates with the gun.
        const mantletGeometry = new THREE.CylinderGeometry(0.32, 0.36, 0.62, 32);
        mantletGeometry.rotateZ(Math.PI / 2);
        const mantlet = this.addMesh(this.gun, mantletGeometry, this.castSteel, 0, 0, 0.5);
        mantlet.scale.set(1, 0.92, 0.8);

        // The barrel slides back on firing, so it has its own group.
        this.barrel = new THREE.Group();
        this.gun.add(this.barrel);

        // D-10T barrel: tapered tube, about 4.25 m outside the mantlet,
        // 5.35 m in all, which puts the muzzle 9 m from the hull's rear.
        const start = 0.75;
        const muzzle = 5.0;
        const length = muzzle - start;

        this.cylinderZ(this.barrel, 0.072, 0.098, length, this.paint,
            0, 0, start + length / 2, 28);

        // Thicker section where the barrel leaves the mantlet.
        this.cylinderZ(this.barrel, 0.11, 0.12, 0.45, this.castSteel, 0, 0, start + 0.12, 28);

        // Counterweight band near the muzzle, and the muzzle face.
        this.cylinderZ(this.barrel, 0.088, 0.088, 0.26, this.paint, 0, 0, muzzle - 0.22, 24);
        this.cylinderZ(this.barrel, 0.074, 0.074, 0.04, this.paintDark, 0, 0, muzzle - 0.01, 24);

        // Bore, so the muzzle looks hollow from the front.
        const bore = this.cylinderZ(this.barrel, 0.05, 0.05, 0.05, this.rubber, 0, 0, muzzle + 0.005, 20);
        bore.castShadow = false;

        this.muzzleZ = muzzle;
    }

    buildMuzzleFlash() {
        this.muzzleFlash = new THREE.Group();
        this.gun.add(this.muzzleFlash);

        const material = new THREE.MeshBasicMaterial({
            color: 0xffa52b,
            transparent: true,
            opacity: 0.95
        });

        const flash = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), material);
        flash.scale.set(0.9, 0.9, 2.0);
        flash.position.z = 0.35;
        this.muzzleFlash.add(flash);

        // Side jets.
        for (const side of [-1, 1]) {
            const jet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), material);
            jet.scale.set(2.2, 0.6, 0.6);
            jet.position.set(side * 0.3, 0, 0.05);
            this.muzzleFlash.add(jet);
        }

        this.muzzleFlash.position.set(0, 0, this.muzzleZ + 0.02);
        this.muzzleFlash.visible = false;

        if (this.options.light) {
            this.flashLight = new THREE.PointLight(0xff8a22, 0, 14);
            this.muzzleFlash.add(this.flashLight);
        } else {
            this.flashLight = { intensity: 0 };
        }

        this.flashTime = 0;
    }

    // -----------------------------------------------------------------
    // Public API

    setPosition(x, z) {
        this.hull.position.x = x;
        this.hull.position.z = z;
    }

    // angle is in radians, positive raises the barrel.
    setGunElevation(angle) {
        // A positive X rotation tips the barrel down, so flip the sign.
        this.gun.rotation.x = -THREE.MathUtils.clamp(
            angle,
            this.minGunElevation,
            this.maxGunElevation
        );
    }

    getMuzzlePosition() {
        const position = new THREE.Vector3(0, 0, this.muzzleZ);
        this.gun.updateWorldMatrix(true, false);
        return position.applyMatrix4(this.gun.matrixWorld);
    }

    getShotDirection() {
        const direction = new THREE.Vector3(0, 0, 1);
        const quaternion = new THREE.Quaternion();

        this.gun.getWorldQuaternion(quaternion);
        return direction.applyQuaternion(quaternion).normalize();
    }

    mgFlash() {
        this.mgFlashMesh.visible = true;
        this.mgFlashMesh.rotation.z = Math.random() * Math.PI;
        this.mgFlashTime = 0.04;
    }

    fireEffect() {
        this.muzzleFlash.visible = true;
        this.flashLight.intensity = 10;
        this.flashTime = 0.1;
        this.recoil = 1; // the barrel slides back in its cradle
    }

    update(deltaTime) {
        const distance = this.speed * deltaTime;

        for (const system of this.trackSystems) {
            // Moving forward, the bottom run travels backward in hull space,
            // which is forward along the path as it was built.
            system.phase = (system.phase + distance / system.path.length) % 1;
            this.positionTrackLinks(system);
        }

        for (const wheel of this.wheels) {
            wheel.rotation.x += distance / WHEEL_RADIUS;
        }
        for (const sprocket of this.sprockets) {
            sprocket.rotation.x += distance / SPROCKET.r;
        }
        for (const idler of this.idlers) {
            idler.rotation.x += distance / IDLER.r;
        }

        // Barrel recoil: straight back, then a slower return.
        if (this.recoil > 0) {
            this.recoil = Math.max(0, this.recoil - deltaTime * 1.4);
        }
        this.barrel.position.z = -0.3 * Math.pow(this.recoil || 0, 1.5);

        if (this.mgFlashTime > 0) {
            this.mgFlashTime -= deltaTime;
            if (this.mgFlashTime <= 0) this.mgFlashMesh.visible = false;
        }

        if (this.flashTime > 0) {
            this.flashTime -= deltaTime;

            if (this.flashTime <= 0) {
                this.muzzleFlash.visible = false;
                this.flashLight.intensity = 0;
            }
        }
    }
}
