import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Collects many small pieces into one mesh, so a whole village or a
// field of rocks is a single draw call. Each piece gets a vertex colour.
// With worldUV set, texture coordinates come from world position
// (one texture repeat per worldUV metres), so tiling textures line up.

const UNROLLED = new WeakMap();

export class GeometryBatch {
    constructor({ worldUV = 0 } = {}) {
        this.worldUV = worldUV;
        this.positions = [];
        this.normals = [];
        this.colors = [];
        this.uvs = [];
        this.normalMatrix = new THREE.Matrix3();
    }

    get vertexCount() {
        return this.positions.length / 3;
    }

    add(geometry, matrix, color) {
        // Indexed shapes are unrolled once and the copy reused.
        let source = geometry;
        if (geometry.index) {
            source = UNROLLED.get(geometry);
            if (!source) UNROLLED.set(geometry, source = geometry.toNonIndexed());
        }
        const position = source.attributes.position;
        const normal = source.attributes.normal;
        const uv = source.attributes.uv;

        this.normalMatrix.getNormalMatrix(matrix);

        const p = new THREE.Vector3();
        const n = new THREE.Vector3();
        const e = matrix.elements;

        for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i).applyMatrix4(matrix);
            if (normal) {
                n.fromBufferAttribute(normal, i).applyMatrix3(this.normalMatrix).normalize();
            } else {
                n.set(0, 1, 0);
            }

            this.positions.push(p.x, p.y, p.z);
            this.normals.push(n.x, n.y, n.z);
            this.colors.push(color.r, color.g, color.b);

            if (this.worldUV) {
                const s = 1 / this.worldUV;
                const ax = Math.abs(n.x);
                const ay = Math.abs(n.y);
                const az = Math.abs(n.z);
                if (ay >= ax && ay >= az) this.uvs.push(p.x * s, p.z * s);
                else if (ax >= az) this.uvs.push(p.z * s, p.y * s);
                else this.uvs.push(p.x * s, p.y * s);
            } else if (uv) {
                this.uvs.push(uv.getX(i), uv.getY(i));
            } else {
                this.uvs.push(0, 0);
            }
        }

        // Mirrored scales flip the winding; swap two corners back.
        if (e[0] * (e[5] * e[10] - e[6] * e[9]) -
            e[4] * (e[1] * e[10] - e[2] * e[9]) +
            e[8] * (e[1] * e[6] - e[2] * e[5]) < 0) {
            this.flipLast(position.count);
        }

    }

    flipLast(count) {
        const start = this.vertexCount - count;
        for (let t = start; t < this.vertexCount; t += 3) {
            for (const [array, size] of [[this.positions, 3], [this.normals, 3], [this.colors, 3], [this.uvs, 2]]) {
                for (let k = 0; k < size; k++) {
                    const a = (t + 1) * size + k;
                    const b = (t + 2) * size + k;
                    [array[a], array[b]] = [array[b], array[a]];
                }
            }
        }
    }

    build(material, { castShadow = true, receiveShadow = true } = {}) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
        geometry.computeBoundingSphere();

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = receiveShadow;
        return mesh;
    }
}

// Matrix for a piece at (x, y, z), turned yaw radians about Y (and
// optionally pitch/roll), scaled (sx, sy, sz).
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function place(x, y, z, sx = 1, sy = 1, sz = 1, yaw = 0, pitch = 0, roll = 0) {
    _e.set(pitch, yaw, roll, "YXZ");
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    return new THREE.Matrix4().compose(_p, _q, _s);
}
