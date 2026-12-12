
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
            color: 0x46583a,
            roughness: 0.85,
            metalness: 0.25
        });

        this.darkGreen = new THREE.MeshStandardMaterial({
            color: 0x303d2b,
            roughness: 0.95
        });

        this.trackMaterial = new THREE.MeshStandardMaterial({
            color: 0x242823,
            roughness: 1
        });

        this.metal = new THREE.MeshStandardMaterial({
            color: 0x596052,
            roughness: 0.7,
            metalness: 0.45
        });

        this.buildHull();
        this.buildTracks();
        this.buildTurret();

        this.scene.add(this.hull);
    }

    addBox(parent, width, height, length, material, x, y, z) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(width, height, length),
            material
        );

        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        parent.add(mesh);
        return mesh;
    }

    buildHull() {
        this.addBox(
            this.hull, 3.2, 1.0, 6.0,
            this.green, 0, 1.05, 0
        );

        const front = this.addBox(
            this.hull, 3.1, 0.8, 1.0,
            this.green, 0, 1.25, -2.65
        );

        front.rotation.x = -0.25;

        this.addBox(
            this.hull, 2.5, 0.12, 1.5,
            this.darkGreen, 0, 1.6, 2.0
        );

        for (let i = -2; i <= 2; i++) {
            this.addBox(
                this.hull, 0.12, 0.04, 1.0,
                this.metal, i * 0.35, 1.68, 2.0
            );
        }

        for (const x of [-1.15, 1.15]) {
            const light = new THREE.Mesh(
                new THREE.CylinderGeometry(0.13, 0.13, 0.12, 16),
                new THREE.MeshStandardMaterial({
                    color: 0xc9c6a0,
                    emissive: 0x292719
                })
            );

            light.position.set(x, 1.35, -3.0);
            light.rotation.x = Math.PI / 2;
            this.hull.add(light);
        }
    }

    buildTracks() {
        for (const side of [-1, 1]) {
            this.addBox(
                this.hull, 0.65, 0.85, 5.8,
                this.trackMaterial,
                side * 1.75, 0.75, 0
            );

            for (let i = 0; i < 5; i++) {
                const wheel = new THREE.Mesh(
                    new THREE.CylinderGeometry(
                        0.43, 0.43, 0.24, 24
                    ),
                    this.darkGreen
                );

                wheel.rotation.z = Math.PI / 2;
                wheel.position.set(
                    side * 2.1,
                    0.65,
                    -2.0 + i * 1.0
                );

                wheel.castShadow = true;
                wheel.receiveShadow = true;
                this.hull.add(wheel);

                const hub = new THREE.Mesh(
                    new THREE.CylinderGeometry(
                        0.16, 0.16, 0.26, 16
                    ),
                    this.metal
                );

                hub.rotation.z = Math.PI / 2;
                hub.position.copy(wheel.position);
                hub.position.x += side * 0.03;

                this.hull.add(hub);
            }

            this.addBox(
                this.hull, 0.12, 0.12, 5.4,
                this.metal,
                side * 2.1, 1.15, 0
            );
        }
    }

    buildTurret() {
        this.turret.position.set(0, 1.65, 0.2);

        const base = new THREE.Mesh(
            new THREE.CylinderGeometry(1.35, 1.45, 0.35, 32),
            this.darkGreen
        );

        base.position.y = 0.1;
        this.turret.add(base);

        const dome = new THREE.Mesh(
            new THREE.SphereGeometry(1, 32, 24),
            this.green
        );

        dome.scale.set(1.5, 0.72, 1.65);
        dome.position.set(0, 0.55, 0.1);
        dome.castShadow = true;
        dome.receiveShadow = true;

        this.turret.add(dome);

        // Gun assembly: rotates vertically
        this.gun.position.set(0, 0.48, -1.0);
        this.turret.add(this.gun);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.105, 0.15, 4.5, 16),
            this.metal
        );

        barrel.rotation.x = Math.PI / 2;
        barrel.position.z = -1.5;
        barrel.castShadow = true;

        this.gun.add(barrel);

        const muzzle = new THREE.Mesh(
            new THREE.CylinderGeometry(0.16, 0.16, 0.35, 16),
            this.darkGreen
        );

        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.z = -3.75;

        this.gun.add(muzzle);

        // Commander's cupola
        const cupola = new THREE.Mesh(
            new THREE.CylinderGeometry(0.38, 0.42, 0.28, 20),
            this.darkGreen
        );

        cupola.position.set(0.75, 1.15, 0.25);
        this.turret.add(cupola);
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
        // Additional tank mechanics will be added here.
    }
}
