/**
 * The map of PoP 2008: every place a route can visit and the ways between them.
 * The shapes are the same as on the Playlists page, plus the canyon in the bottom left.
 */

// The position of a place in this list is its number in route links, so never change the order
export const PLACES = [
    { id: "T", name: "the Temple", kind: "temple", x: 244, y: 280.2, r: 38.9 },

    { id: "F1", name: "the first canyon fight", kind: "canyon", x: 141, y: 319, r: 10 },
    { id: "F2", name: "the second canyon fight", kind: "canyon", x: 171, y: 319, r: 10 },
    { id: "F3", name: "the third canyon fight", kind: "canyon", x: 201, y: 319, r: 10 },

    { id: "KG", name: "King's Gate", kind: "level", x: 156.2, y: 253 },
    { id: "ST", name: "Sun Temple", kind: "level", x: 123.5, y: 239.5 },
    { id: "MsG", name: "Marshalling Ground", kind: "level", x: 79.6, y: 240.2 },
    { id: "WM", name: "Windmills", kind: "level", x: 80.7, y: 197.5 },
    { id: "MT", name: "Martyrs' Tower", kind: "level", x: 124, y: 196.8 },
    { id: "HL", name: "Hunter's Lair", kind: "boss", boss: "Hunter", x: 46.8, y: 166.2 },

    { id: "CL", name: "Cauldron", kind: "level", x: 210.7, y: 192.8 },
    { id: "CY", name: "Construction Yard", kind: "level", x: 196.1, y: 149.4 },
    { id: "McG", name: "Machinery Ground", kind: "level", x: 158.1, y: 125.4 },
    { id: "HS", name: "Heaven's Stair", kind: "level", x: 178.5, y: 88.1 },
    { id: "RV", name: "Reservoir", kind: "level", x: 216.5, y: 110.2 },
    { id: "OBS", name: "Observatory", kind: "boss", boss: "Alchemist", x: 170, y: 54.1 },

    { id: "CV", name: "Cavern", kind: "level", x: 283.1, y: 192.2 },
    { id: "RG", name: "Royal Gardens", kind: "level", x: 297.7, y: 149 },
    { id: "SoD", name: "Spire of Dreams", kind: "level", x: 275.3, y: 111.4 },
    { id: "RS", name: "Royal Spire", kind: "level", x: 333.6, y: 125.6 },
    { id: "CH", name: "Coronation Hall", kind: "level", x: 312.8, y: 86.5 },
    { id: "PR", name: "Palace Rooms", kind: "boss", boss: "Concubine", x: 325.1, y: 54.9 },

    { id: "CG", name: "City Gate", kind: "level", x: 339.9, y: 251.5 },
    { id: "ToA", name: "Tower of Ahriman", kind: "level", x: 373.4, y: 240.5 },
    { id: "ToO", name: "Tower of Ormazd", kind: "level", x: 373.2, y: 197.4 },
    { id: "QT", name: "Queen's Tower", kind: "level", x: 417.7, y: 238.8 },
    { id: "CoL", name: "City of Light", kind: "level", x: 417.8, y: 196.2 },
    { id: "WF", name: "Warrior's Fortress", kind: "boss", boss: "Warrior", x: 449.3, y: 165.9 },

    { id: "Spawn", name: "Spawn", kind: "spawn", x: 108, y: 319, r: 12 },
];
PLACES.forEach((place) => place.r ??= 13);

export const PLACE = Object.fromEntries(PLACES.map((place) => [place.id, place]));

// The circle that the four inner levels of a region sit on
export const RINGS = [
    { x: 102.3, y: 218, levels: ["ST", "MT", "WM", "MsG"] },
    { x: 186.8, y: 118.5, levels: ["CY", "RV", "HS", "McG"] },
    { x: 304.8, y: 118.8, levels: ["RG", "RS", "CH", "SoD"] },
    { x: 395, y: 218.3, levels: ["ToA", "ToO", "CoL", "QT"] },
];
export const RING_RADIUS = 33.8;

const arc = (ring, from, to) => {
    const onRing = ({ x, y }) => {
        const angle = Math.atan2(y - ring.y, x - ring.x);
        return [ring.x + RING_RADIUS * Math.cos(angle), ring.y + RING_RADIUS * Math.sin(angle)];
    };
    const [a, b] = [PLACE[from], PLACE[to]];
    const sweep = (a.x - ring.x) * (b.y - ring.y) - (a.y - ring.y) * (b.x - ring.x) > 0 ? 1 : 0;
    return `M ${onRing(a)} A ${RING_RADIUS} ${RING_RADIUS} 0 0 ${sweep} ${onRing(b)}`;
};

/** What blocks the three ways out of the Temple */
export const BARRIERS = [
    { x: 201.8, y: 243.6, angle: -42.5 },
    { x: 245.5, y: 223, angle: 0 },
    { x: 291.7, y: 246.4, angle: 45.5 },
];

// J1 to J3 are the three junctions between the desert and the regions
export const WAYS = [
    ["Spawn", "F1", "M 108 319 H 141"],
    ["F1", "F2", "M 141 319 H 171"],
    ["F2", "F3", "M 171 319 H 201"],
    ["F3", "T", "M 201 319 L 215.1 306.3"],

    // The barrier skip: under the desert, around the Temple and out below a barrier. Only drawn when a route goes there
    ["F3", "J1", "M 201 319 C 203 310 202.8 301.2 200.5 293.5 A 45.5 45.5 0 0 1 203.8 258.8 Q 208.8 251.3 202.7 244.6 L 189.3 230", "under"],
    ["F3", "J2", "M 201 319 C 203 310 202.8 301.2 200.5 293.5 A 45.5 45.5 0 0 1 236.5 235.3 Q 245.5 234.7 245.5 225.7 L 245.5 202.8", "under"],
    ["F3", "J3", "M 201 319 C 210 317 219.5 319.4 227 322.4 A 45.5 45.5 0 0 0 286.4 263.7 Q 282.3 255.7 288.9 249.2 L 305.6 232.8", "under"],

    ["T", "J1", "M 214.2 257.2 L 189.3 230"],
    ["T", "J2", "M 245.5 242 L 245.5 202.8"],
    ["T", "J3", "M 277.8 260.1 L 305.6 232.8"],

    ["J1", "KG", "M 189.3 230 C 188.9 229.6 157.8 240.5 156.8 254"],
    ["J1", "CL", "M 189.3 230 C 188.5 229.5 199.5 198.4 212.9 197.4"],
    ["J2", "CL", "M 245.5 202.8 C 246.5 201 216.7 186.7 206.5 195.5"],
    ["J2", "CV", "M 245.5 202.8 C 245.6 200.3 275.3 186.1 285.5 194.8"],
    ["J3", "CV", "M 305.6 232.8 C 307.5 231.6 296.5 200.4 283.1 199.4"],
    ["J3", "CG", "M 305.6 232.8 C 307 231 338.1 241.9 339.1 255.4"],

    ["KG", "ST", "M 155.4 255.1 C 146.9 259.8 117.4 243.7 122.4 240.9"],
    ["CL", "CY", "M 215 194 C 206.1 199.7 190.8 155.3 198.6 150.3"],
    ["CV", "RG", "M 280.9 193.7 C 289.8 199.4 305.1 155 297.4 150"],
    ["CG", "ToA", "M 340.2 254.9 C 348.6 259.6 378.1 243.5 373.1 240.8"],
    ["MT", "McG", "M 124.9 198.3 C 113 192 148.5 122 158.5 127.4"],
    ["RV", "SoD", "M 217.1 112.4 C 215.9 108.2 271.5 106.7 273.3 112.9"],
    ["RS", "ToO", "M 334.7 126.6 C 344.7 121.1 380.2 191.2 368.3 197.5"],

    ["WM", "HL", "M 72.9 191.2 C 64.3 206.8 37.4 181.9 46 166.2", "gate"],
    ["HS", "OBS", "M 168.8 90.8 C 146.7 86.5 160.1 53.4 168.3 55", "gate"],
    ["CH", "PR", "M 323.5 91.7 C 345.7 87.4 332.3 54.3 324.1 55.9", "gate"],
    ["CoL", "WF", "M 427.4 191.9 C 436 207.5 462.9 182.5 454.3 166.9", "gate"],

    ...RINGS.flatMap((ring) => ring.levels.map((from, i) => {
        const to = ring.levels[(i + 1) % 4];
        return [from, to, arc(ring, from, to)];
    })),
].map(([from, to, d, type = "path"]) => ({ from, to, d, type }));

/** Where the Elikawalk from just before the second fight gets to: on this path, this far along its line. The canyon is placed so that it goes straight */
export const ELIKAWALK_END = { at: "KG", towards: "CL", share: 0.23 };

const JUNCTIONS = { J1: { x: 189.3, y: 230 }, J2: { x: 245.5, y: 202.8 }, J3: { x: 305.6, y: 232.8 } };
const spot = (id) => PLACE[id] ?? JUNCTIONS[id];
const wayLength = ({ from, to }) => {
    const [a, b] = [spot(from), spot(to)];
    return Math.hypot(a.x - b.x, a.y - b.y);
};

const exits = {};
WAYS.forEach((way) => {
    (exits[way.from] ??= []).push({ way, to: way.to, back: false });
    (exits[way.to] ??= []).push({ way, to: way.from, back: true });
});

/** Shortest walk between two places, as a list of { way, to, back } */
export const walk = (from, to) => {
    const best = { [from]: { length: 0, path: [] } };
    const open = [from];
    while (open.length) {
        open.sort((a, b) => best[a].length - best[b].length);
        const here = open.shift();
        if (here === to) return best[to].path;
        if (here === "T" && ["canyon", "spawn"].includes(PLACE[from].kind)) continue; // the barriers are in the way
        for (const exit of exits[here]) {
            const length = best[here].length + wayLength(exit.way);
            if (length < (best[exit.to]?.length ?? Infinity)) {
                best[exit.to] = { length, path: [...best[here].path, exit] };
                if (!open.includes(exit.to)) open.push(exit.to);
            }
        }
    }
    return [];
};

/** The levels right next to a level, where seeds can be picked up on the way */
export const neighbours = (id) => {
    const found = new Set();
    const look = (from) => exits[from].forEach(({ to }) => {
        if (to === id || found.has(to)) return;
        found.add(to);
        if (!PLACE[to]) look(to);
    });
    look(id);
    return [...found].filter((to) => PLACE[to]?.kind === "level");
};
