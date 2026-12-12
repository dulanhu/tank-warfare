
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class World {
    constructor(container) {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xaab9c0);
        this.scene.fog = new THREE.Fog(0xaab9c0, 300, 1100);

        this.camera = new THREE.PerspectiveCamera(
            70,
            window.innerWidth / window.innerHeight,
            0.1,
            1500
        );

        this.renderer = new THREE.WebGLRenderer({
            antialias: true
        });

        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;

        container.appendChild(this.renderer.domElement);

        this.randomSeed = 12345;

        this.addLighting();
        this.addTerrain();
        this.addForests();
        this.addBushes();
        this.addRocks();
        this.addBuildings();
        this.addFences();
        this.addDistantMountains();

        window.addEventListener("resize", () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        });
    }

    random() {
        this.randomSeed =
            (this.randomSeed * 16807) % 2147483647;

        return (this.randomSeed - 1) / 2147483646;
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
        let height =
            2.5 * Math.sin(x * 0.012) *
            Math.cos(z * 0.009);

        height += 3.5 * Math.sin(z * 0.006 + x * 0.004);
        height += 2.0 * Math.cos(x * 0.018 + z * 0.014);

        const hills = [
            [-180, -170, 38, 19],
            [190, -230, 55, 24],
            [-270, 170, 65, 27],
            [280, 220, 48, 22],
            [50, 350, 70, 25],
            [-390, -320, 80, 30],
            [390, -100, 90, 26],
            [-100, -430, 75, 22]
        ];

        for (const hill of hills) {
            const dx = x - hill[0];
            const dz = z - hill[1];

            height += hill[3] * Math.exp(
                -(dx * dx + dz * dz) /
                (2 * hill[2] * hill[2])
            );
        }

        const roadBlend = THREE.MathUtils.smoothstep(
            this.roadDistance(x, z),
            5,
            16
        );

        return height * roadBlend;
    }

    addLighting() {
        const ambient = new THREE.HemisphereLight(
            0xdce9f0,
            0x454b32,
            2.0
        );

        this.scene.add(ambient);

        const sun = new THREE.DirectionalLight(
            0xffe2b5,
            3.2
        );

        sun.position.set(-180, 280, -120);
        sun.castShadow = true;

        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -450;
        sun.shadow.camera.right = 450;
        sun.shadow.camera.top = 450;
        sun.shadow.camera.bottom = -450;
        sun.shadow.normalBias = 0.04;

        this.scene.add(sun);
    }

    addTerrain() {
        const size = 1200;
        const segments = 300;

        const geometry = new THREE.PlaneGeometry(
            size,
            size,
            segments,
            segments
        );

        geometry.rotateX(-Math.PI / 2);

        const positions = geometry.attributes.position;
        const colors = [];

        const grass = new THREE.Color(0x637747);
        const darkGrass = new THREE.Color(0x394b2d);
        const dryGrass = new THREE.Color(0x8a8050);
        const dirt = new THREE.Color(0x806447);
        const rock = new THREE.Color(0x77776d);

        for (let i = 0; i < positions.count; i++) {
            const x = positions.getX(i);
            const z = positions.getZ(i);

            const height = this.getHeightAt(x, z);
            positions.setY(i, height);

            const variation =
                Math.sin(x * 0.08) * Math.cos(z * 0.07);

            const color = grass.clone();

            if (variation < -0.3) {
                color.lerp(darkGrass, 0.35);
            } else if (variation > 0.45) {
                color.lerp(dryGrass, 0.4);
            }

            if (height > 15) {
                color.lerp(rock, 0.45);
            }

            if (this.roadDistance(x, z) < 8) {
                color.lerp(dirt, 0.9);
            }

            colors.push(color.r, color.g, color.b);
        }

        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(colors, 3)
        );

        geometry.computeVertexNormals();

        this.terrain = new THREE.Mesh(
            geometry,
            new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 1
            })
        );

        this.terrain.receiveShadow = true;
        this.scene.add(this.terrain);

        // Scattered grass clumps
        const grassGeometry = new THREE.ConeGeometry(0.18, 0.65, 4);

        const grassMaterial = new THREE.MeshStandardMaterial({
            color: 0x536c38,
            roughness: 1
        });

        const grassCount = 1800;

        const grassInstances = new THREE.InstancedMesh(
            grassGeometry,
            grassMaterial,
            grassCount
        );

        const dummy = new THREE.Object3D();

        for (let i = 0; i < grassCount; i++) {
            const x = (this.random() - 0.5) * 1100;
            const z = (this.random() - 0.5) * 1100;

            dummy.position.set(
                x,
                this.getHeightAt(x, z) + 0.25,
                z
            );

            dummy.rotation.y = this.random() * Math.PI;
            const scale = 0.5 + this.random() * 1.2;
            dummy.scale.set(scale, scale, scale);
            dummy.updateMatrix();

            grassInstances.setMatrixAt(i, dummy.matrix);
        }

        grassInstances.instanceMatrix.needsUpdate = true;
        this.scene.add(grassInstances);
    }

    addForests() {
        const count = 450;

        const trunkGeometry = new THREE.CylinderGeometry(
            0.25, 0.45, 4, 7
        );

        const leafGeometry = new THREE.ConeGeometry(
            2.7, 8, 8
        );

        const trunkMaterial = new THREE.MeshStandardMaterial({
            color: 0x55412c,
            roughness: 1
        });

        const leafMaterials = [
            new THREE.MeshStandardMaterial({ color: 0x29452a, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0x355333, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0x405c35, roughness: 1 })
        ];

        const trunks = new THREE.InstancedMesh(
            trunkGeometry, trunkMaterial, count
        );

        const leaves = leafMaterials.map(material =>
            new THREE.InstancedMesh(leafGeometry, material, count)
        );

        const dummy = new THREE.Object3D();

        for (let i = 0; i < count; i++) {
            const x = (this.random() - 0.5) * 1100;
            const z = (this.random() - 0.5) * 1100;

            if (Math.abs(x) < 65 && Math.abs(z) < 65) continue;
            if (this.roadDistance(x, z) < 20) continue;

            const y = this.getHeightAt(x, z);
            const scale = 0.7 + this.random() * 1.4;

            dummy.position.set(x, y + 2 * scale, z);
            dummy.rotation.y = this.random() * Math.PI;
            dummy.scale.set(scale, scale, scale);
            dummy.updateMatrix();

            trunks.setMatrixAt(i, dummy.matrix);

            dummy.position.y = y + 6 * scale;
            dummy.scale.set(scale, scale, scale);
            dummy.updateMatrix();

            const materialIndex = Math.floor(this.random() * 3);
            leaves[materialIndex].setMatrixAt(i, dummy.matrix);
        }

        trunks.instanceMatrix.needsUpdate = true;
        trunks.castShadow = true;
        trunks.receiveShadow = true;
        this.scene.add(trunks);

        for (const treeGroup of leaves) {
            treeGroup.instanceMatrix.needsUpdate = true;
            treeGroup.castShadow = true;
            this.scene.add(treeGroup);
        }
    }

    addBushes() {
        const geometry = new THREE.IcosahedronGeometry(1, 1);

        const materials = [
            new THREE.MeshStandardMaterial({ color: 0x334b2b, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0x435b32, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0x596a3b, roughness: 1 })
        ];

        const count = 500;
        const bushes = materials.map(material =>
            new THREE.InstancedMesh(geometry, material, count)
        );

        const dummy = new THREE.Object3D();

        for (let i = 0; i < count; i++) {
            const x = (this.random() - 0.5) * 1050;
            const z = (this.random() - 0.5) * 1050;

            if (this.roadDistance(x, z) < 14) continue;

            const scale = 0.6 + this.random() * 1.4;

            dummy.position.set(
                x,
                this.getHeightAt(x, z) + scale * 0.45,
                z
            );

            dummy.scale.set(
                scale * 1.4,
                scale * 0.8,
                scale
            );

            dummy.rotation.y = this.random() * Math.PI;
            dummy.updateMatrix();

            bushes[Math.floor(this.random() * 3)].setMatrixAt(
                i,
                dummy.matrix
            );
        }

        for (const bushGroup of bushes) {
            bushGroup.instanceMatrix.needsUpdate = true;
            this.scene.add(bushGroup);
        }
    }

    addRocks() {
        const geometry = new THREE.DodecahedronGeometry(1, 1);

        const material = new THREE.MeshStandardMaterial({
            color: 0x77766d,
            roughness: 1
        });

        const count = 250;

        const rocks = new THREE.InstancedMesh(
            geometry, material, count
        );

        const dummy = new THREE.Object3D();

        for (let i = 0; i < count; i++) {
            const x = (this.random() - 0.5) * 1050;
            const z = (this.random() - 0.5) * 1050;

            if (this.roadDistance(x, z) < 12) continue;

            const scale = 0.8 + this.random() * 3.5;

            dummy.position.set(
                x,
                this.getHeightAt(x, z) + scale * 0.4,
                z
            );

            dummy.scale.set(
                scale,
                scale * (0.5 + this.random()),
                scale * (0.7 + this.random())
            );

            dummy.rotation.set(
                this.random(),
                this.random() * 3,
                this.random()
            );

            dummy.updateMatrix();
            rocks.setMatrixAt(i, dummy.matrix);
        }

        rocks.instanceMatrix.needsUpdate = true;
        rocks.castShadow = true;
        rocks.receiveShadow = true;
        this.scene.add(rocks);
    }

    addBuildings() {
        const wallMaterials = [
            new THREE.MeshStandardMaterial({ color: 0x938875, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0x77796c, roughness: 1 }),
            new THREE.MeshStandardMaterial({ color: 0xa08d70, roughness: 1 })
        ];

        const roofMaterial = new THREE.MeshStandardMaterial({
            color: 0x51463a,
            roughness: 1
        });

        const darkMaterial = new THREE.MeshStandardMaterial({
            color: 0x302e29,
            roughness: 1
        });

        const windowMaterial = new THREE.MeshStandardMaterial({
            color: 0x263b42,
            roughness: 0.4,
            metalness: 0.2
        });

        for (let i = 0; i < 32; i++) {
            const x = (this.random() - 0.5) * 650;
            const z = (this.random() - 0.5) * 650;

            if (this.roadDistance(x, z) < 30) continue;
            if (Math.abs(x) < 75 && Math.abs(z) < 75) continue;

            const width = 8 + this.random() * 12;
            const depth = 8 + this.random() * 12;
            const height = 5 + this.random() * 5;

            const building = new THREE.Group();
            building.position.set(
                x,
                this.getHeightAt(x, z),
                z
            );

            const wallMaterial =
                wallMaterials[Math.floor(this.random() * wallMaterials.length)];

            const walls = new THREE.Mesh(
                new THREE.BoxGeometry(width, height, depth),
                wallMaterial
            );

            walls.position.y = height / 2;
            walls.castShadow = true;
            walls.receiveShadow = true;
            building.add(walls);

            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(
                    Math.max(width, depth) * 0.75,
                    3,
                    4
                ),
                roofMaterial
            );

            roof.position.y = height + 1;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(1, 0.8, 1);
            roof.castShadow = true;
            building.add(roof);

            // Front door
            const door = new THREE.Mesh(
                new THREE.BoxGeometry(1.5, 2.8, 0.15),
                darkMaterial
            );

            door.position.set(0, 1.4, -depth / 2 - 0.08);
            building.add(door);

            // Front windows
            for (const side of [-1, 1]) {
                const windowMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(1.6, 1.5, 0.16),
                    windowMaterial
                );

                windowMesh.position.set(
                    side * width * 0.28,
                    height * 0.62,
                    -depth / 2 - 0.1
                );

                building.add(windowMesh);
            }

            // Chimney
            const chimney = new THREE.Mesh(
                new THREE.BoxGeometry(1.2, 3, 1.2),
                wallMaterial
            );

            chimney.position.set(
                width * 0.25,
                height + 2,
                depth * 0.15
            );

            building.add(chimney);

            this.scene.add(building);
        }

        // Industrial warehouse
        for (let i = 0; i < 4; i++) {
            const x = -300 + i * 190;
            const z = 300;

            const warehouse = new THREE.Group();
            warehouse.position.set(
                x,
                this.getHeightAt(x, z),
                z
            );

            const walls = new THREE.Mesh(
                new THREE.BoxGeometry(32, 12, 22),
                wallMaterials[1]
            );

            walls.position.y = 6;
            walls.castShadow = true;
            warehouse.add(walls);

            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(20, 5, 4),
                roofMaterial
            );

            roof.position.y = 14;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(1, 0.7, 0.65);
            warehouse.add(roof);

            this.scene.add(warehouse);
        }
    }

    addFences() {
        const wood = new THREE.MeshStandardMaterial({
            color: 0x65523a,
            roughness: 1
        });

        for (let group = 0; group < 12; group++) {
            const centerX = (this.random() - 0.5) * 650;
            const centerZ = (this.random() - 0.5) * 650;

            if (this.roadDistance(centerX, centerZ) < 35) continue;

            const length = 30 + this.random() * 35;
            const posts = Math.floor(length / 4);

            for (let i = 0; i <= posts; i++) {
                const x = centerX - length / 2 + i * 4;
                const z = centerZ;
                const y = this.getHeightAt(x, z);

                const post = new THREE.Mesh(
                    new THREE.BoxGeometry(0.25, 1.8, 0.25),
                    wood
                );

                post.position.set(x, y + 0.9, z);
                this.scene.add(post);
            }

            for (const yLevel of [0.65, 1.3]) {
                const rail = new THREE.Mesh(
                    new THREE.BoxGeometry(length, 0.18, 0.18),
                    wood
                );

                rail.position.set(
                    centerX,
                    this.getHeightAt(centerX, centerZ) + yLevel,
                    centerZ
                );

                this.scene.add(rail);
            }
        }
    }

    addDistantMountains() {
        const material = new THREE.MeshStandardMaterial({
            color: 0x777d75,
            roughness: 1
        });

        for (let i = 0; i < 36; i++) {
            const angle = (i / 36) * Math.PI * 2;
            const radius = 570;

            const mountain = new THREE.Mesh(
                new THREE.ConeGeometry(
                    35 + this.random() * 35,
                    70 + this.random() * 70,
                    7
                ),
                material
            );

            mountain.position.set(
                Math.cos(angle) * radius,
                20,
                Math.sin(angle) * radius
            );

            mountain.castShadow = true;
            this.scene.add(mountain);
        }
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }
}
