import { BARRIERS, ELIKAWALK, PLACE, PLACES, RINGS, RING_RADIUS, WAYS, neighbours, walk } from "./map.js";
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
const SEED_DOT_SPACING = 5.5;
const EDGE_GAP = 3; // between the outer edge of a level and a walk that ends there
const SKIP_GAP = 12; // the same for the second fight, when an Elikawalk starts before it
const SEEDS_PER_BOSS = 25;
const DASH = [5, 4]; // of the teleport lines, the same as in style.css

const $ = (id) => document.getElementById(id);

const emptyRoute = () => ({ startPlates: [], steps: [] });
let route = emptyRoute();
let current = null; // index of the step on screen, null for the whole route
let pickup = null; // index of the pickup on screen, made before arriving at the current step (null: the arrival)
let editing = false;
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
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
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

const stepsBetween = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);

/** Things the path itself tells: these never have to be entered by hand */
const tagsOf = (index) => {
    const step = route.steps[index];
    const first = walkStart(index);
    const before = route.steps[first - 1];
    const tags = [];
    if (isPassing(index)) return tags; // told where the walk ends
    if (step.at === "F2" && has(step, "skip")) tags.push("Double jump early");
    if (before && step.by === "walk") {
        const path = waysTo(stepsBetween(first, index));
        const firstTemple = step.at === "T" && !route.steps.slice(0, index).some(({ at }) => at === "T");
        if (path.some(({ way }) => way.type === "barrier")) tags.push("Barrier skip");
        else if (firstTemple && !["canyon", "spawn"].includes(PLACE[before.at].kind)) tags.push("Reverse barrier skip");
    }
    return tags;
};

/** Everything that has been done up to and including a step, and some pickups after it */
const stateAt = (last, morePicks = []) => {
    const state = { visited: new Set(), healed: [], bosses: [], skipped: new Set(), plates: [...route.startPlates], seeds: [], towards: new Map() };
    const pickUp = ({ type, of, to, count }) => {
        if (type !== "seeds") return;
        state.seeds.push(count);
        if (to) state.towards.set(`${of}-${to}`, [of, to]);
    };
    route.steps.slice(0, last + 1).forEach((step, index) => {
        if (!isPassing(index)) state.visited.add(step.at);
        step.picks.forEach(pickUp);
        step.actions.forEach(({ type }) => {
            if (type === "heal" && !state.healed.includes(step.at)) state.healed.push(step.at);
            if (type === "boss" && !state.bosses.includes(step.at)) state.bosses.push(step.at);
            if (type === "skip") state.skipped.add(step.at);
            if (PLATES.includes(type) && !state.plates.includes(type)) state.plates.push(type);
        });
    });
    morePicks.forEach(pickUp);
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
    if (step.by !== "walk") return `${ARRIVALS[step.by].label} to ${name}`;
    const through = waysTo(stepsBetween(walkStart(index), index)).slice(0, -1)
        .map(({ to }) => PLACE[to]?.name).filter(Boolean);
    return `Walk to ${name}${through.length ? ` through ${listWords(through)}` : ""}`;
};

/**
 * Seeds towards a level you do not go on to mean that you walk back.
 * Dying takes you back instead, so if you do go on after that, you had already turned around.
 */
const isReturning = (pick, index) => {
    const step = route.steps[index];
    const later = step.picks.slice(step.picks.indexOf(pick) + 1);
    const next = later.find(({ type }) => type === "seeds");
    if (!pick.to || (!next && step.by !== "walk")) return false;
    const goesOn = walk(pick.of, next?.of ?? step.at).find(({ to }) => PLACE[to])?.to === pick.to;
    return goesOn === (later[0]?.type === "back");
};

/** Every pickup on the way to a step, each with the death that may follow it */
const pickupsOf = (index) => route.steps[index].picks.reduce((all, pick) => {
    if (pick.type === "back" && all.length) all.at(-1).push(pick);
    else all.push([pick]);
    return all;
}, []);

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

/** A place you only pass can be selected in the editor. It counts as the stop that comes after it */
const isPassingSelected = () => current !== null && pickup === null && isPassing(current);

const stopIndex = () => allStops().findIndex((stop) => isPassingSelected()
    ? stop.step > current
    : stop.step === current && stop.pickup === pickup);

const goTo = (index) => {
    ({ step: current, pickup } = allStops()[index] ?? { step: null, pickup: null });
};

const shownPicks = () => pickup === null ? [] : pickupsOf(current)[pickup];

const shownState = () => pickup === null
    ? stateAt(current ?? route.steps.length - 1)
    : stateAt(current - 1, pickupsOf(current).slice(0, pickup + 1).flat());

const shownPlace = () => {
    if (current === null) return null;
    if (pickup === null) return route.steps[current].at;
    return shownPicks()[0].of ?? route.steps[current - 1].at;
};

/** The places you pass between the last stop and a pickup or an arrival */
const passedBefore = (index = current, ofPickup = pickup) => {
    const isFirst = ofPickup === null ? !route.steps[index].picks.length : ofPickup === 0;
    if (!isFirst || !isPassing(index - 1)) return [];
    return [...passedBefore(index - 1, null), index - 1];
};

/** Where you are before a pickup or an arrival: in a level, or already on the way from it towards the next one */
const placeBefore = (index = current, ofPickup = pickup) => {
    const [passed] = passedBefore(index, ofPickup);
    if (passed) return placeBefore(passed, null);
    const done = ofPickup === null ? pickupsOf(index) : pickupsOf(index).slice(0, ofPickup);
    return done.reduce((place, [pick, ...deaths]) => pick.type === "back" ? { at: place.at } : {
        at: pick.of,
        towards: deaths.length || isReturning(pick, index) ? null : pick.to,
    }, { at: route.steps[index - 1].at });
};

const pickText = (pick, index) => {
    if (pick.type === "back") return "die to get back";
    const seeds = pick.count ? plural(pick.count, "seed") : "seeds";
    if (!pick.to) return `${seeds} inside ${PLACE[pick.of].name}`;
    return `${seeds} from ${PLACE[pick.of].name} towards ${PLACE[pick.to].name}${isReturning(pick, index) ? " and back" : ""}`;
};

const actionText = (action, step) => {
    switch (action.type) {
        case "heal": return "Heal it";
        case "boss": return `Beat the ${PLACE[step.at].boss}`;
        case "skip": return "Skip it";
        case "pass": return "Just passing";
        case "event": return action.name;
        case "note": return action.text;
        default: return `${action.type[0].toUpperCase()}${action.type.slice(1)} plate`;
    }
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
    layer.append(svg("text", { class: "area", x: 90, y: 288 }, "Canyon"));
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

/** Returns the lines it draws */
const drawMove = (index, layer, now = false) => {
    const step = route.steps[index];
    const before = route.steps[index - 1];
    if (!before) return [];

    const sameStretch = current === null || stretches().some((all) => all.includes(index) && all.includes(current));
    const classes = `move ${step.by}${now ? " now" : ""}${sameStretch ? "" : " older"}`;

    if (step.by === "walk") {
        const lines = walk(before.at, step.at).map(({ way, back }) =>
            svg("path", { class: classes + (back ? " back" : ""), d: way.d, pathLength: 1 }));
        const stop = edgeStop(index);
        if (stop) reveal(lines.at(-1), stop.share, stop.back);
        layer.append(...lines);
        return lines;
    }

    // Teleports are arcs from where you are, which can be on the way to another level, to the edge of a bubble
    const { at, towards } = placeBefore(index, null);
    const path = towards && seedsPath(at, towards);
    const outside = path ? pointOn(path.line, path.end) : edgeStop(index - 1)?.point;
    if (!outside && at === step.at) return [];
    const [a, b] = [outside ? { ...outside, r: 0 } : PLACE[at], PLACE[step.at]];
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const bend = clamp(distance * 0.22, 16, 45) * (b.x < a.x ? 1 : -1);
    const middle = { x: (a.x + b.x) / 2 - (b.y - a.y) / distance * -bend, y: (a.y + b.y) / 2 + (b.x - a.x) / distance * bend };
    const edge = (place) => {
        const length = Math.hypot(middle.x - place.x, middle.y - place.y);
        const reach = (place.r + 2) / length;
        return `${place.x + (middle.x - place.x) * reach} ${place.y + (middle.y - place.y) * reach}`;
    };
    const d = step.by === "elikawalk" && outside && step.at === "KG" ? `M ${a.x} ${a.y} ${ELIKAWALK}`
        : `M ${edge(a)} Q ${middle.x} ${middle.y} ${edge(b)}`;
    const line = svg("path", { class: classes, d });
    layer.append(line);
    return [line];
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

/** Shows a share of a line, from its start or from its end */
const reveal = (line, share, fromEnd) => {
    line.style.visibility = share > 0 ? "" : "hidden";
    line.style.strokeDasharray = `${share} 2`; // a gap longer than the line, for the animation in the stylesheet
    line.style.strokeDashoffset = fromEnd ? share - 1 : 0;
};

const drawPickup = ({ of, to }, layer) => {
    const path = seedsPath(of, to);
    if (!path) return null;
    const { way, length, back, end } = path;
    const line = svg("path", { class: "move pickup-way", d: way.d, pathLength: 1 });
    reveal(line, (back ? length - end : end) / length, back);
    layer.append(line);
    return line;
};

/** The dots of both levels together are evenly spaced from one bubble to the other. Returns them with their distance */
const drawSeedDots = ([from, to], layer, now) => {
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
    for (let at = gap / 2; at < own; at += gap) {
        const { x, y } = line.getPointAtLength(start + (back ? -at : at));
        dots.push({ at, dot: svg("circle", { class: `seed-dot${now ? " now" : ""}`, cx: x, cy: y, r: now ? 2.6 : 1.9 }) });
    }
    layer.append(...dots.map(({ dot }) => dot));
    return dots;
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
    if (editing) group.onclick = () => addStep(id);
    return group;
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
    const lines = $("layer-route");
    lines.replaceChildren();
    const passed = current ? passedBefore() : [];
    const isArrival = current !== null && pickup === null;
    for (let index = 1; index <= last; index++) if (index !== current && !passed.includes(index)) drawMove(index, lines);
    if (!isBefore) [...passed, ...(isArrival ? [current] : [])].forEach((index) => drawMove(index, lines, isArrival));
    const picks = isBefore ? [] : shownPicks();
    picks.filter(({ to }) => to).forEach((pick) => drawPickup(pick, lines));
    state.towards.forEach((ends) => drawSeedDots(ends, lines, picks.some(({ of, to }) => of === ends[0] && to === ends[1])));

    const highlighted = isBefore && pickup === null ? null : shownPlace();
    const news = moment === "arrived" && pickup === null ? route.steps[current].actions : null;
    $("layer-places").replaceChildren(...PLACES.map((place) => drawPlace(place, state, highlighted, news)));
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
    andBack: "M1 9.1 H10 A2.75 2.75 0 0 0 10 3.6 H2 M4.75 0.85 L2 3.6 L4.75 6.35",
};

const connector = (shape) => {
    const arrow = svg("svg", { class: "connector", viewBox: "0 0 14 12", "aria-hidden": "true" });
    arrow.append(svg("path", { d: CONNECTORS[shape] }));
    return arrow;
};

const seedsPart = ({ count, of, to, back }) => element("span", { class: "seeds" },
    `${count ? `${count} ` : ""}${of}`, to && connector(back ? "andBack" : "onward"), to);

const pickPart = (pick, index) => pick.type === "back"
    ? element("span", { class: "back" }, icon("rotate-left"))
    : seedsPart({ ...pick, back: isReturning(pick, index) });

const actionPart = (action) => {
    switch (action.type) {
        case "heal": return element("span", { class: "heal", title: "Heal" }, icon("seedling"));
        case "boss": return element("span", { class: "boss", title: "Beat the boss" }, icon("skull"));
        case "skip":
        case "pass": return null;
        case "event": return element("span", { class: "tag" }, action.name);
        case "note": return element("span", { class: "note" }, action.text);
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
        step.picks.length ? drawPickups(index) : null,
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
    const picks = steps.flatMap(({ picks }, index) => picks.map((pick) => ({ ...pick, back: isReturning(pick, index) })));

    const entries = [
        picks.some(({ type, to }) => type === "seeds" && !to) && [seedsPart({ of: "XX" }), "Seeds inside XX"],
        picks.some(({ to, back }) => to && !back) && [seedsPart({ of: "XX", to: "YY" }), "Seeds towards YY"],
        picks.some(({ back }) => back) && [seedsPart({ of: "XX", to: "YY", back: true }), "To YY and back"],
        picks.some(({ type }) => type === "back") && [pickPart({ type: "back" }), "Die to get back"],
        ...WARPS.filter((by) => steps.some((step, index) => index && step.by === by))
            .map((by) => [arrivalPart(by), ARRIVALS[by].label]),
        steps.some((_, index) => isPassing(index)) && [element("span", { class: "passing" }, "XX"), "Just passing"],
        steps.some((step) => has(step, "heal")) && [actionPart({ type: "heal" }), "Heal"],
        steps.some((step) => has(step, "boss")) && [actionPart({ type: "boss" }), "Beat the boss"],
        steps.some((step) => PLATES.some((plate) => has(step, plate))) && [element("span", { class: "plate any" }), "Get a plate"],
    ].filter(Boolean);
    $("list-legend").replaceChildren(...entries.map(([symbol, text]) => element("span", {}, element("span", { class: "symbol" }, symbol), text)));
};

const drawList = () => {
    const list = $("route-list");
    drawListLegend();
    if (!route.steps.length) {
        list.replaceChildren(element("li", { class: "empty" }, editing
            ? "Nothing here yet. Click places on the map in the order you visit them."
            : "This route is empty. Press Edit to start one."));
        return;
    }
    const { scrollTop } = list;
    list.replaceChildren(...stretches().map((indexes) => element("li", { class: "stretch" },
        plateDots(stateAt(indexes[0] - 1).plates),
        element("div", { class: "rows" }, ...indexes.flatMap(drawRows)),
    )));

    // Keeps the current step in view inside the list, without moving the page
    list.scrollTop = scrollTop;
    const row = list.querySelector(".current")?.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (row && (row.top < box.top || row.bottom > box.bottom)) {
        list.scrollTop += row.top - box.top - (box.height - row.height) / 2;
    }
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
        caption.textContent = route.steps.length ? parts.join(", ") : "";
        return;
    }
    const step = route.steps[current];
    const number = `${stopIndex() + 1}/${allStops().length}  `;
    const lines = [];
    if (pickup === null) {
        const what = [...tagsOf(current), ...step.actions.map((action) => actionText(action, step))].join(" · ");
        lines.push(element("div", {}, number, arrivalText(current)));
        if (what) lines.push(element("div", { class: "what" }, what));
    } else {
        const picks = shownPicks();
        lines.push(element("div", {}, number, picks[0].type === "seeds" ? `Seeds in ${PLACE[shownPlace()].name}` : "Die to get back"));
        lines.push(element("div", { class: "pickup" }, ...picks.map((pick) => pickPart(pick, current))));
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
    document.title = route.title ? `${route.title} - PoP 2008 Routes` : "PoP 2008 Routes";
};

/* ===== Editor ===== */

/** Then shows what was edited: the seeds or the arrival */
const change = (edit) => {
    stop();
    undoStack.push({ code: encode(route), current, pickup });
    const step = route.steps[current];
    const halves = () => [step?.picks, { ...step, picks: null }].map((half) => JSON.stringify(half));
    const [seeds, arrival] = halves();
    const before = step?.picks.length;
    edit();
    if (route.steps.length) route.steps[0].picks = []; // there is no way to the first place
    route.steps.forEach((step, index) => { if (step.by === "elikawalk" && !canElikawalk(index)) step.by = "walk"; });
    const [newSeeds, newArrival] = halves();
    const last = route.steps[current] === step && step ? pickupsOf(current).length - 1 : -1;
    if (last < 0) pickup = null;
    else if (seeds !== newSeeds) pickup = step.picks.length > before ? last : Math.min(pickup ?? last, last);
    else if (arrival !== newArrival) pickup = null;
    draw();
};

const undo = () => {
    const last = undoStack.pop();
    if (!last) return;
    stop();
    route = decode(last.code);
    ({ current, pickup } = last);
    draw();
};

const addStep = (id) => {
    const after = current ?? route.steps.length - 1;
    // You only come back to the same place without leaving it by fast travelling to it
    const by = route.steps[after]?.at === id ? "fast" : "walk";
    change(() => {
        route.steps.splice(after + 1, 0, { at: id, by, picks: [], actions: [] });
        current = after + 1;
    });
};

/** Doing something at a place means that you do not just pass it */
const addAction = (action) => change(() => {
    const step = route.steps[current];
    step.actions = [...step.actions.filter(({ type }) => type !== "pass"), action];
});

const moveStep = (by) => change(() => {
    const [step] = route.steps.splice(current, 1);
    current += by;
    route.steps.splice(current, 0, step);
});

const deleteStep = () => change(() => {
    route.steps.splice(current, 1);
    current = route.steps.length ? Math.max(0, current - 1) : null;
});

const group = (label, ...children) => element("div", { class: "group" }, element("span", { class: "label" }, label), ...children);
const button = (label, onclick, attributes = {}) => element("button", { type: "button", onclick, ...attributes }, ...[label].flat());

const seedControls = () => {
    const step = route.steps[current];
    const from = route.steps[current - 1].at;
    const passed = step.by === "walk" ? walk(from, step.at).map(({ to }) => to) : [];
    const places = [from, ...passed].filter((id) => PLACE[id]);
    const levels = [...new Set(places)].filter((id) => PLACE[id].kind === "level");
    if (!levels.length) return null;

    const count = element("input", { class: "count", type: "number", min: 1, max: MAX_SEEDS, placeholder: "How many", "aria-label": "Number of seeds, can be empty" });
    const of = element("select", { "aria-label": "Level of the seeds" }, ...levels.map((id) => element("option", { value: id }, `in ${id}`)));
    const to = element("select", { "aria-label": "Part of the level" });
    const fillTo = () => {
        to.replaceChildren(element("option", { value: "" }, "level itself"),
            ...neighbours(of.value).map((id) => element("option", { value: id }, `towards ${id}`)));
        const next = places[places.indexOf(of.value) + 1];
        if (neighbours(of.value).includes(next)) to.value = next;
    };
    of.onchange = fillTo;
    fillTo();

    const addPick = (pick) => change(() => step.picks.push(pick));
    const addSeeds = () => {
        const pick = { type: "seeds", of: of.value };
        const number = Math.round(Number(count.value));
        if (to.value) pick.to = to.value;
        if (number > 0) pick.count = Math.min(number, MAX_SEEDS);
        addPick(pick);
    };
    return group(`Seeds since ${PLACE[from].name} (leave the number empty if you don't know it)`, count, of, to,
        button("Add seeds", addSeeds), button("Die to get back", () => addPick({ type: "back" })));
};

const actionButtons = (step) => {
    const { kind, boss } = PLACE[step.at];
    const add = (type, label) => button(label, () => addAction({ type }), { disabled: has(step, type) });
    const walksOn = (route.steps[current + 1]?.by ?? "walk") === "walk";
    const pass = button("Just passing", () => addAction({ type: "pass" }), {
        disabled: !current || step.by !== "walk" || !walksOn || step.actions.length > 0,
        title: "Only shows which way you walk",
    });
    if (kind === "spawn") return [];
    if (kind === "canyon") return [add("skip", "Skip this fight")];
    if (kind === "level") return [add("heal", "Heal"), pass];
    if (kind === "boss") return [add("boss", `Beat the ${boss}`)];
    return [
        ...PLATES.map((plate) => add(plate, [element("span", { class: `plate owned ${plate}` }), plate])),
        ...EVENTS.map((name) => button(name, () => addAction({ type: "event", name }))),
        pass,
    ];
};

const noteControls = () => {
    const input = element("input", { class: "field", maxlength: 80, placeholder: "Blueless, Kiss skip, ARS..." });
    const add = () => input.value.trim() && addAction({ type: "note", text: input.value.trim() });
    input.onkeydown = ({ key }) => key === "Enter" && add();
    return group("Note", input, button("Add note", add));
};

const detailControls = () => {
    const name = element("input", {
        class: "field", value: route.title ?? "", placeholder: "Name", "aria-label": "Name",
        onchange: ({ target }) => change(() => { route.title = target.value.trim() || undefined; }),
    });
    const toggle = (plate) => change(() => {
        route.startPlates = PLATES.filter((other) => (other === plate) !== route.startPlates.includes(other));
    });
    return [
        group("Plates owned from the start", ...PLATES.map((plate) =>
            button([element("span", { class: `plate owned ${plate}` }), plate], () => toggle(plate),
                { "aria-pressed": String(route.startPlates.includes(plate)) }))),
        group("About this route", name),
    ];
};

const drawEditor = () => {
    const editor = $("editor");
    editor.hidden = !editing;
    if (!editing) return;

    const step = route.steps[current];
    const parts = [element("p", { class: "hint" }, step
        ? "Click the next place on the map. It is added after the step you have selected."
        : "Click places on the map in the order you visit them. Click a step in the list to change it.")];

    if (step) {
        if (current > 0) {
            parts.push(group(`How you get to ${PLACE[step.at].name}`, ...Object.entries(ARRIVALS).filter(([by]) => by !== "elikawalk" || canElikawalk(current)).map(([by, { label }]) =>
                button(label, () => change(() => { step.by = by; }), { "aria-pressed": String(step.by === by) }))));
        }
        if (current > 0) parts.push(seedControls());
        const actions = actionButtons(step);
        if (actions.length) parts.push(group("What you do there", ...actions));
        parts.push(noteControls());
        if (step.picks.length || step.actions.length) {
            const remove = (list, text) => list.map((item, index) =>
                button([text(item), icon("xmark")], () => change(() => list.splice(index, 1))));
            parts.push(group("Click to remove",
                ...remove(step.picks, (pick) => pickText(pick, current)),
                ...remove(step.actions, (action) => actionText(action, step))));
        }
    }

    parts.push(group("",
        button("Undo", undo, { disabled: !undoStack.length }),
        button("Move earlier", () => moveStep(-1), { disabled: !step || current === 0 }),
        button("Move later", () => moveStep(1), { disabled: !step || current === route.steps.length - 1 }),
        button("Delete step", deleteStep, { disabled: !step }),
        button("Clear all", () => change(() => { route = emptyRoute(); current = null; }))));
    parts.push(...detailControls());
    editor.replaceChildren(...parts.filter(Boolean));
};

/* ===== Links ===== */

const link = (withStep) => {
    const code = encode(route);
    const url = new URL(location.pathname, location.origin);
    if (code !== encode(emptyRoute())) url.searchParams.set("route", code);
    if (withStep && current !== null) url.searchParams.set("step", stopIndex() + 1);
    return url.href;
};

const openLink = () => {
    const parameters = new URLSearchParams(location.search);
    const code = parameters.get("route");
    if (!code) {
        editing = true;
        return;
    }
    route = decode(code);
    const step = Number(parameters.get("step"));
    goTo(step - 1);
};

/* ===== Page ===== */

const drawSlider = () => {
    const slider = $("step-slider");
    slider.max = Math.max(0, allStops().length - 1);
    slider.step = playing ? "any" : 1; // glides between the stops while the route plays
    slider.value = current === null ? slider.max : stopIndex();
    slider.disabled = !route.steps.length;
};

const drawAround = () => {
    document.body.classList.toggle("editing", editing);
    drawHeader();
    drawList();
    drawCaption();
    drawStatus();
    drawEditor();

    drawSlider();
    // The rare ways to travel are only explained when the route uses them
    document.querySelectorAll(".legend [data-by]").forEach((entry) => {
        entry.hidden = !route.steps.some(({ by }) => by === entry.dataset.by);
    });
    $("overview-button").setAttribute("aria-pressed", String(current === null));
    $("edit-button").setAttribute("aria-pressed", String(editing));
    history.replaceState(null, "", link(true));
};

const draw = () => {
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
const nextIndex = () => stopIndex() + (isPassingSelected() ? 0 : 1);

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
const followWalk = (trip, legs, { at, towards }, from = at, stop = null) => {
    const path = towards && seedsPath(at, towards);
    const onLeg = path ? legs.findIndex(({ way, back }) => way === path.way && back === path.back) : -1;
    const first = onLeg >= 0 ? onLeg : at === from ? 0 : legs.findIndex(({ to }) => to === at) + 1;
    return legs.map(({ way, back }, index) => {
        if (index < first) return () => 1;
        const line = wayPaths.get(way);
        const length = line.getTotalLength();
        const [start, end] = back ? [length, 0] : [0, length];
        const begin = index === onLeg ? path.end : start;
        const finish = index === legs.length - 1 ? stop ?? end : end;
        const { from, to } = trip.follow(line, begin, finish);
        const [before, after] = [begin, finish].map((spot) => Math.abs(spot - start) / length);
        return (distance) => before + (after - before) * clamp((distance - from) / (to - from || 1), 0, 1);
    });
};

const addTraveller = (layer, by) => {
    const traveller = svg("circle", { class: `traveller ${by}`, r: 4 });
    layer.append(...layer.querySelectorAll(".seed-dot"), traveller); // above the line being drawn
    return ({ x, y }) => {
        traveller.setAttribute("cx", x);
        traveller.setAttribute("cy", y);
        return traveller;
    };
};

const tripTime = (length) => clamp(length * 9, 350, 1800);

const arrivalPhases = (layer) => {
    const step = route.steps[current];
    const walked = [...passedBefore(), current];
    const lines = walked.flatMap((index) => drawMove(index, layer, true));
    if (!lines.length) return [];
    const moveTo = addTraveller(layer, step.by);

    if (step.by !== "walk") {
        const [line] = lines;
        const length = line.getTotalLength();
        line.classList.add("drawing");
        return [{
            duration: step.by === "airwalk" ? tripTime(length) : clamp(length * 3, 450, 800),
            frame: (progress) => {
                const distance = length * ease(progress, {});
                const dashes = [];
                for (let at = 0; at < distance; at += DASH[0] + DASH[1]) dashes.push(Math.min(DASH[0], distance - at), DASH[1]);
                dashes[dashes.length - 1] = length * 2; // nothing after the last dash
                line.style.visibility = distance ? "" : "hidden";
                line.style.strokeDasharray = dashes.join(" ");
                moveTo(line.getPointAtLength(distance));
            },
        }];
    }

    const legs = waysTo(walked);
    const trip = makeTrip(PLACE[step.at]);
    const place = placeBefore();
    const behind = followWalk(trip, legs, place, route.steps[walked[0] - 1].at, edgeStop(current)?.at);
    const carriesOn = Boolean(place.towards);
    return [{
        duration: tripTime(trip.length),
        frame: (progress) => {
            const distance = trip.length * ease(progress, { carriesOn });
            lines.forEach((line, index) => reveal(line, behind[index](distance), legs[index].back));
            moveTo(trip.pointAt(distance));
        },
    }];
};

/** Whether you walk on towards the next level after the pickup on screen, without stopping */
const goesOnWalking = () => {
    const isLast = pickup === pickupsOf(current).length - 1;
    return Boolean(placeBefore(current, pickup + 1).towards) && (!isLast || route.steps[current].by === "walk");
};

const pickupPhases = (layer) => {
    const [pick, ...deaths] = shownPicks();
    const place = placeBefore();
    const trip = makeTrip(PLACE[pick.of ?? place.at]);
    const pace = { carriesOn: Boolean(place.towards), goesOn: goesOnWalking() };
    const phases = [];
    let moveTo;

    const path = pick.to && seedsPath(pick.of, pick.to);
    const passed = passedBefore();
    if (pick.type === "seeds" && passed.length) {
        const legs = [...waysTo(passed), ...walk(route.steps[current - 1].at, pick.of)];
        followWalk(trip, legs, place, route.steps[passed[0] - 1].at);
    } else if (pick.type === "seeds" && (place.at !== pick.of || place.towards)) followWalk(trip, walk(place.at, pick.of), place);
    if (path) {
        const line = drawPickup(pick, layer);
        const dots = drawSeedDots([pick.of, pick.to], layer, true);
        const { length, back, start, end } = path;
        const begin = back ? length : 0;
        const out = trip.follow(path.line, begin, end);
        const share = Math.abs(end - begin) / length;
        const firstDot = out.from + Math.abs(start - begin);
        if (isReturning(pick, current)) trip.follow(path.line, end, begin);
        moveTo = addTraveller(layer, "walk");
        phases.push({
            duration: tripTime(trip.length),
            frame: (progress) => {
                const distance = trip.length * ease(progress, pace);
                reveal(line, share * clamp((distance - out.from) / (out.to - out.from || 1), 0, 1), back);
                dots.forEach(({ at, dot }) => dot.classList.toggle("waiting", firstDot + at > distance));
                moveTo(trip.pointAt(distance));
            },
        });
    } else if (pick.type === "seeds") {
        moveTo = addTraveller(layer, "walk");
        if (trip.length) phases.push({
            duration: tripTime(trip.length),
            frame: (progress) => moveTo(trip.pointAt(trip.length * ease(progress, { carriesOn: pace.carriesOn }))),
        });
        // Seeds inside a level fly into its bubble
        const { x, y, r } = PLACE[pick.of];
        const seeds = Array.from({ length: 10 }, (_, index) => ({
            angle: index * Math.PI / 5,
            dot: svg("circle", { class: "seed-dot now waiting", r: 2.2 }),
        }));
        layer.append(...seeds.map(({ dot }) => dot));
        phases.push({
            duration: 600,
            frame: (progress) => seeds.forEach(({ angle, dot }) => {
                const reach = r + 13 * (1 - progress * progress) - 3;
                dot.classList.remove("waiting");
                dot.setAttribute("cx", x + reach * Math.cos(angle + progress));
                dot.setAttribute("cy", y + reach * Math.sin(angle + progress));
            }),
        });
    }

    if (deaths.length || pick.type === "back") {
        moveTo ??= addTraveller(layer, "walk");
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
    const layer = $("layer-route");
    const travel = !current ? [] : pickup === null ? arrivalPhases(layer) : pickupPhases(layer);
    const wait = pickup === null ? Math.min(1500, 300 + 250 * route.steps[current].actions.length) : 120;
    const rest = pickup !== null && goesOnWalking() ? [] : [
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
    if (!route.steps.length) return;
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
    if (editing && isPassingSelected()) goTo(stopIndex());
    editing = !editing;
    draw();
};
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
