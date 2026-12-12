
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class World {
    constructor(container) {
        this.scene = new THREE.Scene();

        this.scene.background = new THREE.Color(0x9ba99c);
        this.scene.fog = new THREE.Fog(0x9ba99c, 180, 850);

        this.camera = new THREE.PerspectiveCamera(
            65,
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

        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;

        container.appendChild(this.renderer.domElement);

        this.addLighting();
        this.addGround();
        this.addRoads();
        this.addHills();
        this.addMountains();
        this.addForests();
        this.addRocks();
        this.addBuildings();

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

    random(seed) {
        let value = seed;
        return () => {
            value = (value * 16807) % 2147483647;
            return (value - 1) / 2147483646;
        };
    }

    addLighting() {
        const sunlight = new THREE.DirectionalLight(
            0xffedcf,
            3
        );

        sunlight.position.set(-150, 250, 100);
        sunlight.castShadow = true;

        sunlight.shadow.mapSize.set(2048, 2048);

        sunlight.shadow.camera.left = -250;
        sunlight.shadow.camera.right = 250;
        sunlight.shadow.camera.top = 250;
        sunlight.shadow.camera.bottom = -250;

        this.scene.add(sunlight);

        const ambient = new THREE.HemisphereLight(
            0xdce8ef,
            0x434b32,
            2
        );

        this.scene.add(ambient);
    }

    addGround() {
        const geometry = new THREE.PlaneGeometry(
            1200,
            1200,
            100,
            100
        );

        const positions = geometry.attributes.position;

        // Small natural ground variations
        for (let i = 0; i < positions.count; i++) {
            const x = positions.getX(i);
            const y = positions.getY(i);

            const variation =
                Math.sin(x * 0.025) *
                Math.cos(y * 0.025) * 0.7;

            positions.setZ(i, variation);
        }

        geometry.computeVertexNormals();

        const material = new THREE.MeshStandardMaterial({
            color: 0x596b43,
            roughness: 1
        });

        const ground = new THREE.Mesh(geometry, material);

        ground.rotation.x = -Math.PI / 2;
        ground.receiveShadow = true;

        this.scene.add(ground);

        // Small patches of different ground colors
        const random = this.random(91);

        for (let i = 0; i < 180; i++) {
            const patch = new THREE.Mesh(
                new THREE.CircleGeometry(
                    3 + random() * 9,
                    12
                ),
                new THREE.MeshStandardMaterial({
                    color: random() > 0.5
                        ? 0x52613b
                        : 0x65734b,
                    roughness: 1
                })
            );

            patch.rotation.x = -Math.PI / 2;
            patch.position.set(
                (random() - 0.5) * 1000,
                0.08,
                (random() - 0.5) * 1000
            );

            this.scene.add(patch);
        }
    }

    addRoads() {
        const roadMaterial = new THREE.MeshStandardMaterial({
            color: 0x796c50,
            roughness: 1
        });

        const road = new THREE.Mesh(
            new THREE.PlaneGeometry(38, 1200),
            roadMaterial
        );

        road.rotation.x = -Math.PI / 2;
        road.position.set(100, 0.15, 0);
        road.receiveShadow = true;

        this.scene.add(road);

        const crossing = new THREE.Mesh(
            new THREE.PlaneGeometry(1200, 35),
            roadMaterial
        );

        crossing.rotation.x = -Math.PI / 2;
        crossing.position.set(0, 0.16, -140);
        crossing.receiveShadow = true;

        this.scene.add(crossing);

        // Roadside dirt strips
        for (const side of [-1, 1]) {
            const edge = new THREE.Mesh(
                new THREE.PlaneGeometry(4, 1200),
                new THREE.MeshStandardMaterial({
                    color: 0x998665,
                    roughness: 1
                })
            );

            edge.rotation.x = -Math.PI / 2;
            edge.position.set(
                100 + side * 22,
                0.17,
                0
            );

            this.scene.add(edge);
        }
    }

    addHills() {
        const random = this.random(123);

        const hillMaterial = new THREE.MeshStandardMaterial({
            color: 0x65734c,
            roughness: 1
        });

        for (let i = 0; i < 28; i++) {
            const hill = new THREE.Mesh(
                new THREE.SphereGeometry(1, 24, 16),
                hillMaterial
            );

            const radius = 25 + random() * 45;
            const height = 8 + random() * 18;

            hill.scale.set(
                radius,
                height,
                radius * (0.7 + random() * 0.6)
            );

            hill.position.set(
                (random() - 0.5) * 850,
                -height * 0.45,
                (random() - 0.5) * 850
            );

            hill.castShadow = true;
            hill.receiveShadow = true;

            this.scene.add(hill);
        }
    }

    addMountains() {
        const random = this.random(456);

        const material = new THREE.MeshStandardMaterial({
            color: 0x69766c,
            roughness: 1
        });

        for (let i = 0; i < 24; i++) {
            const mountain = new THREE.Mesh(
                new THREE.ConeGeometry(
                    45 + random() * 55,
                    100 + random() * 90,
                    7
                ),
                material
            );

            const angle = (i / 24) * Math.PI * 2;

            mountain.position.set(
                Math.cos(angle) * 560,
                35,
                Math.sin(angle) * 560
            );

            mountain.rotation.y = random() * Math.PI;

            this.scene.add(mountain);
        }
    }

    addTree(x, z, scale = 1) {
        const tree = new THREE.Group();

        const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.35 * scale,
                0.55 * scale,
                5 * scale,
                8
            ),
            new THREE.MeshStandardMaterial({
                color: 0x51402b
            })
        );

        trunk.position.y = 2.5 * scale;
        trunk.castShadow = true;
        tree.add(trunk);

        const foliageMaterial =
            new THREE.MeshStandardMaterial({
                color: 0x304b2b,
                roughness: 1
            });

        for (let i = 0; i < 3; i++) {
            const foliage = new THREE.Mesh(
                new THREE.ConeGeometry(
                    (3.5 - i * 0.5) * scale,
                    5 * scale,
                    8
                ),
                foliageMaterial
            );

            foliage.position.y = (4 + i * 2.2) * scale;
            foliage.castShadow = true;

            tree.add(foliage);
        }

        tree.position.set(x, 0, z);
        this.scene.add(tree);
    }

    addForests() {
        const random = this.random(789);

        for (let i = 0; i < 130; i++) {
            const x = (random() - 0.5) * 950;
            const z = (random() - 0.5) * 950;

            // Keep the central starting area relatively clear
            if (Math.hypot(x, z) < 65) continue;

            // Keep the main road clear
            if (Math.abs(x - 100) < 30) continue;

            this.addTree(
                x,
                z,
                0.7 + random() * 0.8
            );
        }

        // Bushes
        for (let i = 0; i < 100; i++) {
            const bush = new THREE.Mesh(
                new THREE.SphereGeometry(
                    1 + random() * 1.5,
                    8,
                    8
                ),
                new THREE.MeshStandardMaterial({
                    color: 0x35492d
                })
            );

            bush.scale.y = 0.65;

            bush.position.set(
                (random() - 0.5) * 950,
                0.8,
                (random() - 0.5) * 950
            );

            this.scene.add(bush);
        }
    }

    addRocks() {
        const random = this.random(321);

        const material = new THREE.MeshStandardMaterial({
            color: 0x64675b,
            roughness: 1
        });

        for (let i = 0; i < 100; i++) {
            const rock = new THREE.Mesh(
                new THREE.DodecahedronGeometry(
                    1 + random() * 2.5,
                    0
                ),
                material
            );

            const scale = 0.8 + random() * 1.5;

            rock.scale.set(
                scale,
                scale * 0.65,
                scale * 1.2
            );

            rock.position.set(
                (random() - 0.5) * 950,
                scale * 0.4,
                (random() - 0.5) * 950
            );

            rock.rotation.set(
                random(),
                random() * Math.PI,
                random()
            );

            rock.castShadow = true;
            rock.receiveShadow = true;

            this.scene.add(rock);
        }
    }

    addBuildings() {
        const random = this.random(654);

        const wallMaterial = new THREE.MeshStandardMaterial({
            color: 0x777568,
            roughness: 1
        });

        const roofMaterial = new THREE.MeshStandardMaterial({
            color: 0x49483e,
            roughness: 1
        });

        for (let i = 0; i < 14; i++) {
            const building = new THREE.Group();

            const width = 12 + random() * 12;
            const height = 7 + random() * 5;
            const depth = 12 + random() * 12;

            const walls = new THREE.Mesh(
                new THREE.BoxGeometry(width, height, depth),
                wallMaterial
            );

            walls.position.y = height / 2;
            walls.castShadow = true;
            walls.receiveShadow = true;

            building.add(walls);

            const roof = new THREE.Mesh(
                new THREE.BoxGeometry(
                    width + 1,
                    1,
                    depth + 1
                ),
                roofMaterial
            );

            roof.position.y = height + 0.5;
            building.add(roof);

            // Dark doorway
            const doorway = new THREE.Mesh(
                new THREE.BoxGeometry(2, 3.5, 0.2),
                new THREE.MeshStandardMaterial({
                    color: 0x292820
                })
            );

            doorway.position.set(
                0,
                1.75,
                -depth / 2 - 0.12
            );

            building.add(doorway);

            building.position.set(
                (random() - 0.5) * 650,
                0,
                (random() - 0.5) * 650
            );

            building.rotation.y = random() * Math.PI;

            // Avoid placing buildings around the starting tank
            if (building.position.length() < 55) continue;

            building.traverse(object => {
                if (object.isMesh) {
                    object.castShadow = true;
                    object.receiveShadow = true;
                }
            });

            this.scene.add(building);
        }
    }

    render() {
        this.renderer.render(
            this.scene,
            this.camera
        );
    }
}
