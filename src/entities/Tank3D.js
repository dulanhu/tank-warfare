
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class Tank3D {
    constructor(scene) {
        this.scene = scene;
        this.speed = 0;
        this.trackSystems = [];

        // Gun depression and elevation of the real T-54 (degrees from level).
        // Positive means up.
        this.minGunElevation = THREE.MathUtils.degToRad(-5);
        this.maxGunElevation = THREE.MathUtils.degToRad(18);

        this.green = new THREE.MeshStandardMaterial({
            color: 0x43543a,
            roughness: 0.85,
            metalness: 0.12
        });

        this.lightGreen = new THREE.MeshStandardMaterial({
            color: 0x65734c,
            roughness: 0.8
        });

        this.darkGreen = new THREE.MeshStandardMaterial({
            color: 0x293729,
            roughness: 0.9
        });

        this.metal = new THREE.MeshStandardMaterial({
            color: 0x777a72,
            metalness: 0.65,
            roughness: 0.55
        });

        this.darkMetal = new THREE.MeshStandardMaterial({
            color: 0x252a27,
            metalness: 0.5,
            roughness: 0.8
        });

        this.rubber = new THREE.MeshStandardMaterial({
            color: 0x171917,
            roughness: 1
        });

        this.trackMaterial = new THREE.MeshStandardMaterial({
            color: 0x41443d,
            metalness: 0.4,
            roughness: 0.9
        });

        this.canvas = new THREE.MeshStandardMaterial({
            color: 0x75634a,
            roughness: 1
        });

        this.canvasDark = new THREE.MeshStandardMaterial({
            color: 0x514533,
            roughness: 1
        });

        this.hull = new THREE.Group();
        // Yaw first, then pitch and roll around the tank's own axes,
        // so the hull can tilt to follow the ground.
        this.hull.rotation.order = "YXZ";
        this.scene.add(this.hull);

        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.buildHull();
        this.buildTracks();
        this.buildTurret();
        this.buildMuzzleFlash();

        this.hull.position.set(0, 2.15, 0);
    }

    addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    box(parent, w, h, l, material, x = 0, y = 0, z = 0) {
        return this.addMesh(
            parent,
            new THREE.BoxGeometry(w, h, l),
            material, x, y, z
        );
    }

    cylinder(parent, radius, length, material, x = 0, y = 0, z = 0) {
        const mesh = this.addMesh(
            parent,
            new THREE.CylinderGeometry(radius, radius, length, 32),
            material, x, y, z
        );

        mesh.rotation.z = Math.PI / 2;
        return mesh;
    }

    // Cylinder with its long axis pointing along the tank's Z axis.
    cylinderZ(parent, radius, length, material, x, y, z) {
        const mesh = this.addMesh(
            parent,
            new THREE.CylinderGeometry(radius, radius, length, 32),
            material, x, y, z
        );

        mesh.rotation.x = Math.PI / 2;
        return mesh;
    }

    addCable(parent, points, radius = 0.035, material = this.darkMetal) {
        const curve = new THREE.CatmullRomCurve3(
            points.map(p => new THREE.Vector3(p[0], p[1], p[2]))
        );

        return this.addMesh(
            parent,
            new THREE.TubeGeometry(curve, 40, radius, 8, false),
            material
        );
    }

    buildHull() {
        // Main hull armor.
        this.box(this.hull, 3.25, 0.9, 5.6, this.green, 0, 1.05, -0.05);
        this.box(this.hull, 2.95, 0.65, 4.15, this.lightGreen, 0, 1.68, -0.25);

        const glacis = this.box(
            this.hull, 2.95, 0.82, 1.5,
            this.green, 0, 1.62, 2.0
        );
        glacis.rotation.x = -0.38;

        this.box(this.hull, 2.85, 0.2, 1.35, this.darkGreen, 0, 1.98, -2.0);

        // Front armor details.
        this.box(this.hull, 2.8, 0.12, 0.18, this.darkMetal, 0, 1.28, 2.82);

        for (let i = 0; i < 7; i++) {
            this.box(
                this.hull, 0.12, 0.035, 0.85,
                this.darkMetal, -1.0 + i * 0.33, 2.1, -2.0
            );
        }

        // Side fenders and headlights.
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.35, 0.15, 5.1,
                this.darkGreen, side * 1.75, 1.05, 0
            );

            this.box(
                this.hull, 0.12, 0.45, 3.7,
                this.green, side * 1.67, 1.35, -0.2
            );

            const headlight = this.addMesh(
                this.hull,
                new THREE.SphereGeometry(0.13, 16, 12),
                this.metal,
                side * 1.25, 1.55, 2.65
            );

            headlight.scale.set(1, 0.8, 0.5);

            this.box(
                this.hull, 0.25, 0.12, 0.15,
                this.darkMetal, side * 1.25, 1.4, 2.65
            );

            this.box(
                this.hull, 0.28, 0.15, 0.22,
                this.darkMetal, side * 1.15, 0.8, 2.8
            );

            // Fender support brackets.
            for (let i = 0; i < 4; i++) {
                this.box(
                    this.hull, 0.09, 0.25, 0.12,
                    this.darkMetal,
                    side * 1.72, 1.0, -1.8 + i * 1.05
                );
            }

            // Small fender storage boxes.
            this.box(
                this.hull, 0.48, 0.27, 0.58,
                this.green, side * 1.75, 1.35, -1.85
            );

            this.box(
                this.hull, 0.5, 0.07, 0.6,
                this.lightGreen, side * 1.75, 1.51, -1.85
            );

            // Small side fittings.
            for (let i = 0; i < 3; i++) {
                this.cylinder(
                    this.hull, 0.045, 0.13,
                    this.darkMetal,
                    side * 1.91, 1.22, -0.9 + i * 0.65
                );
            }
        }

        // Rear engine deck.
        this.box(this.hull, 2.65, 0.16, 1.25, this.darkGreen, 0, 2.02, -2.0);

        // Engine ventilation grilles.
        for (const side of [-1, 1]) {
            const grilleX = side * 0.72;

            this.box(
                this.hull, 0.92, 0.035, 1.05,
                this.darkMetal, grilleX, 2.12, -1.98
            );

            for (let i = 0; i < 10; i++) {
                this.box(
                    this.hull, 0.045, 0.045, 0.92,
                    this.metal,
                    grilleX - 0.4 + i * 0.09,
                    2.15,
                    -1.98
                );
            }

            // Engine deck hinges.
            for (let i = 0; i < 3; i++) {
                this.box(
                    this.hull, 0.12, 0.06, 0.18,
                    this.darkMetal,
                    side * 1.25, 2.12, -2.35 + i * 0.35
                );
            }
        }

        // Rear access panels.
        this.box(this.hull, 2.6, 0.12, 0.3, this.green, 0, 1.75, -2.75);

        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.75, 0.08, 0.42,
                this.darkGreen, side * 0.85, 1.82, -2.7
            );
        }

        // Rear fuel drums.
        for (const side of [-1, 1]) {
            const drum = new THREE.Group();
            drum.position.set(side * 0.78, 0.78, -2.94);
            this.hull.add(drum);

            this.cylinder(drum, 0.31, 1.12, this.darkGreen);

            for (const x of [-0.38, 0.38]) {
                const band = this.cylinder(
                    drum, 0.325, 0.08, this.darkMetal, x
                );
            }

            this.cylinder(drum, 0.22, 1.14, this.green, 0, 0.015, 0);

            // Drum end caps.
            for (const x of [-0.58, 0.58]) {
                this.cylinder(drum, 0.25, 0.035, this.darkGreen, x);
                this.cylinder(drum, 0.08, 0.045, this.metal, x * 1.04);
            }
        }

        // Rear tow hooks and brackets.
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.35, 0.2, 0.22,
                this.darkMetal, side * 1.1, 0.92, -2.91
            );

            this.cylinder(
                this.hull, 0.12, 0.22,
                this.metal, side * 1.1, 0.78, -3.02
            );
        }

        // Front towing fittings.
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.3, 0.2, 0.2,
                this.darkMetal, side * 1.25, 0.85, 2.85
            );

            this.cylinder(
                this.hull, 0.12, 0.22,
                this.metal, side * 1.25, 0.72, 2.95
            );
        }

        // Tow cables running along the hull sides.
        for (const side of [-1, 1]) {
            this.addCable(this.hull, [
                [side * 1.72, 1.52, 2.25],
                [side * 1.88, 1.48, 1.6],
                [side * 1.88, 1.48, 0.2],
                [side * 1.88, 1.48, -1.2],
                [side * 1.72, 1.5, -2.4]
            ], 0.035, this.darkMetal);
        }

        // Front fender tools.
        this.box(this.hull, 0.12, 0.12, 0.95, this.darkMetal, -1.42, 1.23, 1.65);
        this.box(this.hull, 0.12, 0.12, 0.72, this.metal, 1.42, 1.23, 1.55);

        // Exhaust pipes.
        for (const side of [-1, 1]) {
            this.cylinderZ(
                this.hull, 0.12, 0.55,
                this.darkMetal, side * 1.15, 1.58, -2.55
            );

            this.cylinderZ(
                this.hull, 0.08, 0.58,
                this.metal, side * 1.15, 1.58, -2.58
            );
        }

        // Front tow cable attachment bar.
        this.cylinder(
            this.hull, 0.09, 2.3,
            this.darkMetal, 0, 1.05, 2.83
        );
    }

    buildTracks() {
        // Track system deliberately preserved.
        const centerY = 0.72;
        const radius = 0.53;
        const halfLength = 2.55;

        for (const side of [-1, 1]) {
            const trackX = side * 1.92;
            const wheels = [];
            const links = [];

            for (let i = 0; i < 5; i++) {
                const wheel = new THREE.Group();
                wheel.position.set(trackX, centerY, -2 + i);

                this.cylinder(wheel, 0.43, 0.34, this.rubber);
                this.cylinder(wheel, 0.32, 0.37, this.darkMetal, side * 0.02);
                this.cylinder(wheel, 0.19, 0.4, this.metal, side * 0.035);
                this.cylinder(wheel, 0.1, 0.43, this.lightGreen, side * 0.05);

                for (let b = 0; b < 8; b++) {
                    const a = b * Math.PI / 4;

                    this.addMesh(
                        wheel,
                        new THREE.SphereGeometry(0.035, 8, 8),
                        this.metal,
                        side * 0.22,
                        Math.cos(a) * 0.25,
                        Math.sin(a) * 0.25
                    );
                }

                this.hull.add(wheel);
                wheels.push(wheel);
            }

            const sprockets = [];

            for (const z of [-halfLength, halfLength]) {
                const sprocket = new THREE.Group();
                sprocket.position.set(trackX, centerY, z);

                this.cylinder(sprocket, radius, 0.38, this.darkMetal);
                this.cylinder(sprocket, 0.29, 0.42, this.metal, side * 0.03);

                for (let i = 0; i < 16; i++) {
                    const a = i * Math.PI / 8;

                    this.box(
                        sprocket, 0.15, 0.14, 0.16,
                        this.metal, 0,
                        Math.cos(a) * 0.49,
                        Math.sin(a) * 0.49
                    );
                }

                this.hull.add(sprocket);
                sprockets.push(sprocket);
            }

            for (let i = 0; i < 72; i++) {
                const link = new THREE.Group();

                this.box(
                    link, 0.76, 0.13, 0.19,
                    i % 2 === 0 ? this.trackMaterial : this.darkMetal
                );

                this.box(link, 0.15, 0.14, 0.1, this.darkMetal, 0, -0.11, 0);

                this.hull.add(link);
                links.push(link);
            }

            const system = {
                side,
                trackX,
                centerY,
                radius,
                halfLength,
                wheels,
                sprockets,
                links,
                phase: 0
            };

            this.trackSystems.push(system);
            this.positionTrackLinks(system);
        }
    }

    positionTrackLinks(system) {
        const {
            links,
            phase,
            centerY,
            radius,
            halfLength,
            trackX
        } = system;

        const straight = halfLength * 2;
        const curve = Math.PI * radius;
        const total = straight * 2 + curve * 2;

        for (let i = 0; i < links.length; i++) {
            const rawDistance = i / links.length * total + phase;
            const d = ((rawDistance % total) + total) % total;

            let y, z, dy, dz;

            if (d < straight) {
                z = halfLength - d;
                y = centerY + radius;
                dy = 0;
                dz = -1;
            } else if (d < straight + curve) {
                const a = (d - straight) / radius;

                y = centerY + radius * Math.cos(a);
                z = -halfLength - radius * Math.sin(a);

                dy = -Math.sin(a);
                dz = -Math.cos(a);
            } else if (d < straight * 2 + curve) {
                const v = d - straight - curve;

                z = -halfLength + v;
                y = centerY - radius;

                dy = 0;
                dz = 1;
            } else {
                const a = (d - straight * 2 - curve) / radius;

                y = centerY - radius * Math.cos(a);
                z = halfLength + radius * Math.sin(a);

                dy = Math.sin(a);
                dz = Math.cos(a);
            }

            links[i].position.set(trackX, y, z);
            links[i].rotation.x = Math.atan2(-dy, dz);
        }
    }

    buildTurret() {
        this.turret.position.set(0, 2.05, -0.05);
        this.hull.add(this.turret);

        // Turret ring.
        const ring = new THREE.Mesh(
            new THREE.CylinderGeometry(1.18, 1.18, 0.22, 48),
            this.darkGreen
        );

        ring.position.y = 0;
        this.turret.add(ring);

        // Rounded turret armor.
        const body = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1.35, 48, 32),
            this.green, 0, 0.35, 0
        );

        body.scale.set(1.05, 0.72, 1.2);

        this.box(
            this.turret, 1.35, 0.12, 1.45,
            this.lightGreen, 0, 1.15, -0.05
        );

        // Mantlet.
        const mantlet = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(0.48, 32, 24),
            this.darkGreen, 0, 0.43, 1.1
        );

        mantlet.scale.set(1.35, 0.85, 0.75);

        this.gun.position.set(0, 0.43, 1.25);
        this.turret.add(this.gun);

        this.barrelAssembly = new THREE.Group();
        this.gun.add(this.barrelAssembly);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.13, 0.13, 3.8, 32),
            this.green
        );

        barrel.rotation.x = Math.PI / 2;
        barrel.position.z = 1.9;
        barrel.castShadow = true;
        barrel.receiveShadow = true;
        this.barrelAssembly.add(barrel);

        // Barrel reinforcing collars.
        for (const z of [0.55, 1.0, 3.55]) {
            const collar = new THREE.Mesh(
                new THREE.CylinderGeometry(0.155, 0.155, 0.12, 32),
                this.darkMetal
            );

            collar.rotation.x = Math.PI / 2;
            collar.position.z = z;
            this.barrelAssembly.add(collar);
        }

        // Muzzle brake.
        const muzzleBrake = new THREE.Mesh(
            new THREE.CylinderGeometry(0.19, 0.19, 0.42, 32),
            this.darkMetal
        );

        muzzleBrake.rotation.x = Math.PI / 2;
        muzzleBrake.position.z = 3.95;
        this.barrelAssembly.add(muzzleBrake);

        // Turret hatches.
        for (const side of [-1, 1]) {
            const hatch = this.addMesh(
                this.turret,
                new THREE.CylinderGeometry(0.36, 0.36, 0.1, 32),
                this.darkGreen,
                side * 0.66, 0.92, -0.38
            );

            const hatchTop = this.addMesh(
                this.turret,
                new THREE.CylinderGeometry(0.29, 0.29, 0.07, 32),
                this.lightGreen,
                side * 0.66, 1.0, -0.38
            );

            this.box(
                this.turret, 0.08, 0.09, 0.22,
                this.darkMetal, side * 0.66, 1.08, -0.38
            );

            // Hatch hinges.
            for (let i = 0; i < 2; i++) {
                this.box(
                    this.turret, 0.1, 0.06, 0.08,
                    this.metal,
                    side * 0.66 + (i === 0 ? -0.2 : 0.2),
                    1.04, -0.38
                );
            }
        }

        // Commander's cupola.
        this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(0.38, 0.42, 0.2, 32),
            this.darkGreen,
            -0.72, 0.9, -0.25
        );

        this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(0.3, 0.3, 0.12, 32),
            this.lightGreen,
            -0.72, 1.05, -0.25
        );

        // Cupola vision blocks.
        for (let i = 0; i < 6; i++) {
            const angle = i * Math.PI / 3;

            const vision = this.box(
                this.turret, 0.13, 0.09, 0.08,
                this.darkMetal,
                -0.72 + Math.cos(angle) * 0.32,
                1.05,
                -0.25 + Math.sin(angle) * 0.32
            );

            vision.rotation.y = -angle;
        }

        // Searchlight beside the gun.
        const searchlight = this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(0.17, 0.17, 0.2, 24),
            this.darkMetal,
            0.62, 0.55, 1.0
        );

        searchlight.rotation.x = Math.PI / 2;

        this.addMesh(
            this.turret,
            new THREE.CircleGeometry(0.13, 24),
            new THREE.MeshStandardMaterial({
                color: 0xc9c6a2,
                emissive: 0x28251a,
                roughness: 0.3
            }),
            0.62, 0.55, 1.11
        );

        // Rear canvas storage roll.
        for (let i = 0; i < 6; i++) {
            const bag = this.addMesh(
                this.turret,
                new THREE.SphereGeometry(0.3, 16, 12),
                i % 2 === 0 ? this.canvas : this.canvasDark,
                -0.95 + i * 0.38,
                0.68,
                -1.05
            );

            bag.scale.set(0.72, 1.0, 1.15);
        }

        // Canvas straps.
        for (let i = 0; i < 5; i++) {
            this.box(
                this.turret, 0.055, 0.5, 0.06,
                this.darkMetal,
                -0.85 + i * 0.42,
                0.69,
                -1.34
            );
        }

        // Antenna and base.
        this.cylinder(
            this.turret, 0.09, 0.13,
            this.darkMetal, 0.95, 0.72, -0.65
        );

        const antenna = this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(0.012, 0.02, 2.3, 8),
            this.darkMetal,
            0.95, 1.9, -0.65
        );

        antenna.rotation.z = -0.08;

        // Small turret lifting hooks.
        for (const side of [-1, 1]) {
            for (const z of [-0.75, 0.55]) {
                this.addMesh(
                    this.turret,
                    new THREE.TorusGeometry(0.1, 0.025, 8, 16),
                    this.darkMetal,
                    side * 1.05, 0.55, z
                );
            }
        }

        // Turret side equipment boxes.
        for (const side of [-1, 1]) {
            this.box(
                this.turret, 0.25, 0.25, 0.42,
                this.darkGreen, side * 1.15, 0.15, -0.25
            );

            this.box(
                this.turret, 0.28, 0.06, 0.45,
                this.lightGreen, side * 1.15, 0.3, -0.25
            );
        }
    }

    buildMuzzleFlash() {
        this.muzzleFlash = new THREE.Group();
        this.gun.add(this.muzzleFlash);

        const material = new THREE.MeshBasicMaterial({
            color: 0xffa52b,
            transparent: true,
            opacity: 0.95
        });

        const flash = new THREE.Mesh(
            new THREE.SphereGeometry(0.35, 16, 12),
            material
        );

        flash.scale.set(0.8, 0.8, 1.8);
        this.muzzleFlash.add(flash);

        this.muzzleFlash.position.set(0, 0, 4.2);
        this.muzzleFlash.visible = false;

        this.flashLight = new THREE.PointLight(0xff8a22, 0, 12);
        this.muzzleFlash.add(this.flashLight);

        this.flashTime = 0;
    }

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
        const position = new THREE.Vector3();
        this.muzzleFlash.getWorldPosition(position);
        return position;
    }

    getShotDirection() {
        const direction = new THREE.Vector3(0, 0, 1);
        const quaternion = new THREE.Quaternion();

        this.gun.getWorldQuaternion(quaternion);
        direction.applyQuaternion(quaternion).normalize();

        return direction;
    }

    fireEffect() {
        this.muzzleFlash.visible = true;
        this.flashLight.intensity = 8;
        this.flashTime = 0.12;
    }

    update(deltaTime) {
        for (const system of this.trackSystems) {
            const straight = system.halfLength * 2;
            const curve = Math.PI * system.radius;
            const total = straight * 2 + curve * 2;

            system.phase = (
                (system.phase - this.speed * deltaTime) % total + total
            ) % total;

            this.positionTrackLinks(system);

            for (const wheel of system.wheels) {
                wheel.rotation.x += this.speed * deltaTime / 0.43;
            }

            for (const sprocket of system.sprockets) {
                sprocket.rotation.x += this.speed * deltaTime / 0.53;
            }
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
