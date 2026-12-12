
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class Tank3D {
    constructor(scene) {
        this.scene = scene;
        this.speed = 0;

        this.minGunElevation = THREE.MathUtils.degToRad(-4);
        this.maxGunElevation = THREE.MathUtils.degToRad(17);

        this.trackSystems = [];

        this.green = new THREE.MeshStandardMaterial({ color: 0x354b32, roughness: 0.85 });
        this.lightGreen = new THREE.MeshStandardMaterial({ color: 0x526548, roughness: 0.8 });
        this.darkGreen = new THREE.MeshStandardMaterial({ color: 0x202b20 });
        this.metal = new THREE.MeshStandardMaterial({ color: 0x666b65, metalness: 0.75, roughness: 0.65 });
        this.darkMetal = new THREE.MeshStandardMaterial({ color: 0x242725, metalness: 0.55 });
        this.rubber = new THREE.MeshStandardMaterial({ color: 0x171917 });

        this.hull = new THREE.Group();
        this.scene.add(this.hull);

        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.buildHull();
        this.buildTracks();
        this.buildTurret();

        // Muzzle flash
        this.muzzleFlash = new THREE.Group();
        this.gun.add(this.muzzleFlash);

        const flashMaterial = new THREE.MeshBasicMaterial({
            color: 0xffa52b,
            transparent: true,
            opacity: 0.95
        });

        const flash = new THREE.Mesh(
            new THREE.SphereGeometry(0.35, 12, 12),
            flashMaterial
        );

        flash.scale.set(0.8, 0.8, 1.8);
        this.muzzleFlash.add(flash);
        this.muzzleFlash.visible = false;
        this.muzzleFlash.position.set(0, 0, 4.2);

        this.flashLight = new THREE.PointLight(0xff8a22, 0, 12);
        this.muzzleFlash.add(this.flashLight);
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
        return this.addMesh(parent, new THREE.BoxGeometry(w, h, l), material, x, y, z);
    }

    cylinder(parent, rt, rb, length, material, x, y, z, segments = 24) {
        return this.addMesh(parent, new THREE.CylinderGeometry(rt, rb, length, segments), material, x, y, z);
    }

    buildHull() {
        this.box(this.hull, 3.35, 0.85, 5.8, this.green, 0, 1.15, 0);
        this.box(this.hull, 3.1, 0.48, 4.9, this.lightGreen, 0, 1.78, 0.1);

        const front = this.box(this.hull, 3.2, 0.35, 1.35, this.green, 0, 1.55, 2.65);
        front.rotation.x = -0.22;

        const rear = this.box(this.hull, 3.2, 0.4, 1.05, this.green, 0, 1.55, -2.65);
        rear.rotation.x = 0.2;

        for (const side of [-1, 1]) {
            this.box(this.hull, 0.12, 0.55, 4.9, this.darkGreen, side * 1.69, 1.2, 0);
            this.box(this.hull, 0.25, 0.42, 1.1, this.lightGreen, side * 1.65, 1.75, -1.55);
        }
    }

    buildTracks() {
        const halfLength = 2.65;
        const centerY = 0.72;
        const radius = 0.53;

        for (const side of [-1, 1]) {
            const wheels = [];
            const sprockets = [];
            const links = [];
            const trackX = side * 2.03;

            for (let i = 0; i < 5; i++) {
                const wheelGroup = new THREE.Group();
                wheelGroup.position.set(side * 2.03, 0.72, -2 + i);

                const tire = this.cylinder(wheelGroup, 0.43, 0.43, 0.34, this.rubber, 0, 0, 0, 32);
                tire.rotation.z = Math.PI / 2;

                const hub = this.cylinder(wheelGroup, 0.21, 0.21, 0.37, this.metal, 0, 0, 0, 24);
                hub.rotation.z = Math.PI / 2;

                this.hull.add(wheelGroup);
                wheels.push(wheelGroup);
            }

            for (const z of [-halfLength, halfLength]) {
                const sprocket = new THREE.Group();
                sprocket.position.set(side * 2.03, centerY, z);

                const body = this.cylinder(sprocket, radius, radius, 0.36, this.darkMetal, 0, 0, 0, 32);
                body.rotation.z = Math.PI / 2;

                for (let i = 0; i < 16; i++) {
                    const a = i * Math.PI / 8;
                    this.box(sprocket, 0.36, 0.13, 0.13, this.metal, 0, Math.cos(a) * 0.48, Math.sin(a) * 0.48);
                }

                this.hull.add(sprocket);
                sprockets.push(sprocket);
            }

            for (let i = 0; i < 100; i++) {
                const link = new THREE.Group();

                this.box(link, 0.76, 0.105, 0.23, i % 2 === 0 ? this.metal : this.darkMetal, 0, 0, 0);
                this.box(link, 0.14, 0.13, 0.12, this.darkMetal, 0, -0.105, 0);

                this.hull.add(link);
                links.push(link);
            }

            const system = {
                side, wheels, sprockets, links,
                phase: 0, centerY, radius, halfLength, trackX
            };

            this.trackSystems.push(system);
            this.positionTrackLinks(system);
        }
    }

    positionTrackLinks(system) {
        const { links, phase, centerY, radius, halfLength, trackX } = system;
        const straight = halfLength * 2;
        const curve = Math.PI * radius;
        const total = straight * 2 + curve * 2;

        for (let i = 0; i < links.length; i++) {
            const d = (i / links.length * total + phase + total) % total;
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
            links[i].rotation.set(Math.atan2(-dy, dz), 0, 0);
        }
    }

    buildTurret() {
        this.turret.position.set(0, 2.1, -0.05);
        this.hull.add(this.turret);

        const body = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1.55, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.72),
            this.green, 0, 0.25, 0
        );
        body.scale.set(1, 0.65, 1.15);

        this.box(this.turret, 1.5, 0.18, 1.65, this.lightGreen, 0, 0.85, 0);

        this.gun.position.set(0, 0.35, 1.25);
        this.turret.add(this.gun);

        const barrel = this.cylinder(this.gun, 0.115, 0.16, 3.8, this.metal, 0, 0, 1.9, 24);
        barrel.rotation.x = Math.PI / 2;

        const muzzle = this.cylinder(this.gun, 0.19, 0.19, 0.42, this.darkMetal, 0, 0, 3.95, 24);
        muzzle.rotation.x = Math.PI / 2;

        this.cylinder(this.turret, 0.42, 0.42, 0.22, this.darkGreen, 0.75, 0.94, -0.25);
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
        this.gun.localToWorld(direction);
        direction.sub(this.getMuzzlePosition()).normalize();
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
