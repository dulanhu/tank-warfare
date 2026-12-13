
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { makeCircle, makeBox } from "./systems/Collision.js";

export class World {
    constructor(container) {
        this.container = container;
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xa8b9c2);
        this.scene.fog = new THREE.Fog(0xa8b9c2, 100, 520);

        this.camera = new THREE.PerspectiveCamera(
            65,
            window.innerWidth / window.innerHeight,
            0.1,
            1200
        );

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: "high-performance"
        });

        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(
            Math.min(window.devicePixelRatio, 1.75)
        );
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;

        container.appendChild(this.renderer.domElement);

        this.randomSeed = 12345;

        // Solid objects that tanks and shells can hit.
        this.colliders = [];

        // Tanks cannot drive past this distance from the centre.
        this.mapLimit = 560;

        this.addLighting();
        this.addTerrain();
        this.addGrass();
        this.addForests();
        this.addBushes();
        this.addRocks();
        this.addBuildings();
        this.addFences();
        this.addDistantMountains();

        window.addEventListener("resize", () => {
            this.camera.aspect =
                window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(
                window.innerWidth,
                window.innerHeight
            );
        });
    }

    random() {
        this.randomSeed =
            (this.randomSeed * 1664525 + 1013904223) >>> 0;
        return this.randomSeed / 4294967296;
    }

    smoothstep(a, b, x) {
        const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
        return t * t * (3 - 2 * t);
    }

    roadCenterX(z) {
        return 22 * Math.sin(z * 0.004);
    }

    roadDistance(x, z) {
        const mainRoad = Math.abs(x - this.roadCenterX(z));
        const crossRoad = Math.abs(z - 120);
        return Math.min(mainRoad, crossRoad);
    }

    getHeightAt(x, z) {
        const hills =
            Math.sin(x * 0.012) * 2.0 +
            Math.cos(z * 0.010) * 1.7 +
            Math.sin((x + z) * 0.018) * 0.9 +
            Math.cos((x - z) * 0.025) * 0.45;

        const hillA =
            5.5 * Math.exp(
                -((x - 85) ** 2 + (z + 90) ** 2) / 4200
            );

        const hillB =
            4.0 * Math.exp(
                -((x + 115) ** 2 + (z - 55) ** 2) / 5000
            );

        const hillC =
            3.5 * Math.exp(
                -((x - 175) ** 2 + (z - 180) ** 2) / 6000
            );

        const naturalHeight = hills + hillA + hillB + hillC;

        // Flatten roads into the landscape.
        const roadBlend = 1 - this.smoothstep(
            3.5, 10, this.roadDistance(x, z)
        );

        return THREE.MathUtils.lerp(
            naturalHeight,
            0.15,
            roadBlend
        );
    }

    makeGroundTexture() {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;

        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#68764b";
        ctx.fillRect(0, 0, 512, 512);

        for (let i = 0; i < 18000; i++) {
            const x = this.random() * 512;
            const y = this.random() * 512;
            const shade = Math.floor(65 + this.random() * 75);

            ctx.fillStyle = `rgba(${shade},${shade + 12},${shade - 18},0.32)`;
            ctx.fillRect(x, y, 1 + this.random() * 3, 1 + this.random() * 3);
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(70, 70);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    addLighting() {
        const hemi = new THREE.HemisphereLight(
            0xdce8ee,
            0x51543b,
            2.0
        );
        this.scene.add(hemi);

        const sun = new THREE.DirectionalLight(0xfff0d5, 3.0);
        sun.position.set(-100, 150, -80);
        sun.castShadow = true;

        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = 0.04;
        sun.shadow.camera.left = -180;
        sun.shadow.camera.right = 180;
        sun.shadow.camera.top = 180;
        sun.shadow.camera.bottom = -180;
        sun.shadow.camera.near = 1;
        sun.shadow.camera.far = 400;
        sun.shadow.normalBias = 0.04;

        this.scene.add(sun);
    }

    addTerrain() {
        const size = 1200;
        const segments = 260;

        const geometry = new THREE.PlaneGeometry(
            size, size, segments, segments
        );

        geometry.rotateX(-Math.PI / 2);

        const positions = geometry.attributes.position;
        const colors = [];

        const grassColor = new THREE.Color(0x71834c);
        const dryColor = new THREE.Color(0x9a8a57);
        const dirtColor = new THREE.Color(0x795b3b);
        const rockColor = new THREE.Color(0x77766a);

        for (let i = 0; i < positions.count; i++) {
            const x = positions.getX(i);
            const z = positions.getZ(i);
            const height = this.getHeightAt(x, z);

            positions.setY(i, height);

            const color = grassColor.clone();

            const dryness = THREE.MathUtils.clamp(
                0.35 + Math.sin(x * 0.018 + z * 0.01) * 0.25,
                0, 0.7
            );

            color.lerp(dryColor, dryness);

            const roadBlend = 1 - this.smoothstep(
                3.5, 9, this.roadDistance(x, z)
            );

            color.lerp(dirtColor, roadBlend);

            if (height > 4.5) {
                color.lerp(
                    rockColor,
                    THREE.MathUtils.clamp((height - 4.5) * 0.08, 0, 0.35)
                );
            }

            colors.push(color.r, color.g, color.b);
        }

        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(colors, 3)
        );

        geometry.computeVertexNormals();

        const ground = new THREE.MeshStandardMaterial({
            map: this.makeGroundTexture(),
            vertexColors: true,
            roughness: 1,
            metalness: 0
        });

        const terrain = new THREE.Mesh(geometry, ground);
        terrain.receiveShadow = true;
        this.scene.add(terrain);
    }

    addGrass() {
        const grassMaterial = new THREE.MeshStandardMaterial({
            color: 0x91a65b,
            side: THREE.DoubleSide,
            roughness: 1
        });

        const bladeGeometry = new THREE.PlaneGeometry(0.22, 0.75);
        bladeGeometry.translate(0, 0.36, 0);

        const count = 15000;
        const grass = new THREE.InstancedMesh(
            bladeGeometry,
            grassMaterial,
            count
        );

        const dummy = new THREE.Object3D();
        let placed = 0;
        let attempts = 0;

        while (placed < count && attempts < count * 3) {
            attempts++;

            const x = (this.random() - 0.5) * 850;
            const z = (this.random() - 0.5) * 850;

            if (this.roadDistance(x, z) < 6) continue;

            const scale = 0.5 + this.random() * 1.0;

            dummy.position.set(
                x,
                this.getHeightAt(x, z),
                z
            );
            dummy.rotation.set(
                (this.random() - 0.5) * 0.15,
                this.random() * Math.PI,
                (this.random() - 0.5) * 0.15
            );
            dummy.scale.set(scale, scale, scale);
            dummy.updateMatrix();

            grass.setMatrixAt(placed++, dummy.matrix);
        }

        grass.count = placed;
        grass.instanceMatrix.needsUpdate = true;
        this.scene.add(grass);
    }

    addForests() {
        const count = 210;
        const positions = [];

        let attempts = 0;
        while (positions.length < count && attempts < count * 5) {
            attempts++;

            const x = (this.random() - 0.5) * 850;
            const z = (this.random() - 0.5) * 850;

            if (this.roadDistance(x, z) < 16) continue;

            positions.push({
                x,
                z,
                scale: 0.75 + this.random() * 0.9
            });
        }

        const trunk = new THREE.InstancedMesh(
            new THREE.CylinderGeometry(0.18, 0.3, 4, 8),
            new THREE.MeshStandardMaterial({ color: 0x59432d }),
            positions.length
        );

        const foliageGeometry = new THREE.ConeGeometry(2.1, 4.2, 9);
        const foliageMaterial = new THREE.MeshStandardMaterial({
            color: 0x385337,
            roughness: 1
        });

        const foliage = new THREE.InstancedMesh(
            foliageGeometry,
            foliageMaterial,
            positions.length * 3
        );

        const dummy = new THREE.Object3D();

        positions.forEach((p, i) => {
            const y = this.getHeightAt(p.x, p.z);

            // The trunk is solid; the foliage is not.
            this.colliders.push(makeCircle(
                p.x, p.z,
                0.45 * p.scale,
                y - 1,
                y + 4 * p.scale,
                true
            ));

            dummy.position.set(p.x, y + 2 * p.scale, p.z);
            dummy.scale.setScalar(p.scale);
            dummy.rotation.set(0, this.random() * Math.PI, 0);
            dummy.updateMatrix();
            trunk.setMatrixAt(i, dummy.matrix);

            for (let layer = 0; layer < 3; layer++) {
                dummy.position.set(
                    p.x,
                    y + (3.3 + layer * 1.15) * p.scale,
                    p.z
                );
                dummy.scale.set(
                    p.scale * (1.05 - layer * 0.2),
                    p.scale,
                    p.scale * (1.05 - layer * 0.2)
                );
                dummy.rotation.set(0, this.random() * Math.PI, 0);
                dummy.updateMatrix();

                foliage.setMatrixAt(i * 3 + layer, dummy.matrix);
            }
        });

        trunk.castShadow = true;
        foliage.castShadow = true;
        this.scene.add(trunk, foliage);
    }

    addBushes() {
        const count = 650;

        const bush = new THREE.InstancedMesh(
            new THREE.IcosahedronGeometry(1, 1),
            new THREE.MeshStandardMaterial({
                color: 0x465f35,
                roughness: 1
            }),
            count
        );

        const dummy = new THREE.Object3D();
        let placed = 0;
        let attempts = 0;

        while (placed < count && attempts < count * 4) {
            attempts++;

            const x = (this.random() - 0.5) * 850;
            const z = (this.random() - 0.5) * 850;

            if (this.roadDistance(x, z) < 7) continue;

            const s = 0.5 + this.random() * 1.1;

            dummy.position.set(
                x,
                this.getHeightAt(x, z) + s * 0.55,
                z
            );
            dummy.rotation.set(
                this.random(),
                this.random() * Math.PI,
                this.random()
            );
            dummy.scale.set(s * 1.3, s, s * 1.2);
            dummy.updateMatrix();

            bush.setMatrixAt(placed++, dummy.matrix);
        }

        bush.count = placed;
        bush.castShadow = true;
        this.scene.add(bush);
    }

    addRocks() {
        const count = 280;

        const rocks = new THREE.InstancedMesh(
            new THREE.DodecahedronGeometry(1, 1),
            new THREE.MeshStandardMaterial({
                color: 0x77766b,
                roughness: 1
            }),
            count
        );

        const dummy = new THREE.Object3D();

        for (let i = 0; i < count; i++) {
            const x = (this.random() - 0.5) * 850;
            const z = (this.random() - 0.5) * 850;
            const s = 0.4 + this.random() * 1.5;

            dummy.position.set(
                x,
                this.getHeightAt(x, z) + s * 0.35,
                z
            );
            dummy.rotation.set(
                this.random(),
                this.random() * Math.PI,
                this.random()
            );
            const sx = s * (0.8 + this.random());

            dummy.scale.set(
                sx,
                s * 0.65,
                s
            );
            dummy.updateMatrix();

            rocks.setMatrixAt(i, dummy.matrix);

            // Shells hit every rock. Tanks drive over small ones
            // and are stopped by big ones.
            const groundY = this.getHeightAt(x, z);
            this.colliders.push(makeCircle(
                x, z,
                Math.max(sx, s) * 0.85,
                groundY - 1,
                groundY + s * 0.95,
                s > 1.0
            ));
        }

        rocks.castShadow = true;
        rocks.receiveShadow = true;
        this.scene.add(rocks);
    }

    addBuildings() {
        const wallMaterial = new THREE.MeshStandardMaterial({
            color: 0xaaa18a,
            roughness: 0.95
        });

        const roofMaterial = new THREE.MeshStandardMaterial({
            color: 0x55483b,
            roughness: 1
        });

        const woodMaterial = new THREE.MeshStandardMaterial({
            color: 0x594633
        });

        const windowMaterial = new THREE.MeshStandardMaterial({
            color: 0x293c40,
            roughness: 0.35
        });

        for (let i = 0; i < 24; i++) {
            const group = new THREE.Group();

            const x = 75 + this.random() * 100;
            const z = 85 + this.random() * 100;
            const w = 5 + this.random() * 4;
            const h = 3.5 + this.random() * 2;
            const l = 5 + this.random() * 5;

            const building = new THREE.Mesh(
                new THREE.BoxGeometry(w, h, l),
                wallMaterial
            );
            building.position.y = h / 2;
            building.castShadow = true;
            building.receiveShadow = true;
            group.add(building);

            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(
                    Math.max(w, l) * 0.72,
                    2.5,
                    4
                ),
                roofMaterial
            );
            roof.position.y = h + 1;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(1, 0.8, l / w);
            roof.castShadow = true;
            group.add(roof);

            const door = new THREE.Mesh(
                new THREE.BoxGeometry(0.9, 1.8, 0.08),
                woodMaterial
            );
            door.position.set(0, 0.9, -l / 2 - 0.05);
            group.add(door);

            for (const side of [-1, 1]) {
                const window = new THREE.Mesh(
                    new THREE.BoxGeometry(0.85, 0.9, 0.09),
                    windowMaterial
                );
                window.position.set(
                    side * w * 0.28,
                    h * 0.58,
                    -l / 2 - 0.06
                );
                group.add(window);
            }

            const groundY = this.getHeightAt(x, z);
            const angle = this.random() * Math.PI * 2;

            group.position.set(x, groundY, z);
            group.rotation.y = angle;
            this.scene.add(group);

            // Walls plus the roof, which reaches about 2 m above them.
            this.colliders.push(makeBox(
                x, z, w, l, angle,
                groundY - 2,
                groundY + h + 2
            ));
        }

        // Larger industrial buildings
        for (let i = 0; i < 4; i++) {
            const x = -100 + i * 15;
            const z = 150;

            const warehouse = new THREE.Mesh(
                new THREE.BoxGeometry(13, 7, 18),
                wallMaterial
            );
            warehouse.position.set(
                x,
                this.getHeightAt(x, z) + 3.5,
                z
            );
            warehouse.castShadow = true;
            warehouse.receiveShadow = true;
            this.scene.add(warehouse);

            const roof = new THREE.Mesh(
                new THREE.BoxGeometry(13.8, 0.5, 18.8),
                roofMaterial
            );
            roof.position.set(
                x,
                this.getHeightAt(x, z) + 7.2,
                z
            );
            this.scene.add(roof);

            this.colliders.push(makeBox(
                x, z, 13.8, 18.8, 0,
                this.getHeightAt(x, z) - 2,
                this.getHeightAt(x, z) + 7.5
            ));
        }
    }

    addFences() {
        const postMaterial = new THREE.MeshStandardMaterial({
            color: 0x514432
        });

        for (let row = 0; row < 8; row++) {
            const startX = 95 + row * 5;
            const startZ = 75;

            for (let i = 0; i < 10; i++) {
                const x = startX + i * 2;
                const z = startZ;

                const post = new THREE.Mesh(
                    new THREE.BoxGeometry(0.15, 1.1, 0.15),
                    postMaterial
                );
                post.position.set(
                    x,
                    this.getHeightAt(x, z) + 0.55,
                    z
                );
                this.scene.add(post);
            }
        }
    }

    addDistantMountains() {
        const material = new THREE.MeshStandardMaterial({
            color: 0x718078,
            roughness: 1
        });

        for (let i = 0; i < 35; i++) {
            const radius = 25 + this.random() * 45;
            const height = 35 + this.random() * 75;

            const mountain = new THREE.Mesh(
                new THREE.ConeGeometry(radius, height, 8),
                material
            );

            mountain.position.set(
                (this.random() - 0.5) * 1000,
                height / 2 - 8,
                -480 - this.random() * 180
            );

            mountain.rotation.y = this.random() * Math.PI;
            this.scene.add(mountain);
        }
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }
}
