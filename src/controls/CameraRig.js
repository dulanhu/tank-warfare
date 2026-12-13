import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Mouse-aim camera with two views:
//  - "third": orbits the tank. The mouse turns the camera freely in world
//    space, and the turret follows wherever the screen centre points.
//  - "sight": the gunner's sight. The camera sits beside the gun with a
//    narrow field of view, at 3.5x or 7x like the real TSh-2-22 sight.

const BASE_FOV = 65;
const SIGHT_ZOOMS = [3.5, 7];
// Holding the right mouse button in third person narrows the view.
const THIRD_PERSON_ZOOM = 2.2;

const MOUSE_SENSITIVITY = 0.0021; // radians per pixel in third person
const MIN_DISTANCE = 7;
const MAX_DISTANCE = 24;
const DISTANCE_STEP = 1.6;

const PITCH_MIN = -0.55; // looking up
const PITCH_MAX = 1.15;  // looking down
const SIGHT_PITCH_MIN = -0.32;
const SIGHT_PITCH_MAX = 0.30;

// Point the camera orbits, above the hull.
const ORBIT_HEIGHT = 2.3;
// Raises the camera a little so the tank sits below the crosshair.
const CAMERA_LIFT = 1.4;

// Gunner's sight, in turret space: left of the gun, near the roof.
const SIGHT_OFFSET = new THREE.Vector3(0.52, 0.62, 1.05);

export class CameraRig {
    constructor(camera, world, player) {
        this.camera = camera;
        this.world = world;
        this.player = player;

        this.mode = "third";
        this.yaw = player.hull.rotation.y;
        this.pitch = 0.05;
        this.distance = 12;
        this.smoothDistance = this.distance;
        this.zoomIndex = 0;
        this.zoomHeld = false;
        this.smoothZoom = 1;

        this.forward = new THREE.Vector3();
        this.position = new THREE.Vector3();
    }

    get targetZoom() {
        if (this.mode === "sight") return SIGHT_ZOOMS[this.zoomIndex];
        return this.zoomHeld ? THIRD_PERSON_ZOOM : 1;
    }

    // The zoom now on screen (it eases between levels).
    get zoom() {
        return this.smoothZoom;
    }

    // Right mouse button in the sight: switch between the two
    // magnifications.
    cycleSightZoom() {
        this.zoomIndex = (this.zoomIndex + 1) % SIGHT_ZOOMS.length;
    }

    // aimPoint: the point currently under the crosshair. Switching views
    // keeps it under the crosshair, so the aim doesn't jump.
    toggleSight(aimPoint) {
        this.mode = this.mode === "third" ? "sight" : "third";
        this.smoothZoom = this.targetZoom;

        if (aimPoint) {
            const from = new THREE.Vector3();
            if (this.mode === "sight") {
                this.player.turret.updateWorldMatrix(true, false);
                from.copy(this.player.sightOffset || SIGHT_OFFSET)
                    .applyMatrix4(this.player.turret.matrixWorld);
            } else {
                this.player.hull.getWorldPosition(from);
                from.y += ORBIT_HEIGHT + CAMERA_LIFT * 0.5;
            }

            const direction = aimPoint.clone().sub(from);
            if (direction.lengthSq() > 1) {
                direction.normalize();
                this.yaw = Math.atan2(direction.x, direction.z);
                this.pitch = -Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1));
            }
        }

        const [minPitch, maxPitch] = this.mode === "sight"
            ? [SIGHT_PITCH_MIN, SIGHT_PITCH_MAX]
            : [PITCH_MIN, PITCH_MAX];
        this.pitch = THREE.MathUtils.clamp(this.pitch, minPitch, maxPitch);

        // Hide our own tank from inside the sight.
        this.player.hull.visible = this.mode === "third";
    }

    handleInput(mouse, wheelSteps) {
        // Slower turning when zoomed in, so aim feels the same on screen.
        const sensitivity = MOUSE_SENSITIVITY / this.zoom;

        this.yaw -= mouse.dx * sensitivity;
        this.pitch += mouse.dy * sensitivity;

        const [minPitch, maxPitch] = this.mode === "sight"
            ? [SIGHT_PITCH_MIN, SIGHT_PITCH_MAX]
            : [PITCH_MIN, PITCH_MAX];

        this.pitch = THREE.MathUtils.clamp(this.pitch, minPitch, maxPitch);

        if (wheelSteps) {
            if (this.mode !== "sight") {
                this.distance = THREE.MathUtils.clamp(
                    this.distance + wheelSteps * DISTANCE_STEP,
                    MIN_DISTANCE,
                    MAX_DISTANCE
                );
            }
        }
    }

    update(deltaTime) {
        const camera = this.camera;

        // Ease the zoom; snap when entering or leaving the sight.
        const target = this.targetZoom;
        if (Math.abs(target - this.smoothZoom) > 2.5) this.smoothZoom = target;
        else this.smoothZoom += (target - this.smoothZoom) * (1 - Math.exp(-14 * deltaTime));

        this.forward.set(
            Math.sin(this.yaw) * Math.cos(this.pitch),
            -Math.sin(this.pitch),
            Math.cos(this.yaw) * Math.cos(this.pitch)
        );

        if (this.mode === "sight") {
            this.player.turret.updateWorldMatrix(true, false);
            this.position.copy(this.player.sightOffset || SIGHT_OFFSET)
                .applyMatrix4(this.player.turret.matrixWorld);
        } else {
            const smoothing = 1 - Math.exp(-10 * deltaTime);
            this.smoothDistance +=
                (this.distance - this.smoothDistance) * smoothing;

            const target = new THREE.Vector3();
            this.player.hull.getWorldPosition(target);
            target.y += ORBIT_HEIGHT;

            this.position.copy(target)
                .addScaledVector(this.forward, -this.smoothDistance);
            this.position.y += CAMERA_LIFT;

            // Never dip under the ground.
            const ground = this.world.getHeightAt(
                this.position.x,
                this.position.z
            );
            this.position.y = Math.max(this.position.y, ground + 0.8);
        }

        camera.position.copy(this.position);
        camera.up.set(0, 1, 0);
        camera.lookAt(this.position.clone().add(this.forward));

        const fov = THREE.MathUtils.radToDeg(
            2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) / this.zoom)
        );

        if (Math.abs(camera.fov - fov) > 0.01) {
            camera.fov = fov;
            camera.updateProjectionMatrix();
        }

        camera.updateMatrixWorld();
    }

    // Vertical field of view in radians, for drawing the reticle.
    get verticalFov() {
        return THREE.MathUtils.degToRad(this.camera.fov);
    }
}
