
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class World {
    constructor(container) {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x9eaaad);
        this.scene.fog = new THREE.Fog(0x9eaaad, 250, 1000);

        this.camera = new THREE.PerspectiveCamera(
            70,
            window.innerWidth / window.innerHeight,
            0.1,
            1500
        );

        this.renderer = new THREE.WebGLRenderer({
            antialias: true
        });

        this.renderer.setSize(
            window.innerWidth,
            window.innerHeight
        );

        this.renderer.setPixelRatio(
            Math.min(window.devicePixelRatio, 2)
        );

        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

        container.appendChild(this.renderer.domElement);

        this.randomSeed = 12345;

        this.addLighting();
        this.addTerrain();
        this.addForests();
        this.addRocks();
        this.addBuildings();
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
            (this.randomSeed * 16807) % 2147483647;

        return (this.randomSeed - 1) / 2147483646;
    }

    roadCenterX(z) {
        return 22 * Math.sin(z * 0.004);
    }

    roadDistance(x, z) {
        const mainRoad = Math.abs(
            x - this.roadCenterX(z)
        );

        const crossRoad = Math.abs(z - 120);

        return Math.min(mainRoad, crossRoad);
    }

    getHeightAt(x, z) {
        // Broad rolling hills
        let height =
            2.5 * Math.sin(x * 0.012) *
            Math.cos(z * 0.009);

        height +=
            3.5 * Math.sin(z * 0.006 + x * 0.004);

        height +=
            2.0 * Math.cos(x * 0.018 + z * 0.014);

        // Larger hills
        const hills = [
            [-180, -170, 38, 19],
            [190, -230, 55, 24],
            [-270, 170, 65, 27],
            [280, 220, 48, 22],
            [50, 350, 70, 25],
            [-390, -320, 80, 30]
        ];

        for (const hill of hills) {
            const dx = x - hill[0];
            const dz = z - hill[1];

            const distanceSquared =
                dx * dx + dz * dz;

            height += hill[3] * Math.exp(
                -distanceSquared /
                (2 * hill[2] * hill[2])
            );
        }

        // Flatten the road area
        const distance = this.roadDistance(x, z);
        const roadBlend = THREE.MathUtils.smoothstep(
            distance,
            5,
            16
        );

        height *= roadBlend;

        return height;
    }

    addLighting() {
        const ambient = new THREE.HemisphereLight(
            0xdce8ee,
            0x51543a,
            2.0
        );

        this.scene.add(ambient);

        const sun = new THREE.DirectionalLight(
            0xffedcc,
            3.0
        );

        sun.position.set(-180, 280, -120);
        sun.castShadow = true;

        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -400;
        sun.shadow.camera.right = 400;
        sun.shadow.camera.top = 400;
        sun.shadow.camera.bottom = -400;

        this.scene.add(sun);
    }

    addTerrain() {
        const size = 1200;
        const segments = 240;

        const geometry = new THREE.PlaneGeometry(
            size,
            size,
            segments,
            segments
        );

        geometry.rotateX(-Math.PI / 2);

        const positions =
            geometry.attributes.position;

        const colors = [];

        const grass = new THREE.Color(0x596b3e);
        const darkGrass = new THREE.Color(0x465536);
        const dirt = new THREE.Color(0x756044);
        const rock = new THREE.Color(0x77766b);

        for (let i = 0; i < positions.count; i++) {
            const x = positions.getX(i);
            const z = positions.getZ(i);

            const height = this.getHeightAt(x, z);

            positions.setY(i, height);

            const color = grass.clone();

            if (height > 13) {
                color.lerp(rock, 0.45);
            } else if (height < 1) {
                color.lerp(darkGrass, 0.3);
            }

            if (this.roadDistance(x, z) < 8) {
                color.copy(dirt);
            }

            colors.push(color.r, color.g, color.b);
        }

        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(colors, 3)
        );

        geometry.computeVertexNormals();

        const material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 1
        });

        this.terrain = new THREE.Mesh(
            geometry,
            material
        );

        this.terrain.receiveShadow = true;
        this.scene.add(this.terrain);
    }

    addTree(x, z, scale) {
        const y = this.getHeightAt(x, z);

        const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.35 * scale,
                0.5 * scale,
                3 * scale,
                8
            ),
            new THREE.MeshStandardMaterial({
                color: 0x51402b
            })
        );

        trunk.position.set(
            x,
            y + 1.5 * scale,
            z
        );

        trunk.castShadow = true;
        this.scene.add(trunk);

        const leaves = new THREE.Mesh(
            new THREE.ConeGeometry(
                2.5 * scale,
                7 * scale,
                8
            ),
            new THREE.MeshStandardMaterial({
                color: 0x354d2b,
                roughness: 1
            })
        );

        leaves.position.set(
            x,
            y + 5 * scale,
            z
        );

        leaves.castShadow = true;
        this.scene.add(leaves);
    }

    addForests() {
        for (let i = 0; i < 260; i++) {
            const x = (this.random() - 0.5) * 1050;
            const z = (this.random() - 0.5) * 1050;

            if (Math.abs(x) < 65 && Math.abs(z) < 65) {
                continue;
            }

            if (this.roadDistance(x, z) < 18) {
                continue;
            }

            const scale = 0.8 + this.random() * 1.2;

            this.addTree(x, z, scale);
        }
    }

    addRocks() {
        const material = new THREE.MeshStandardMaterial({
            color: 0x77766b,
            roughness: 1
        });

        for (let i = 0; i < 130; i++) {
            const x = (this.random() - 0.5) * 1000;
            const z = (this.random() - 0.5) * 1000;

            if (this.roadDistance(x, z) < 12) {
                continue;
            }

            const size = 1 + this.random() * 3;

            const rock = new THREE.Mesh(
                new THREE.DodecahedronGeometry(size, 0),
                material
            );

            rock.position.set(
                x,
                this.getHeightAt(x, z) + size * 0.5,
                z
            );

            rock.rotation.set(
                this.random(),
                this.random() * 3,
                this.random()
            );

            rock.castShadow = true;
            rock.receiveShadow = true;

            this.scene.add(rock);
        }
    }

    addBuildings() {
        for (let i = 0; i < 12; i++) {
            const x = (this.random() - 0.5) * 500;
            const z = (this.random() - 0.5) * 500;

            if (this.roadDistance(x, z) < 25) {
                continue;
            }

            const width = 10 + this.random() * 10;
            const height = 5 + this.random() * 7;

            const building = new THREE.Mesh(
                new THREE.BoxGeometry(
                    width,
                    height,
                    width
                ),
                new THREE.MeshStandardMaterial({
                    color: 0x89816d,
                    roughness: 1
                })
            );

            building.position.set(
                x,
                this.getHeightAt(x, z) + height / 2,
                z
            );

            building.castShadow = true;
            building.receiveShadow = true;

            this.scene.add(building);
        }
    }

    addDistantMountains() {
        const material = new THREE.MeshStandardMaterial({
            color: 0x777d75,
            roughness: 1
        });

        for (let i = 0; i < 28; i++) {
            const angle = (i / 28) * Math.PI * 2;
            const radius = 560;

            const mountain = new THREE.Mesh(
                new THREE.ConeGeometry(
                    35 + this.random() * 35,
                    70 + this.random() * 70,
                    6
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
        this.renderer.render(
            this.scene,
            this.camera
        );
    }
}
