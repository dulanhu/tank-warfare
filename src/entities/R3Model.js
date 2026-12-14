import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { Tank3D } from "./Tank3D.js";
import {
    R3_HULL, R3_TURRET, R3_WHEELS, R3_WHEEL_RADIUS, R3_WHEEL_X, R3_RIFLE_X, R3_RIFLE
} from "../combat/R3Armor.js";

// OTO Melara R3 Capraia T106 FA, our own low-detail model built from
// public photographs and figures: a 4x4 amphibious hull of flat welded
// aluminium plates, 4.86 m long and 1.78 m wide; a large sloped front
// plate with two headlights; the driver's raised cupola at the front with
// five vision blocks and the commander's low cupola behind it to the
// right; a door in each side; the engine at the rear behind a louvred
// deck; and a small turret at the rear carrying two 106 mm M40
// recoilless rifles outside it, each with a .50 spotting rifle on top.
//
// The hull and turret are built from the same plates as the armour model
// (combat/R3Armor.js), so what you see is what the shells meet.
//
// Axes match the T-54 model: +Z forward, +Y up, +X the vehicle's left.

const ROOF_Y = 1.52;
const TURRET_Z = -0.85;

// A closed convex solid from planes { n, w } (n·p <= w inside).
function convexGeometry(planes) {
    const points = [];
    const eps = 1e-5;
    for (let i = 0; i < planes.length; i++) {
        for (let j = i + 1; j < planes.length; j++) {
            for (let k = j + 1; k < planes.length; k++) {
                const a = planes[i].n, b = planes[j].n, c = planes[k].n;
                const bc = new THREE.Vector3().crossVectors(b, c);
                const det = a.dot(bc);
                if (Math.abs(det) < 1e-9) continue;
                const p = bc.multiplyScalar(planes[i].w)
                    .add(new THREE.Vector3().crossVectors(c, a).multiplyScalar(planes[j].w))
                    .add(new THREE.Vector3().crossVectors(a, b).multiplyScalar(planes[k].w))
                    .divideScalar(det);
                if (planes.every(pl => pl.n.dot(p) <= pl.w + eps)) {
                    if (!points.some(q => q.distanceToSquared(p) < 1e-8)) points.push(p);
                }
            }
        }
    }

    const positions = [];
    for (const plane of planes) {
        const on = points.filter(p => Math.abs(plane.n.dot(p) - plane.w) < 1e-4);
        if (on.length < 3) continue;
        const centre = on.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(on.length);
        const u = new THREE.Vector3().subVectors(on[0], centre).normalize();
        const v = new THREE.Vector3().crossVectors(plane.n, u);
        on.sort((p, q) => {
            const dp = p.clone().sub(centre), dq = q.clone().sub(centre);
            return Math.atan2(dp.dot(v), dp.dot(u)) - Math.atan2(dq.dot(v), dq.dot(u));
        });
        for (let i = 1; i < on.length - 1; i++) {
            const a = on[0], b = on[i], c = on[i + 1];
            const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
            const tri = normal.dot(plane.n) >= 0 ? [a, b, c] : [a, c, b];
            for (const p of tri) positions.push(p.x, p.y, p.z);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    // Plates need some texture coordinates for the paint's noise map.
    const uv = [];
    for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] + positions[i + 2], positions[i + 1] + positions[i + 2] * 0.5);
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    return geometry;
}

export class R3Model extends Tank3D {
    constructor(scene, options = {}) {
        super(scene, options);
        // M40 mount on the R3 T106: -7° to +10° (published figure).
        this.minGunElevation = THREE.MathUtils.degToRad(-7);
        this.maxGunElevation = THREE.MathUtils.degToRad(10);
        // Gunner's periscope on the turret roof, in turret space.
        this.sightOffset = new THREE.Vector3(0.2, 0.62, 0.3);
        this.steerAngle = 0;
        this.nextTube = 0;
    }

    buildHull() {
        const hull = this.hull;
        this.addMesh(hull, convexGeometry(R3_HULL.planes), this.paint);

        // Weld seams along the edges of the front plate.
        for (const side of [-1, 1]) {
            this.tube(hull, [
                [side * 0.735, 0.8, 2.43], [side * 0.725, 1.16, 1.89], [side * 0.7, ROOF_Y, 1.35]
            ], 0.014, this.paintDark);
        }

        // Driver's raised cupola at the front, five vision blocks.
        const driver = new THREE.Group();
        driver.position.set(0, ROOF_Y, 1.3);
        hull.add(driver);
        const cupola = this.profileX(driver, [[-0.22, 0], [0.12, 0], [0.24, 0.1], [0.22, 0.2], [-0.22, 0.2]], 0.66, this.paint);
        cupola.position.y = -0.01;
        for (let i = 0; i < 5; i++) {
            const a = (i - 2) * 0.32;
            const block = this.box(driver, 0.1, 0.06, 0.03, this.glass, Math.sin(a) * 0.24, 0.13, 0.17 + Math.cos(a) * 0.04);
            block.rotation.y = a;
        }
        this.cylinderX(driver, 0.2, 0.04, this.paintDark, 0, 0.22, -0.05, 20).rotation.set(0, 0, 0);

        // Commander's low cupola, behind the driver and to the right.
        const commander = new THREE.Group();
        commander.position.set(-0.36, ROOF_Y, 0.55);
        hull.add(commander);
        this.addMesh(commander, new THREE.CylinderGeometry(0.29, 0.31, 0.14, 24), this.paint, 0, 0.07, 0);
        this.addMesh(commander, new THREE.CylinderGeometry(0.24, 0.24, 0.04, 20), this.paintDark, 0, 0.16, 0);
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2;
            const block = this.box(commander, 0.08, 0.06, 0.04, this.glass, Math.sin(a) * 0.29, 0.09, Math.cos(a) * 0.29);
            block.rotation.y = a;
        }

        // Two headlights high on the front plate, with guards.
        for (const side of [-1, 1]) {
            const x = side * 0.5;
            const lamp = this.cylinderZ(hull, 0.07, 0.08, 0.12, this.darkMetal, x, 1.16, 1.95, 14);
            lamp.rotation.x = Math.PI / 2;
            this.cylinderZ(hull, 0.06, 0.06, 0.02, this.lamp, x, 1.16, 2.02, 14);
            this.tube(hull, [[x + 0.1, 1.08, 1.98], [x + 0.1, 1.26, 2.06], [x - 0.1, 1.26, 2.06], [x - 0.1, 1.08, 1.98]], 0.01, this.darkMetal);
        }

        // Side doors with a vision block, between the wheels.
        for (const side of [-1, 1]) {
            this.box(hull, 0.03, 0.62, 0.78, this.paintDark, side * 0.745, 0.82, 0.0);
            this.box(hull, 0.04, 0.56, 0.72, this.paint, side * 0.75, 0.82, 0.0);
            this.box(hull, 0.02, 0.08, 0.16, this.glass, side * 0.772, 0.98, 0.05);
            this.box(hull, 0.05, 0.03, 0.12, this.darkMetal, side * 0.78, 0.72, -0.25);
        }

        // Mudguards over the wheels.
        for (const wheel of R3_WHEELS) {
            const x = wheel.side * R3_WHEEL_X;
            this.box(hull, 0.34, 0.03, 0.62, this.paint, x, 0.95, wheel.z);
            for (const end of [-1, 1]) {
                const flap = this.box(hull, 0.34, 0.03, 0.3, this.paint, x, 0.88, wheel.z + end * 0.42);
                flap.rotation.x = end * 0.55;
            }
        }

        // Engine deck louvres and the louvred rear plate.
        for (let i = 0; i < 4; i++) {
            const t = (i + 0.5) / 4;
            const louvre = this.box(hull, 1.1, 0.02, 0.07, this.paintDark, 0,
                ROOF_Y - t * 0.22 + 0.02, -2.05 - t * 0.38 + 0.01);
            louvre.rotation.x = -0.5;
        }
        for (let i = 0; i < 6; i++) {
            this.box(hull, 1.05, 0.03, 0.03, this.paintDark, 0, 0.72 + i * 0.09, -2.445);
        }
        // Exhaust on the right rear, tow hooks, aerial.
        this.cylinderZ(hull, 0.045, 0.045, 0.3, this.darkMetal, -0.55, 1.4, -2.5, 10);
        for (const z of [2.0, -2.46]) {
            for (const side of [-1, 1]) {
                const hook = this.addMesh(hull, new THREE.TorusGeometry(0.06, 0.02, 6, 12, Math.PI * 1.3),
                    this.darkMetal, side * 0.45, 0.52, z + (z > 0 ? 0.38 : 0));
                hook.rotation.set(0, Math.PI / 2, Math.PI / 2);
            }
        }
        this.addMesh(hull, new THREE.CylinderGeometry(0.008, 0.012, 1.6, 5), this.darkMetal, 0.55, ROOF_Y + 0.8, -1.7);
        this.addMesh(hull, new THREE.CylinderGeometry(0.04, 0.05, 0.08, 10), this.darkMetal, 0.55, ROOF_Y + 0.04, -1.7);
    }

    buildFenderStowage() { }
    buildTracks() { }

    buildRunningGear() {
        this.steerGroups = [];
        for (const wheel of R3_WHEELS) {
            const mount = new THREE.Group();
            mount.position.set(wheel.side * R3_WHEEL_X, R3_WHEEL_RADIUS, wheel.z);
            this.hull.add(mount);
            if (wheel.z > 0) this.steerGroups.push(mount);

            const spin = new THREE.Group();
            mount.add(spin);
            const tyre = this.cylinderX(spin, R3_WHEEL_RADIUS, 0.3, this.rubber, 0, 0, 0, 24);
            tyre.castShadow = true;
            const rim = this.cylinderX(spin, 0.24, 0.31, this.paintDark, 0, 0, 0, 16);
            rim.castShadow = false;
            const hub = this.cylinderX(spin, 0.09, 0.33, this.darkMetal, 0, 0, 0, 10);
            hub.castShadow = false;
            for (let i = 0; i < 6; i++) {
                const a = i / 6 * Math.PI * 2;
                this.box(spin, 0.33, 0.035, 0.035, this.darkMetal, 0, Math.sin(a) * 0.16, Math.cos(a) * 0.16).castShadow = false;
            }
            // Tread blocks across the tyre.
            for (let i = 0; i < 14; i++) {
                const a = i / 14 * Math.PI * 2;
                const lug = this.box(spin, 0.28, 0.03, 0.06, this.rubber, 0,
                    Math.sin(a) * (R3_WHEEL_RADIUS + 0.005), Math.cos(a) * (R3_WHEEL_RADIUS + 0.005));
                lug.rotation.x = -a;
                lug.castShadow = false;
            }
            this.wheels.push(spin);
        }
    }

    buildTurret() {
        this.turret.position.set(0, ROOF_Y, TURRET_Z);
        this.hull.add(this.turret);
        this.addMesh(this.turret, new THREE.CylinderGeometry(0.52, 0.55, 0.06, 32), this.paintDark, 0, 0.02, 0);
        this.addMesh(this.turret, convexGeometry(R3_TURRET.planes), this.paint);

        // Gunner's periscope sight and the roof hatch.
        this.box(this.turret, 0.16, 0.16, 0.2, this.paintDark, 0.2, 0.5, 0.25);
        this.box(this.turret, 0.13, 0.08, 0.02, this.glass, 0.2, 0.53, 0.36);
        this.addMesh(this.turret, new THREE.CylinderGeometry(0.22, 0.22, 0.04, 18), this.paintDark, -0.08, 0.44, -0.22);

        // No machine gun of its own: the spotting rifle stands in for it
        // (see buildGun). These are set there.
    }

    buildGun() {
        // Trunnions across the turret, near its top.
        this.gun.position.set(0, 0.3, 0.05);
        this.turret.add(this.gun);
        this.cylinderX(this.gun, 0.035, R3_RIFLE_X * 2, this.darkMetal, 0, 0, 0, 10);
        for (const side of [-1, 1]) {
            this.box(this.gun, 0.12, 0.1, 0.24, this.paintDark, side * 0.5, 0, 0);
        }

        this.barrel = new THREE.Group();
        this.gun.add(this.barrel);

        for (const side of [-1, 1]) {
            const x = side * R3_RIFLE_X;
            // Cradle around the rifle.
            this.box(this.barrel, 0.2, 0.18, 0.34, this.paint, x, 0, 0);
            // Barrel, slightly tapered, to the muzzle.
            const length = R3_RIFLE.z1 - 0.2;
            this.cylinderZ(this.barrel, 0.062, 0.07, length, this.paint, x, 0, 0.2 + length / 2, 18);
            this.cylinderZ(this.barrel, 0.072, 0.072, 0.05, this.paintDark, x, 0, R3_RIFLE.z1 - 0.03, 18);
            const bore = this.cylinderZ(this.barrel, 0.053, 0.053, 0.03, this.rubber, x, 0, R3_RIFLE.z1 + 0.005, 14);
            bore.castShadow = false;
            // Chamber, wider, with its rows of vent holes.
            this.cylinderZ(this.barrel, 0.1, 0.105, 0.85, this.paint, x, 0, -0.225, 18);
            for (let i = 0; i < 5; i++) {
                this.cylinderZ(this.barrel, 0.106, 0.106, 0.025, this.paintDark, x, 0, -0.55 + i * 0.16, 18);
            }
            // Breech and the venturi that vents the gas out of the back.
            this.cylinderZ(this.barrel, 0.06, 0.088, 0.26, this.darkMetal, x, 0, -0.78, 16);
            const venturi = this.cylinderZ(this.barrel, 0.045, 0.045, 0.03, this.rubber, x, 0, -0.92, 12);
            venturi.castShadow = false;
            // Spotting rifle on top.
            this.cylinderZ(this.barrel, 0.016, 0.018, 1.8, this.darkMetal, x, 0.115, 0.65, 8);
            this.box(this.barrel, 0.06, 0.07, 0.34, this.darkMetal, x, 0.1, -0.1);
            this.box(this.barrel, 0.04, 0.06, 0.05, this.darkMetal, x, 0.06, 0.6);
        }

        // The right rifle's spotting rifle is aimed with the main guns and
        // fired on Space; it plays the part of the machine gun.
        this.mgRing = new THREE.Group();
        this.mgRing.position.set(-R3_RIFLE_X, 0.115, 0.55);
        this.barrel.add(this.mgRing);
        this.mg = new THREE.Group();
        this.mgRing.add(this.mg);
        this.mgFlashMesh = new THREE.Mesh(
            new THREE.ConeGeometry(0.04, 0.22, 6).rotateX(Math.PI / 2).translate(0, 0, 1.12),
            new THREE.MeshBasicMaterial({ color: 0xffd8a0, transparent: true, opacity: 0.9 })
        );
        this.mgFlashMesh.visible = false;
        this.mg.add(this.mgFlashMesh);
        this.mgFlashTime = 0;

        this.muzzleZ = R3_RIFLE.muzzle;
    }

    buildMuzzleFlash() {
        this.muzzleFlash = new THREE.Group();
        this.barrel.add(this.muzzleFlash);
        const front = new THREE.MeshBasicMaterial({ color: 0xffa52b, transparent: true, opacity: 0.95 });
        const back = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.85 });
        this.tubeFlashes = [];
        for (const side of [1, -1]) {
            const x = side * R3_RIFLE_X;
            const pair = new THREE.Group();
            const flash = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), front);
            flash.scale.set(1, 1, 2.2);
            flash.position.set(x, 0, R3_RIFLE.muzzle + 0.25);
            pair.add(flash);
            // The back-blast: a long cone of hot gas out of the venturi.
            const blast = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.4, 12).rotateX(-Math.PI / 2).translate(0, 0, -1.2), back);
            blast.position.set(x, 0, -0.93);
            pair.add(blast);
            pair.visible = false;
            this.muzzleFlash.add(pair);
            this.tubeFlashes.push(pair);
        }
        this.muzzleFlash.visible = false;
        if (this.options.light) {
            this.flashLight = new THREE.PointLight(0xff8a22, 0, 14);
            this.flashLight.position.set(0, 0, R3_RIFLE.muzzle);
            this.muzzleFlash.add(this.flashLight);
        } else {
            this.flashLight = { intensity: 0 };
        }
        this.flashTime = 0;
    }

    // Which rifle fires next: 0 the left one, 1 the right one.
    tubeX(tube = this.nextTube) {
        return tube === 0 ? R3_RIFLE_X : -R3_RIFLE_X;
    }

    getMuzzlePosition() {
        this.barrel.updateWorldMatrix(true, false);
        return new THREE.Vector3(this.tubeX(), 0, R3_RIFLE.muzzle).applyMatrix4(this.barrel.matrixWorld);
    }

    // Back-blast area behind the firing rifle, in world space.
    getBackblastPosition(tube = this.nextTube) {
        this.barrel.updateWorldMatrix(true, false);
        return new THREE.Vector3(this.tubeX(tube), 0, -1.6).applyMatrix4(this.barrel.matrixWorld);
    }

    fireEffect() {
        const tube = this.nextTube;
        this.tubeFlashes.forEach((pair, i) => { pair.visible = i === tube; });
        if (this.flashLight.position) this.flashLight.position.x = this.tubeX(tube);
        this.muzzleFlash.visible = true;
        this.flashLight.intensity = 10;
        this.flashTime = 0.12;
        this.recoil = 0; // recoilless: the rifle does not move back
        this.lastTube = tube;
        this.nextTube = 1 - tube;
    }

    update(deltaTime) {
        super.update(deltaTime);
        this.barrel.position.z = 0;
        for (const mount of this.steerGroups) {
            mount.rotation.y += (this.steerAngle - mount.rotation.y) * Math.min(1, deltaTime * 8);
        }
    }
}
