// Small deterministic value-noise helpers for building the terrain.

export function makeRandom(seed) {
    let state = seed >>> 0 || 1;
    return () => {
        // xorshift32
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

export function makeNoise(seed) {
    const random = makeRandom(seed);
    const perm = new Uint8Array(512);
    const values = new Float32Array(256);

    for (let i = 0; i < 256; i++) {
        perm[i] = i;
        values[i] = random() * 2 - 1;
    }
    for (let i = 255; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

    const lattice = (ix, iz) => values[perm[(perm[ix & 255] + iz) & 255]];

    // Smooth value noise in [-1, 1].
    function value(x, z) {
        const ix = Math.floor(x);
        const iz = Math.floor(z);
        const fx = x - ix;
        const fz = z - iz;
        const u = fx * fx * (3 - 2 * fx);
        const v = fz * fz * (3 - 2 * fz);

        const a = lattice(ix, iz);
        const b = lattice(ix + 1, iz);
        const c = lattice(ix, iz + 1);
        const d = lattice(ix + 1, iz + 1);

        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }

    // Layered noise, roughly in [-1, 1].
    function fbm(x, z, octaves = 4) {
        let sum = 0;
        let amplitude = 0.5;
        let frequency = 1;
        let norm = 0;
        for (let i = 0; i < octaves; i++) {
            sum += value(x * frequency + i * 17.3, z * frequency - i * 9.1) * amplitude;
            norm += amplitude;
            amplitude *= 0.5;
            frequency *= 2.03;
        }
        return sum / norm;
    }

    // Sharp crests, in [0, 1]; good for rocky ridges.
    function ridged(x, z, octaves = 4) {
        let sum = 0;
        let amplitude = 0.5;
        let frequency = 1;
        let norm = 0;
        for (let i = 0; i < octaves; i++) {
            const n = 1 - Math.abs(value(x * frequency + i * 31.7, z * frequency + i * 5.3));
            sum += n * n * amplitude;
            norm += amplitude;
            amplitude *= 0.5;
            frequency *= 2.1;
        }
        return sum / norm;
    }

    return { value, fbm, ridged };
}

export function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}
