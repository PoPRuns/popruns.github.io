import { BARRIERS, ELIKAWALK_END, PLACE, PLACES, RINGS, RING_RADIUS, WAYS, neighbours, walk } from "./map.js";
import { EVENTS, MAX_SEEDS, PLATES, decode, encode } from "./codec.js";

const ARRIVALS = {
    walk: { label: "Walk", icon: "person-walking" },
    fast: { label: "Fast travel", icon: "bolt" },
    warp: { label: "Ledgewarp", icon: "wand-magic-sparkles" },
    die: { label: "Deathwarp", icon: "skull-crossbones" },
    elikawalk: { label: "Elikawalk", icon: "person-walking" },
    airwalk: { label: "Airwalk", icon: "shoe-prints" },
};
const WARPS = Object.keys(ARRIVALS).filter((by) => by !== "walk");
const LEDGE_STORAGE = "Ledge storage"; // on a ledgewarp: you still have it afterwards
const BARRIER_SKIP = "Barrier skip";
const TEMPLE_EVENTS = EVENTS.filter((name) => ![LEDGE_STORAGE, BARRIER_SKIP].includes(name));
const SEED_DOT_SPACING = 5.5;
const EDGE_GAP = 3; // between the outer edge of a level and a walk that ends there
const SKIP_GAP = 4; // the same for the second fight, when an Elikawalk starts before it
const SEEDS_PER_BOSS = 25;
const DASH = [5, 4]; // of the teleport lines, the same as in style.css
const FADE = { duration: 600, easing: "ease-in-out" }; // of what stood out in the step before, while the route plays

const EMPTY_PATH = -1; // the pickup that is selected on a path without any, which is no stop of the slider

const $ = (id) => document.getElementById(id);

const SPAWN = "Spawn"; // where every route starts
const emptyRoute = () => ({ startPlates: [], steps: [{ at: SPAWN, by: "walk", picks: [], actions: [] }] });
const isEmpty = () => route.steps.length < 2;
let route = emptyRoute();
let current = null; // index of the step on screen, null for the whole route
let pickup = null; // index of the pickup on screen, made before arriving at the current step (null: the arrival)
let editing = false;
let adding = null; // "above" or "below" what is selected, while you choose the place on the map
let playing = false;
let frameRequest = null;
const undoStack = [];

/* ===== Small helpers ===== */

const element = (tag, attributes = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
        if (key.startsWith("on")) node[key] = value;
        else if (value === true) node.setAttribute(key, "");
        else if (value !== false && value != null) node.setAttribute(key, value);
    }
    node.append(...children.filter((child) => child != null));
    return node;
};

const svg = (tag, attributes = {}, text) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    if (text != null) node.textContent = text;
    return node;
};

const icon = (name) => element("i", { class: `fa fa-${name}`, "aria-hidden": "true" });
const listWords = (words) => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const has = (step, type) => step.actions.some((action) => action.type === type);
const hasEvent = (step, name) => step.actions.some((action) => action.name === name);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const capitalise = (text) => text[0].toUpperCase() + text.slice(1);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* ===== Reading the route ===== */

/** A place that only shows which way you walk. It is no stop, the walk goes on through it */
const isPassing = (index) => index > 0 && index < route.steps.length - 1 && has(route.steps[index], "pass")
    && route.steps[index].by === "walk" && route.steps[index + 1].by === "walk";

/** An Elikawalk starts just before the second fight, by skipping it */
const canElikawalk = (index) => route.steps[index - 1]?.at === "F2" && has(route.steps[index - 1], "skip");

/** The step a walk starts with: the first of the places passed on the way, or the step itself */
const walkStart = (index) => isPassing(index - 1) ? walkStart(index - 1) : index;

/** The ways you walk to get to some steps in a row */
const waysTo = (indexes) => indexes.flatMap((index) => walk(route.steps[index - 1].at, route.steps[index].at));

/** The only way to walk from the canyon to a level is under the desert */
const skipsBarrier = (index) => route.steps[index + 1]?.by === "walk" && PLACE[route.steps[index].at].kind === "canyon"
    && waysTo([index + 1]).some(({ way }) => way.type === "under");

const stepsBetween = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);

/** Things the path itself tells: these never have to be entered by hand */
const tagsOf = (index) => {
    const step = route.steps[index];
    const first = walkStart(index);
    const before = route.steps[first - 1];
    const tags = [];
    if (isPassing(index)) return tags; // told where the walk ends
    if (step.at === "F2" && has(step, "skip")) tags.push("Double jump early");
    if (skipsBarrier(index) && !hasEvent(step, BARRIER_SKIP)) tags.push(BARRIER_SKIP);
    if (before && step.by === "walk") {
        const firstTemple = step.at === "T" && !route.steps.slice(0, index).some(({ at }) => at === "T");
        if (firstTemple && !["canyon", "spawn"].includes(PLACE[before.at].kind)) tags.push("Reverse barrier skip");
    }
    return tags;
};

/** Everything that has been done up to and including a step, and some pickups after it */
const stateAt = (last, morePicks = []) => {
    const state = { visited: new Set(), healed: [], bosses: [], skipped: new Set(), plates: [...route.startPlates], seeds: [], towards: new Map(), storage: null };
    const pickUp = (pick, index) => {
        const { type, of, to, count } = pick;
        if (type === "storage") state.storage = { of, to };
        if (type !== "seeds") return;
        state.seeds.push(count);
        if (to) state.towards.set(`${of}-${to}`, [of, to, walkedInFrom(pick, index)]);
    };
    route.steps.slice(0, last + 1).forEach((step, index) => {
        const isStillOutside = index === last && staysOnPath(index) && morePicks.every((pick) => walkedInFrom(pick, index + 1) !== null);
        if (!isPassing(index) && !isStillOutside) state.visited.add(step.at);
        step.picks.forEach((pick) => pickUp(pick, index));
        // A ledgewarp uses the storage up, unless it is marked to still be there
        const used = step.by === "warp" ? state.storage : null;
        const isKept = used && [used.of, used.to].includes(step.at);
        if (used) state.storage = null;
        step.actions.forEach(({ type, name }) => {
            if (name === LEDGE_STORAGE) state.storage = isKept ? used : { of: step.at };
            if (type === "heal" && !state.healed.includes(step.at)) state.healed.push(step.at);
            if (type === "boss" && !state.bosses.includes(step.at)) state.bosses.push(step.at);
            if (type === "skip") state.skipped.add(step.at);
            if (PLATES.includes(type) && !state.plates.includes(type)) state.plates.push(type);
        });
    });
    morePicks.forEach((pick) => pickUp(pick, last + 1));
    return state;
};

/** The route split after every visit to the Temple */
const stretches = () => {
    const all = [[]];
    route.steps.forEach((step, index) => {
        if (all.at(-1).length && route.steps[index - 1].at === "T" && step.at !== "T" && !isPassing(index - 1)) all.push([]);
        all.at(-1).push(index);
    });
    return all;
};

const arrivalText = (index) => {
    const step = route.steps[index];
    const name = PLACE[step.at].name;
    if (index === 0) return `Start at ${name}`;
    const landing = landingPath(index);
    if (step.by !== "walk") return `${ARRIVALS[step.by].label} to ${name}${landing && step.by === "warp" ? `, landing on the path to ${PLACE[landing.to].name}` : ""}`;
    const through = waysTo(stepsBetween(walkStart(index), index)).slice(0, -1)
        .map(({ to }) => PLACE[to]?.name).filter(Boolean);
    return `Walk to ${name}${through.length ? ` through ${listWords(through)}` : ""}`;
};

/** The Elikawalk ends on a path, so the walk from there into the level can have seeds */
const isAfterElikawalk = ({ of, to }, index, done) => !done.length && route.steps[index - 1]?.by === "elikawalk"
    && route.steps[index - 1].at === of && landingPath(index - 1)?.to === to;

/** Whether seeds, after some other pickups on the same path, are on the side of their level that you come in from */
const isOnWayIn = ({ of, to }, index, done) => {
    if (isAfterElikawalk({ of, to }, index, done)) return true;
    const last = done.findLast((pick) => pick.of);
    const legs = last ? walk(last.of, of)
        : [...(isPassing(index - 1) ? waysTo([index - 1]) : []), ...walk(route.steps[index - 1].at, of)];
    return Boolean(to && legs.length) && legs.at(-1).way === walk(of, to)[0]?.way;
};

const picksBefore = (pick, { picks }) => picks.slice(0, picks.indexOf(pick));

/** You walk straight over these seeds into their level: "HS → RV" is followed by "RV ← HS" */
const isComingIn = (pick, index) => pick.type === "seeds" && isOnWayIn(pick, index, picksBefore(pick, route.steps[index]));

/** Where on its line you start to walk over the seeds of a pickup, if that is not where they begin */
const walkedInFrom = (pick, index) => pick?.type === "seeds" && isAfterElikawalk(pick, index, picksBefore(pick, route.steps[index]))
    ? landingPath(index - 1).end : null;

/**
 * Seeds towards a level you do not go on to mean that you walk back.
 * Dying takes you back instead, so if you do go on after that, you had already turned around.
 */
const isReturning = (pick, index) => {
    const step = route.steps[index];
    const later = step.picks.slice(step.picks.indexOf(pick) + 1);
    const next = later.find(({ type }) => type !== "back");
    if (pick.type === "storage" || !pick.to || (!next && step.by !== "walk") || isComingIn(pick, index)) return false;
    const goesOn = (next?.of === pick.of && next.to === pick.to)
        || walk(pick.of, next?.of ?? step.at).find(({ to }) => PLACE[to])?.to === pick.to;
    return goesOn === (later[0]?.type === "back");
};

/** Every pickup on the way to a step, each with the death that may follow it */
const pickupsOf = (index) => route.steps[index].picks.reduce((all, pick) => {
    if (pick.type === "back" && all.length) all.at(-1).push(pick);
    else all.push([pick]);
    return all;
}, []);

const isSameSpot = (a, b) => a.of === b.of && a.to === b.to;

/** The paths that start in a level */
const pathsFrom = (of) => PLACE[of]?.kind === "level" ? neighbours(of).map((to) => ({ of, to })) : [];

/**
 * A ledge storage on a path is where you are at that point: where the seeds before it end, back in the level
 * after dying, or else on the way to the next place. Without seeds on a path before it, another path can be chosen
 */
const placeStorages = () => route.steps.forEach((step, index) => {
    if (!index) return;
    const from = route.steps[index - 1].at;
    let spot = { of: from, to: step.by === "walk" ? walk(from, step.at).find(({ to }) => PLACE[to])?.to : undefined };
    let isOpen = true;
    step.picks.forEach((pick) => {
        if (pick.type === "storage") {
            const choices = [spot, ...(isOpen ? pathsFrom(spot.of) : []).filter((path) => !isSameSpot(path, spot))];
            const chosen = pick.towards && choices.find(({ to }) => to === pick.towards);
            if (!chosen) delete pick.towards;
            spot = chosen || spot;
            Object.assign(pick, { to: undefined }, spot, { choices });
            isOpen = false;
            return;
        }
        spot = pick.type === "back" ? { of: spot.of } : { of: pick.of, to: isComingIn(pick, index) ? undefined : pick.to };
        isOpen = !spot.to;
    });
});

/** The barriers go with Dad 1. While the route plays, that is once you have arrived */
const areBarriersGone = (isBefore) => {
    const isThere = current !== null && pickup === null && !isBefore;
    return route.steps.slice(0, current === null ? undefined : current + Number(isThere))
        .some(({ actions }) => actions.some(({ name }) => name === "Dad 1"));
};

/** What the slider goes through: every pickup, then the arrival (no pickup) unless you only pass there */
const allStops = () => route.steps.flatMap((_, step) => [
    ...pickupsOf(step).map((_, pickup) => ({ step, pickup })),
    ...(isPassing(step) ? [] : [{ step, pickup: null }]),
]);

/** In the editor you can also select a place you only pass, or an empty path. The stop that comes next counts for them */
const isBetweenStops = () => current !== null && (pickup === EMPTY_PATH || (pickup === null && isPassing(current)));

const stopIndex = () => allStops().findIndex((stop) => isBetweenStops()
    ? stop.step >= current
    : stop.step === current && stop.pickup === pickup);

const goTo = (index) => {
    ({ step: current, pickup } = allStops()[index] ?? { step: null, pickup: null });
};

const shownPicks = () => pickup === null ? [] : pickupsOf(current)[pickup] ?? [];

const shownState = () => pickup === null
    ? stateAt(current ?? route.steps.length - 1)
    : stateAt(current - 1, pickupsOf(current).slice(0, pickup + 1).flat());

const shownPlace = () => {
    if (current === null || pickup === EMPTY_PATH) return null;
    if (pickup === null) return route.steps[current].at;
    return shownPicks()[0].of ?? route.steps[current - 1].at;
};

/** While you walk over the seeds on the way into a level, you are not in it yet */
const isNotInsideYet = () => {
    const [pick] = shownPicks();
    return Boolean(pick) && isComingIn(pick, current);
};

/** Whether you already were in the level of this stop when it began */
const wasInside = () => {
    const { at, towards, enters } = placeBefore();
    return at === shownPlace() && !enters && (pickup !== null || (route.steps[current].by === "walk" && !towards));
};

/** The places you pass between the last stop and a pickup or an arrival */
const passedBefore = (index = current, ofPickup = pickup) => {
    const isFirst = ofPickup === null ? !route.steps[index].picks.length : ofPickup === 0;
    if (!isFirst || !isPassing(index - 1)) return [];
    return [...passedBefore(index - 1, null), index - 1];
};

/** After a ledgewarp onto a path you only walk into the level if the route does something there or goes on from there */
const staysOnPath = (index) => {
    const landing = landingPath(index);
    const step = route.steps[index];
    const next = route.steps[index + 1];
    if (!landing || !next || step.actions.some(({ name }) => name !== LEDGE_STORAGE)) return false;
    const leavesBy = (id) => walk(step.at, id)[0]?.way === landing.way;
    const [pick] = next.picks;
    if (!pick) return next.by !== "walk" || leavesBy(next.at);
    if (pick.of === step.at) return isAfterElikawalk(pick, index + 1, []) || (pick.type === "storage" && pick.to === landing.to);
    return Boolean(pick.of) && leavesBy(pick.of);
};

/** How much of the first way of a walk you skip, because a ledgewarp has put you on it */
const skippedShare = (index) => {
    const landing = staysOnPath(index - 1) && landingPath(index - 1);
    if (!landing || walk(route.steps[index - 1].at, route.steps[index].at)[0]?.way !== landing.way) return 0;
    return (landing.back ? landing.length - landing.end : landing.end) / landing.length;
};

/**
 * Where you are before a pickup or an arrival: in a level, or already on the way from it towards the next one.
 * You stop (rests) for a ledge storage, but walk on after seeds, also through a level (enters) if nothing is done there
 */
const placeBefore = (index = current, ofPickup = pickup) => {
    const [passed] = passedBefore(index, ofPickup);
    if (passed) return placeBefore(passed, null);
    const done = ofPickup === null ? pickupsOf(index) : pickupsOf(index).slice(0, ofPickup);
    return done.reduce((place, [pick, ...deaths]) => pick.type === "back" ? { at: place.at } : {
        at: pick.of,
        towards: deaths.length || isReturning(pick, index) || isComingIn(pick, index) ? null : pick.to,
        rests: pick.type === "storage",
        enters: !deaths.length && isComingIn(pick, index),
    }, { at: route.steps[index - 1].at, ...(staysOnPath(index - 1) && { towards: landingPath(index - 1).to, spot: landingPath(index - 1).end }), rests: route.steps[index - 1].by !== "elikawalk" });
};

/** Whether you already stand where a pickup on a path ends */
const isThere = ({ at, towards }, { of, to }) => Boolean(towards) && at === of && towards === to;

const pickText = (pick, index) => {
    if (pick.type === "back") return "die to get back";
    if (pick.type === "storage") return pick.to
        ? `ledge storage between ${PLACE[pick.of].name} and ${PLACE[pick.to].name}`
        : `ledge storage inside ${PLACE[pick.of].name}`;
    const seeds = pick.count ? plural(pick.count, "seed") : "seeds";
    if (!pick.to) return `${seeds} inside ${PLACE[pick.of].name}`;
    if (isComingIn(pick, index)) return `${seeds} on the way into ${PLACE[pick.of].name} from ${PLACE[pick.to].name}`;
    return `${seeds} from ${PLACE[pick.of].name} towards ${PLACE[pick.to].name}${isReturning(pick, index) ? " and back" : ""}`;
};

const actionText = (action, step) => {
    switch (action.type) {
        case "heal": return "Heal it";
        case "boss": return `Beat the ${PLACE[step.at].boss}`;
        case "skip": return "Skip it";
        case "pass": return "Just passing";
        case "event": return action.name;
        default: return `${action.type[0].toUpperCase()}${action.type.slice(1)} plate`;
    }
};

/* ===== Highlights that end while the route plays ===== */

const isHighlighted = (bubble) => bubble.matches(".current .bubble");

/** While the route plays, a highlight that ends fades instead of switching off */
const replacePlaces = (places) => {
    const layer = $("layer-places");
    const bubbles = () => [...layer.querySelectorAll(".bubble")];
    const old = !playing ? [] : bubbles().map((bubble) => {
        if (current !== 0 && !isHighlighted(bubble) && !bubble.getAnimations().length) return null;
        const { fill, stroke, strokeWidth, filter } = getComputedStyle(bubble);
        return { fill, stroke, strokeWidth, filter };
    });
    layer.replaceChildren(...places);
    bubbles().forEach((bubble, index) => {
        if (old[index] && !isHighlighted(bubble)) bubble.animate([old[index], {}], FADE);
    });
};

/** Redraws the lines or the seeds. While the route plays, what stood out fades away on top of the new ones */
const replaceLayer = (layer, content, moment) => {
    const startsStretch = stretches().some(([first]) => first === current); // the lines of the one before get dimmer
    const fades = (node) => {
        if (moment === "arrived") return node.matches(".traveller, .storage");
        return moment === "before" && (current === 0 || node.matches(".now, .pickup-way, .storage")
            || (startsStretch && node.matches(".move:not(.older)")));
    };
    [...layer.children].forEach((node) => {
        if (moment && node.matches(".fading")) return;
        if (!fades(node)) return node.remove();
        const { opacity } = getComputedStyle(node);
        node.classList.add("fading");
        node.animate({ opacity: [opacity, 0] }, { ...FADE, fill: "forwards" }).onfinish = () => node.remove();
    });
    layer.prepend(content);
    layer.append(...layer.querySelectorAll(":is(.now, .pickup-way):not(.fading)")); // these stay on top
};

/* ===== Map ===== */

const wayPaths = new Map();
const visibleParts = new Map();
const pointOn = (line, distance) => {
    const { x, y } = line.getPointAtLength(distance);
    return { x, y };
};

const drawWays = () => {
    const layer = $("layer-ways");
    RINGS.forEach(({ x, y }) => layer.append(svg("circle", { class: "ring", cx: x, cy: y, r: RING_RADIUS })));
    WAYS.forEach((way) => {
        const path = svg("path", { class: `way ${way.type}`, d: way.d });
        wayPaths.set(way, path);
        layer.append(path);
    });
    BARRIERS.forEach(({ x, y, angle }) => layer.append(svg("path", {
        class: "barrier-mark", d: "M -10 0 H 10", transform: `translate(${x} ${y}) rotate(${angle})`,
    })));
    layer.append(svg("text", { class: "area", x: 124, y: 300 }, "Canyon"));
};

/**
 * A level you only walk to for fast travelling is not entered: the walk stops at its outer edge.
 * An Elikawalk starts before the second fight in the same way. Returns where
 */
const edgeStop = (index) => {
    const step = route.steps[index];
    const next = route.steps[index + 1];
    const isOnlyForTravel = index > 0 && next && step.by === "walk" && next.by === "fast" && PLACE[step.at].kind === "level"
        && !next.picks.length && step.actions.every(({ type }) => type === "pass");
    const isBeforeElikawalk = index > 0 && step.by === "walk" && next?.by === "elikawalk" && canElikawalk(index + 1);
    const gap = isBeforeElikawalk ? SKIP_GAP : EDGE_GAP;
    const last = (isOnlyForTravel || isBeforeElikawalk) && waysTo([index]).at(-1);
    if (!last) return null;
    const { line, length, start, end, middle } = visiblePart(last.way);
    const at = last.back ? Math.min(middle, start + gap) : Math.max(middle, end - gap);
    return { at, share: (last.back ? length - at : at) / length, back: last.back, point: pointOn(line, at) };
};

/** A ledgewarp goes to the last ledge storage. If that is on a path to the level you go to, this is the way in from there */
const landingPath = (index) => {
    const step = route.steps[index];
    const landOn = (to, share) => {
        const path = seedsPath(step.at, to);
        if (!path) return null;
        const end = share ? path.length * share : path.end;
        return { ...path, to, end, point: pointOn(path.line, end), bubble: justInside({ way: path.way, back: !path.back }) };
    };
    if (step.by === "elikawalk") return step.at === ELIKAWALK_END.at && canElikawalk(index) ? landOn(ELIKAWALK_END.towards, ELIKAWALK_END.share) : null;
    if (step.by !== "warp" || index === 0) return null;
    const { of, to } = stateAt(index - 1, step.picks).storage ?? {};
    return to && [of, to].includes(step.at) ? landOn(step.at === of ? to : of) : null;
};

/** Returns the lines it draws */
const distanceTo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** How much each way of teleporting may bend, in the order they choose their arc between two places */
const gentle = (distance) => [0.09, 0.17].map((share) => Math.min(45, 12 + distance * share));
const almostStraight = (distance) => [5 + distance * 0.035];
const ARC_BENDS = { fast: gentle, warp: almostStraight, die: gentle, airwalk: almostStraight, elikawalk: almostStraight };
const ARC_GAP = 9;
const arcs = new Map();
let wayPoints = null;

/** How much of an arc runs over other places, along the paths or off the map */
const clutterOn = (points, a, b) => {
    wayPoints ??= WAYS.filter(({ type }) => type !== "under").flatMap((way) => {
        const line = wayPaths.get(way);
        const count = Math.ceil(line.getTotalLength() / 4);
        return Array.from({ length: count + 1 }, (_, index) => line.getPointAtLength(index * 4));
    });
    const others = PLACES.filter((place) => distanceTo(place, a) > 1 && distanceTo(place, b) > 1);
    return points.filter((point) => wayPoints.some((other) => distanceTo(point, other) < 5)).length
        + points.filter((point) => others.some((place) => distanceTo(point, place) < place.r + 3)).length * 3
        + points.filter(({ x, y }) => x < 22 || x > 476 || y < 40 || y > 328).length * 3;
};

/** Where an arc that is pulled to a point starts at a place: at the edge of its bubble */
const arcEnd = (place, middle) => {
    const reach = (place.r + 2) / distanceTo(middle, place);
    return { x: place.x + (middle.x - place.x) * reach, y: place.y + (middle.y - place.y) * reach };
};

/** The points the arcs between two places are pulled to: each on the side with the least in its way, and never on top of each other */
const arcMiddles = (a, b) => {
    const distance = distanceTo(a, b);
    const [x, y, dx, dy] = [(a.x + b.x) / 2, (a.y + b.y) / 2, (b.x - a.x) / distance, (b.y - a.y) / distance];
    const least = Math.sqrt(Math.max(0, (Math.max(a.r, b.r) + 7) ** 2 - distance ** 2 / 4)); // or a short one would go through the bubble
    const taken = [];
    return Object.fromEntries(Object.entries(ARC_BENDS).map(([by, bendsFor]) => {
        const choices = bendsFor(distance).flatMap((size, strength) => [1, -1].map((side) => {
            const bend = Math.max(least, size) * side;
            const middle = { x: x + dy * bend, y: y - dx * bend };
            const [start, end] = [arcEnd(a, middle), arcEnd(b, middle)];
            const count = Math.ceil(distance / 5);
            const points = Array.from({ length: count + 1 }, (_, index) => {
                const t = index / count;
                const at = (axis) => (1 - t) ** 2 * start[axis] + 2 * t * (1 - t) * middle[axis] + t ** 2 * end[axis];
                return { x: at("x"), y: at("y") };
            });
            return { bend, middle, clutter: clutterOn(points, a, b) + strength * 2 };
        })).sort((one, other) => one.clutter - other.clutter);
        const gap = ({ bend }) => Math.min(ARC_GAP, ...taken.map((other) => Math.abs(other - bend)));
        const best = choices.reduce((chosen, choice) => gap(choice) > gap(chosen) ? choice : chosen);
        taken.push(best.bend);
        return [by, best.middle];
    }));
};

const arcBetween = (a, b, by) => {
    const ends = [a, b].sort((one, other) => one.x - other.x || one.y - other.y); // the way back is the same arc
    const key = ends.map((place) => `${place.x} ${place.y}`).join();
    if (!arcs.has(key)) arcs.set(key, arcMiddles(...ends));
    const middle = arcs.get(key)[by];
    const [start, end] = [arcEnd(a, middle), arcEnd(b, middle)];
    return `M ${start.x} ${start.y} Q ${middle.x} ${middle.y} ${end.x} ${end.y}`;
};

/** How much of each part of the walk to a step is behind you when you get to a pickup, or when only the rest of the walk is left */
const walkedShares = (index, ofPickup) => {
    const from = route.steps[index - 1].at;
    const legs = walk(from, route.steps[index].at);
    const skipped = legs.map((_, leg) => leg ? 0 : skippedShare(index));
    if (!pickupsOf(index).slice(0, ofPickup ?? undefined).length) return skipped;
    const end = edgeStop(index)?.share ?? 1;
    return followWalk(makeTrip(PLACE[from]), legs, placeBefore(index, ofPickup), from)
        .map((share, leg) => Math.max(Math.min(share(0), leg === legs.length - 1 ? end : 1), skipped[leg]));
};

const drawWalked = (index, ofPickup, layer) => {
    const shares = walkedShares(index, ofPickup);
    walk(route.steps[index - 1].at, route.steps[index].at).forEach(({ way, back }, leg) => {
        const skipped = leg ? 0 : skippedShare(index);
        if (shares[leg] <= skipped) return;
        const line = svg("path", { class: "move walk part", d: way.d, pathLength: 1 });
        reveal(line, shares[leg], back, skipped);
        layer.append(line);
    });
    return shares;
};

const drawMove = (index, layer, now = false) => {
    const step = route.steps[index];
    const before = route.steps[index - 1];
    if (!before) return [];

    const sameStretch = current === null || stretches().some((all) => all.includes(index) && all.includes(current));
    const classes = `move ${step.by}${now ? " now" : ""}${sameStretch ? "" : " older"}`;

    if (step.by === "walk") {
        // What you have walked while picking things up does not stand out again
        const walked = now ? drawWalked(index, null, layer) : [skippedShare(index)];
        const legs = walk(before.at, step.at);
        const lines = legs.map(({ way, back }, leg) => {
            const line = svg("path", { class: classes + (back ? " back" : ""), d: way.d, pathLength: 1 });
            const end = (leg === legs.length - 1 && edgeStop(index)?.share) || 1;
            if (walked[leg]) line.classList.add("part");
            if (walked[leg] || end < 1) reveal(line, end, back, Math.min(walked[leg] ?? 0, end));
            return line;
        });
        layer.append(...lines);
        return lines;
    }

    // Teleports are arcs from where you are, which can be on the way to another level, to the edge of a bubble
    const { at, towards, spot } = placeBefore(index, null);
    const path = towards && seedsPath(at, towards);
    const outside = path ? pointOn(path.line, spot ?? path.end) : edgeStop(index - 1)?.point;
    const landing = landingPath(index);
    const isWalkedLater = current === null || current > index + 1 || (current === index + 1 && pickup !== 0); // together with the seeds on it
    const isWalked = !staysOnPath(index) || (isWalkedLater && walkedInFrom(route.steps[index + 1].picks[0], index + 1) !== null);
    const wayIn = landing && isWalked && svg("path", { class: `${classes.replace(step.by, "walk")} part`, d: landing.way.d, pathLength: 1 });
    if (wayIn) {
        revealPart(wayIn, landing.end / landing.length, landing.bubble / landing.length);
        layer.append(wayIn);
    }
    if (!outside && !landing && at === step.at) return [];
    const [a, b] = [outside ? { ...outside, r: 0 } : PLACE[at], landing ? { ...landing.point, r: 0 } : PLACE[step.at]];
    if (distanceTo(a, b) < 5) return [wayIn].filter(Boolean); // you already stand there
    const d = step.by === "elikawalk" && landing ? `M ${a.x} ${a.y} L ${b.x} ${b.y}`
        : arcBetween(a, b, step.by);
    const line = svg("path", { class: classes, d });
    layer.append(line);
    return [line, wayIn].filter(Boolean);
};

/** Where a way comes out from under the bubbles at its ends, and the platform in the middle */
const visiblePart = (way) => visibleParts.get(way) ?? measurePart(way);

const measurePart = (way) => {
    const line = wayPaths.get(way);
    const length = line.getTotalLength();
    const edge = (id, step) => {
        let at = length / 2;
        const isOutside = () => {
            const { x, y } = line.getPointAtLength(at);
            return !PLACE[id] || Math.hypot(x - PLACE[id].x, y - PLACE[id].y) > PLACE[id].r + 1;
        };
        while (at > 0 && at < length && isOutside()) at += step;
        return Math.min(length, Math.max(0, at));
    };
    const [start, end] = [edge(way.from, -0.25), edge(way.to, 0.25)];
    const part = { line, length, start, end, middle: (start + end) / 2 };
    visibleParts.set(way, part);
    return part;
};

/** Seeds towards a level end at the platform in the middle, or where the paths meet */
const seedsPath = (from, to) => {
    const [first] = walk(from, to);
    if (!first) return null;
    const { way, back } = first;
    const { line, length, start, end, middle } = visiblePart(way);
    const isDirect = Boolean(PLACE[way.from] && PLACE[way.to]);
    return back
        ? { way, line, length, back, isDirect, start: end, end: isDirect ? middle : start }
        : { way, line, length, back, isDirect, start, end: isDirect ? middle : end };
};

/** Shows the part of a line between two shares of it */
const revealPart = (line, a, b) => {
    const [from, share] = [Math.min(a, b), Math.abs(a - b)];
    line.style.visibility = share > 0 ? "" : "hidden";
    line.style.strokeDasharray = `${share} 2`; // a gap longer than the line, for the animation in the stylesheet
    line.style.strokeDashoffset = from && -from;
};

/** Shows a share of a line, from its start or from its end */
const reveal = (line, share, fromEnd, skipped = 0) => revealPart(line, fromEnd ? 1 - share : skipped, fromEnd ? 1 - skipped : share);

const drawPickup = (pick, layer) => {
    const path = seedsPath(pick.of, pick.to);
    if (!path) return null;
    const { way, length, back } = path;
    const end = walkedInFrom(pick, current) ?? path.end;
    const line = svg("path", { class: "move pickup-way", d: way.d, pathLength: 1 });
    reveal(line, (back ? length - end : end) / length, back);
    layer.append(line);
    return line;
};

/** The dots of both levels together are evenly spaced from one bubble to the other. Returns them with their distance */
const drawSeedDots = ([from, to, limit], layer, now) => {
    const path = seedsPath(from, to);
    if (!path) return [];
    const { line, start, end, back, isDirect } = path;
    const other = seedsPath(to, from);
    const own = Math.abs(end - start);
    const total = own + Math.abs(other.end - other.start);
    const count = isDirect
        ? 2 * Math.max(1, Math.round(own / SEED_DOT_SPACING))
        : Math.round(total / SEED_DOT_SPACING);
    const gap = total / count;
    const dots = [];
    for (let at = gap / 2; at < Math.abs((limit ?? end) - start); at += gap) {
        const { x, y } = line.getPointAtLength(start + (back ? -at : at));
        dots.push({ at, dot: svg("circle", { class: `seed-dot${now ? " now" : ""}`, cx: x, cy: y, r: now ? 2.6 : 1.9 }) });
    }
    layer.append(...dots.map(({ dot }) => dot));
    return dots;
};

/** The ledge storage is on the edge of a place, or on the path between two levels */
const drawStorage = ({ of, to }, layer, classes) => {
    const path = to && seedsPath(of, to);
    const { x, y, r } = PLACE[of];
    const at = path ? pointOn(path.line, path.end) : { x: x - r * 0.71, y: y + r * 0.71 };
    layer.append(svg("path", { class: ["storage", ...classes].join(" "), d: `M ${at.x} ${at.y - 4.4} l 4.4 4.4 l -4.4 4.4 l -4.4 -4.4 Z` }));
};

const drawOrder = (number, x, y) => {
    const group = svg("g", { class: "order" });
    group.append(svg("circle", { cx: x, cy: y, r: 5.2 }), svg("text", { x, y: y + 0.3 }, number));
    return group;
};

const drawPlace = (place, state, highlighted, news) => {
    const { id, x, y, r, kind, name } = place;
    const healed = state.healed.indexOf(id);
    const beaten = state.bosses.indexOf(id);
    const classes = ["place", kind];
    if (state.visited.has(id)) classes.push("visited");
    if (healed >= 0) classes.push("healed");
    if (beaten >= 0) classes.push("beaten");
    if (state.skipped.has(id)) classes.push("skipped");
    if (highlighted === id) {
        classes.push("current");
        if (news) classes.push("just-arrived", ...news.map(({ type }) => `just-${type}`));
    }

    const group = svg("g", { class: classes.join(" ") });
    group.append(svg("title", {}, name), svg("circle", { class: "bubble", cx: x, cy: y, r }));

    if (kind === "temple") {
        // The plates in the order they really stand in, seen from above
        const spots = { red: [-21, -6], blue: [-7.5, -13], yellow: [7.5, -13], green: [21, -6] };
        PLATES.forEach((plate) => {
            const [dx, dy] = spots[plate];
            const order = state.plates.indexOf(plate);
            const colour = `var(--${plate})`;
            const newness = news?.filter(({ type }) => PLATES.includes(type)).findIndex(({ type }) => type === plate) ?? -1;
            group.append(svg("circle", {
                cx: x + dx, cy: y + dy, r: 5.5, stroke: order >= 0 ? "black" : colour,
                "stroke-width": 1.2, fill: order >= 0 ? colour : "#00000080",
                ...(newness >= 0 && { class: "just-taken", style: `animation-delay: ${newness * 0.25}s` }),
            }));
            if (order >= route.startPlates.length) {
                group.append(svg("text", { x: x + dx, y: y + dy + 0.3, style: "fill: black; font-size: 7px" }, order - route.startPlates.length + 1));
            }
        });
        group.append(svg("text", { x, y: y + 10 }, "Temple"));
    } else {
        group.append(svg("text", { x, y: y + 0.4 }, kind === "canyon" ? id[1] : id));
    }

    if (state.skipped.has(id)) {
        group.append(svg("path", { class: "skip-cross", d: `M ${x - 7} ${y - 7} L ${x + 7} ${y + 7} M ${x + 7} ${y - 7} L ${x - 7} ${y + 7}` }));
    }

    if (healed >= 0) group.append(drawOrder(healed + 1, x + 10.5, y - 10.5));
    if (beaten >= 0) group.append(drawOrder(beaten + 1, x + 10.5, y - 10.5));
    if (adding && id !== SPAWN) group.onclick = () => addStep(id);
    return group;
};

/** Whether the ledge storage at the end of this step is the one that was there when it began */
const isStorageKept = () => {
    const [before, after] = [stateAt(current - 1, route.steps[current].picks).storage, stateAt(current).storage];
    return Boolean(before && after) && isSameSpot(before, after);
};

/**
 * While the route plays, a step is drawn twice: "before" the trip without what it brings,
 * and once "arrived" with what has just happened standing out.
 */
const drawMap = (moment) => {
    const isBefore = moment === "before";
    const last = pickup === null ? current ?? route.steps.length - 1 : current - 1;
    const state = !isBefore ? shownState()
        : stateAt(current - 1, pickup === null ? route.steps[current].picks : pickupsOf(current).slice(0, pickup).flat());
    const lines = document.createDocumentFragment();
    const seeds = document.createDocumentFragment();
    const passed = current ? passedBefore() : [];
    const isArrival = current !== null && pickup === null;
    for (let index = 1; index <= last; index++) if (index !== current && !passed.includes(index)) drawMove(index, lines);
    if (!isBefore) [...passed, ...(isArrival ? [current] : [])].forEach((index) => drawMove(index, lines, isArrival));
    if (pickup === EMPTY_PATH) drawMove(current, lines, true);
    else if (current && pickup !== null && route.steps[current].by === "walk") drawWalked(current, isBefore ? pickup : pickup + 1, lines);
    const picks = isBefore ? [] : shownPicks();
    picks.filter((pick) => pick.to && !(pick.type === "storage" && isThere(placeBefore(), pick))).forEach((pick) => drawPickup(pick, lines));
    state.towards.forEach((ends) => drawSeedDots(ends, seeds, picks.some(({ of, to }) => of === ends[0] && to === ends[1])));
    replaceLayer($("layer-route"), lines, moment);
    replaceLayer($("layer-seeds"), seeds, moment);

    const marks = document.createDocumentFragment();
    const isNewStorage = moment === "arrived" && (pickup === null
        ? hasEvent(route.steps[current], LEDGE_STORAGE) && !isStorageKept()
        : picks.some(({ type }) => type === "storage"));
    // After a ledgewarp that stays on a path, the storage it used stands for where you are, instead of the level
    const isOnPath = Boolean(current) && pickup === null && !isBefore && staysOnPath(current);
    const storage = isOnPath ? stateAt(current - 1, route.steps[current].picks).storage : state.storage;
    if (storage && current !== null) drawStorage(storage, marks, [
        isNewStorage && "just-taken", isOnPath && "current", isOnPath && moment === "arrived" && "just-landed",
    ].filter(Boolean));
    replaceLayer($("layer-marks"), marks, moment);

    const highlighted = isOnPath || isNotInsideYet() || (isBefore && !(current && wasInside())) ? null : shownPlace();
    const news = moment === "arrived" && pickup === null ? route.steps[current].actions : null;
    replacePlaces(PLACES.map((place) => drawPlace(place, state, highlighted, news)));
    $("map").setAttribute("class", [
        editing && "editing", current === null && "overview", areBarriersGone(isBefore) && "no-barriers", playing && "playing",
    ].filter(Boolean).join(" "));
};

/* ===== List, caption and status ===== */

const plateDots = (owned) => {
    const box = element("span", { class: "plates", title: owned.length ? `Plates: ${owned.join(", ")}` : "No plates yet" });
    box.append(...PLATES.map((plate) => element("span", { class: `plate ${plate}${owned.includes(plate) ? " owned" : ""}` })));
    return box;
};

const CONNECTORS = {
    onward: "M1 6 H13 M9.5 2.5 L13 6 L9.5 9.5",
    comingIn: "M13 6 H1 M4.5 2.5 L1 6 L4.5 9.5",
    andBack: "M1 9.1 H10 A2.75 2.75 0 0 0 10 3.6 H2 M4.75 0.85 L2 3.6 L4.75 6.35",
};

const connector = (shape) => {
    const arrow = svg("svg", { class: "connector", viewBox: "0 0 14 12", "aria-hidden": "true" });
    arrow.append(svg("path", { d: CONNECTORS[shape] }));
    return arrow;
};

const seedsPart = ({ count, of, to, shape = "onward" }) => element("span", { class: "seeds" },
    `${count ? `${count} ` : ""}${of}`, to && connector(shape), to);

const shapeOf = (pick, index) => isComingIn(pick, index) ? "comingIn" : isReturning(pick, index) ? "andBack" : "onward";

const pickPart = (pick, index) => {
    if (pick.type === "back") return element("span", { class: "back" }, icon("rotate-left"));
    if (pick.type === "storage") {
        const { of, to, choices } = pick;
        const where = isSameSpot(pick, choices[0]) ? [] : [of, connector("onward"), element("span", {}, to)]; // only when the route does not tell it
        return element("span", { class: "tag storage-part" }, ...where, element("span", {}, LEDGE_STORAGE));
    }
    return seedsPart({ ...pick, shape: shapeOf(pick, index) });
};

const actionPart = (action) => {
    switch (action.type) {
        case "heal": return element("span", { class: "heal", title: "Heal" }, icon("seedling"));
        case "boss": return element("span", { class: "boss", title: "Beat the boss" }, icon("skull"));
        case "skip":
        case "pass": return null;
        case "event": return element("span", { class: "tag" }, action.name);
        default: return element("span", { class: `plate owned ${action.type}`, title: `${action.type} plate` });
    }
};

const arrivalPart = (by) => element("span", { class: `arrival ${by}`, title: ARRIVALS[by].label }, by === "walk" ? null : icon(ARRIVALS[by].icon));

const drawArrival = (index, text, ...parts) => {
    const isCurrent = index === current && pickup === null;
    if (isPassing(index) && !editing) return element("div", { class: "row passing", title: text }, ...parts);
    return element("button", {
        type: "button",
        class: `row${isCurrent ? " current" : ""}${has(route.steps[index], "skip") ? " skipped" : ""}${isPassing(index) ? " passing" : ""}`,
        title: text,
        "aria-label": text,
        "aria-current": isCurrent ? "step" : false,
        onclick: () => select(index, null),
    }, ...parts);
};

/** All pickups on the way to a step share one row, and each of them is a stop of the slider */
const drawPickups = (index) => {
    const isCurrent = index === current && pickup !== null;
    if (!route.steps[index].picks.length) return !editing || !index || !canPickUp(index) ? null : element("button", {
        type: "button",
        class: `row empty-path${isCurrent ? " current" : ""}`,
        title: pathText(index),
        "aria-label": pathText(index),
        onclick: () => select(index, EMPTY_PATH),
    }, element("span", { class: "picks" }, icon("plus"), "path"));
    return element("div", { class: `row${isCurrent ? " current" : ""}` }, element("span", { class: "picks" },
        ...pickupsOf(index).map((picks, ofPickup) => {
            const isNow = isCurrent && ofPickup === pickup;
            const text = picks.map((pick) => pickText(pick, index)).join(", ");
            return element("button", {
                type: "button",
                class: `pickup${isNow ? " now" : ""}`,
                title: text,
                "aria-label": text,
                "aria-current": isNow ? "step" : false,
                onclick: () => select(index, ofPickup),
            }, ...picks.map((pick) => pickPart(pick, index)));
        })));
};

const drawRows = (index) => {
    const step = route.steps[index];
    const { kind, id } = PLACE[step.at];
    const label = { temple: "Temple", canyon: `Fight ${id[1]}` }[kind] ?? id;
    const text = [arrivalText(index), ...tagsOf(index), ...step.actions.map((action) => actionText(action, step))].join(", ");
    return [
        drawPickups(index),
        drawArrival(index, text,
            arrivalPart(index ? step.by : "walk"),
            element("strong", {}, label),
            element("span", { class: "what" },
                ...tagsOf(index).map((tag) => element("span", { class: "tag" }, tag)),
                ...step.actions.map(actionPart))),
    ].filter(Boolean);
};

/** Explains only the symbols this route uses */
const drawListLegend = () => {
    const { steps } = route;
    const picks = steps.flatMap(({ picks }, index) => picks.map((pick) => ({ ...pick, shape: pick.to && shapeOf(pick, index) })))
        .filter(({ type }) => type !== "storage");
    const seeds = (shape) => picks.some((pick) => pick.shape === shape) && seedsPart({ of: "XX", to: "YY", shape });

    const entries = [
        picks.some(({ type, to }) => type === "seeds" && !to) && [seedsPart({ of: "XX" }), "Seeds inside XX"],
        [seeds("onward"), "Seeds towards YY"],
        [seeds("comingIn"), "Coming from YY"],
        [seeds("andBack"), "To YY and back"],
        picks.some(({ type }) => type === "back") && [pickPart({ type: "back" }), "Die to get back"],
        ...WARPS.filter((by) => steps.some((step, index) => index && step.by === by))
            .map((by) => [arrivalPart(by), ARRIVALS[by].label]),
        steps.some((_, index) => isPassing(index)) && [element("span", { class: "passing" }, "XX"), "Just passing"],
        steps.some((step) => has(step, "heal")) && [actionPart({ type: "heal" }), "Heal"],
        steps.some((step) => has(step, "boss")) && [actionPart({ type: "boss" }), "Beat the boss"],
        steps.some((step) => PLATES.some((plate) => has(step, plate))) && [element("span", { class: "plate any" }), "Get a plate"],
    ].filter((entry) => entry && entry[0]);
    $("list-legend").replaceChildren(...entries.map(([symbol, text]) => element("span", {}, element("span", { class: "symbol" }, symbol), text)));
};

const drawList = () => {
    const list = $("route-list");
    drawListLegend();
    if (isEmpty() && !editing) {
        list.replaceChildren(element("li", { class: "empty" }, "This route is empty. Press Edit to start one."));
        return;
    }
    list.replaceChildren(...stretches().map((indexes) => element("li", { class: "stretch" },
        plateDots(stateAt(indexes[0] - 1).plates),
        element("div", { class: "rows" }, ...indexes.flatMap(drawRows)),
    )));
};

const listTop = () => $("route-list").firstElementChild?.getBoundingClientRect().top;

/** The rows stay where they were on the screen, also when the editor above them grows. The current one is always in view */
const scrollList = (oldTop) => {
    const scroller = $(editing ? "list-scroll" : "route-list");
    if (oldTop !== undefined) scroller.scrollTop += listTop() - oldTop;
    const row = scroller.querySelector(".current")?.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    if (!row) return;
    const margin = editing ? row.height : (box.height - row.height) / 2; // in the middle, or as near as possible to where you clicked
    if (row.top < box.top) scroller.scrollTop += row.top - box.top - margin;
    else if (row.bottom > box.bottom) scroller.scrollTop += row.bottom - box.bottom + margin;
};

const drawCaption = () => {
    const caption = $("caption");
    if (current === null) {
        const count = (by) => route.steps.filter((step, index) => index && step.by === by).length;
        const { healed } = stateAt(route.steps.length - 1);
        const parts = [
            `${plural(healed.length, "level")} healed`,
            ...WARPS.map((by) => count(by) && plural(count(by), ARRIVALS[by].label.toLowerCase())),
        ].filter(Boolean);
        caption.textContent = !isEmpty() ? parts.join(", ") : "";
        return;
    }
    const step = route.steps[current];
    const number = `${stopIndex() + 1}/${allStops().length}  `;
    const lines = [];
    if (pickup === EMPTY_PATH) lines.push(element("div", {}, pathText(current)));
    else if (pickup === null) {
        const what = [...tagsOf(current), ...step.actions.map((action) => actionText(action, step))].join(" · ");
        lines.push(element("div", {}, number, arrivalText(current)));
        if (what) lines.push(element("div", { class: "what" }, what));
    } else {
        const picks = shownPicks();
        const text = picks[0].type === "seeds" ? `seeds in ${PLACE[shownPlace()].name}` : pickText(picks[0], current);
        lines.push(element("div", {}, number, capitalise(text)));
        lines.push(element("div", { class: "pickup" }, ...picks.filter(({ type }) => type !== "storage").map((pick) => pickPart(pick, current))));
    }
    caption.replaceChildren(...lines);
};

/** How many seeds you have, which only means something once every pickup has a number */
const drawStatus = () => {
    const { seeds, bosses } = shownState();
    const total = seeds.reduce((sum, count) => sum + count, 0) + bosses.length * SEEDS_PER_BOSS;
    $("status").textContent = seeds.length && seeds.every(Boolean) ? `${total} seeds` : "";
};

const drawHeader = () => {
    $("route-title").textContent = route.title ?? "";
    $("route-title").hidden = editing;
    ["route-fields", "undo-button", "clear-button"].forEach((id) => { $(id).hidden = !editing; });
    $("undo-button").disabled = !undoStack.length;
    const field = $("name-field");
    if (field.value.trim() !== (route.title ?? "")) field.value = route.title ?? ""; // not while you type a space
    document.querySelectorAll("#start-plates button").forEach((button, index) => {
        button.setAttribute("aria-pressed", String(route.startPlates.includes(PLATES[index])));
    });
    document.title = route.title ? `${route.title} - PoP 2008 Routes` : "PoP 2008 Routes";
};

/* ===== Editor ===== */

const isLevel = (id) => PLACE[id].kind === "level";

/** Where the path to a step leads through, from the place before it */
const pathPlaces = (index) => {
    const [from, { at, by }] = [route.steps[index - 1].at, route.steps[index]];
    return [from, ...(by === "walk" ? walk(from, at).map(({ to }) => to) : [])].filter((id) => PLACE[id]);
};

/** Seeds and ledge storages are only in levels, so a path without any can stay empty */
const canPickUp = (index) => pathPlaces(index).some(isLevel);

const pathText = (index) => `Path from ${PLACE[route.steps[index - 1].at].name} to ${PLACE[route.steps[index].at].name}`;

const remember = () => undoStack.push({ code: encode(route), current, pickup });

/** An edit changes what is selected by itself. After it, the nearest pickup of the path stays selected */
const change = (edit) => {
    stop();
    remember();
    edit();
    route.steps.forEach((step, index) => { if (step.by === "elikawalk" && !canElikawalk(index)) step.by = "walk"; });
    if (!current) pickup = null;
    else if (pickup !== null) pickup = Math.min(Math.max(pickup, 0), pickupsOf(current).length - 1);
    if (pickup === EMPTY_PATH && !canPickUp(current)) pickup = null;
    draw();
};

/** Handlers of a field that changes the route while you type. Undo takes back all you typed at once */
const typing = (edit) => {
    let isNew = true;
    return {
        onfocus: () => { isNew = true; },
        oninput: ({ target }) => {
            stop();
            if (isNew) remember();
            isNew = false;
            edit(target.value.trim());
            drawMap();
            drawAround({ isTyping: true });
        },
    };
};

const undo = () => {
    const last = undoStack.pop();
    if (!last) return;
    stop();
    route = decode(last.code);
    ({ current, pickup } = last);
    draw();
};

/** Until a place on the map is chosen, or with null, nothing else on the page can be used */
const startAdding = (where) => {
    stop();
    adding = where;
    draw();
    if (adding) $("map").scrollIntoView({ block: "nearest", behavior: "smooth" });
};

/** Puts a place right above or below what is selected. That splits the path it is on */
const addStep = (id) => {
    const isBelow = adding === "below";
    const at = current + Number(pickup === null && isBelow);
    adding = null;
    change(() => {
        const pickups = route.steps[at] ? pickupsOf(at) : [];
        const before = at > current ? 0 : pickup === null ? pickups.length : Math.max(0, pickup + Number(isBelow));
        const next = route.steps[at];
        // You only come back to the same place without leaving it by fast travelling to it
        const by = route.steps[at - 1].at === id ? "fast" : "walk";
        if (next?.at === id && next.by === "walk") next.by = "fast";
        if (next) next.picks = pickups.slice(before).flat();
        route.steps.splice(at, 0, { at: id, by, picks: pickups.slice(0, before).flat(), actions: [] });
        [current, pickup] = [at, null];
    });
};

/** Doing something at a place means that you do not just pass it */
const addAction = (action) => change(() => {
    const step = route.steps[current];
    step.actions = [...step.actions.filter(({ type }) => type !== "pass"), action];
});

/** Changes places with the one before or after it. What is on the paths stays where it is */
const moveLevel = (by) => change(() => {
    const { steps } = route;
    const other = current + by;
    [steps[current], steps[other]] = [steps[other], steps[current]];
    [steps[current].picks, steps[other].picks] = [steps[other].picks, steps[current].picks];
    current = other;
});

/** Moves along the path, and then past the level at its end */
const movePickup = (by) => change(() => {
    const pickups = pickupsOf(current);
    const [moved] = pickups.splice(pickup, 1);
    const target = pickup + by;
    if (target >= 0 && target <= pickups.length) {
        pickups.splice(target, 0, moved);
        route.steps[current].picks = pickups.flat();
        pickup = target;
        return;
    }
    route.steps[current].picks = pickups.flat();
    current += by;
    const others = pickupsOf(current);
    pickup = by > 0 ? 0 : others.length;
    others.splice(pickup, 0, moved);
    route.steps[current].picks = others.flat();
});

const canMove = (by) => {
    if (current === null) return false;
    const isLast = current === route.steps.length - 1;
    if (pickup === null) return by < 0 ? current > 1 : !isLast;
    return pickup >= 0 && (by < 0 ? pickup > 0 || current > 1 : pickup < pickupsOf(current).length - 1 || !isLast);
};

const deleteSelected = () => change(() => {
    if (pickup !== null) {
        route.steps[current].picks = pickupsOf(current).filter((_, index) => index !== pickup).flat();
        return;
    }
    const [{ picks }] = route.steps.splice(current, 1);
    const next = route.steps[current];
    if (next) next.picks = [...picks, ...next.picks]; // the path now leads on to the next place
    current--;
});

const group = (label, ...children) => element("div", { class: "group" }, element("span", { class: "label" }, label), ...children);
const button = (label, onclick, attributes = {}) => element("button", { type: "button", onclick, ...attributes }, ...[label].flat());
const removeButton = (text, remove) => button([text, icon("xmark")], () => change(remove));

/** Where seeds can be on the way to a step, in groups. Seeds towards a level are on the half of a way that is next to their own level */
const seedSpots = (index, isFirst) => {
    const { at, by } = route.steps[index];
    const from = route.steps[index - 1].at;
    const ways = by === "walk" ? walk(from, at) : [];
    const places = [from, ...ways.map(({ to }) => to)];
    const beside = (id, way) => pathsFrom(id).filter(({ to }) => walk(id, to)[0].way === way);

    const wayIn = pathsFrom(from).filter((spot) => isFirst && isAfterElikawalk(spot, index, [])).map((spot) => ({ ...spot, isAhead: true }));
    const onTheWay = [...wayIn, ...ways.flatMap(({ way, to }, leg) => [...beside(places[leg], way).map((spot) => ({ ...spot, isAhead: true })), ...beside(to, way)])];
    // What is inside the level you get to comes after you arrive there
    const inside = (ways.length ? places.slice(0, -1) : places).filter((id) => pathsFrom(id).length).map((of) => ({ of }));
    const detours = pathsFrom(from).filter(({ to }) => !onTheWay.some((spot) => spot.of === from && spot.to === to));
    return { "On the way": onTheWay, "Inside": inside, [ways.length ? "Detour" : "Towards another level"]: detours };
};

/** Where the seeds on a path are, and how many */
const seedFields = (pick) => {
    const groups = Object.entries(seedSpots(current, pick === route.steps[current].picks[0]));
    // The route may have changed since these seeds were added
    if (!groups.some(([, spots]) => spots.some((spot) => isSameSpot(spot, pick)))) groups.push(["Not on this path", [pick]]);
    const all = groups.flatMap(([, spots]) => spots);
    const done = picksBefore(pick, route.steps[current]);
    const spotText = (spot) => !spot.to ? spot.of : isOnWayIn(spot, current, done) ? `${spot.of} ← ${spot.to}` : `${spot.of} → ${spot.to}`;
    const where = element("select", {
        "aria-label": "Where the seeds are",
        onchange: ({ target }) => change(() => {
            const { of, to } = all[target.value];
            pick.of = of;
            if (to) pick.to = to;
            else delete pick.to;
        }),
    }, ...groups.filter(([, spots]) => spots.length).map(([label, spots]) => element("optgroup", { label },
        ...spots.map((spot) => element("option", { value: all.indexOf(spot), selected: isSameSpot(spot, pick) }, spotText(spot))))));

    const count = element("input", {
        class: "count", type: "number", min: 1, max: MAX_SEEDS, value: pick.count, placeholder: "How many", "aria-label": "Number of seeds, can be empty",
        ...typing((text) => {
            const number = Math.round(Number(text));
            if (number > 0) pick.count = Math.min(number, MAX_SEEDS);
            else delete pick.count;
        }),
        onchange: ({ target }) => { target.value = pick.count ?? ""; },
    });
    return group("Seeds (leave the number empty if you don't know it)", count, where);
};

/** What you can change when a path is selected, or something on it */
const storageField = (pick) => {
    const { choices } = pick;
    return group("Where you set it up", element("select", {
        "aria-label": "Where the ledge storage is",
        onchange: ({ target }) => change(() => {
            if (target.value === "0") delete pick.towards; // follows the route
            else pick.towards = choices[target.value].to;
        }),
    }, ...choices.map((spot, index) => element("option", { value: index, selected: isSameSpot(spot, pick) },
        spot.to ? `${spot.of} → ${spot.to}` : `inside ${spot.of}`))));
};

const pathControls = () => {
    const step = route.steps[current];
    const [pick, ...deaths] = shownPicks();
    const spots = Object.values(seedSpots(current, !step.picks.length)).flat();

    const add = (added) => change(() => {
        step.picks.splice(pickupsOf(current).slice(0, pickup + 1).flat().length, 0, added);
        if (added.type !== "back") pickup++;
    });
    /** Starts with seeds further along the way, then those inside the level */
    const addSeeds = () => {
        const free = spots.filter((spot) => !step.picks.some((other) => other.type === "seeds" && isSameSpot(other, spot)));
        const { of, to } = free.find(({ isAhead }) => isAhead) ?? free.find((spot) => !spot.to) ?? free[0] ?? spots[0];
        add({ type: "seeds", of, ...(to && { to }) });
    };
    return [
        pick?.type === "seeds" && seedFields(pick),
        pick?.type === "storage" && pick.choices.length > 1 && storageField(pick),
        canPickUp(current) && group(pick ? "Add after it" : "Add to this path",
            button("Seeds", addSeeds, { disabled: !spots.length }),
            button(LEDGE_STORAGE, () => add({ type: "storage" }), { disabled: pick?.type === "storage" }),
            button("Die to get back", () => add({ type: "back" }), { disabled: deaths.length > 0 || pick?.type === "back" })),
        deaths.length > 0 && group("Click to remove", removeButton("die to get back", () => { step.picks = step.picks.filter((other) => !deaths.includes(other)); })),
    ];
};

const actionButtons = (step) => {
    const { kind, boss } = PLACE[step.at];
    const add = (type, label) => button(label, () => addAction({ type }), { disabled: has(step, type) });
    const event = (name, isDone = hasEvent(step, name)) => button(name, () => addAction({ type: "event", name }), { disabled: isDone });
    const ledgeStorage = event(LEDGE_STORAGE);
    const walksOn = (route.steps[current + 1]?.by ?? "walk") === "walk";
    const pass = button("Just passing", () => addAction({ type: "pass" }), {
        disabled: !current || step.by !== "walk" || !walksOn || step.actions.length > 0,
        title: "Only shows which way you walk",
    });
    if (kind === "spawn") return [];
    if (kind === "canyon") {
        const barrierSkip = step.at === "F3" ? [event(BARRIER_SKIP, hasEvent(step, BARRIER_SKIP) || skipsBarrier(current))] : [];
        return [add("skip", "Skip this fight"), ...barrierSkip, ledgeStorage];
    }
    if (kind === "level") return [add("heal", "Heal"), ledgeStorage, pass];
    if (kind === "boss") return [add("boss", `Beat the ${boss}`), ledgeStorage];
    return [
        ...PLATES.map((plate) => add(plate, [element("span", { class: `plate owned ${plate}` }), plate])),
        ...TEMPLE_EVENTS.map((name) => event(name)),
        ledgeStorage,
        pass,
    ];
};

const levelControls = () => {
    const step = route.steps[current];
    const ways = Object.entries(ARRIVALS).filter(([by]) => by !== "elikawalk" || canElikawalk(current));
    const actions = actionButtons(step);
    // With a level as the next place, the walk there is the barrier skip
    const removable = step.actions.filter(({ name }) => name !== BARRIER_SKIP || !skipsBarrier(current));
    return [
        current > 0 && group("How you get there", ...ways.map(([by, { label }]) =>
            button(label, () => change(() => { step.by = by; }), { "aria-pressed": String(step.by === by) }))),
        actions.length > 0 && group("What you do there", ...actions),
        removable.length > 0 && group("Click to remove", ...removable.map((action) =>
            removeButton(actionText(action, step), () => { step.actions = step.actions.filter((other) => other !== action); }))),
    ];
};

const stepControls = () => {
    const move = pickup === null ? moveLevel : movePickup;
    return element("div", { class: "group" }, ...(adding
        ? [element("span", {}, `Click a place on the map to add it ${adding}`), button("Cancel", () => startAdding(null))]
        : [
            button("Add below", () => startAdding("below")),
            ...(current === 0 ? [] : [
                button("Add above", () => startAdding("above")),
                button("Move earlier", () => move(-1), { disabled: !canMove(-1) }),
                button("Move later", () => move(1), { disabled: !canMove(1) }),
                button("Delete step", deleteSelected, { disabled: pickup === EMPTY_PATH }),
            ]),
        ]));
};

const selectedText = () => {
    if (pickup === null) return PLACE[route.steps[current].at].name;
    const [pick] = shownPicks();
    return pick?.type === "storage" ? pickText(pick, current) : pathText(current);
};

const drawEditor = () => {
    const editor = $("editor");
    editor.hidden = !editing;
    if (!editing) return;

    if (current === null) {
        editor.replaceChildren(element("p", { class: "hint" }, "Click a level or a path in the list to change it, or to add a place above or below it."));
        return;
    }
    const isPath = pickup !== null;
    const controls = (isPath ? pathControls() : levelControls()).filter(Boolean);
    controls.forEach((control) => { control.inert = Boolean(adding); });
    editor.replaceChildren(
        element("strong", {}, capitalise(selectedText())),
        stepControls(),
        ...controls,
    );
};

/* ===== Links ===== */

const link = (withStep) => {
    const code = encode(route);
    const url = new URL(location.pathname, location.origin);
    if (code) url.searchParams.set("route", code);
    if (withStep && current !== null && stopIndex() > 0) url.searchParams.set("step", stopIndex() + 1); // a route opens at the first step
    return url.href;
};

const openLink = () => {
    const parameters = new URLSearchParams(location.search);
    const code = parameters.get("route");
    if (!code) {
        editing = true;
        current = 0;
        return;
    }
    route = decode(code);
    const step = Number(parameters.get("step"));
    goTo(step > 0 ? step - 1 : 0);
};

/* ===== Page ===== */

const drawSlider = () => {
    const slider = $("step-slider");
    slider.max = Math.max(0, allStops().length - 1);
    slider.step = playing ? "any" : 1; // glides between the stops while the route plays
    slider.value = current === null ? slider.max : stopIndex();
    slider.disabled = isEmpty();
};

const drawAround = ({ isTyping = false } = {}) => {
    const oldTop = listTop();
    document.body.classList.toggle("editing", editing);
    document.body.classList.toggle("adding", Boolean(adding));
    document.querySelectorAll(".route-header, .map-column .panel, #route-list").forEach((part) => { part.inert = Boolean(adding); });
    drawHeader();
    drawList();
    drawCaption();
    drawStatus();
    if (!isTyping) drawEditor(); // or the field you type in would be replaced
    scrollList(oldTop);

    drawSlider();
    // The rare ways to travel are only explained when the route uses them
    document.querySelectorAll(".legend [data-by]").forEach((entry) => {
        entry.hidden = !route.steps.some(({ by }) => by === entry.dataset.by);
    });
    $("storage-legend").hidden = !route.steps.some((step) => hasEvent(step, LEDGE_STORAGE) || step.picks.some(({ type }) => type === "storage"));
    $("overview-button").setAttribute("aria-pressed", String(current === null));
    $("edit-button").setAttribute("aria-pressed", String(editing));
    history.replaceState(null, "", link(true));
};

const draw = () => {
    placeStorages();
    drawMap();
    drawAround();
};

const show = (index) => {
    stop();
    goTo(index);
    draw();
};

const select = (step, ofPickup) => {
    stop();
    [current, pickup] = [step, ofPickup];
    draw();
};

/** The stop after this one */
const nextIndex = () => stopIndex() + (isBetweenStops() ? 0 : 1);

const step = (by) => {
    const last = allStops().length - 1;
    if (last >= 0) show(current === null ? (by > 0 ? 0 : last) : Math.min(last, Math.max(0, by > 0 ? nextIndex() : stopIndex() - 1)));
};

/* ===== Playing the route ===== */

/** Speeds up at the start and slows down at the end, but not where a trip carries on from or into another one */
const ease = (progress, { carriesOn = false, goesOn = false }) => {
    if (carriesOn && goesOn) return progress;
    if (carriesOn) return progress * (2 - progress);
    return goesOn ? progress * progress : progress * progress * (3 - 2 * progress);
};

/** Everything the traveller passes, as points with their distance from the start. Without any, it stays at a place */
const makeTrip = (place) => {
    const points = [];
    const trip = {
        length: 0,
        go({ x, y }) {
            const last = points.at(-1);
            if (last) trip.length += Math.hypot(x - last.x, y - last.y);
            points.push({ x, y, at: trip.length });
        },
        /** Follows a line between two spots on it. Returns where that part starts and ends in the trip */
        follow(line, start, end) {
            const count = Math.max(1, Math.ceil(Math.abs(end - start) / 2));
            trip.go(line.getPointAtLength(start));
            const from = trip.length;
            for (let index = 1; index <= count; index++) trip.go(line.getPointAtLength(start + (end - start) * index / count));
            return { from, to: trip.length };
        },
        pointAt(distance) {
            if (!points.length) return place;
            const next = points.findIndex(({ at }) => at >= distance);
            if (next <= 0) return points.at(next);
            const [a, b] = [points[next - 1], points[next]];
            const share = (distance - a.at) / (b.at - a.at || 1);
            return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
        },
    };
    return trip;
};

/** Follows the ways of a walk. Returns for each way how much of it is behind you at a distance */
const followWalk = (trip, legs, { at, towards, spot }, from = at, stop = null) => {
    const path = towards && seedsPath(at, towards);
    const onLeg = path ? legs.findIndex(({ way, back }) => way === path.way && back === path.back) : -1;
    const first = onLeg >= 0 ? onLeg : at === from ? 0 : legs.findIndex(({ to }) => to === at) + 1;
    const leftAt = path && (spot ?? path.end);
    if (path && onLeg < 0) trip.follow(path.line, leftAt, (!legs.length && stop) || (path.back ? path.length : 0)); // back into the level first
    if (onLeg < 0 && at !== from && !legs.some(({ to }) => to === at)) walk(at, from).forEach(({ way, back }) => { // and back to where the walk starts
        const line = wayPaths.get(way);
        const length = line.getTotalLength();
        trip.follow(line, back ? length : 0, back ? 0 : length);
    });
    return legs.map(({ way, back }, index) => {
        if (index < first) return () => 1;
        const line = wayPaths.get(way);
        const length = line.getTotalLength();
        const [start, end] = back ? [length, 0] : [0, length];
        const begin = index === onLeg ? leftAt : start;
        const finish = index === legs.length - 1 ? stop ?? end : end;
        const { from, to } = trip.follow(line, begin, finish);
        const [before, after] = [begin, finish].map((spot) => Math.abs(spot - start) / length);
        return (distance) => before + (after - before) * clamp((distance - from) / (to - from || 1), 0, 1);
    });
};

/** It only shows once it has been moved somewhere */
const addTraveller = (by) => {
    const traveller = svg("circle", { class: `traveller ${by}`, r: 4 });
    return ({ x, y }) => {
        if (!traveller.isConnected) $("layer-seeds").append(traveller);
        traveller.setAttribute("cx", x);
        traveller.setAttribute("cy", y);
        return traveller;
    };
};

const tripTime = (length, least = 350) => length < 1 ? 0 : clamp(length * 9, least, 1800);

/** A walk into a level ends just inside its bubble, so that it lights up as soon as you reach it */
const justInside = ({ way, back }) => {
    const { length, start, end } = visiblePart(way);
    return back ? Math.max(0, start - 5) : Math.min(length, end + 5);
};

const lightUp = (id) => $("layer-places").children[PLACES.findIndex((place) => place.id === id)].classList.add("current");


/** Seeds all around a place that fly into it: the ones inside a level, or the ones for beating a boss */
const flyIn = ({ x, y, r }) => {
    const dots = Array.from({ length: 10 }, (_, index) => ({
        angle: index * Math.PI / 5,
        dot: svg("circle", { class: "seed-dot now waiting", r: 2.2 }),
    }));
    $("layer-seeds").append(...dots.map(({ dot }) => dot));
    return {
        duration: 600,
        frame: (progress) => dots.forEach(({ angle, dot }) => {
            const reach = r + 13 * (1 - progress * progress) - 3;
            dot.classList.remove("waiting");
            dot.setAttribute("cx", x + reach * Math.cos(angle + progress));
            dot.setAttribute("cy", y + reach * Math.sin(angle + progress));
        }),
    };
};

/** A ledgewarp lights the ledge storage up when it lands on it, and uses it up unless it is kept. Only then it goes on */
const landOnStorage = () => {
    const diamond = $("layer-marks").querySelector(".storage:not(.fading)");
    if (route.steps[current].by !== "warp" || !diamond || staysOnPath(current)) return [];
    const isKept = isStorageKept();
    return [
        { duration: 300, frame: () => diamond.classList.add("current", "just-landed") },
        {
            duration: 200,
            frame: (progress) => {
                if (isKept) diamond.classList.remove("current", "just-landed");
                else diamond.style.opacity = 1 - progress;
            },
        },
    ];
};

const arrivalPhases = () => {
    const step = route.steps[current];
    const walked = [...passedBefore(), current];
    const lines = walked.flatMap((index) => drawMove(index, $("layer-route"), true));
    if (!lines.length) return [];
    const moveTo = addTraveller(step.by);

    if (step.by !== "walk") {
        const landing = !staysOnPath(current) && landingPath(current);
        const walksOn = step.by === "elikawalk" && Boolean(landingPath(current)); // without a stop where it ends
        const wayIn = landing && lines.at(-1);
        const walkIn = landing && {
            duration: tripTime(Math.abs(landing.bubble - landing.end), 150),
            frame: (progress) => {
                const at = landing.end + (landing.bubble - landing.end) * ease(progress, { carriesOn: walksOn });
                revealPart(wayIn, landing.end / landing.length, at / landing.length);
                moveTo(pointOn(landing.line, at)).classList.remove(step.by);
            },
        };
        const [line] = lines;
        if (line === wayIn) return [...landOnStorage(), walkIn];
        if (wayIn) revealPart(wayIn, 0, 0);
        const length = line.getTotalLength();
        line.classList.add("drawing");
        return [{
            duration: step.by === "airwalk" ? tripTime(length) : clamp(length * 3, 450, 800),
            frame: (progress) => {
                const distance = length * ease(progress, { goesOn: walksOn });
                const dashes = [];
                for (let at = 0; at < distance; at += DASH[0] + DASH[1]) dashes.push(Math.min(DASH[0], distance - at), DASH[1]);
                dashes[dashes.length - 1] = length * 2; // nothing after the last dash
                line.style.visibility = distance ? "" : "hidden";
                line.style.strokeDasharray = dashes.join(" ");
                moveTo(line.getPointAtLength(distance));
            },
        }, ...landOnStorage(), walkIn].filter(Boolean);
    }

    const legs = waysTo(walked);
    const trip = makeTrip(PLACE[step.at]);
    const place = placeBefore();
    const behind = followWalk(trip, legs, place, route.steps[walked[0] - 1].at, edgeStop(current)?.at ?? justInside(legs.at(-1)));
    const carriesOn = Boolean(place.towards || place.enters) && !place.rests;
    const shares = walked.flatMap((index) => walkedShares(index, null));
    return [{
        duration: tripTime(trip.length, 150),
        frame: (progress) => {
            const distance = trip.length * ease(progress, { carriesOn });
            lines.forEach((line, index) => reveal(line, Math.max(behind[index](distance), shares[index]), legs[index].back, shares[index]));
            moveTo(trip.pointAt(distance));
        },
    }];
};

/** Whether you walk on towards the next level after the pickup on screen, without stopping */
const goesOnWalking = () => {
    const [next] = pickupsOf(current)[pickup + 1] ?? [];
    const [{ type, of, to }] = shownPicks();
    if (type === "storage" || (next && isThere({ at: of, towards: to }, next))) return false;
    const step = route.steps[current];
    const { towards, enters } = placeBefore(current, pickup + 1);
    return Boolean(towards || enters) && (Boolean(next) || step.by === "walk");
};

const pickupPhases = () => {
    const [pick, ...deaths] = shownPicks();
    const place = placeBefore();
    const trip = makeTrip(PLACE[pick.of ?? place.at]);
    const pace = { carriesOn: Boolean(place.towards || place.enters) && !place.rests, goesOn: goesOnWalking() };
    const phases = [];
    let moveTo;

    const path = pick.to && seedsPath(pick.of, pick.to);
    const passed = passedBefore();
    const isIn = isComingIn(pick, current);
    const edgeIn = isIn ? justInside({ way: path.way, back: !path.back }) : null;
    let showWalk = () => {};
    const drawWalk = (legs, from) => {
        const behind = followWalk(trip, legs, place, from, edgeIn);
        const onward = route.steps[current].by === "walk" ? waysTo([...passed, current]) : waysTo(passed);
        const lines = legs.map(({ way, back }) => onward.some((leg) => leg.way === way && leg.back === back)
            && svg("path", { class: "move walk part", d: way.d, pathLength: 1 }));
        showWalk = (distance) => lines.forEach((line, leg) => line && reveal(line, behind[leg](distance), legs[leg].back));
        showWalk(0);
        $("layer-route").prepend(...lines.filter(Boolean));
    };
    if (isThere(place, pick) && !isIn) {
        trip.go(pointOn(path.line, path.end));
        moveTo = addTraveller("walk");
        moveTo(trip.pointAt(0));
    } else if (pick.type !== "back" && passed.length) {
        drawWalk([...waysTo(passed), ...walk(route.steps[current - 1].at, pick.of)], route.steps[passed[0] - 1].at);
    } else if (pick.type !== "back" && (place.at !== pick.of || place.towards)) drawWalk(walk(place.at, pick.of));
    if (moveTo) { /* nothing to walk */ } else if (path) {
        const line = drawPickup(pick, $("layer-route"));
        const dots = pick.type === "seeds" ? drawSeedDots([pick.of, pick.to, walkedInFrom(pick, current)], $("layer-seeds"), true) : [];
        const { length, back, start } = path;
        const end = walkedInFrom(pick, current) ?? path.end;
        const begin = isIn ? edgeIn : back ? length : 0; // on the way in, the walk there has just gone over them
        const whole = Math.abs(end - begin);
        const along = isIn ? { from: trip.length - whole, to: trip.length } : trip.follow(path.line, begin, end);
        const reached = (at) => isIn ? along.to - Math.abs(start - begin) - at : along.from + Math.abs(start - begin) + at;
        if (isReturning(pick, current)) trip.follow(path.line, end, begin);
        moveTo = addTraveller("walk");
        phases.push({
            duration: tripTime(trip.length),
            frame: (progress) => {
                const distance = trip.length * ease(progress, pace);
                const share = clamp((distance - along.from) / (whole || 1), 0, 1);
                const [from, to] = isIn ? [end, begin] : [begin, end];
                revealPart(line, from / length, (from + (to - from) * share) / length);
                dots.forEach(({ at, dot }) => dot.classList.toggle("waiting", reached(at) > distance));
                showWalk(distance);
                if (!isIn && distance >= along.from - PLACE[pick.of].r) lightUp(pick.of);
                moveTo(trip.pointAt(distance));
            },
        });
    } else if (pick.type !== "back") {
        moveTo = addTraveller("walk");
        phases.push({
            duration: tripTime(trip.length),
            frame: (progress) => {
                const distance = trip.length * ease(progress, { carriesOn: pace.carriesOn });
                showWalk(distance);
                if (distance >= trip.length - PLACE[pick.of].r) lightUp(pick.of);
                moveTo(trip.pointAt(distance));
            },
        });
        if (pick.type === "seeds") phases.push(flyIn(PLACE[pick.of]));
    }

    if (deaths.length || pick.type === "back") {
        moveTo ??= addTraveller("walk");
        phases.push({
            duration: 450,
            frame: (progress) => {
                const traveller = moveTo(trip.pointAt(trip.length));
                traveller.classList.add("die");
                traveller.setAttribute("r", 4 + 7 * progress);
                traveller.style.opacity = 1 - progress;
            },
        });
    }
    return phases;
};

const runPhases = (phases, onProgress, done) => {
    const total = phases.reduce((sum, { duration }) => sum + duration, 0);
    let index = 0;
    let start = null;
    let begin = null;
    const tick = (time) => {
        start ??= time;
        begin ??= time;
        onProgress(total ? clamp((time - begin) / total, 0, 1) : 1);
        while (index < phases.length) {
            const { duration, frame } = phases[index];
            const progress = duration ? clamp((time - start) / duration, 0, 1) : 1;
            frame?.(progress);
            if (progress < 1) {
                frameRequest = requestAnimationFrame(tick);
                return;
            }
            start += duration;
            index++;
        }
        done();
    };
    frameRequest = requestAnimationFrame(tick);
};

/** Travels to the stop on screen, then waits long enough to read what happens there. Pressing Play asks for motion, so it always moves */
const playStop = (done) => {
    drawMap("before");
    drawAround();
    const travel = !current ? [] : pickup === null ? arrivalPhases() : pickupPhases();
    if (pickup === null && has(route.steps[current], "boss")) {
        const { at } = route.steps[current];
        travel.push({ duration: 0, frame: () => lightUp(at) }, flyIn(PLACE[at]));
    }
    const wait = pickup === null ? Math.min(1500, 300 + 250 * route.steps[current].actions.length)
        : shownPicks()[0].type === "storage" ? 600 : 120;
    const isOnTheMove = pickup !== null ? goesOnWalking() : current > 0 && route.steps[current].by === "elikawalk" && staysOnPath(current);
    const rest = isOnTheMove ? [] : [
        { duration: 0, frame: () => drawMap("arrived") },
        { duration: wait },
    ];
    travel[0]?.frame(0); // so that nothing of the trip shows too early
    const index = stopIndex();
    const moveSlider = (progress) => { $("step-slider").value = Math.max(0, index - 1 + progress); };
    moveSlider(0);
    runPhases([...travel, ...rest], moveSlider, done);
};

const showPlaying = (isPlaying) => {
    playing = isPlaying;
    $("play-button").replaceChildren(icon(playing ? "pause" : "play"));
    $("play-button").title = playing ? "Pause" : "Play";
};

const stop = () => {
    cancelAnimationFrame(frameRequest);
    showPlaying(false);
    drawSlider();
};

const play = () => {
    if (playing) {
        drawMap(); // finishes the step on screen
        return stop();
    }
    if (isEmpty()) return;
    const last = allStops().length - 1;
    let next = current === null || nextIndex() > last ? 0 : nextIndex();
    const advance = () => {
        if (next > last) return stop();
        goTo(next++);
        playStop(advance);
    };
    showPlaying(true);
    advance();
};

$("previous-button").onclick = () => step(-1);
$("next-button").onclick = () => step(1);
$("play-button").onclick = play;
$("overview-button").onclick = () => show(null);
$("step-slider").oninput = ({ target }) => show(Math.round(target.value));
$("edit-button").onclick = () => {
    stop();
    if (editing && isBetweenStops()) goTo(stopIndex());
    editing = !editing;
    if (editing && isEmpty()) current = 0;
    draw();
};
$("undo-button").onclick = undo;
$("clear-button").onclick = () => change(() => { route = emptyRoute(); current = 0; });
Object.assign($("name-field"), typing((text) => { route.title = text || undefined; }));
$("start-plates").append(...PLATES.map((plate) => button([element("span", { class: `plate owned ${plate}` }), plate], () => change(() => {
    route.startPlates = PLATES.filter((other) => (other === plate) !== route.startPlates.includes(other));
}))));
$("copy-button").onclick = async () => {
    let message = "Copied";
    try {
        await navigator.clipboard.writeText(link(false));
    } catch {
        message = "Copy it from the address bar";
    }
    $("copy-label").textContent = message;
    setTimeout(() => { $("copy-label").textContent = "Copy link"; }, 2000);
};
document.addEventListener("keydown", (event) => {
    if (adding) {
        if (event.key === "Escape") startAdding(null);
        return;
    }
    if (event.target.matches("input:not(#step-slider), select") || event.ctrlKey || event.altKey || event.metaKey) return;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault(); // the slider would also move by itself
    step(by);
});

drawWays();
let problem = null;
try {
    openLink();
} catch (error) {
    problem = error.message;
}
draw();
if (problem) $("caption").textContent = problem;
