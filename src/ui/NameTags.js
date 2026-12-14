import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Blue name tags floating above your teammates' vehicles, so you can tell
// at a glance who is on your side. Each tag shows the player's name, the
// vehicle, and a small blue arrow pointing down at it. Tags shrink and
// fade with distance and are hidden past MAX_DISTANCE.

const MAX_DISTANCE = 1200;
const HEIGHT = 3.4;        // metres above the hull's base

export class NameTags {
    constructor(match, camera) {
        this.match = match;
        this.camera = camera;
        this.root = document.createElement("div");
        this.root.className = "name-tags";
        document.body.appendChild(this.root);
        this.tags = new Map();
        this.tmp = new THREE.Vector3();
        this.visible = true;
    }

    tagFor(vehicle) {
        let tag = this.tags.get(vehicle);
        if (!tag) {
            tag = document.createElement("div");
            tag.className = "name-tag";
            tag.name = document.createElement("div");
            tag.name.className = "name-tag-name";
            tag.kind = document.createElement("div");
            tag.kind.className = "name-tag-kind";
            const arrow = document.createElement("div");
            arrow.className = "name-tag-arrow";
            tag.appendChild(tag.name);
            tag.appendChild(tag.kind);
            tag.appendChild(arrow);
            this.root.appendChild(tag);
            this.tags.set(vehicle, tag);
        }
        return tag;
    }

    // view: the vehicle whose team counts as "us" (you, or the teammate
    // you are watching after you were knocked out).
    update(view) {
        const width = window.innerWidth;
        const height = window.innerHeight;
        const seen = new Set();

        if (this.visible && view) {
            const eye = this.camera.position;
            for (const v of this.match.vehicles) {
                if (v === view || !v.alive || v.team !== view.team) continue;
                const base = v.hull.position;
                this.tmp.set(base.x, base.y + HEIGHT, base.z);
                const distance = eye.distanceTo(this.tmp);
                if (distance > MAX_DISTANCE) continue;
                this.tmp.project(this.camera);
                if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1) continue;

                const tag = this.tagFor(v);
                seen.add(v);
                if (tag.name.textContent !== v.name) tag.name.textContent = v.name;
                const kind = v.type.name;
                if (tag.kind.textContent !== kind) tag.kind.textContent = kind;
                const scale = THREE.MathUtils.clamp(1.15 - distance / 900, 0.6, 1);
                const opacity = THREE.MathUtils.clamp(1.2 - distance / MAX_DISTANCE, 0.45, 1);
                tag.style.display = "";
                tag.style.opacity = opacity.toFixed(2);
                // Keep the tag on screen when the vehicle is at the edge.
                const x = THREE.MathUtils.clamp((this.tmp.x * 0.5 + 0.5) * width, 50, width - 50);
                const y = THREE.MathUtils.clamp((-this.tmp.y * 0.5 + 0.5) * height, 50, height);
                tag.style.transform =
                    `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ` +
                    `translate(-50%, -100%) scale(${scale.toFixed(2)})`;
                tag.classList.toggle("near", distance < 150);
            }
        }

        for (const [vehicle, tag] of this.tags) {
            if (seen.has(vehicle)) continue;
            if (!this.match.vehicles.includes(vehicle)) {
                tag.remove();
                this.tags.delete(vehicle);
            } else {
                tag.style.display = "none";
            }
        }
    }

    setVisible(visible) {
        this.visible = visible;
        this.root.style.display = visible ? "" : "none";
    }

    dispose() {
        this.root.remove();
        this.tags.clear();
    }
}
