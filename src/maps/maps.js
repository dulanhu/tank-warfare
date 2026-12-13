import { SINAI_LAYOUT } from "../world/layout.js";
import { FACTORY } from "./factory.js";
import { NORMANDY } from "./normandy.js";
import { KARELIA } from "./karelia.js";
import { JUNGLE } from "./jungle.js";
import { ASHRIVER } from "./ashriver.js";

// The maps a battle can be fought on. Each one is our own layout, built
// from real landscapes, not a copy of any game's map.
//
// A map gives the world:
//   layout: PLAY_AREA, OBJECTIVES (capture points), SPAWNS (one per team),
//           BERMS (banks; h >= 3 is too tall to drive over) and focus
//           (where the menu camera circles);
//   weathers: the weather presets it can have (see world/weather.js);
//   build(world): builds the terrain and everything on it.

export const MAPS = [
    {
        id: "sinai",
        name: "Sinai",
        size: "1 × 1 km",
        description: "Gravel plains, a wadi with an oasis, a village, farms and ruins.",
        layout: SINAI_LAYOUT,
        weathers: ["clear", "haze", "dust", "dusk", "dawn", "overcast"],
        build: world => world.buildSinai()
    },
    NORMANDY,
    KARELIA,
    JUNGLE,
    ASHRIVER,
    FACTORY
];

export function getMap(id) {
    return MAPS.find(m => m.id === id) || MAPS[0];
}

export function randomMap(random = Math.random) {
    return MAPS[Math.floor(random() * MAPS.length)];
}
