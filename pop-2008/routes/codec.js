/**
 * Turns a route into the short text used in links (?route=...) and back.
 *
 * Every character stands for one thing: a place, a way of getting there, or something done there.
 * A step is written in the order it is played: the seeds picked up since the last place, how you
 * get to the next place, the place, and what you do there.
 * Links that people have shared must keep working, so never change or reuse a number below.
 */
import { PLACES } from "./map.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VERSION = "A";

// 0 to 39 are the places, in the order of PLACES
const ARRIVALS = { fast: 40, warp: 41, die: 42, elikawalk: 60, airwalk: 61 };
const ACTIONS = { heal: 43, boss: 44, red: 48, blue: 49, green: 50, yellow: 51, skip: 52, pass: 59 };
const SEEDS = 45;
const SEEDS_TOWARDS = 46;
const BACK = 47;
const EVENT = 53;
const NOTE = 54;
const TITLE = 55;
const OLD_VIDEO = 56; // a video address, only in early links and no longer used
const START_PLATE = 57;
const SEEDS_OF = 58; // the seeds that follow are not in the level you come from

export const PLATES = ["red", "blue", "yellow", "green"];
export const EVENTS = ["Dad 1", "Thicc", "Dad 2", "Dad 3", "Mental Realm", "Dad 4", "Ahriman", "The End"];
export const MAX_SEEDS = 63;

const char = (number) => ALPHABET[number];
const placeChar = (id) => char(PLACES.findIndex((place) => place.id === id));
const keyOf = (table, number) => Object.keys(table).find((key) => table[key] === number);

const encodeText = (text) => {
    const bytes = new TextEncoder().encode(text.slice(0, 300));
    const body = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    return char(body.length >> 6) + char(body.length & 63) + body;
};

const encodePick = (pick, lastPlace) => {
    if (pick.type === "back") return char(BACK);
    return (pick.of === lastPlace ? "" : char(SEEDS_OF) + placeChar(pick.of))
        + (pick.to ? char(SEEDS_TOWARDS) + placeChar(pick.to) : char(SEEDS))
        + char(pick.count ?? 0);
};

const encodeAction = (action) => {
    switch (action.type) {
        case "event": return char(EVENT) + char(EVENTS.indexOf(action.name));
        case "note": return char(NOTE) + encodeText(action.text);
        default: return char(ACTIONS[action.type]);
    }
};

export const encode = (route) => {
    let code = VERSION;
    if (route.title) code += char(TITLE) + encodeText(route.title);
    for (const plate of route.startPlates) code += char(START_PLATE) + char(PLATES.indexOf(plate));
    let lastPlace = null;
    for (const step of route.steps) {
        code += step.picks.map((pick) => encodePick(pick, lastPlace)).join("");
        if (step.by !== "walk") code += char(ARRIVALS[step.by]);
        code += placeChar(step.at) + step.actions.map(encodeAction).join("");
        lastPlace = step.at;
    }
    return code;
};

const damaged = () => new Error("This link is incomplete, damaged, or made with a newer version of the page.");

export const decode = (code) => {
    if (code[0] !== VERSION) throw damaged();

    let at = 1;
    const next = () => {
        const number = ALPHABET.indexOf(code[at++] ?? " ");
        if (number < 0) throw damaged();
        return number;
    };
    const nextOf = (list) => {
        const item = list[next()];
        if (!item) throw damaged();
        return item;
    };
    const nextPlace = () => nextOf(PLACES).id;
    const nextText = () => {
        const length = next() * 64 + next();
        const body = code.slice(at, at += length);
        if (body.length < length || body.length % 4 === 1 || /[^\w-]/.test(body)) throw damaged();
        const bytes = atob(body.replaceAll("-", "+").replaceAll("_", "/"));
        return new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));
    };

    const route = { startPlates: [], steps: [] };
    let by = "walk";
    let picks = [];
    let of = null;
    while (at < code.length) {
        const number = next();
        if (number < 40) {
            at--;
            route.steps.push({ at: nextPlace(), by, picks, actions: [] });
            by = "walk";
            picks = [];
            continue;
        }

        const step = route.steps.at(-1);
        const arrival = keyOf(ARRIVALS, number);
        if (number === TITLE) route.title = nextText();
        else if (number === OLD_VIDEO) nextText();
        else if (number === START_PLATE) route.startPlates.push(nextOf(PLATES));
        else if (arrival) by = arrival;
        else if (!step) throw damaged();
        else if (number === BACK) picks.push({ type: "back" });
        else if (number === SEEDS_OF) of = nextPlace();
        else if (number === SEEDS || number === SEEDS_TOWARDS) {
            const pick = { type: "seeds", of: of ?? step.at };
            if (number === SEEDS_TOWARDS) pick.to = nextPlace();
            const count = next();
            if (count) pick.count = count;
            picks.push(pick);
            of = null;
        } else {
            const action = { type: keyOf(ACTIONS, number) };
            if (number === EVENT) {
                action.type = "event";
                action.name = nextOf(EVENTS);
            } else if (number === NOTE) {
                action.type = "note";
                action.text = nextText();
            }
            if (!action.type) throw damaged();
            step.actions.push(action);
        }
    }
    if (picks.length || of || by !== "walk") throw damaged();
    return route;
};
