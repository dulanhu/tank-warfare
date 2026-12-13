// Battle rules shared by the match, the tanks and the screen.

// Nobody can fire for the first seconds of a battle.
export const GRACE_SECONDS = 15;

// A tank can't be hurt while it is still in its own start area at the
// beginning of a battle and hasn't fired yet.
export const SPAWN_PROTECT_RADIUS = 90;
export const SPAWN_PROTECT_SECONDS = 75;
