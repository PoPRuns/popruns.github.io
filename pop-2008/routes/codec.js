/**
 * Turns a route into the short text used in links (?route=...) and back.
 *
 * Every character stands for one thing: a place, a way of getting there, or something done there.
 * A step is written in the order it is played: the seeds picked up since the last place, how you
 * get to the next place, the place, and what you do there. The name of the route comes first.
 * Left out is what goes without saying: that a route starts at Spawn, that you walk, and that the
 * number of seeds is not known.
 * Links that people have shared must keep working, so never change or reuse a number below.
 */
import { PLACES } from "./map.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const PLATES = ["red", "blue", "yellow", "green"];
export const EVENTS = ["Dad 1", "Thicc", "Dad 2", "Dad 3", "Mental Realm", "Dad 4", "Ahriman", "The End", "Ledge storage", "Barrier skip"];
export const MAX_SEEDS = 63;

// 0 to 27 are the places, in the order of PLACES. 28 would be Spawn, which is never written
const SPAWN = "Spawn";
const ARRIVALS = { fast: 29, warp: 30, die: 31, elikawalk: 32, airwalk: 33 };
const ACTIONS = { heal: 34, boss: 35, red: 36, blue: 37, green: 38, yellow: 39, skip: 40, pass: 41 };
const FIRST_EVENT = 42; // to 51, in the order of EVENTS
const SEEDS = 52; // in the level you come from
const SEEDS_TOWARDS = 53; // on its half of the path to the level that follows
const SEEDS_AHEAD = 54; // the same, towards the place you go to next
const OTHER_HALF = 56; // seeds on the other half of the path that the last seeds were on
const BACK = 58;
const OTHER = 59; // the seeds that follow are not in the level you come from, or the ledge storage is towards this level
const STORAGE = 60; // ledge storage on the way. Mostly the route itself tells where
const NAME = 61; // the name of the route follows, up to NAME_END
const COUNT = 62; // how many seeds were just picked up
const START_PLATES = 63;
// 28, 55 and 57 are free. Links in the first format have one of them as their second character, so they are refused

const char = (number) => ALPHABET[number];
const placeChar = (id) => char(PLACES.findIndex((place) => place.id === id));
const keyOf = (table, number) => Object.keys(table).find((key) => table[key] === number);

/** The seeds before, if they are on a path. Ledge storage that was set up in between makes no difference, unless it names a path itself */
const lastOnPath = (picks) => {
    const before = picks.findLast(({ type, towards }) => type !== "storage" || towards);
    return before?.type === "seeds" && before.to ? before : null;
};

/* ===== The name: one character for each of the first group, two for the second, four for anything else ===== */

const COMMON = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz %()+-.,:&";
const RARE = "0123456789!\"#$*/;<=>?@[\\]^_`{|}~'";
const NAME_END = 62;
const NOT_COMMON = 63;

const encodeName = (name) => name.slice(0, 300).split("").map((letter) => {
    if (COMMON.includes(letter)) return char(COMMON.indexOf(letter));
    if (RARE.includes(letter)) return char(NOT_COMMON) + char(RARE.indexOf(letter));
    const unit = letter.charCodeAt(0);
    return char(NOT_COMMON) + char(RARE.length + (unit >> 12)) + char(unit >> 6 & 63) + char(unit & 63);
}).join("") + char(NAME_END);

const decodeName = (next) => {
    let name = "";
    while (true) {
        const common = next();
        if (common === NAME_END) return name;
        if (common !== NOT_COMMON) {
            name += COMMON[common];
            continue;
        }
        const rare = next();
        name += RARE[rare] ?? String.fromCharCode((rare - RARE.length << 12) + (next() << 6) + next());
    }
};

/* ===== The route ===== */

const encodePick = (pick, before, from, to) => {
    if (pick.type === "back") return char(BACK);
    if (pick.type === "storage") return (pick.towards ? char(OTHER) + placeChar(pick.towards) : "") + char(STORAGE);

    const count = pick.count ? char(COUNT) + char(pick.count) : "";
    if (before && pick.of === before.to && pick.to === before.of) return char(OTHER_HALF) + count;
    return (pick.of === from ? "" : char(OTHER) + placeChar(pick.of))
        + (!pick.to ? char(SEEDS) : pick.to === to ? char(SEEDS_AHEAD) : char(SEEDS_TOWARDS) + placeChar(pick.to))
        + count;
};

const encodeAction = ({ type, name }) => char(type === "event" ? FIRST_EVENT + EVENTS.indexOf(name) : ACTIONS[type]);

/** The route must start at Spawn */
export const encode = (route) => {
    let code = route.title ? char(NAME) + encodeName(route.title) : "";
    if (route.startPlates.length) {
        code += char(START_PLATES) + char(PLATES.reduce((sum, plate, index) => sum + (route.startPlates.includes(plate) << index), 0));
    }
    route.steps.slice(1).forEach((step, index) => {
        const from = route.steps[index].at;
        code += step.picks.map((pick, i) => encodePick(pick, lastOnPath(step.picks.slice(0, i)), from, step.at)).join("")
            + (step.by === "walk" ? "" : char(ARRIVALS[step.by]))
            + placeChar(step.at) + step.actions.map(encodeAction).join("");
    });
    return code;
};

const damaged = () => new Error("This link is incomplete, damaged, or made with another version of the page.");

export const decode = (code) => {
    let at = 0;
    const next = () => {
        const number = ALPHABET.indexOf(code[at++] ?? " ");
        if (number < 0) throw damaged();
        return number;
    };
    const placeOf = (number) => {
        const id = PLACES[number]?.id;
        if (!id || id === SPAWN) throw damaged();
        return id;
    };

    const route = { startPlates: [], steps: [{ at: SPAWN, by: "walk", picks: [], actions: [] }] };
    const AHEAD = "ahead"; // stands for the next place until that is known
    let by = "walk";
    let picks = [];
    let other = null;
    const addSeeds = (of, to) => {
        picks.push({ type: "seeds", of, ...(to && { to }) });
        other = null;
    };

    while (at < code.length) {
        const number = next();
        const step = route.steps.at(-1);
        const arrival = keyOf(ARRIVALS, number);
        const action = keyOf(ACTIONS, number);
        const event = EVENTS[number - FIRST_EVENT];
        const before = lastOnPath(picks);

        if (PLACES[number]) {
            const id = placeOf(number);
            picks.forEach((pick) => ["of", "to"].forEach((key) => { if (pick[key] === AHEAD) pick[key] = id; }));
            route.steps.push({ at: id, by, picks, actions: [] });
            by = "walk";
            picks = [];
        }
        else if (arrival) by = arrival;
        else if (action) step.actions.push({ type: action });
        else if (event) step.actions.push({ type: "event", name: event });
        else if (number === SEEDS) addSeeds(other ?? step.at);
        else if (number === SEEDS_TOWARDS) addSeeds(other ?? step.at, placeOf(next()));
        else if (number === SEEDS_AHEAD) addSeeds(other ?? step.at, AHEAD);
        else if (number === OTHER_HALF && before) addSeeds(before.to, before.of);
        else if (number === COUNT && picks.at(-1)?.type === "seeds") {
            const count = next();
            if (!count) throw damaged();
            picks.at(-1).count = count;
        }
        else if (number === BACK) picks.push({ type: "back" });
        else if (number === OTHER) other = placeOf(next());
        else if (number === STORAGE) {
            picks.push({ type: "storage", ...(other && { towards: other }) });
            other = null;
        }
        else if (number === START_PLATES) {
            const plates = next();
            route.startPlates = PLATES.filter((plate, index) => plates >> index & 1);
        }
        else if (number === NAME) route.title = decodeName(next);
        else throw damaged();
    }
    if (picks.length || other || by !== "walk") throw damaged();
    return route;
};
