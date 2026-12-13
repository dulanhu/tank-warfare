// Where things are on the Sinai battlefield. Shared by the terrain, the
// world builder and the match rules. Our own layout, not any game's map.

export const VILLAGE = { x: 70, z: 165, radius: 115 };
export const HAMLET = { x: -330, z: -215, radius: 55 };
export const RUINS = { x: 330, z: 150, radius: 55 };
export const FARM = { x: -210, z: 135, radius: 55 };
export const OASIS = { x: 150, z: 300 };
export const CAMP = { x: 330, z: -170, radius: 40 };

// The battle area: one kilometre square. Tanks can't leave it.
export const PLAY_AREA = { minX: -450, maxX: 550, minZ: -350, maxZ: 650 };

// Capture points, west to east.
export const OBJECTIVES = [
    { id: "A", name: "Farm", x: -210, z: 135, r: 24 },
    { id: "B", name: "Village", x: 72, z: 150, r: 26 },
    { id: "C", name: "Ruins", x: 330, z: 150, r: 24 }
];

// Team start areas: blue in the south, red in the north beyond the wadi.
export const SPAWNS = [
    { team: 0, x: 50, z: -290, yaw: 0 },
    { team: 1, x: 70, z: 590, yaw: Math.PI }
];

// Low earth banks that a tank can hide its hull behind.
// Each is a line from (ax, az) to (bx, bz), height h.
export const BERMS = [
    // Tall banks screening each start area from the far side of the map
    { ax: -20, az: -228, bx: 60, bz: -238, h: 4.4 },
    { ax: 60, az: -238, bx: 135, bz: -225, h: 4.4 },
    { ax: 0, az: 532, bx: 75, bz: 540, h: 4.4 },
    { ax: 75, az: 540, bx: 150, bz: 528, h: 4.4 },
    // South approaches
    { ax: -120, az: -60, bx: -60, bz: -40, h: 1.7 },
    { ax: 140, az: -50, bx: 200, bz: -70, h: 1.7 },
    { ax: -75, az: 25, bx: -45, bz: 35, h: 1.5 },
    { ax: -260, az: 40, bx: -200, bz: 55, h: 1.8 },
    { ax: 260, az: 40, bx: 320, bz: 55, h: 1.8 },
    { ax: -110, az: 110, bx: -90, bz: 170, h: 1.6 },
    { ax: 200, az: 110, bx: 215, bz: 170, h: 1.6 },
    // North approaches (south of the red spawn, north of the wadi)
    { ax: -60, az: 410, bx: 0, bz: 420, h: 1.7 },
    { ax: 140, az: 420, bx: 200, bz: 405, h: 1.7 },
    { ax: -250, az: 300, bx: -190, bz: 285, h: 1.8 },
    { ax: 300, az: 260, bx: 360, bz: 250, h: 1.8 },
    { ax: -20, az: 500, bx: 30, bz: 510, h: 1.5 }
];

// Everything above, as one object for the map list.
export const SINAI_LAYOUT = {
    VILLAGE, HAMLET, RUINS, FARM, OASIS, CAMP, PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    // Where the menu camera circles.
    focus: { x: VILLAGE.x, z: VILLAGE.z, radius: 240 }
};
