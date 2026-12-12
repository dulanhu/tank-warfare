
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

        this.green = new THREE.MeshStandardMaterial({
            color: 0x536344,
            roughness: 0.85,
            metalness: 0.12
        });

        this.darkGreen = new THREE.MeshStandardMaterial({
            color: 0x34432e,
            roughness: 0.95
        });

        this.trackMaterial = new THREE.MeshStandardMaterial({
            color: 0x252923,
            roughness: 1
        });

        this.metal = new THREE.MeshStandardMaterial({
            color: 0x62685a,
            roughness: 0.72,
            metalness: 0.4
        });

        this.rubber = new THREE.MeshStandardMaterial({
            color: 0x181b18,
            roughness: 1
        });

        this.buildHull();
        this.buildTracks();
        this.buildTurret();

        this.hull.add(this.turret);
        this.scene.add(this.hull);
    }

    addMesh(parent, geometry, material, x, y, z) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    addBox(parent, w, h, l, material, x, y, z) {
        return this.addMesh(
            parent,
            new THREE.BoxGeometry(w, h, l),
            material, x, y, z
        );
    }

    buildHull() {
        // Main hull
        this.addBox(
            this.hull, 3.2, 1.05, 6,
            this.green, 0, 1.05, 0
        );

        // Sloped front armor
        const front = this.addBox(
            this.hull, 3.15, 0.85, 1.15,
            this.green, 0, 1.3, -2.65
        );
        front.rotation.x = -0.3;

        // Upper glacis plate
        const glacis = this.addBox(
            this.hull, 3.05, 0.12, 1.7,
            this.darkGreen, 0, 1.58, -2.05
        );
        glacis.rotation.x = -0.2;

        // Engine deck
        this.addBox(
            this.hull, 2.65, 0.16, 1.6,
            this.darkGreen, 0, 1.62, 2
        );

        for (let i = -3; i <= 3; i++) {
            this.addBox(
                this.hull, 0.1, 0.035, 1.1,
                this.metal, i * 0.35, 1.72, 2
            );
        }

        // Headlights
        for (const side of [-1, 1]) {
            const light = this.addMesh(
                this.hull,
                new THREE.CylinderGeometry(0.14, 0.14, 0.12, 20),
                this.metal,
                side * 1.15, 1.42, -3.05
            );
            light.rotation.x = Math.PI / 2;

            this.addBox(
                this.hull, 0.35, 0.12, 0.25,
                this.darkGreen,
                side * 1.15, 1.55, -2.95
            );
        }

        // Side fenders
        for (const side of [-1, 1]) {
            this.addBox(
                this.hull, 0.5, 0.12, 5.6,
                this.green, side * 1.75, 1.25, 0
            );
        }
    }

    buildTracks() {
        for (const side of [-1, 1]) {
            // Track body
            this.addBox(
                this.hull, 0.65, 0.95, 5.9,
                this.trackMaterial,
                side * 1.78, 0.72, 0
            );

            // Five road wheels
            for (let i = 0; i < 5; i++) {
                const z = -2 + i * 1;

                const wheel = this.addMesh(
                    this.hull,
                    new THREE.CylinderGeometry(0.43, 0.43, 0.27, 32),
                    this.darkGreen,
                    side * 2.08, 0.65, z
                );
                wheel.rotation.z = Math.PI / 2;

                const hub = this.addMesh(
                    this.hull,
                    new THREE.CylinderGeometry(0.17, 0.17, 0.3, 20),
                    this.metal,
                    side * 2.08, 0.65, z
                );
                hub.rotation.z = Math.PI / 2;

                // Small hub center
                const center = this.addMesh(
                    this.hull,
                    new THREE.CylinderGeometry(0.07, 0.07, 0.32, 16),
                    this.darkGreen,
                    side * 2.08, 0.65, z
                );
                center.rotation.z = Math.PI / 2;
            }

            // Track upper and lower outlines
            for (const y of [0.18, 1.16]) {
                this.addBox(
                    this.hull, 0.13, 0.13, 5.6,
                    this.metal, side * 2.1, y, 0
                );
            }

            // Front and rear sprocket covers
            for (const z of [-2.65, 2.65]) {
                const endWheel = this.addMesh(
                    this.hull,
                    new THREE.CylinderGeometry(0.39, 0.39, 0.28, 24),
                    this.trackMaterial,
                    side * 2.08, 0.65, z
                );
                endWheel.rotation.z = Math.PI / 2;
            }
        }
    }

    buildTurret() {
        this.turret.position.set(0, 1.65, 0.2);

        // Turret ring
        this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(1.42, 1.48, 0.3, 40),
            this.darkGreen,
            0, 0.12, 0
        );

        // Rounded cast turret
        const dome = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1, 40, 32),
            this.green,
            0, 0.62, 0.05
        );
        dome.scale.set(1.48, 0.82, 1.62);

        // Turret front mantlet
        const mantlet = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(0.5, 32, 24),
            this.darkGreen,
            0, 0.58, -1.15
        );
        mantlet.scale.set(1.05, 0.8, 0.75);

        // Gun pivot, independent of turret yaw
        this.gun.position.set(0, 0.58, -1.35);
        this.turret.add(this.gun);

        // Main barrel
        const barrel = this.addMesh(
            this.gun,
            new THREE.CylinderGeometry(0.105, 0.15, 4.6, 24),
            this.metal,
            0, 0, -2.25
        );
        barrel.rotation.x = Math.PI / 2;

        // Barrel collar
        const collar = this.addMesh(
            this.gun,
            new THREE.CylinderGeometry(0.19, 0.19, 0.3, 24),
            this.darkGreen,
            0, 0, -0.35
        );
        collar.rotation.x = Math.PI / 2;

        // Muzzle end
        const muzzle = this.addMesh(
            this.gun,
            new THREE.CylinderGeometry(0.16, 0.16, 0.3, 24),
            this.darkGreen,
            0, 0, -4.55
        );
        muzzle.rotation.x = Math.PI / 2;

        // Commander's cupola
        this.addMesh(
            this.turret,
            new THREE.CylinderGeometry(0.38, 0.43, 0.3, 24),
            this.darkGreen,
            0.78, 1.18, 0.3
        );

        this.addMesh(
            this.turret,
            new THREE.SphereGeometry(0.3, 20, 16),
            this.green,
            0.78, 1.35, 0.3
        );

        // Small turret details
        for (const side of [-1, 1]) {
            this.addMesh(
                this.turret,
                new THREE.CylinderGeometry(0.12, 0.12, 0.12, 16),
                this.metal,
                side * 1.2, 0.65, 0.5
            );
        }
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
