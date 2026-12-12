
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class Tank3D {
    constructor(scene) {
        this.scene = scene;
        this.speed = 0;
        this.trackSystems = [];

        this.minGunElevation = THREE.MathUtils.degToRad(-4);
        this.maxGunElevation = THREE.MathUtils.degToRad(17);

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

        this.hull = new THREE.Group();
        this.scene.add(this.hull);

        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.buildHull();
        this.buildTracks();
        this.buildTurret();
        this.buildMuzzleFlash();

        // Initial position: terrain height at the spawn point.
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

    buildHull() {
        // Main lower hull.
        this.box(
            this.hull, 3.25, 0.9, 5.6,
            this.green, 0, 1.05, -0.05
        );

        // Upper hull.
        this.box(
            this.hull, 2.95, 0.65, 4.15,
            this.lightGreen, 0, 1.68, -0.25
        );

        // Front sloped armor.
        const glacis = this.box(
            this.hull, 2.95, 0.82, 1.5,
            this.green, 0, 1.62, 2.0
        );
        glacis.rotation.x = -0.38;

        // Rear engine deck.
        this.box(
            this.hull, 2.85, 0.2, 1.35,
            this.darkGreen, 0, 1.98, -2.0
        );

        // Engine ventilation grilles.
        for (let i = 0; i < 7; i++) {
            this.box(
                this.hull, 0.12, 0.035, 0.85,
                this.darkMetal,
                -1.0 + i * 0.33, 2.1, -2.0
            );
        }

        // Side fenders and armor.
        for (const side of [-1, 1]) {
            this.box(
                this.hull, 0.35, 0.15, 5.1,
                this.darkGreen, side * 1.75, 1.05, 0
            );

            this.box(
                this.hull, 0.12, 0.45, 3.7,
                this.green, side * 1.67, 1.35, -0.2
            );

            // Front headlights.
            const headlight = this.addMesh(
                this.hull,
                new THREE.SphereGeometry(0.13, 16, 12),
                this.metal,
                side * 1.25, 1.55, 2.65
            );
            headlight.scale.set(1, 0.8, 0.5);

            this.box(
                this.hull, 0.25, 0.12, 0.15,
                this.darkMetal,
                side * 1.25, 1.4, 2.65
            );

            // Tow hooks.
            this.box(
                this.hull, 0.28, 0.15, 0.22,
                this.darkMetal,
                side * 1.15, 0.8, 2.8
            );
        }

        // Driver hatch.
        this.cylinder(
            this.hull, 0.35, 0.12,
            this.darkGreen, -0.85, 2.08, 1.0
        );

        this.cylinder(
            this.hull, 0.13, 0.14,
            this.metal, -0.85, 2.18, 1.0
        );

        // Small front armor details.
        this.box(
            this.hull, 2.3, 0.12, 0.15,
            this.darkMetal, 0, 1.05, 2.83
        );
    }

    buildTracks() {
        const centerY = 0.72;
        const radius = 0.53;
        const halfLength = 2.55;

        for (const side of [-1, 1]) {
            const trackX = side * 1.92;
            const wheels = [];
            const links = [];

            // Five road wheels on each side.
            for (let i = 0; i < 5; i++) {
                const wheel = new THREE.Group();

                wheel.position.set(
                    trackX,
                    centerY,
                    -2 + i
                );

                this.cylinder(
                    wheel, 0.43, 0.34,
                    this.rubber
                );

                this.cylinder(
                    wheel, 0.32, 0.37,
                    this.darkMetal, side * 0.02
                );

                this.cylinder(
                    wheel, 0.19, 0.4,
                    this.metal, side * 0.035
                );

                this.cylinder(
                    wheel, 0.1, 0.43,
                    this.lightGreen, side * 0.05
                );

                // Wheel bolts.
                for (let b = 0; b < 8; b++) {
                    const a = b * Math.PI / 4;

                    const bolt = this.addMesh(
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

            // Front and rear sprockets.
            const sprockets = [];

            for (const z of [-halfLength, halfLength]) {
                const sprocket = new THREE.Group();

                sprocket.position.set(trackX, centerY, z);

                this.cylinder(
                    sprocket, radius, 0.38,
                    this.darkMetal
                );

                this.cylinder(
                    sprocket, 0.29, 0.42,
                    this.metal, side * 0.03
                );

                for (let i = 0; i < 16; i++) {
                    const a = i * Math.PI / 8;

                    this.box(
                        sprocket,
                        0.15, 0.14, 0.16,
                        this.metal,
                        0,
                        Math.cos(a) * 0.49,
                        Math.sin(a) * 0.49
                    );
                }

                this.hull.add(sprocket);
                sprockets.push(sprocket);
            }

            // Individual track links.
            for (let i = 0; i < 100; i++) {
                const link = new THREE.Group();

                this.box(
                    link, 0.76, 0.13, 0.19,
                    i % 2 === 0 ? this.trackMaterial : this.darkMetal
                );

                this.box(
                    link, 0.15, 0.14, 0.1,
                    this.darkMetal, 0, -0.11, 0
                );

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
            links, phase, centerY, radius,
            halfLength, trackX
        } = system;

        const straight = halfLength * 2;
        const curve = Math.PI * radius;
        const total = straight * 2 + curve * 2;

        for (let i = 0; i < links.length; i++) {
            const d = (
                i / links.length * total + phase + total
            ) % total;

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

        // Rounded turret.
        const body = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1.35, 48, 32),
            this.green,
            0, 0.35, 0
        );

        body.scale.set(1.05, 0.72, 1.2);

        // Roof details.
        this.box(
            this.turret, 1.35, 0.12, 1.45,
            this.lightGreen, 0, 1.15, -0.05
        );

        // Gun mantlet.
        const mantlet = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(0.48, 32, 24),
            this.darkGreen,
            0, 0.43, 1.1
        );
        mantlet.scale.set(1.35, 0.85, 0.75);

        // Gun pivot.
        this.gun.position.set(0, 0.43, 1.25);
        this.turret.add(this.gun);

        // Main barrel.
        const barrel = this.cylinder(
            this.gun, 0.13, 3.8,
            this.metal, 0, 0, 1.9
        );

        // Barrel reinforcing ring.
        this.cylinder(
            this.gun, 0.18, 0.16,
            this.darkMetal, 0, 0, 0.55
        );

        // Muzzle brake.
        this.cylinder(
            this.gun, 0.19, 0.42,
            this.darkMetal, 0, 0, 3.95
        );

        // Commander cupola.
        this.cylinder(
            this.turret, 0.34, 0.15,
            this.darkGreen, 0.78, 1.0, -0.38
        );

        this.cylinder(
            this.turret, 0.24, 0.12,
            this.lightGreen, 0.78, 1.12, -0.38
        );

        // Loader hatch.
        this.cylinder(
            this.turret, 0.3, 0.12,
            this.darkGreen, -0.77, 1.05, -0.4
        );

        // Periscope.
        this.box(
            this.turret, 0.2, 0.12, 0.22,
            this.darkMetal, -0.77, 1.15, -0.4
        );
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

    setGunElevation(angle) {
        this.gun.rotation.x = THREE.MathUtils.clamp(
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
            system.phase += this.speed * deltaTime;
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
