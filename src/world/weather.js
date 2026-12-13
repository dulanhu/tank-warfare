import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Weather and time of day for a map. Each preset sets the fog, the sky,
// the sun and the ambient light, and some add falling or blowing
// particles that follow the camera.

export const WEATHER = {
    clear: {
        id: "clear", name: "Clear",
        fog: 0xd8cfbc, fogNear: 380, fogFar: 2700,
        sky: [0xe0d6c3, 0xaec4d6, 0x6e94bd], glow: 0xfff6e0,
        sun: 0xfff0d6, sunIntensity: 3.1, sunDirection: [0.42, 0.78, -0.46],
        hemiSky: 0xcfe0f2, hemiGround: 0xc9a77a, hemiIntensity: 1.15,
        exposure: 1.0, particles: null
    },
    haze: {
        id: "haze", name: "Hazy",
        fog: 0xd9cdb4, fogNear: 160, fogFar: 1300,
        sky: [0xdcd0b8, 0xc6c4bc, 0x9fb0c0], glow: 0xfff2d8,
        sun: 0xffe8c8, sunIntensity: 2.3, sunDirection: [0.35, 0.7, -0.6],
        hemiSky: 0xdcd6c8, hemiGround: 0xbfa27c, hemiIntensity: 1.3,
        exposure: 1.0, particles: null
    },
    overcast: {
        id: "overcast", name: "Overcast",
        fog: 0xaeb2b4, fogNear: 220, fogFar: 1700,
        sky: [0xb8bbbb, 0x9ea4a9, 0x868d94], glow: 0xc8c8c4,
        sun: 0xe2e4e6, sunIntensity: 0.9, sunDirection: [0.2, 0.9, -0.3],
        hemiSky: 0xd0d6dc, hemiGround: 0x8f8a80, hemiIntensity: 1.7,
        exposure: 0.95, particles: null
    },
    dust: {
        id: "dust", name: "Dust storm",
        fog: 0xc29a66, fogNear: 25, fogFar: 520,
        sky: [0xc69c68, 0xb89466, 0xa58a68], glow: 0xe8c690,
        sun: 0xffd09a, sunIntensity: 1.8, sunDirection: [0.5, 0.55, -0.6],
        hemiSky: 0xe8c898, hemiGround: 0xa88458, hemiIntensity: 2.0,
        exposure: 1.0, particles: "dust"
    },
    rain: {
        id: "rain", name: "Rain",
        fog: 0x8e969c, fogNear: 60, fogFar: 950,
        sky: [0x969ea4, 0x7d868e, 0x66707a], glow: 0xa8b0b6,
        sun: 0xc8d0d8, sunIntensity: 0.6, sunDirection: [0.2, 0.9, -0.3],
        hemiSky: 0xb4bec8, hemiGround: 0x6e6a62, hemiIntensity: 1.6,
        exposure: 0.9, particles: "rain"
    },
    snow: {
        id: "snow", name: "Snowfall",
        fog: 0xd2d8de, fogNear: 50, fogFar: 800,
        sky: [0xd6dce2, 0xc2cad2, 0xaab4be], glow: 0xe8ecf0,
        sun: 0xe8eef4, sunIntensity: 0.9, sunDirection: [0.3, 0.8, -0.4],
        hemiSky: 0xe4eaf0, hemiGround: 0x9aa0a6, hemiIntensity: 1.7,
        exposure: 0.95, particles: "snow"
    },
    dusk: {
        id: "dusk", name: "Dusk",
        fog: 0x9c7c6c, fogNear: 200, fogFar: 1900,
        sky: [0xe49a62, 0x9a7c8c, 0x3c4a6e], glow: 0xffb070,
        sun: 0xff9c58, sunIntensity: 1.9, sunDirection: [-0.85, 0.16, -0.5],
        hemiSky: 0x8c90b0, hemiGround: 0x6c5040, hemiIntensity: 1.05,
        exposure: 1.05, particles: null
    },
    dawn: {
        id: "dawn", name: "Early morning",
        fog: 0xc8b8a8, fogNear: 140, fogFar: 1600,
        sky: [0xf0c8a0, 0xc0bcc8, 0x7c96b8], glow: 0xffd8a8,
        sun: 0xffc890, sunIntensity: 2.2, sunDirection: [0.8, 0.22, 0.55],
        hemiSky: 0xb8c4d8, hemiGround: 0x8c7460, hemiIntensity: 1.1,
        exposure: 1.0, particles: null
    },
    ashfall: {
        id: "ashfall", name: "Ash fall",
        fog: 0x8c8a86, fogNear: 40, fogFar: 650,
        sky: [0x96928c, 0x7e7c7a, 0x66666a], glow: 0xc8b8a0,
        sun: 0xe8d8c0, sunIntensity: 1.2, sunDirection: [0.4, 0.6, -0.5],
        hemiSky: 0xb4b2ae, hemiGround: 0x6c6a66, hemiIntensity: 1.8,
        exposure: 0.95, particles: "ash"
    }
};

// A map can shade the presets to suit its landscape: "air" tints the fog
// and horizon (green haze over a jungle, grey over a city) and "ground"
// is the light bounced up from the ground. "only" lists presets the
// tint leaves alone.
export function getWeather(id, map = null) {
    const base = Object.hasOwn(WEATHER, id) ? WEATHER[id] : WEATHER.clear;
    const tint = map?.tint;
    if (!tint) return base;
    const mix = (a, b, t) => {
        const c = new THREE.Color(a).lerp(new THREE.Color(b), t);
        return c.getHex();
    };
    const strength = base.particles ? 0.3 : 0.55;
    const tuned = { ...base };
    if (tint.air) {
        tuned.fog = mix(base.fog, tint.air, strength);
        tuned.sky = [mix(base.sky[0], tint.air, strength * 0.8), base.sky[1], base.sky[2]];
    }
    if (tint.ground) tuned.hemiGround = mix(base.hemiGround, tint.ground, 0.75);
    return { ...tuned, ...(map.weatherOverrides?.[base.id] || {}) };
}

// Pick one of a map's weathers at random.
export function randomWeather(map, random = Math.random) {
    const list = map.weathers || ["clear"];
    return list[Math.floor(random() * list.length)];
}

// A round, soft-edged dot so particles aren't drawn as squares.
function softDot() {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    if (!canvas.getContext) return null;
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx?.createRadialGradient) return null;
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.5, "rgba(255,255,255,0.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(canvas);
}

// Falling rain or snow, or blowing dust, in a box around the camera.
export class WeatherParticles {
    constructor(scene, kind) {
        this.kind = kind;
        this.size = kind === "dust" ? 90 : 70;
        this.falling = kind === "ash" ? "snow" : kind;
        this.height = kind === "dust" ? 30 : 40;
        const count = kind === "rain" ? 4500 : kind === "snow" ? 3500 : 2600;
        this.count = count;
        this.offsets = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
            this.offsets[i * 3] = (Math.random() - 0.5) * this.size;
            this.offsets[i * 3 + 1] = Math.random() * this.height;
            this.offsets[i * 3 + 2] = (Math.random() - 0.5) * this.size;
        }
        this.time = 0;

        if (kind === "rain") {
            // Short streaks.
            const positions = new Float32Array(count * 6);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
            this.object = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
                color: 0xb8c4d0, transparent: true, opacity: 0.45, depthWrite: false
            }));
        } else {
            const positions = new Float32Array(count * 3);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
            this.object = new THREE.Points(geometry, new THREE.PointsMaterial({
                color: kind === "snow" ? 0xffffff : kind === "ash" ? 0x8e8b86 : 0xc8a070,
                size: kind === "snow" ? 0.18 : kind === "ash" ? 0.16 : 0.3,
                map: softDot(),
                transparent: true,
                opacity: kind === "snow" ? 0.9 : kind === "ash" ? 0.75 : 0.3,
                depthWrite: false
            }));
        }
        this.object.frustumCulled = false;
        scene.add(this.object);
    }

    update(dt, camera) {
        this.time += dt;
        const o = this.offsets;
        const fall = this.kind === "rain" ? 24 : this.kind === "snow" ? 1.6 : this.kind === "ash" ? 0.9 : -0.4;
        const windX = this.kind === "dust" ? 14 : this.kind === "snow" || this.kind === "ash" ? 1.2 : 2.5;
        const windZ = this.kind === "dust" ? 5 : 0.6;
        const half = this.size / 2;
        const position = this.object.geometry.attributes.position;
        const cam = camera.position;
        for (let i = 0; i < this.count; i++) {
            const j = i * 3;
            o[j] += windX * dt;
            o[j + 1] -= fall * dt;
            o[j + 2] += windZ * dt;
            if (this.falling === "snow") o[j] += Math.sin(this.time + i) * 0.4 * dt;
            if (this.kind === "dust") o[j + 1] += Math.sin(this.time * 0.7 + i) * 0.6 * dt;
            // Wrap round the box so the particles never run out.
            if (o[j] > half) o[j] -= this.size;
            if (o[j] < -half) o[j] += this.size;
            if (o[j + 2] > half) o[j + 2] -= this.size;
            if (o[j + 2] < -half) o[j + 2] += this.size;
            if (o[j + 1] < 0) o[j + 1] += this.height;
            if (o[j + 1] > this.height) o[j + 1] -= this.height;

            const x = cam.x + o[j];
            const y = cam.y - this.height * 0.4 + o[j + 1];
            const z = cam.z + o[j + 2];
            if (this.kind === "rain") {
                position.setXYZ(i * 2, x, y, z);
                position.setXYZ(i * 2 + 1, x - windX * 0.03, y + 0.7, z);
            } else {
                position.setXYZ(i, x, y, z);
            }
        }
        position.needsUpdate = true;
    }

    dispose() {
        this.object.parent?.remove(this.object);
        this.object.geometry.dispose();
        this.object.material.dispose();
    }
}
