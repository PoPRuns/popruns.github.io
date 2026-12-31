// Sideways tidy-up that runs after dagre.
//
// dagre averages four alignments to pick each x, so a short side chain that
// hangs off a main line (for example the clone counter next to the first
// Concubine fight) can end up far from everything it connects to. This pass
// keeps dagre's rows and slides nodes toward their neighbours, alone or together
// with the nodes that only lead to them. A move is only made when it is an
// improvement: boxes never overlap, and a line that crosses another or runs
// through a box costs more than the length it could save.

const NODE_GAP = 60;       // smallest free space between two boxes in a row
const LINE_GAP = 24;       // smallest free space between a box and a passing line
const EPS = 0.5;           // tolerance for both

// Costs, in pixels of line
const CROSS_COST = 1500;   // a line that crosses another
const THROUGH_COST = 4000; // a line that runs through a box, which looks like a link to it
const LEAN_COST = 60;      // a line that is not vertical

// Limits that keep large graphs fast
const REACH = 500;         // how far past its neighbours a node may look for a free spot
const MAX_GROUP = 60;      // nodes that can move together
const SMALL_GRAPH = 300;   // up to this many nodes, linked pairs and whole sides are moved too

const count = (list, test) => list.reduce((n, item) => test(item) ? n + 1 : n, 0);

/**
 * @param nodes [{ x, y, w, h }] with x, y at the centre; x is changed in place
 * @param edges [{ s, t }] indexes into nodes, s leads to t
 * @param maxPasses upper limit, it stops earlier once nothing moves
 */
export function tidyLayout(nodes, edges, maxPasses) {
    // Which boxes and lines can get in each other's way never changes, because
    // the rows stay as they are.
    const links = edges.map(({ s, t }) => {
        const [source, target] = [nodes[s], nodes[t]];
        const [top, bottom] = source.y < target.y ? [source, target] : [target, source];
        return { source, target, top, bottom };
    }).filter(l => l.bottom.y - l.top.y > 1);
    const passes = (l, n) => l.top.y < n.y - 1 && l.bottom.y > n.y + 1;
    const canCross = (l, m) => l.top.y < m.bottom.y && m.top.y < l.bottom.y
        && l.top !== m.top && l.top !== m.bottom && l.bottom !== m.top && l.bottom !== m.bottom;
    links.forEach(l => {
        l.passedNodes = nodes.filter(n => passes(l, n));
        l.nearLinks = links.filter(m => canCross(l, m));
    });
    nodes.forEach(n => {
        n.links = links.filter(l => l.top === n || l.bottom === n);
        n.passingLinks = links.filter(l => passes(l, n));
        n.rowmates = nodes.filter(o => o !== n && Math.abs(o.y - n.y) <= 1);
    });

    const xAt = ({ top, bottom }, y) => top.x + (bottom.x - top.x) * (y - top.y) / (bottom.y - top.y);
    const spanAt = (l, n) => [xAt(l, n.y - n.h / 2), xAt(l, n.y + n.h / 2)].sort((a, b) => a - b);
    const runsThrough = (l, n) => {
        const [left, right] = spanAt(l, n), room = n.w / 2 + LINE_GAP - EPS;
        return right > n.x - room && left < n.x + room;
    };
    const crosses = (l, m) => {
        const y0 = Math.max(l.top.y, m.top.y), y1 = Math.min(l.bottom.y, m.bottom.y);
        return (xAt(l, y0) - xAt(m, y0)) * (xAt(l, y1) - xAt(m, y1)) < 0;
    };
    const lengthCost = (dx) => Math.abs(dx) + (Math.abs(dx) > 1 ? LEAN_COST : 0);

    // Units: the sets of nodes that are moved together.
    const units = [];
    const addUnit = (members) => {
        const unitLinks = new Set([...members].flatMap(n => n.links));
        const outerLinks = [...unitLinks].filter(l => !members.has(l.top) || !members.has(l.bottom));
        if (outerLinks.length) units.push({ members, links: unitLinks, outerLinks });
    };
    // A node together with every node that leads to it and to nothing else
    const groupOf = (root) => {
        const group = new Set([root]);
        for (const n of group) {
            n.links.filter(l => l.target === n).forEach(({ source }) => {
                if (source.links.every(l => l.target === source || group.has(l.target))) group.add(source);
            });
            if (group.size > MAX_GROUP) return null;
        }
        return group;
    };
    nodes.forEach(n => {
        addUnit(new Set([n]));
        const group = groupOf(n);
        if (group?.size > 1) addUnit(group);
    });
    // Two linked nodes sometimes only fit somewhere better if both move.
    if (nodes.length <= SMALL_GRAPH) links.forEach(l => addUnit(new Set([l.top, l.bottom])));

    const shift = (unit, dx) => unit.members.forEach(n => { n.x += dx; });
    const measureAt = (unit, dx, measure) => {
        shift(unit, dx);
        const result = measure();
        shift(unit, -dx);
        return result;
    };
    // How far a unit is from each of its neighbours
    const offsets = (unit) => unit.outerLinks.map(l => unit.members.has(l.top) ? l.bottom.x - l.top.x : l.top.x - l.bottom.x);
    const average = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
    const lineLength = (unit) => {
        const dxs = offsets(unit);
        // The average centres a unit between neighbours on both sides.
        return dxs.reduce((sum, dx) => sum + lengthCost(dx), 0) + 0.1 * Math.abs(average(dxs));
    };
    const fits = (unit) => [...unit.members].every(n => n.rowmates.every(o =>
        unit.members.has(o) || Math.abs(o.x - n.x) >= (o.w + n.w) / 2 + NODE_GAP - EPS));
    const clutter = (unit, limit = Infinity) => {
        let cost = 0;
        for (const n of unit.members) cost += THROUGH_COST * count(n.passingLinks, l => !unit.links.has(l) && runsThrough(l, n));
        for (const l of unit.links) {
            if (cost >= limit) return Infinity;
            cost += THROUGH_COST * count(l.passedNodes, n => runsThrough(l, n)) + CROSS_COST * count(l.nearLinks, m => crosses(l, m));
        }
        return cost;
    };

    // Moves worth trying: in line with a neighbour, between the neighbours, or
    // right beside a box or a passing line in one of the unit's rows.
    const candidates = (unit) => {
        const wanted = offsets(unit);
        const from = Math.min(0, ...wanted) - REACH, to = Math.max(0, ...wanted) + REACH;
        const beside = [...unit.members].flatMap(n => [
            ...n.rowmates.filter(o => !unit.members.has(o)).flatMap(o => {
                const room = (o.w + n.w) / 2 + NODE_GAP;
                return [o.x - room - n.x, o.x + room - n.x];
            }),
            ...n.passingLinks.filter(l => !unit.links.has(l)).flatMap(l => {
                const [left, right] = spanAt(l, n), room = n.w / 2 + LINE_GAP;
                return [Math.floor(left - room - n.x), Math.ceil(right + room - n.x)];
            })
        ]).filter(dx => dx >= from && dx <= to);
        return [...new Set([...wanted, average(wanted), ...beside].map(Math.round))].filter(Boolean);
    };

    const improve = (unit) => {
        let bestMove = 0, bestCost = lineLength(unit) + clutter(unit) - 1;
        const tries = candidates(unit)
            .map(dx => ({ dx, length: measureAt(unit, dx, () => lineLength(unit)) }))
            .sort((a, b) => a.length - b.length);
        for (const { dx, length } of tries) {
            if (length >= bestCost) break; // the rest is longer still
            const cost = measureAt(unit, dx, () => fits(unit) ? length + clutter(unit, bestCost - length) : Infinity);
            if (cost < bestCost) [bestMove, bestCost] = [dx, cost];
        }
        shift(unit, bestMove);
        return bestMove !== 0;
    };
    const settle = () => {
        for (let pass = 0; pass < maxPasses; pass++) {
            if (!units.map(improve).includes(true)) return;
        }
    };

    settle();
    if (nodes.length > SMALL_GRAPH) return;

    // Where a line still runs through a box, there was no free spot beside it:
    // push that side of the graph outward, settle again, and keep it if better.
    const totalCost = () => links.reduce((sum, l) => sum + lengthCost(l.top.x - l.bottom.x)
        + THROUGH_COST * count(l.passedNodes, n => runsThrough(l, n))
        + CROSS_COST / 2 * count(l.nearLinks, m => crosses(l, m)), 0); // each crossing is seen from both lines
    const blocked = links.flatMap(l => l.passedNodes.filter(n => runsThrough(l, n)).map(box => ({ l, box })));
    for (const { l, box } of blocked) {
        if (!runsThrough(l, box)) continue; // solved by an earlier push
        const start = nodes.map(n => n.x);
        const restore = (xs) => nodes.forEach((n, i) => { n.x = xs[i]; });
        let best = start, bestCost = totalCost();
        for (const side of [1, -1]) {
            restore(start);
            const { x } = box, room = side * (box.w / 2 + LINE_GAP);
            nodes.forEach(n => { if ((n.x - x) * side > 1) n.x += 3 * room; });
            box.x += room;
            settle();
            const cost = totalCost();
            if (cost < bestCost) [best, bestCost] = [nodes.map(n => n.x), cost];
        }
        restore(best);
    }
}
