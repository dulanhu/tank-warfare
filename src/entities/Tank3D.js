
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class Tank3D {
    constructor(scene) {
        this.scene = scene;
        this.speed = 0;
        this.trackSystems = [];

        this.minGunElevation = THREE.MathUtils.degToRad(-4);
        this.maxGunElevation = THREE.MathUtils.degToRad(17);

        this.green = new THREE.MeshStandardMaterial({
            color: 0x354b32,
            roughness: 0.82,
            metalness: 0.12
        });

        this.lightGreen = new THREE.MeshStandardMaterial({
            color: 0x536548,
            roughness: 0.8
        });

        this.darkGreen = new THREE.MeshStandardMaterial({
            color: 0x202b20,
            roughness: 0.9
        });

        this.metal = new THREE.MeshStandardMaterial({
            color: 0x686d67,
            metalness: 0.72,
            roughness: 0.55
        });

        this.darkMetal = new THREE.MeshStandardMaterial({
            color: 0x292d29,
            metalness: 0.65,
            roughness: 0.75
        });

        this.rubber = new THREE.MeshStandardMaterial({
            color: 0x171917,
            roughness: 0.95
        });

        this.trackMaterial = new THREE.MeshStandardMaterial({
            color: 0x343832,
            metalness: 0.55,
            roughness: 0.85
        });

        this.hull = new THREE.Group();
        this.scene.add(this.hull);

        this.turret = new THREE.Group();
        this.gun = new THREE.Group();

        this.buildHull();
        this.buildTracks();
        this.buildTurret();
        this.buildMuzzleFlash();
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
            material,
            x, y, z
        );
    }

    cylinder(parent, rt, rb, length, material, x = 0, y = 0, z = 0, segments = 32) {
        return this.addMesh(
            parent,
            new THREE.CylinderGeometry(rt, rb, length, segments),
            material,
            x, y, z
        );
    }

    // Creates a closed hull with an angled front glacis.
    buildHull() {
        const geometry = new THREE.BufferGeometry();

        const width = 3.35;

        // Side profile: [height, forward/back position]
        const profile = [
            [0.72, -2.9],
            [0.72, 2.85],
            [1.12, 2.65],
            [1.66, 1.55],
            [1.72, -2.25],
            [1.35, -2.85]
        ];

        const vertices = [];

        for (const x of [-width / 2, width / 2]) {
            for (const [y, z] of profile) {
                vertices.push(x, y, z);
            }
        }

        const indices = [];
        const count = profile.length;

        // Triangulate both side faces.
        for (let i = 1; i < count - 1; i++) {
            indices.push(0, i, i + 1);
            indices.push(count, count + i + 1, count + i);
        }

        // Connect the two sides around the hull.
        for (let i = 0; i < count; i++) {
            const next = (i + 1) % count;

            const a = i;
            const b = next;
            const c = count + next;
            const d = count + i;

            indices.push(a, b, d);
            indices.push(b, c, d);
        }

        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(vertices, 3)
        );

        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const hullMesh = this.addMesh(
            this.hull,
            geometry,
            this.green,
            0, 0, 0
        );

        hullMesh.material.side = THREE.DoubleSide;

        // Upper hull deck.
        this.box(
            this.hull,
            2.95, 0.18, 3.9,
            this.lightGreen,
            0, 1.67, -0.25
        );

        // Rear engine deck.
        this.box(
            this.hull,
            2.9, 0.22, 1.45,
            this.green,
            0, 1.55, -2.05
        );

        // Engine ventilation grilles.
        for (let i = 0; i < 7; i++) {
            this.box(
                this.hull,
                0.09, 0.025, 0.85,
                this.darkMetal,
                -1.05 + i * 0.35,
                1.68,
                -2.05
            );
        }

        // Front details.
        for (const side of [-1, 1]) {
            const headlight = this.addMesh(
                this.hull,
                new THREE.CylinderGeometry(0.12, 0.12, 0.12, 20),
                this.metal,
                side * 1.34,
                1.28,
                2.53
            );

            headlight.rotation.x = Math.PI / 2;

            this.box(
                this.hull,
                0.22, 0.12, 0.12,
                this.darkMetal,
                side * 1.34,
                1.28,
                2.61
            );

            // Side fenders.
            this.box(
                this.hull,
                0.28, 0.12, 4.8,
                this.darkGreen,
                side * 1.78,
                1.05,
                -0.05
            );

            // Side armor panels.
            this.box(
                this.hull,
                0.12, 0.38, 3.6,
                this.green,
                side * 1.72,
                1.35,
                -0.25
            );
        }

        // Driver hatch.
        const driverHatch = this.addMesh(
            this.hull,
            new THREE.CylinderGeometry(0.35, 0.35, 0.12, 32),
            this.darkGreen,
            -0.85,
            1.82,
            1.15
        );

        driverHatch.rotation.x = 0;

        this.cylinder(
            this.hull,
            0.13, 0.13, 0.13,
            this.metal,
            -0.85, 1.94, 1.15
        );

        // Tow hooks.
        for (const side of [-1, 1]) {
            this.box(
                this.hull,
                0.28, 0.16, 0.22,
                this.darkMetal,
                side * 1.2,
                0.85,
                2.82
            );
        }
    }

    // Detailed wheels, track links, and sprockets.
    buildTracks() {
        const halfLength = 2.65;
        const centerY = 0.72;
        const radius = 0.53;

        for (const side of [-1, 1]) {
            const wheels = [];
            const sprockets = [];
            const links = [];

            const trackX = side * 2.03;

            // Five large road wheels.
            for (let i = 0; i < 5; i++) {
                const wheelGroup = new THREE.Group();

                wheelGroup.position.set(
                    trackX,
                    centerY,
                    -2 + i
                );

                // Main rubber wheel.
                const tire = this.cylinder(
                    wheelGroup,
                    0.43, 0.43, 0.36,
                    this.rubber,
                    0, 0, 0,
                    40
                );

                tire.rotation.z = Math.PI / 2;

                // Outer metal rim.
                const rim = this.cylinder(
                    wheelGroup,
                    0.34, 0.34, 0.385,
                    this.darkMetal,
                    side * 0.015, 0, 0,
                    40
                );

                rim.rotation.z = Math.PI / 2;

                // Central hub.
                const hub = this.cylinder(
                    wheelGroup,
                    0.19, 0.19, 0.42,
                    this.metal,
                    side * 0.025, 0, 0,
                    32
                );

                hub.rotation.z = Math.PI / 2;

                // Raised center cap.
                const cap = this.cylinder(
                    wheelGroup,
                    0.11, 0.11, 0.44,
                    this.lightGreen,
                    side * 0.035, 0, 0,
                    24
                );

                cap.rotation.z = Math.PI / 2;

                // Wheel bolts.
                for (let b = 0; b < 10; b++) {
                    const angle = b * Math.PI * 2 / 10;

                    const bolt = this.cylinder(
                        wheelGroup,
                        0.025, 0.025, 0.035,
                        this.metal,
                        side * 0.225,
                        Math.cos(angle) * 0.255,
                        Math.sin(angle) * 0.255,
                        10
                    );

                    bolt.rotation.z = Math.PI / 2;
                }

                this.hull.add(wheelGroup);
                wheels.push(wheelGroup);
            }

            // Front idler and rear drive sprocket.
            for (const z of [-halfLength, halfLength]) {
                const sprocket = new THREE.Group();

                sprocket.position.set(trackX, centerY, z);

                const body = this.cylinder(
                    sprocket,
                    radius, radius, 0.38,
                    this.darkMetal,
                    0, 0, 0,
                    40
                );

                body.rotation.z = Math.PI / 2;

                const inner = this.cylinder(
                    sprocket,
                    0.31, 0.31, 0.42,
                    this.metal,
                    side * 0.025, 0, 0,
                    32
                );

                inner.rotation.z = Math.PI / 2;

                // Sprocket teeth.
                for (let i = 0; i < 16; i++) {
                    const a = i * Math.PI / 8;

                    this.box(
                        sprocket,
                        0.4, 0.13, 0.13,
                        this.metal,
                        0,
                        Math.cos(a) * 0.49,
                        Math.sin(a) * 0.49
                    );
                }

                this.hull.add(sprocket);
                sprockets.push(sprocket);
            }

            // Continuous individual track links.
            for (let i = 0; i < 100; i++) {
                const link = new THREE.Group();

                const material = i % 2 === 0
                    ? this.trackMaterial
                    : this.darkMetal;

                this.box(
                    link,
                    0.78, 0.13, 0.19,
                    material,
                    0, 0, 0
                );

                // Raised central guide tooth.
                this.box(
                    link,
                    0.17, 0.16, 0.10,
                    this.darkMetal,
                    0, -0.12, 0
                );

                // Outer tread grip.
                this.box(
                    link,
                    0.72, 0.035, 0.055,
                    this.metal,
                    0, 0.075, 0
                );

                this.hull.add(link);
                links.push(link);
            }

            const system = {
                side,
                wheels,
                sprockets,
                links,
                phase: 0,
                centerY,
                radius,
                halfLength,
                trackX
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
                const a = (
                    d - straight * 2 - curve
                ) / radius;

                y = centerY - radius * Math.cos(a);
                z = halfLength + radius * Math.sin(a);

                dy = Math.sin(a);
                dz = Math.cos(a);
            }

            links[i].position.set(trackX, y, z);

            links[i].rotation.set(
                Math.atan2(-dy, dz),
                0,
                0
            );
        }
    }

    // Rounded cast turret.
    buildTurret() {
        this.turret.position.set(0, 2.1, -0.05);
        this.hull.add(this.turret);

        // Turret ring.
        this.cylinder(
            this.turret,
            1.18, 1.18, 0.22,
            this.darkGreen,
            0, -0.02, 0,
            48
        );

        // Rounded turret body.
        const body = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(1.45, 48, 32),
            this.green,
            0, 0.32, 0
        );

        body.scale.set(1.04, 0.68, 1.2);

        // Turret roof.
        this.box(
            this.turret,
            1.35, 0.12, 1.45,
            this.lightGreen,
            0, 1.12, -0.05
        );

        // Gun mantlet.
        const mantlet = this.addMesh(
            this.turret,
            new THREE.SphereGeometry(0.48, 32, 24),
            this.darkGreen,
            0, 0.42, 1.13
        );

        mantlet.scale.set(1.35, 0.85, 0.75);

        // Gun pivot.
        this.gun.position.set(0, 0.42, 1.25);
        this.turret.add(this.gun);

        // Gun barrel.
        const barrel = this.cylinder(
            this.gun,
            0.115, 0.16, 3.8,
            this.metal,
            0, 0, 1.9,
            32
        );

        barrel.rotation.x = Math.PI / 2;

        // Barrel reinforcing ring.
        const barrelRing = this.cylinder(
            this.gun,
            0.18, 0.18, 0.16,
            this.darkMetal,
            0, 0, 0.55,
            32
        );

        barrelRing.rotation.x = Math.PI / 2;

        // Muzzle brake.
        const muzzle = this.cylinder(
            this.gun,
            0.19, 0.19, 0.42,
            this.darkMetal,
            0, 0, 3.95,
            32
        );

        muzzle.rotation.x = Math.PI / 2;

        // Muzzle brake side openings.
        for (const side of [-1, 1]) {
            this.box(
                this.gun,
                0.035, 0.15, 0.19,
                this.rubber,
                side * 0.18, 0, 3.95
            );
        }

        // Commander cupola.
        this.cylinder(
            this.turret,
            0.34, 0.34, 0.15,
            this.darkGreen,
            0.78, 0.96, -0.38,
            32
        );

        this.cylinder(
            this.turret,
            0.25, 0.25, 0.12,
            this.lightGreen,
            0.78, 1.09, -0.38,
            32
        );

        // Cupola viewing blocks.
        for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3;

            this.box(
                this.turret,
                0.12, 0.09, 0.08,
                this.darkMetal,
                0.78 + Math.cos(a) * 0.27,
                1.08,
                -0.38 + Math.sin(a) * 0.27
            );
        }

        // Loader hatch.
        this.cylinder(
            this.turret,
            0.3, 0.3, 0.12,
            this.darkGreen,
            -0.77, 1.04, -0.4,
            32
        );

        // Periscope.
        this.box(
            this.turret,
            0.2, 0.12, 0.22,
            this.darkMetal,
            -0.77, 1.14, -0.4
        );
    }

    buildMuzzleFlash() {
        this.muzzleFlash = new THREE.Group();
        this.gun.add(this.muzzleFlash);

        const flashMaterial = new THREE.MeshBasicMaterial({
            color: 0xffa52b,
            transparent: true,
            opacity: 0.95
        });

        const flash = new THREE.Mesh(
            new THREE.SphereGeometry(0.35, 16, 12),
            flashMaterial
        );

        flash.scale.set(0.8, 0.8, 1.8);

        this.muzzleFlash.add(flash);

        this.muzzleFlash.position.set(0, 0, 4.2);
        this.muzzleFlash.visible = false;

        this.flashLight = new THREE.PointLight(
            0xff8a22,
            0,
            12
        );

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

            // Rotate the road wheels around their axles.
            for (const wheel of system.wheels) {
                wheel.rotation.x += this.speed * deltaTime / 0.43;
            }

            // Rotate the drive sprockets.
            for (const sprocket of system.sprockets) {
                sprocket.rotation.x += this.speed * deltaTime / 0.53;
            }
        }

        // Muzzle flash timer.
        if (this.flashTime > 0) {
            this.flashTime -= deltaTime;

            if (this.flashTime <= 0) {
                this.muzzleFlash.visible = false;
                this.flashLight.intensity = 0;
            }
        }
    }
}
