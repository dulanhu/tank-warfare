
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class Tank3D {
    constructor(scene) {
        this.scene = scene;

        this.hull = new THREE.Group();
        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.speed = 0;
        this.health = 100;
        this.stabilizer = true;

        this.minGunElevation = THREE.MathUtils.degToRad(-4);
        this.maxGunElevation = THREE.MathUtils.degToRad(17);
        this.gunElevation = 0;

        this.green = this.material(0x526443, 0.9);
        this.lightGreen = this.material(0x687653, 0.85);
        this.darkGreen = this.material(0x34422d, 0.95);
        this.deepGreen = this.material(0x273226, 1);
        this.metal = this.material(0x62675b, 0.7, 0.35);
        this.darkMetal = this.material(0x30352e, 0.9, 0.2);
        this.rubber = this.material(0x20231f, 1);
        this.glass = new THREE.MeshStandardMaterial({
            color: 0x182c30,
            roughness: 0.2,
            metalness: 0.6
        });

        this.buildHull();
        this.buildTracks();
        this.buildTurret();

        this.hull.add(this.turret);
        this.scene.add(this.hull);
    }

    material(color, roughness = 0.85, metalness = 0.1) {
        return new THREE.MeshStandardMaterial({
            color,
            roughness,
            metalness
        });
    }

    addMesh(parent, geometry, material, x, y, z) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    box(parent, w, h, l, material, x, y, z) {
        return this.addMesh(
            parent,
            new THREE.BoxGeometry(w, h, l),
            material, x, y, z
        );
    }

    cylinder(parent, radiusTop, radiusBottom, length,
             material, x, y, z, segments = 24) {
        return this.addMesh(
            parent,
            new THREE.CylinderGeometry(
                radiusTop, radiusBottom, length, segments
            ),
            material, x, y, z
        );
    }

    buildHull() {
        // Main hull body
        this.box(
            this.hull, 3.15, 1.05, 5.9,
            this.green, 0, 1.05, 0
        );

        // Sloped front armor
        const glacis = this.box(
            this.hull, 3.1, 0.9, 1.55,
            this.lightGreen, 0, 1.35, -2.55
        );
        glacis.rotation.x = -0.23;

        // Lower front armor
        const lowerFront = this.box(
            this.hull, 3.0, 0.5, 0.5,
            this.darkGreen, 0, 0.55, -3.0
        );
        lowerFront.rotation.x = -0.12;

        // Rear armor
        this.box(
            this.hull, 3.05, 0.75, 0.45,
            this.darkGreen, 0, 0.9, 2.85
        );

        // Hull side panels
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.12, 0.62, 4.9,
                this.lightGreen, side * 1.59, 1.0, 0
            );

            // Side storage boxes
            for (const z of [-1.6, 0.1, 1.7]) {
                this.box(
                    this.hull, 0.38, 0.42, 0.9,
                    this.darkGreen, side * 1.72, 1.25, z
                );

                this.box(
                    this.hull, 0.04, 0.3, 0.7,
                    this.metal, side * 1.93, 1.25, z
                );
            }

            // Fender
            this.box(
                this.hull, 0.55, 0.12, 5.8,
                this.green, side * 1.75, 1.25, 0
            );

            // Fender support brackets
            for (let z = -2; z <= 2; z += 1) {
                this.box(
                    this.hull, 0.12, 0.25, 0.12,
                    this.darkMetal, side * 1.65, 1.05, z
                );
            }

            // Small lifting handles
            for (const z of [-2.3, -1.4, 1.4, 2.3]) {
                this.box(
                    this.hull, 0.22, 0.045, 0.07,
                    this.metal, side * 1.48, 1.68, z
                );
            }
        }

        // Engine deck
        this.box(
            this.hull, 2.65, 0.18, 1.65,
            this.darkGreen, 0, 1.62, 2.0
        );

        // Engine ventilation grilles
        for (let i = -3; i <= 3; i++) {
            const grille = this.box(
                this.hull, 0.12, 0.045, 1.15,
                this.metal, i * 0.32, 1.73, 2.0
            );
            grille.rotation.y = 0.08;
        }

        // Rear exhaust panels
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.55, 0.18, 0.35,
                this.darkMetal, side * 0.85, 1.25, 2.85
            );
        }

        // Driver hatch
        this.cylinder(
            this.hull, 0.42, 0.42, 0.1,
            this.darkGreen, -0.65, 1.67, -2.15
        );

        this.box(
            this.hull, 0.5, 0.07, 0.5,
            this.lightGreen, -0.65, 1.75, -2.15
        );

        // Hatch handle
        this.box(
            this.hull, 0.2, 0.035, 0.06,
            this.metal, -0.65, 1.81, -2.15
        );

        // Front lights and guards
        for (const side of [-1, 1]) {
            const lamp = this.cylinder(
                this.hull, 0.15, 0.15, 0.13,
                this.glass, side * 1.15, 1.45, -3.02
            );
            lamp.rotation.x = Math.PI / 2;

            const guard = this.box(
                this.hull, 0.4, 0.12, 0.25,
                this.darkGreen, side * 1.15, 1.56, -3.0
            );
            guard.rotation.x = -0.15;
        }

        // Tow hooks
        for (const side of [-1, 1]) {
            for (const z of [-2.8, 2.8]) {
                const hook = this.addMesh(
                    this.hull,
                    new THREE.TorusGeometry(0.13, 0.035, 8, 16),
                    this.metal,
                    side * 0.95, 0.65, z
                );
                hook.rotation.x = Math.PI / 2;
            }
        }

        // Small armor plates
        for (const side of [-1, 1]) {
            for (let i = 0; i < 3; i++) {
                this.box(
                    this.hull, 0.06, 0.55, 0.65,
                    this.darkGreen,
                    side * 1.62, 0.9, -1.8 + i * 1.5
                );
            }
        }
    }

    buildTracks() {
        for (const side of [-1, 1]) {
            // Main track assembly
            this.box(
                this.hull, 0.62, 0.92, 5.95,
                this.rubber, side * 1.82, 0.72, 0
            );

            // Road wheels
            for (let i = 0; i < 5; i++) {
                const z = -2 + i * 1;

                const wheel = this.cylinder(
                    this.hull, 0.43, 0.43, 0.3,
                    this.darkGreen,
                    side * 2.12, 0.65, z, 32
                );
                wheel.rotation.z = Math.PI / 2;

                const hub = this.cylinder(
                    this.hull, 0.18, 0.18, 0.33,
                    this.metal,
                    side * 2.12, 0.65, z, 24
                );
                hub.rotation.z = Math.PI / 2;

                const center = this.cylinder(
                    this.hull, 0.075, 0.075, 0.35,
                    this.darkMetal,
                    side * 2.12, 0.65, z, 20
                );
                center.rotation.z = Math.PI / 2;

                // Wheel bolt details
                for (let b = 0; b < 8; b++) {
                    const angle = b * Math.PI / 4;
                    const bolt = this.addMesh(
                        this.hull,
                        new THREE.SphereGeometry(0.035, 8, 8),
                        this.darkMetal,
                        side * 2.30,
                        0.65 + Math.cos(angle) * 0.13,
                        z + Math.sin(angle) * 0.13
                    );
                }

                // Suspension arm
                const arm = this.box(
                    this.hull, 0.12, 0.12, 0.6,
                    this.darkMetal,
                    side * 1.95, 0.65, z
                );
            }

            // Track links along top and bottom
            for (let i = 0; i < 30; i++) {
                const z = -2.85 + i * 0.195;

                this.box(
                    this.hull, 0.68, 0.075, 0.16,
                    i % 2 === 0 ? this.metal : this.darkMetal,
                    side * 1.83, 1.18, z
                );

                this.box(
                    this.hull, 0.68, 0.075, 0.16,
                    this.darkMetal,
                    side * 1.83, 0.25, z
                );
            }

            // Front and rear track end wheels
            for (const z of [-2.8, 2.8]) {
                const endWheel = this.cylinder(
                    this.hull, 0.38, 0.38, 0.32,
                    this.darkMetal,
                    side * 2.12, 0.65, z, 32
                );
                endWheel.rotation.z = Math.PI / 2;
            }

            // Track side details
            for (let i = 0; i < 20; i++) {
                this.box(
                    this.hull, 0.04, 0.12, 0.12,
                    this.metal,
                    side * 2.15, 0.72, -2.75 + i * 0.29
                );
            }
        }
    }

    buildTurret() {
        this.turret.position.set(0, 1.65, 0.2);

        // Turret ring
        this.cylinder(
            this.turret, 1.45, 1.5, 0.3,
            this.darkGreen, 0, 0.12, 0, 40
        );

        // Rounded cast turret shell
        const shell = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1, 48, 32),
            this.green,
            0, 0.65, 0.05
        );
        shell.scale.set(1.48, 0.83, 1.62);

        // Front turret armor
        const frontArmor = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1, 32, 24),
            this.lightGreen,
            0, 0.62, -0.98
        );
        frontArmor.scale.set(1.15, 0.7, 0.85);

        // Gun mantlet
        const mantlet = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1, 32, 24),
            this.darkGreen,
            0, 0.58, -1.28
        );
        mantlet.scale.set(0.72, 0.58, 0.65);

        // Gun pivot
        this.gun.position.set(0, 0.58, -1.45);
        this.turret.add(this.gun);

        // Main gun barrel
        const barrel = this.cylinder(
            this.gun, 0.105, 0.15, 4.8,
            this.metal, 0, 0, -2.35, 32
        );
        barrel.rotation.x = Math.PI / 2;

        // Barrel collar
        const collar = this.cylinder(
            this.gun, 0.19, 0.19, 0.35,
            this.darkGreen, 0, 0, -0.35, 24
        );
        collar.rotation.x = Math.PI / 2;

        // Barrel reinforcement rings
        for (const z of [-0.75, -1.05, -3.85]) {
            const ring = this.cylinder(
                this.gun, 0.13, 0.13, 0.09,
                this.darkMetal, 0, 0, z, 24
            );
            ring.rotation.x = Math.PI / 2;
        }

        // Muzzle end
        const muzzle = this.cylinder(
            this.gun, 0.16, 0.16, 0.32,
            this.darkGreen, 0, 0, -4.75, 24
        );
        muzzle.rotation.x = Math.PI / 2;

        // Cupola
        this.cylinder(
            this.turret, 0.4, 0.44, 0.3,
            this.darkGreen, 0.78, 1.22, 0.3
        );

        const cupolaTop = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1, 24, 16),
            this.green,
            0.78, 1.38, 0.3
        );
        cupolaTop.scale.set(0.38, 0.2, 0.38);

        // Cupola vision blocks
        for (let i = 0; i < 6; i++) {
            const angle = i * Math.PI / 3;
            this.box(
                this.turret, 0.13, 0.09, 0.08,
                this.glass,
                0.78 + Math.cos(angle) * 0.38,
                1.27,
                0.3 + Math.sin(angle) * 0.38
            );
        }

        // Turret periscopes
        for (const x of [-0.75, -0.35, 0.15, 0.5]) {
            this.box(
                this.turret, 0.18, 0.08, 0.2,
                this.darkGreen, x, 1.35, 0.55
            );

            this.box(
                this.turret, 0.1, 0.025, 0.12,
                this.glass, x, 1.4, 0.55
            );
        }

        // Small side fittings
        for (const side of [-1, 1]) {
            this.cylinder(
                this.turret, 0.13, 0.13, 0.13,
                this.metal, side * 1.28, 0.65, 0.45
            );

            // Turret lifting points
            const hook = this.addMesh(
                this.turret,
                new THREE.TorusGeometry(0.1, 0.025, 8, 16),
                this.metal,
                side * 1.0, 1.05, 0.65
            );
            hook.rotation.x = Math.PI / 2;
        }

        // Rear turret storage box
        this.box(
            this.turret, 1.0, 0.35, 0.42,
            this.darkGreen, 0, 0.45, 1.35
        );

        // Rear box lid
        this.box(
            this.turret, 1.05, 0.05, 0.45,
            this.lightGreen, 0, 0.65, 1.35
        );

        // Antenna
        const antenna = this.cylinder(
            this.turret, 0.018, 0.025, 1.1,
            this.darkMetal, -1.05, 1.25, 0.55, 8
        );
        antenna.rotation.z = -0.08;
    }

    setPosition(x, z) {
        this.hull.position.set(x, 0, z);
    }

    setGunElevation(angle) {
        this.gunElevation = THREE.MathUtils.clamp(
            angle,
            this.minGunElevation,
            this.maxGunElevation
        );

        this.gun.rotation.x = this.gunElevation;
    }

    update(deltaTime) {
        // Future suspension and track animation.
    }
}
