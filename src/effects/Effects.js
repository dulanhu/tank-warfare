import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Hit marks (decals), explosions, dust, smoke and fire.
// All textures are drawn here at start-up.

const MAX_DECALS = 260;

function canvasTexture(size, draw) {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    draw(ctx, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function radial(ctx, size, stops) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
}

// Rough, slightly irregular blotch.
function blotch(ctx, size, colour, points, roughness, scale = 0.42, seed = 1) {
    let s = seed;
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
        const a = i / points * Math.PI * 2;
        const r = size * scale * (1 - roughness + random() * roughness * 2);
        const x = size / 2 + Math.cos(a) * r;
        const y = size / 2 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.fill();
}

function makeTextures() {
    return {
        // Penetration: a ragged black hole with a bright torn rim and
        // scorched paint around it.
        hole: canvasTexture(128, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(14,11,8,0.95)"], [0.45, "rgba(24,19,14,0.75)"], [0.75, "rgba(30,24,18,0.3)"], [1, "rgba(30,24,18,0)"]]);
            blotch(ctx, n, "rgba(225,212,188,1)", 18, 0.25, 0.24, 7);
            blotch(ctx, n, "rgba(4,3,2,1)", 16, 0.22, 0.17, 3);
        }),
        // Stopped by the armour: a bright gouge with a dark ring.
        dent: canvasTexture(128, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(30,26,22,0.9)"], [0.5, "rgba(36,30,25,0.6)"], [0.8, "rgba(40,34,28,0.2)"], [1, "rgba(40,34,28,0)"]]);
            blotch(ctx, n, "rgba(232,226,210,1)", 14, 0.3, 0.22, 11);
            blotch(ctx, n, "rgba(140,132,118,1)", 12, 0.3, 0.1, 5);
        }),
        // Ricochet: a long bright scrape.
        ricochet: canvasTexture(128, (ctx, n) => {
            const g = ctx.createLinearGradient(0, 0, n, 0);
            g.addColorStop(0, "rgba(210,200,180,0)");
            g.addColorStop(0.25, "rgba(220,212,195,0.9)");
            g.addColorStop(0.8, "rgba(200,190,170,0.8)");
            g.addColorStop(1, "rgba(200,190,170,0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(n / 2, n / 2, n * 0.48, n * 0.09, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(40,35,30,0.6)";
            ctx.beginPath();
            ctx.ellipse(n * 0.3, n / 2, n * 0.12, n * 0.05, 0, 0, Math.PI * 2);
            ctx.fill();
        }),
        // Blast scorch on metal or walls.
        scorch: canvasTexture(128, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(14,12,10,0.95)"], [0.35, "rgba(25,21,17,0.75)"], [0.75, "rgba(35,30,24,0.3)"], [1, "rgba(35,30,24,0)"]]);
            blotch(ctx, n, "rgba(8,7,6,0.9)", 20, 0.35, 0.18, 13);
        }),
        // Crater on sand.
        crater: canvasTexture(128, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(38,30,22,0.95)"], [0.3, "rgba(70,55,38,0.8)"], [0.55, "rgba(110,88,60,0.5)"], [0.7, "rgba(150,122,86,0.45)"], [1, "rgba(150,122,86,0)"]]);
            blotch(ctx, n, "rgba(30,24,18,0.85)", 18, 0.35, 0.16, 17);
        }),
        // Hole in a wall: chipped plaster round a dark pit.
        pock: canvasTexture(128, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(30,26,22,0.9)"], [0.4, "rgba(60,52,44,0.6)"], [1, "rgba(60,52,44,0)"]]);
            blotch(ctx, n, "rgba(225,214,192,0.85)", 16, 0.4, 0.3, 19);
            blotch(ctx, n, "rgba(18,15,12,1)", 14, 0.3, 0.14, 23);
        }),
        smoke: canvasTexture(64, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(255,255,255,0.9)"], [0.45, "rgba(255,255,255,0.45)"], [1, "rgba(255,255,255,0)"]]);
        }),
        flash: canvasTexture(64, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(255,250,220,1)"], [0.25, "rgba(255,190,90,0.95)"], [0.6, "rgba(255,110,30,0.45)"], [1, "rgba(255,80,20,0)"]]);
        }),
        spark: canvasTexture(32, (ctx, n) => {
            radial(ctx, n, [[0, "rgba(255,250,230,1)"], [0.4, "rgba(255,200,120,0.8)"], [1, "rgba(255,150,60,0)"]]);
        })
    };
}

export class Effects {
    constructor(scene) {
        this.scene = scene;
        this.textures = makeTextures();
        this.decals = [];
        this.particles = [];
        this.emitters = [];
        this.debris = [];

        this.decalGeometry = new THREE.PlaneGeometry(1, 1);
        this.decalMaterials = {};
        for (const name of ["hole", "dent", "ricochet", "scorch", "crater", "pock"]) {
            this.decalMaterials[name] = new THREE.MeshStandardMaterial({
                map: this.textures[name],
                transparent: true,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -4,
                polygonOffsetUnits: -4,
                roughness: 0.9,
                metalness: name === "dent" || name === "ricochet" ? 0.4 : 0.05
            });
        }

        this.spriteMaterials = {
            smoke: this.textures.smoke,
            flash: this.textures.flash,
            spark: this.textures.spark
        };

        this.chunkGeometry = new THREE.BoxGeometry(0.16, 0.12, 0.14);
        this.chunkMaterial = new THREE.MeshStandardMaterial({ color: 0x8d7652, roughness: 1 });
    }

    // ------------------------------------------------------------------
    // Decals

    // parent: object the mark sticks to (a tank part or the scene).
    // point and normal are in the parent's space. along: optional
    // direction (parent space) to stretch the mark along.
    addDecal(type, parent, point, normal, size, along = null) {
        const mesh = new THREE.Mesh(this.decalGeometry, this.decalMaterials[type]);
        mesh.position.copy(point).addScaledVector(normal, 0.012);

        const n = normal.clone().normalize();
        const tangent = along
            ? along.clone().addScaledVector(n, -along.dot(n)).normalize()
            : new THREE.Vector3(1, 0, 0).cross(n).lengthSq() > 0.01
                ? new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize()
                : new THREE.Vector3(0, 0, 1);
        const bitangent = new THREE.Vector3().crossVectors(n, tangent);
        const basis = new THREE.Matrix4().makeBasis(tangent, bitangent, n);
        mesh.quaternion.setFromRotationMatrix(basis);
        if (!along) mesh.rotateZ(Math.random() * Math.PI * 2);

        const stretch = type === "ricochet" ? 2.6 : 1;
        mesh.scale.set(size * stretch, size, 1);
        mesh.renderOrder = 2;
        mesh.receiveShadow = true;
        parent.add(mesh);

        this.decals.push(mesh);
        if (this.decals.length > MAX_DECALS) {
            const old = this.decals.shift();
            old.parent?.remove(old);
        }
        return mesh;
    }

    // ------------------------------------------------------------------
    // Particles: camera-facing sprites that grow, drift and fade.

    sprite(kind, position, options) {
        const material = new THREE.SpriteMaterial({
            map: this.spriteMaterials[kind],
            color: options.color ?? 0xffffff,
            transparent: true,
            depthWrite: false,
            opacity: options.opacity ?? 1,
            blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending
        });
        const sprite = new THREE.Sprite(material);
        sprite.position.copy(position);
        sprite.scale.setScalar(options.size ?? 1);
        this.scene.add(sprite);

        this.particles.push({
            sprite,
            age: 0,
            life: options.life ?? 1,
            startSize: options.size ?? 1,
            endSize: options.endSize ?? (options.size ?? 1) * 2,
            startOpacity: options.opacity ?? 1,
            velocity: options.velocity ? options.velocity.clone() : new THREE.Vector3(),
            gravity: options.gravity ?? 0,
            drag: options.drag ?? 0.5
        });
    }

    chunks(position, count, colour, speed = 6) {
        for (let i = 0; i < count; i++) {
            const mesh = new THREE.Mesh(this.chunkGeometry, colour ? new THREE.MeshStandardMaterial({ color: colour, roughness: 1 }) : this.chunkMaterial);
            mesh.position.copy(position);
            mesh.scale.setScalar(0.5 + Math.random() * 1.3);
            mesh.castShadow = false;
            this.scene.add(mesh);
            this.debris.push({
                mesh,
                velocity: new THREE.Vector3((Math.random() - 0.5) * speed, speed * (0.6 + Math.random()), (Math.random() - 0.5) * speed),
                spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
                age: 0,
                life: 1.6 + Math.random()
            });
        }
    }

    // Dust and dirt where a shell lands on the ground.
    groundImpact(point, normal, explosive) {
        const up = normal || new THREE.Vector3(0, 1, 0);
        const size = explosive ? 3.2 : 1.6;

        if (explosive) this.explosion(point.clone().addScaledVector(up, 0.4), 1);

        for (let i = 0; i < (explosive ? 9 : 5); i++) {
            const v = up.clone().multiplyScalar(2 + Math.random() * (explosive ? 6 : 3))
                .add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
            this.sprite("smoke", point.clone().addScaledVector(up, 0.3), {
                color: 0xc7ab7c, size: size * (0.6 + Math.random() * 0.5), endSize: size * 3,
                life: 2.2 + Math.random() * 1.5, opacity: 0.85, velocity: v, gravity: -0.5, drag: 1.4
            });
        }
        this.chunks(point.clone().addScaledVector(up, 0.2), explosive ? 10 : 5, null, explosive ? 9 : 5);
    }

    explosion(point, scale = 1) {
        this.sprite("flash", point, { size: 2.4 * scale, endSize: 5.5 * scale, life: 0.25, additive: true });
        for (let i = 0; i < 6; i++) {
            const v = new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4).multiplyScalar(scale);
            this.sprite("smoke", point, {
                color: 0x3a3632, size: 1.5 * scale, endSize: 5 * scale,
                life: 2.5 + Math.random() * 1.5, opacity: 0.75, velocity: v, gravity: -0.6, drag: 1.2
            });
        }
    }

    sparks(point, direction, count = 10) {
        for (let i = 0; i < count; i++) {
            const v = direction.clone().multiplyScalar(6 + Math.random() * 10)
                .add(new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8));
            this.sprite("spark", point, { size: 0.18, endSize: 0.05, life: 0.35 + Math.random() * 0.3, additive: true, velocity: v, gravity: 9.8, drag: 0.4 });
        }
    }

    // Big fireball when a tank's ammunition goes up.
    detonation(point) {
        this.sprite("flash", point, { size: 6, endSize: 16, life: 0.5, additive: true });
        for (let i = 0; i < 14; i++) {
            const v = new THREE.Vector3((Math.random() - 0.5) * 10, 4 + Math.random() * 10, (Math.random() - 0.5) * 10);
            this.sprite("flash", point, { size: 2, endSize: 5, life: 0.6 + Math.random() * 0.4, additive: true, velocity: v, drag: 2 });
            this.sprite("smoke", point, { color: 0x24211e, size: 3, endSize: 12, life: 5 + Math.random() * 3, opacity: 0.85, velocity: v.multiplyScalar(0.6), gravity: -0.8, drag: 0.9 });
        }
        this.sparks(point, new THREE.Vector3(0, 1, 0), 40);
    }

    // Smoke (and maybe flames) that keep rising from a wreck or a fire.
    addEmitter(object, offset, kind, duration = Infinity) {
        const emitter = { object, offset, kind, timer: 0, age: 0, duration };
        this.emitters.push(emitter);
        return emitter;
    }

    // Throws an object (a turret) into the air and lets it fall.
    toss(object, velocity, spin) {
        this.debris.push({ mesh: object, velocity, spin, age: 0, life: Infinity, heavy: true });
    }

    // ------------------------------------------------------------------

    update(dt, getHeight) {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.age += dt;
            const k = p.age / p.life;
            if (k >= 1) {
                this.scene.remove(p.sprite);
                p.sprite.material.dispose();
                this.particles.splice(i, 1);
                continue;
            }
            p.velocity.multiplyScalar(Math.exp(-p.drag * dt));
            p.velocity.y -= p.gravity * dt;
            p.sprite.position.addScaledVector(p.velocity, dt);
            p.sprite.scale.setScalar(p.startSize + (p.endSize - p.startSize) * Math.sqrt(k));
            p.sprite.material.opacity = p.startOpacity * (1 - k) * (k < 0.08 ? k / 0.08 : 1);
        }

        for (let i = this.debris.length - 1; i >= 0; i--) {
            const d = this.debris[i];
            d.age += dt;
            const m = d.mesh;
            if (!d.resting) {
                d.velocity.y -= 9.81 * dt;
                m.position.addScaledVector(d.velocity, dt);
                m.rotation.x += d.spin.x * dt;
                m.rotation.y += d.spin.y * dt;
                m.rotation.z += d.spin.z * dt;
                const ground = getHeight ? getHeight(m.position.x, m.position.z) : 0;
                if (m.position.y < ground + (d.heavy ? 0.4 : 0.05)) {
                    m.position.y = ground + (d.heavy ? 0.4 : 0.05);
                    if (d.heavy && Math.abs(d.velocity.y) > 2) {
                        d.velocity.y *= -0.25;
                        d.velocity.x *= 0.5;
                        d.velocity.z *= 0.5;
                        d.spin.multiplyScalar(0.4);
                        this.groundImpact(m.position.clone(), null, false);
                    } else {
                        d.resting = true;
                    }
                }
            }
            if (d.age > d.life) {
                this.scene.remove(m);
                if (m.material && !d.heavy && m.material !== this.chunkMaterial) m.material.dispose();
                this.debris.splice(i, 1);
            }
        }

        for (let i = this.emitters.length - 1; i >= 0; i--) {
            const e = this.emitters[i];
            e.age += dt;
            e.timer -= dt;
            if (e.age > e.duration) {
                this.emitters.splice(i, 1);
                continue;
            }
            if (e.timer > 0) continue;

            const position = e.offset.clone();
            e.object.localToWorld(position);

            if (e.kind === "fire") {
                e.timer = 0.07;
                this.sprite("flash", position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 0.5, (Math.random() - 0.5) * 1.2)), {
                    size: 1.1, endSize: 0.3, life: 0.6, additive: true, velocity: new THREE.Vector3(0, 2.5, 0), drag: 0.5
                });
                if (Math.random() < 0.5) {
                    this.sprite("smoke", position, { color: 0x1d1b19, size: 1.6, endSize: 7, life: 6, opacity: 0.7, velocity: new THREE.Vector3(0.6, 3, 0.2), drag: 0.3 });
                }
            } else {
                e.timer = 0.35;
                this.sprite("smoke", position, { color: 0x2b2825, size: 1.8, endSize: 9, life: 8, opacity: 0.55, velocity: new THREE.Vector3(0.8, 2.4, 0.3), drag: 0.25 });
            }
        }
    }
}
