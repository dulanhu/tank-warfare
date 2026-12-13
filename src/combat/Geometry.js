import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// Ray tests against simple convex shapes, all in a part's local space.
// A segment runs from a to a + d (t from 0 to 1). Each test returns
// { t, normal } for where the segment enters the shape, or null.

// Convex shape given as planes { n: Vector3, w } with n·p <= w inside.
export function segmentVsPlanes(planes, a, d) {
    let tEnter = 0;
    let tExit = 1;
    let enterPlane = -1;

    for (let i = 0; i < planes.length; i++) {
        const plane = planes[i];
        const denom = plane.n.dot(d);
        const dist = plane.w - plane.n.dot(a);

        if (Math.abs(denom) < 1e-12) {
            if (dist < 0) return null;
            continue;
        }

        const t = dist / denom;

        if (denom < 0) {
            // Entering through this plane.
            if (t > tEnter) {
                tEnter = t;
                enterPlane = i;
            }
        } else if (t < tExit) {
            tExit = t;
        }

        if (tEnter > tExit) return null;
    }

    // Started inside the shape: no entry face.
    if (enterPlane < 0) return null;

    return { t: tEnter, tExit, plane: enterPlane, normal: planes[enterPlane].n.clone() };
}

// Same as above, but also reports where the segment leaves, and accepts
// segments that start inside (used for fragments inside the tank).
export function segmentThroughPlanes(planes, a, d) {
    let tEnter = 0;
    let tExit = 1;

    for (const plane of planes) {
        const denom = plane.n.dot(d);
        const dist = plane.w - plane.n.dot(a);

        if (Math.abs(denom) < 1e-12) {
            if (dist < 0) return null;
            continue;
        }

        const t = dist / denom;
        if (denom < 0) tEnter = Math.max(tEnter, t);
        else tExit = Math.min(tExit, t);

        if (tEnter > tExit) return null;
    }

    return { t: tEnter, tExit };
}

export function boxPlanes(min, max) {
    return [
        { n: new THREE.Vector3(1, 0, 0), w: max[0] },
        { n: new THREE.Vector3(-1, 0, 0), w: -min[0] },
        { n: new THREE.Vector3(0, 1, 0), w: max[1] },
        { n: new THREE.Vector3(0, -1, 0), w: -min[1] },
        { n: new THREE.Vector3(0, 0, 1), w: max[2] },
        { n: new THREE.Vector3(0, 0, -1), w: -min[2] }
    ];
}

// A convex side profile [z, y][] extruded from x0 to x1. Returns the
// planes, with the profile's edges first (in order) and then the +X and
// -X ends.
export function prismPlanes(profile, x0, x1) {
    let cz = 0;
    let cy = 0;
    for (const [z, y] of profile) {
        cz += z / profile.length;
        cy += y / profile.length;
    }

    const planes = [];

    for (let i = 0; i < profile.length; i++) {
        const [z0, y0] = profile[i];
        const [z1, y1] = profile[(i + 1) % profile.length];

        // Edge normal in the (z, y) plane, pointing away from the centre.
        let nz = y1 - y0;
        let ny = -(z1 - z0);
        const length = Math.hypot(nz, ny);
        nz /= length;
        ny /= length;

        if (nz * (cz - z0) + ny * (cy - y0) > 0) {
            nz = -nz;
            ny = -ny;
        }

        const n = new THREE.Vector3(0, ny, nz);
        planes.push({ n, w: ny * y0 + nz * z0 });
    }

    planes.push({ n: new THREE.Vector3(1, 0, 0), w: Math.max(x0, x1) });
    planes.push({ n: new THREE.Vector3(-1, 0, 0), w: -Math.min(x0, x1) });

    return planes;
}

// Upper half of an ellipsoid (y >= centre.y + baseY).
export function segmentVsDome(centre, radii, baseY, a, d) {
    const ax = (a.x - centre.x) / radii.x;
    const ay = (a.y - centre.y) / radii.y;
    const az = (a.z - centre.z) / radii.z;
    const dx = d.x / radii.x;
    const dy = d.y / radii.y;
    const dz = d.z / radii.z;

    const qa = dx * dx + dy * dy + dz * dz;
    const qb = 2 * (ax * dx + ay * dy + az * dz);
    const qc = ax * ax + ay * ay + az * az - 1;
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0 || qa < 1e-12) return null;

    const t = (-qb - Math.sqrt(disc)) / (2 * qa);
    if (t < 0 || t > 1) return null;

    const p = a.clone().addScaledVector(d, t);
    if (p.y < centre.y + baseY) return null;

    const normal = new THREE.Vector3(
        (p.x - centre.x) / (radii.x * radii.x),
        (p.y - centre.y) / (radii.y * radii.y),
        (p.z - centre.z) / (radii.z * radii.z)
    ).normalize();

    return { t, normal };
}

// Cylinder along one axis ("x" or "z") with an elliptical section.
// centre is the middle; half is half the length; r1, r2 are the radii
// on the other two axes in order (for "x": y, z; for "z": x, y).
export function segmentVsCylinder(axis, centre, half, r1, r2, a, d) {
    const [u, v, w] = axis === "x" ? ["y", "z", "x"] : ["x", "y", "z"];

    const au = (a[u] - centre[u]) / r1;
    const av = (a[v] - centre[v]) / r2;
    const du = d[u] / r1;
    const dv = d[v] / r2;

    const qa = du * du + dv * dv;
    const qb = 2 * (au * du + av * dv);
    const qc = au * au + av * av - 1;

    let best = null;

    if (qa > 1e-12) {
        const disc = qb * qb - 4 * qa * qc;
        if (disc >= 0) {
            const t = (-qb - Math.sqrt(disc)) / (2 * qa);
            if (t >= 0 && t <= 1) {
                const along = a[w] + d[w] * t - centre[w];
                if (Math.abs(along) <= half) {
                    const normal = new THREE.Vector3();
                    normal[u] = (au + du * t) / r1;
                    normal[v] = (av + dv * t) / r2;
                    best = { t, normal: normal.normalize() };
                }
            }
        }
    }

    // End caps.
    for (const sign of [-1, 1]) {
        if (Math.abs(d[w]) < 1e-12) continue;
        const t = (centre[w] + sign * half - a[w]) / d[w];
        if (t < 0 || t > 1 || (best && t >= best.t)) continue;
        if (Math.sign(d[w]) === sign) continue; // leaving through this cap
        const pu = (a[u] + d[u] * t - centre[u]) / r1;
        const pv = (a[v] + d[v] * t - centre[v]) / r2;
        if (pu * pu + pv * pv <= 1) {
            const normal = new THREE.Vector3();
            normal[w] = sign;
            best = { t, normal };
        }
    }

    return best;
}
