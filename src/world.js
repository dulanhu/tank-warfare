
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

export class World {
    constructor(container) {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x89958b);
        this.scene.fog = new THREE.Fog(0x89958b, 100, 500);

        this.camera = new THREE.PerspectiveCamera(
            65,
            window.innerWidth / window.innerHeight,
            0.1,
            1000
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

        container.appendChild(this.renderer.domElement);

        // Lighting
        const sunlight = new THREE.DirectionalLight(0xffffff, 3);
        sunlight.position.set(100, 150, 80);
        sunlight.castShadow = true;
        this.scene.add(sunlight);

        const ambient = new THREE.HemisphereLight(
            0xc7d5e0,
            0x4b5038,
            2
        );
        this.scene.add(ambient);

        // Ground
        const groundGeometry = new THREE.PlaneGeometry(1000, 1000);
        const groundMaterial = new THREE.MeshStandardMaterial({
            color: 0x526345,
            roughness: 1
        });

        this.ground = new THREE.Mesh(
            groundGeometry,
            groundMaterial
        );

        this.ground.rotation.x = -Math.PI / 2;
        this.ground.receiveShadow = true;
        this.scene.add(this.ground);

        // Road
        const road = new THREE.Mesh(
            new THREE.PlaneGeometry(35, 1000),
            new THREE.MeshStandardMaterial({
                color: 0x756b50,
                roughness: 1
            })
        );

        road.rotation.x = -Math.PI / 2;
        road.position.set(100, 0.03, 0);
        this.scene.add(road);

        // Buildings
        this.buildings = [];

        for (let i = 0; i < 12; i++) {
            const building = new THREE.Mesh(
                new THREE.BoxGeometry(20, 12, 20),
                new THREE.MeshStandardMaterial({
                    color: 0x777568,
                    roughness: 0.9
                })
            );

            building.position.set(
                (Math.random() - 0.5) * 350,
                6,
                (Math.random() - 0.5) * 350
            );

            building.castShadow = true;
            building.receiveShadow = true;

            this.scene.add(building);
            this.buildings.push(building);
        }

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

    render() {
        this.renderer.render(this.scene, this.camera);
    }
}
