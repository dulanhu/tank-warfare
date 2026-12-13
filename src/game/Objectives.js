import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { OBJECTIVES } from "../world/layout.js";

// Three capture points and the score each team is fighting to keep.
//
// Our own rules:
// - Each team starts with START_SCORE points.
// - Park inside a circle with no enemy in it to capture it. One tank takes
//   CAPTURE_SECONDS to turn a neutral point; more tanks capture faster.
//   An enemy point is first turned neutral, then taken.
// - Every second, each team loses 1 point for every capture point the
//   enemy holds (2 each if the enemy holds all three).
// - Every tank a team loses costs it TANK_COST points.
// - A team loses when its score reaches 0 or all its tanks are destroyed.

export const START_SCORE = 600;
// Points a team loses each second for every point the other side holds.
export const DRAIN_PER_POINT = 0.5;
export const TANK_COST = 40;
const CAPTURE_SECONDS = 25;
const DECAY_SECONDS = 30;

export const TEAM_COLOURS = { ally: 0x4c9bff, enemy: 0xff5a4a, neutral: 0xf2efe6 };

export class Objectives {
    constructor(match, playerTeam = 0, list = null, options = {}) {
        this.match = match;
        match.objectives = this;
        this.playerTeam = playerTeam;
        this.scoring = options.scoring ?? true;
        this.canFinish = options.finish ?? true;
        this.points = (list || OBJECTIVES).map(o => ({ ...o, owner: -1, progress: 0, counts: [0, 0], contested: false }));
        this.score = [START_SCORE, START_SCORE];
        this.drainTimer = 0;
        this.over = false;
        this.winner = -1;
        this.overReason = "";

        this.group = new THREE.Group();
        match.scene.add(this.group);
        for (const point of this.points) this.buildMarker(point);

        match.on("destroyed", vehicle => {
            if (this.over || !this.scoring) return;
            this.score[vehicle.team] = Math.max(0, this.score[vehicle.team] - TANK_COST);
        });
    }

    relation(team) {
        if (team < 0) return "neutral";
        return team === this.playerTeam ? "ally" : "enemy";
    }

    colourOf(team) {
        return TEAM_COLOURS[this.relation(team)];
    }

    // A painted ring on the ground that follows the terrain, plus a flag.
    buildMarker(point) {
        const heightAt = (x, z) => this.match.heightAt(x, z);
        const segments = 128;
        const positions = [];
        const indices = [];
        for (let i = 0; i <= segments; i++) {
            const a = (i / segments) * Math.PI * 2;
            for (const r of [point.r - 0.9, point.r]) {
                const x = point.x + Math.sin(a) * r;
                const z = point.z + Math.cos(a) * r;
                positions.push(x, heightAt(x, z) + 0.18, z);
            }
            if (i > 0) {
                const k = (i - 1) * 2;
                indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        const material = new THREE.MeshBasicMaterial({
            color: TEAM_COLOURS.neutral,
            transparent: true,
            opacity: 0.7,
            depthWrite: false,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
            fog: false
        });
        const ring = new THREE.Mesh(geometry, material);
        ring.renderOrder = 2;
        this.group.add(ring);

        // Flag pole with the point's letter.
        const ground = heightAt(point.x, point.z);
        const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.07, 0.09, 8, 6),
            new THREE.MeshStandardMaterial({ color: 0x5a5650, roughness: 0.6, metalness: 0.4 })
        );
        pole.position.set(point.x, ground + 4, point.z);
        pole.castShadow = true;
        this.group.add(pole);

        const flagMaterial = new THREE.MeshStandardMaterial({
            map: letterTexture(point.id),
            color: TEAM_COLOURS.neutral,
            side: THREE.DoubleSide,
            roughness: 0.9
        });
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.4, 6, 1), flagMaterial);
        flag.position.set(point.x + 1.15, ground + 7.2, point.z);
        flag.castShadow = true;
        this.group.add(flag);

        point.ring = ring;
        point.flag = flag;
        point.flagBase = flag.geometry.attributes.position.array.slice();
    }

    update(dt, time) {
        const vehicles = this.match.vehicles.filter(v => v.alive);

        for (const point of this.points) {
            const counts = [0, 0];
            for (const v of vehicles) {
                const p = v.position;
                if (Math.hypot(p.x - point.x, p.z - point.z) <= point.r) counts[v.team]++;
            }
            point.counts = counts;
            point.contested = counts[0] > 0 && counts[1] > 0;

            if (this.over) continue;

            const capturing = counts[0] > 0 && counts[1] === 0 ? 0
                : counts[1] > 0 && counts[0] === 0 ? 1 : -1;

            // Tell everyone when a team starts taking a point.
            const taking = capturing >= 0 && !(point.owner === capturing && Math.abs(point.progress) >= 1) ? capturing : -1;
            if (taking >= 0 && point.taking !== taking) this.match.emit("pointCapturing", point, taking);
            point.taking = taking;

            if (capturing >= 0) {
                const n = counts[capturing];
                const rate = (1 + 0.5 * (Math.min(n, 3) - 1)) / CAPTURE_SECONDS;
                const sign = capturing === 0 ? 1 : -1;
                const before = point.progress;
                point.progress = Math.max(-1, Math.min(1, point.progress + sign * rate * dt));

                // Crossing zero takes the point away from its old owner.
                if (point.owner >= 0 && point.owner !== capturing && Math.sign(before) !== Math.sign(point.progress)) {
                    const lost = point.owner;
                    point.owner = -1;
                    this.match.emit("pointNeutral", point, lost);
                }
                if (Math.abs(point.progress) >= 1 && point.owner !== capturing) {
                    point.owner = capturing;
                    this.match.emit("pointCaptured", point, capturing);
                }
            } else if (!point.contested) {
                // Nobody there: settle back to whoever owns it.
                const target = point.owner === 0 ? 1 : point.owner === 1 ? -1 : 0;
                const step = dt / DECAY_SECONDS;
                if (point.progress < target) point.progress = Math.min(target, point.progress + step);
                else point.progress = Math.max(target, point.progress - step);
            }
        }

        this.updateVisuals(time);
        if (!this.over && this.scoring) this.updateScore(dt);
    }

    updateVisuals(time) {
        for (const point of this.points) {
            const colour = new THREE.Color(this.colourOf(point.owner));
            if (point.owner < 0 && Math.abs(point.progress) > 0.02) {
                const toward = point.progress > 0 ? 0 : 1;
                colour.lerp(new THREE.Color(this.colourOf(toward)), Math.abs(point.progress) * 0.7);
            }
            point.ring.material.color.copy(colour);
            point.ring.material.opacity = point.contested ? 0.45 + 0.4 * Math.abs(Math.sin(time * 6)) : 0.7;
            point.flag.material.color.copy(colour);

            // Flutter.
            const pos = point.flag.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const x = point.flagBase[i * 3];
                pos.setZ(i, Math.sin(time * 5 + x * 2.4) * 0.12 * (x + 1.1));
            }
            pos.needsUpdate = true;
        }
    }

    updateScore(dt) {
        this.drainTimer += dt;
        while (this.drainTimer >= 1) {
            this.drainTimer -= 1;
            const held = [0, 1].map(team => this.points.filter(p => p.owner === team).length);
            for (const team of [0, 1]) {
                const enemyHeld = held[1 - team];
                const drain = DRAIN_PER_POINT * (enemyHeld === this.points.length ? enemyHeld * 2 : enemyHeld);
                this.score[team] = Math.max(0, this.score[team] - drain);
            }
        }

        if (!this.canFinish) return;
        for (const team of [0, 1]) {
            const hasTanks = this.match.vehicles.some(v => v.team === team);
            const alive = this.match.vehicles.some(v => v.team === team && v.alive);
            if (this.score[team] <= 0) return this.finish(1 - team, "score");
            if (hasTanks && !alive) return this.finish(1 - team, "tanks");
        }
    }

    finish(winner, reason) {
        this.over = true;
        this.winner = winner;
        this.overReason = reason;
        this.match.emit("matchOver", winner, reason);
    }

    pointAt(position) {
        return this.points.find(p => Math.hypot(position.x - p.x, position.z - p.z) <= p.r) || null;
    }

    dispose() {
        this.match.scene.remove(this.group);
        this.group.traverse(o => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
                if (o.material.map) o.material.map.dispose();
                o.material.dispose();
            }
        });
    }
}

function letterTexture(letter) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 80;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 128, 80);
    ctx.fillStyle = "#1b1b1b";
    ctx.font = "bold 62px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, 64, 44);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}
