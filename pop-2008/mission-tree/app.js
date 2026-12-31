import missionNodes from './data.js';
import sceneLogic from './scene-logic.js';
import { tidyLayout } from './tidy-layout.js';

const $ = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const isMobile = () => window.innerWidth <= 768;

// ---------------------------------------------------------------------------
// Data lookups
// ---------------------------------------------------------------------------
const nodeMap = new Map(missionNodes.map(node => [node.id, node]));

const sceneOwners = new Map(); // scene name -> ids of the missions that hold it
missionNodes.forEach(({ id, scenes = [] }) => scenes.forEach(({ sceneName }) => {
    sceneOwners.set(sceneName, [...(sceneOwners.get(sceneName) || []), id]);
}));

function typeLabelFor(node) {
    if (node.kind === 'gate') return node.gateType === 'Or' ? 'OR Gate' : 'AND Gate';
    return node.type.replace('MissionItem', '');
}

// ---------------------------------------------------------------------------
// Links the requirement ports do not show
//
// A mission can be unlocked and still wait for something that another mission's
// scene does: send it a signal, launch it, raise its counter, start the fight
// whose boss has to be beaten, or switch its trigger box on. Those links are in
// the scenes (scene-logic.js), not in the requirements.
// ---------------------------------------------------------------------------
const LINK_LABELS = {
    signal: 'sends its signal',
    launch: 'launches it',
    counter: 'changes its counter',
    fight: 'starts its fight',
    box: 'switches its box on'
};
const driveLinks = []; // [{ source, target, kinds: Set, needed }]

function addDriveLink(source, target, kind, needed) {
    if (source === target || !nodeMap.has(source)) return;
    let link = driveLinks.find(l => l.source === source && l.target === target);
    if (!link) driveLinks.push(link = { source, target, kinds: new Set(), needed: false });
    link.kinds.add(kind);
    link.needed ||= needed;
}

// `needed` is false when something else can do the same job, or when the
// condition is not one the scene has to pass.
function collectDriveLinks(cond, missionId, needed) {
    if (!cond || cond.not) return;
    if (cond.all || cond.any) {
        const oneOfMany = cond.any?.length > 1;
        (cond.all || cond.any).forEach(c => collectDriveLinks(c, missionId, needed && !oneOfMany));
        return;
    }
    const { from = [], startedBy = [], counter, boxes = [] } = cond;
    const link = (sceneNames, kind, mustHave) => {
        const owners = sceneNames.flatMap(name => sceneOwners.get(name) || []);
        const ownScene = owners.includes(missionId);
        owners.forEach(id => addDriveLink(id, missionId, kind, mustHave && !ownScene));
    };
    const namesOf = (senders, kind) => senders.filter(s => s.kind === kind).map(s => s.name);
    const onlyScenes = from.every(s => s.kind === 'scene' || s.kind === 'launch');

    link(namesOf(from, 'scene'), 'signal', needed && onlyScenes);
    link(namesOf(from, 'launch'), 'launch', needed && onlyScenes);
    link(namesOf(startedBy, 'scene'), 'fight', needed);
    link((counter?.changedBy || []).map(c => c.scene), 'counter', needed);
    boxes.flatMap(box => box.switched || []).filter(s => s.how !== 'off').forEach(s => {
        if (s.by === 'mission') addDriveLink(s.name, missionId, 'box', false);
        if (s.by === 'scene') link([s.name], 'box', false);
    });
}

missionNodes.forEach(({ id, scenes = [] }) => scenes.forEach(({ sceneName }) => {
    const { start, steps } = sceneLogic[sceneName];
    collectDriveLinks(start, id, true);
    steps.forEach(step => collectDriveLinks(step.if, id, step.do === 'wait'));
}));

// ---------------------------------------------------------------------------
// Graph elements
// ---------------------------------------------------------------------------
let currentMode = 'critical'; // 'critical' | 'unlock'
let currentScope = 'main';

// Any other scope is itself the id of a fertile ground.
const SCOPE_ROOTS = { main: 'POP0_ROOT', all: 'POP0_ROOT', act1: 'ACT1', act2: 'ACT2', act3: 'ACT3', dlc: 'DLC_Root' };
const scopeRoot = (scope) => SCOPE_ROOTS[scope] || scope;

// Everything that points at a node in the graph: [{ source, edgeType }]
function incomingEdges(node, mode) {
    const { id, requirements, completion } = node;
    // An inverted requirement keeps a mission active, it is not a prerequisite.
    const prerequisites = requirements.filter(r => !r.inverted);
    const edges = [];
    if (mode === 'unlock') {
        requirements.forEach(r => edges.push({ source: r.source, edgeType: r.inverted ? 'inverted' : 'direct' }));
    } else {
        const edgeType = node.gateType === 'Or' && requirements.length > 1 ? 'alternative' : 'required';
        prerequisites.forEach(r => edges.push({ source: r.source, edgeType }));
        completion.triggers?.forEach(source => edges.push({ source, edgeType: 'completes' }));
    }
    // Hidden links, where the mission cannot go on without the source and no
    // requirement line already joins the two.
    driveLinks
        .filter(l => l.target === id && l.needed && !prerequisites.some(r => r.source === l.source))
        .forEach(l => edges.push({ source: l.source, edgeType: 'drives' }));
    return edges;
}

function upstreamIds(rootId, mode) {
    const ids = new Set([rootId]);
    // The loop also visits the ids that are added on the way.
    for (const id of ids) incomingEdges(nodeMap.get(id), mode).forEach(e => ids.add(e.source));
    return ids;
}

function getGraphElements(mode, scope) {
    const visibleIds = scope === 'all' ? nodeMap : upstreamIds(scopeRoot(scope), mode);
    const nodes = missionNodes.filter(node => visibleIds.has(node.id));
    return [
        ...nodes.map(({ id, kind, type, displayName }) => ({
            group: 'nodes',
            grabbable: false, // only the selected node can be dragged
            data: {
                id,
                kind,
                type,
                // Area on the first line, so that a long one never pushes the
                // part that matters out of the box.
                label: displayName.replace(': ', ':\n'),
                shortLabel: displayName.replace(/^[^:]*: /, '')
            }
        })),
        ...nodes.flatMap(node => incomingEdges(node, mode).map(({ source, edgeType }, i) => ({
            group: 'edges',
            data: { id: `${source}>${node.id}#${i}`, source, target: node.id, edgeType }
        })))
    ];
}

// ---------------------------------------------------------------------------
// Graph style
//
// Cytoscape draws to a canvas, so it cannot read the page's CSS variables: the
// colours here repeat the --accent-* ones in styles.css. Selection colours
// (white, cyan, orange) are not used for any node or edge type.
// ---------------------------------------------------------------------------
const nodeColors = (selector, border, background) => ({
    selector: `node[${selector}]`,
    style: { 'border-color': border, 'border-width': 2.5, 'background-color': background }
});
const edgeColors = (edgeType, color, extra) => ({
    selector: `edge[edgeType = "${edgeType}"]`,
    style: { 'line-color': color, 'target-arrow-color': color, ...extra }
});
const selectionBorder = (relation, color, width, zIndex) => ({
    selector: `node.highlight-${relation}`,
    style: { 'border-color': color, 'border-width': width, 'z-index': zIndex }
});

const cyStyle = [
    {
        selector: 'node',
        style: {
            'shape': 'round-rectangle',
            'width': 'label',
            'height': '44px',
            'padding': '14px',
            'label': 'data(label)',
            'color': '#f8fafc',
            'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            'font-size': '13px',
            'font-weight': 600,
            'text-valign': 'center',
            'text-halign': 'center',
            'text-max-width': '300px',
            'text-wrap': 'wrap',
            'z-index': 20,
            'transition-property': 'background-color, border-color, opacity, border-width',
            'transition-duration': '0.15s'
        }
    },
    nodeColors('type = "MissionItemList"', '#c084fc', '#281745'),
    nodeColors('type = "MissionItemSceneSequencer"', '#38bdf8', '#0d2847'),
    nodeColors('type = "MissionItemFertileGround"', '#34d399', '#092e20'),
    nodeColors('type = "DLCMissionAddon"', '#fb7185', '#3b121e'),
    {
        selector: 'node[kind = "gate"]',
        style: {
            'border-style': 'dashed',
            'border-color': '#94a3b8',
            'border-width': 2,
            'background-color': '#1e293b',
            'shape': 'round-diamond',
            'height': '38px',
            'padding': '12px'
        }
    },
    {
        selector: 'edge',
        style: {
            'width': 2.5,
            'curve-style': 'bezier',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1.1,
            'opacity': 0.7,
            'z-index': 1,
            'transition-property': 'line-color, target-arrow-color, width, opacity',
            'transition-duration': '0.15s'
        }
    },
    edgeColors('required', '#34d399'),
    edgeColors('direct', '#34d399'),
    edgeColors('alternative', '#fbbf24', { 'line-style': 'dashed' }),
    edgeColors('completes', '#c084fc'),
    edgeColors('drives', '#f472b6', { 'line-style': 'dotted', 'width': 3 }),
    edgeColors('inverted', '#ef4444', { 'line-style': 'dashed' }),
    { selector: 'edge.edge-hidden', style: { 'display': 'none' } },

    selectionBorder('focus', '#f8fafc', 4, 100),
    selectionBorder('incoming', '#22d3ee', 3, 90),
    selectionBorder('outgoing', '#fb923c', 3, 90),
    {
        selector: 'edge.highlight-incoming, edge.highlight-outgoing',
        style: { 'width': 4, 'line-color': '#f8fafc', 'target-arrow-color': '#f8fafc', 'z-index': 999, 'opacity': 1 }
    },
    { selector: 'node.dimmed', style: { 'opacity': 0.35, 'z-index': 5 } },
    { selector: 'edge.dimmed', style: { 'opacity': 0.12, 'z-index': 0 } }
];

// ---------------------------------------------------------------------------
// Graph view
// ---------------------------------------------------------------------------
const cy = cytoscape({ container: $('cy'), style: cyStyle, wheelSensitivity: 0.25, minZoom: 0.02, maxZoom: 3.5 });

cy.on('tap', (evt) => {
    if (evt.target === cy) clearHighlighting();
    else if (evt.target.isNode()) selectNode(evt.target.id(), false);
});

// Cytoscape draws on one canvas, so the cursor has to follow its events.
const setCursor = (cursor) => { cy.container().style.cursor = cursor; };
setCursor('grab');
cy.on('mouseover', 'node', (evt) => setCursor(evt.target.grabbable() ? 'grab' : 'pointer'));
cy.on('mouseout free', 'node', () => setCursor('grab'));
cy.on('grab', 'node', () => setCursor('grabbing'));
cy.on('mousedown mouseup', (evt) => {
    if (evt.target === cy) setCursor(evt.type === 'mousedown' ? 'grabbing' : 'grab');
});

const layoutCache = new Map(); // `${mode}::${scope}` -> elements with their positions

function renderGraph() {
    const key = `${currentMode}::${currentScope}`;
    const cached = layoutCache.get(key);
    clearHighlighting();
    cy.batch(() => {
        // Edges first: removing an edge can restyle the nodes at its ends, and
        // cytoscape throws (leaving an empty graph) if those are gone already.
        cy.edges().remove();
        cy.nodes().remove();
        cy.add(cached || getGraphElements(currentMode, currentScope));
    });

    if (!cached) {
        cy.layout({
            name: 'dagre',
            rankDir: 'BT', // edges run from a prerequisite to what it unlocks, so the root ends up on top
            nodeSep: 75,
            rankSep: 115,
            edgeSep: 25,
            ranker: 'network-simplex',
            acyclicer: 'greedy',
            edgeWeight: (edge) => edge.data('edgeType') === 'inverted' ? 1 : 4,
            padding: 40,
            spacingFactor: 1.1,
            nodeDimensionsIncludeLabels: true // otherwise dagre spaces the nodes as if they were tiny
        }).run();
        tidyNodePositions();
        layoutCache.set(key, cy.elements().jsons());
    }

    syncInvertedEdgesVisibility();
    const root = cy.getElementById(scopeRoot(currentScope));
    cy.zoom(0.85);
    cy.center(root);
    selectNode(root.id(), false, false);
}

// dagre leaves loosely attached nodes far to the side, see tidy-layout.js.
// "All Missions" gets fewer passes: the first ones do most of the work, and
// there each pass takes a noticeable fraction of a second.
function tidyNodePositions() {
    const nodes = cy.nodes().toArray();
    const index = new Map(nodes.map((n, i) => [n.id(), i]));
    const boxes = nodes.map(n => ({ ...n.position(), w: n.outerWidth(), h: n.outerHeight() }));
    const edges = cy.edges().map(e => ({ s: index.get(e.data('source')), t: index.get(e.data('target')) }));
    tidyLayout(boxes, edges, nodes.length > 300 ? 2 : 12);
    cy.batch(() => nodes.forEach((n, i) => n.position('x', boxes[i].x)));
}

// ---------------------------------------------------------------------------
// Selection highlighting
// ---------------------------------------------------------------------------
let highlighted = []; // [{ node, relation: 'focus' | 'incoming' | 'outgoing' }], the selected node first

function clearHighlighting() {
    cy.batch(() => {
        cy.elements().removeClass('highlight-focus highlight-incoming highlight-outgoing dimmed');
        cy.nodes().ungrabify();
    });
    highlighted = [];
    updateOffscreenIndicators();
}

function highlightNeighborhood(cyNode) {
    const incoming = cyNode.incomers();
    const outgoing = cyNode.outgoers();
    cy.batch(() => {
        clearHighlighting();
        cy.elements().difference(cyNode.closedNeighborhood()).addClass('dimmed');
        cyNode.addClass('highlight-focus').grabify();
        incoming.addClass('highlight-incoming');
        outgoing.addClass('highlight-outgoing');
    });
    highlighted = [
        { node: cyNode, relation: 'focus' },
        ...incoming.nodes().map(node => ({ node, relation: 'incoming' })),
        ...outgoing.nodes().map(node => ({ node, relation: 'outgoing' }))
    ];
    updateOffscreenIndicators();
}

// ---------------------------------------------------------------------------
// Offscreen indicators
//
// A selected node can have up to about 27 connections, many of them outside the
// canvas. Each of those gets a small arrow on the edge of the canvas that points
// at it, in the colour of its relation. Clicking an arrow goes to that node.
// ---------------------------------------------------------------------------
const INDICATOR_INSET = 12; // px from the edge of the canvas
const MAX_INDICATORS = 9;   // the rest is collapsed into "+N"

const offscreenOverlay = document.createElement('div');
offscreenOverlay.className = 'offscreen-overlay';
['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick'].forEach(type => {
    offscreenOverlay.addEventListener(type, (e) => e.stopPropagation()); // keep these from reaching the graph
});
cy.container().appendChild(offscreenOverlay);

cy.on('viewport', updateOffscreenIndicators);
cy.on('drag position', 'node', updateOffscreenIndicators);
window.addEventListener('resize', () => {
    cy.resize();
    updateOffscreenIndicators();
});

// Pushes indicators on the same edge apart if any of them would overlap.
function spreadIndicators(indicators, axis, gap, margin, size) {
    indicators.sort((a, b) => a[axis] - b[axis]);
    if (!indicators.some((ind, i) => i && ind[axis] - indicators[i - 1][axis] < gap)) return;
    indicators.forEach((ind, i) => { if (i) ind[axis] = Math.max(ind[axis], indicators[i - 1][axis] + gap); });
    const overflow = indicators.at(-1)[axis] - (size - margin);
    if (overflow > 0) indicators.forEach((ind, i) => { ind[axis] = Math.max(ind[axis] - overflow, margin + i * gap); });
}

function addIndicator(className, x, y, title, html, onClick) {
    const el = document.createElement('div');
    el.className = `offscreen-indicator ${className}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.title = title;
    el.innerHTML = html;
    el.addEventListener('click', onClick);
    offscreenOverlay.appendChild(el);
}

function updateOffscreenIndicators() {
    offscreenOverlay.innerHTML = '';
    if (!highlighted.length) return;

    const w = cy.width(), h = cy.height();
    const right = w - INDICATOR_INSET, bottom = h - INDICATOR_INSET;
    const onScreen = ({ x, y }) => x >= 0 && x <= w && y >= 0 && y <= h;

    // Arrows sit where the line from the selected node leaves the canvas, or
    // the line from the middle of the canvas if that node is not visible.
    const focus = highlighted[0].node.renderedPosition();
    const origin = onScreen(focus)
        ? { x: clamp(focus.x, INDICATOR_INSET, right), y: clamp(focus.y, INDICATOR_INSET, bottom) }
        : { x: w / 2, y: h / 2 };

    const offscreen = highlighted.map(entry => ({ ...entry, pos: entry.node.renderedPosition() }))
        .filter(({ pos }) => !onScreen(pos))
        .map(({ node, relation, pos }) => {
            const dx = pos.x - origin.x, dy = pos.y - origin.y;
            const toSide = dx ? ((dx > 0 ? right : INDICATOR_INSET) - origin.x) / dx : Infinity;
            const toTop = dy ? ((dy > 0 ? bottom : INDICATOR_INSET) - origin.y) / dy : Infinity;
            return {
                node,
                relation,
                distance: Math.hypot(pos.x - focus.x, pos.y - focus.y),
                angle: Math.atan2(dy, dx) * 180 / Math.PI,
                ...(toSide <= toTop
                    ? { edge: dx > 0 ? 'right' : 'left', x: dx > 0 ? right : INDICATOR_INSET, y: clamp(origin.y + toSide * dy, 20, h - 20) }
                    : { edge: dy > 0 ? 'bottom' : 'top', x: clamp(origin.x + toTop * dx, 90, w - 90), y: dy > 0 ? bottom : INDICATOR_INSET })
            };
        })
        .sort((a, b) => a.distance - b.distance);

    const shown = offscreen.slice(0, MAX_INDICATORS);
    const hiddenCount = offscreen.length - shown.length;
    const onEdge = (edge) => shown.filter(ind => ind.edge === edge);
    ['left', 'right'].forEach(edge => spreadIndicators(onEdge(edge), 'y', 32, 24, h));
    ['top', 'bottom'].forEach(edge => spreadIndicators(onEdge(edge), 'x', 120, 85, w));

    shown.forEach(({ node, relation, edge, x, y, angle }) => addIndicator(
        `offscreen-${relation} offscreen-edge-${edge}`, x, y, nodeMap.get(node.id()).displayName,
        `<span class="offscreen-arrow" style="--arrow-angle:${angle}deg;"></span><span class="offscreen-label">${esc(node.data('shortLabel'))}</span>`,
        () => selectNode(node.id(), true, true, false)
    ));
    if (hiddenCount) {
        addIndicator('offscreen-more', right, bottom, `${hiddenCount} more offscreen -- click to fit all`, `+${hiddenCount}`, () => {
            cy.stop();
            cy.animate({ fit: { eles: cy.nodes().not('.dimmed'), padding: 60 } }, { duration: 300 });
        });
    }
}

// ---------------------------------------------------------------------------
// Legend and toolbar
// ---------------------------------------------------------------------------
let showInvertedEdges = true;

function syncInvertedEdgesVisibility() {
    cy.edges('[edgeType = "inverted"]').toggleClass('edge-hidden', !showInvertedEdges);
}

const legendItem = (swatch, label, title = '') =>
    `<span class="legend-item" title="${title}"><span class="legend-swatch" style="${swatch}"></span>${label}</span>`;
const lineItem = (color, label) => legendItem(`background: var(--accent-${color});`, label);
const boxItem = (color, label, line = 'solid') => legendItem(`border: 2px ${line} var(--${color});`, label);

const DRIVES_LEGEND = legendItem(
    'border-top: 3px dotted var(--accent-pink); border-radius: 0; width: 18px; height: 3px;',
    'Its scene waits for this',
    'Not a requirement: the scene of one mission sends a signal, starts a fight or raises a counter that the other mission waits for'
);
const EDGE_LEGENDS = {
    critical: `
        ${lineItem('emerald', 'Prerequisite')}
        ${lineItem('purple', 'Completes this')}
        ${lineItem('amber', 'Alternative (pick 1 of N)')}
        ${DRIVES_LEGEND}`,
    unlock: `
        ${lineItem('emerald', 'Requires completed or unlocked')}
        ${lineItem('red', 'Requires NOT completed (stay-active)')}
        ${DRIVES_LEGEND}
        <label class="legend-toggle-item" title="Toggle inverted stay-active requirement edges">
            <input type="checkbox" id="toggleInvertedEdges" />
            <span>Show stay-active lines</span>
        </label>`
};

function updateLegend() {
    $('treeLegend').innerHTML = `
        <span class="legend-group-label">Edges</span>
        ${EDGE_LEGENDS[currentMode]}
        <span class="legend-group-label">Node type</span>
        ${boxItem('accent-purple', 'List')}
        ${boxItem('accent-blue', 'Sequencer')}
        ${boxItem('accent-emerald', 'Fertile Ground')}
        ${boxItem('accent-rose', 'DLC Addon')}
        ${boxItem('text-muted', 'AND/OR Gate', 'dashed')}
        <span class="legend-group-label">Selected node</span>
        ${boxItem('accent-white', 'Selected (draggable)')}
        ${boxItem('accent-cyan', 'Upstream of it')}
        ${boxItem('accent-orange', 'Downstream of it')}
        <span class="legend-item" style="opacity: 0.6;">Unrelated (faded)</span>
        <span class="legend-item">Click a node to highlight its connections</span>`;

    const toggle = $('toggleInvertedEdges');
    if (!toggle) return;
    toggle.checked = showInvertedEdges;
    toggle.addEventListener('change', () => {
        showInvertedEdges = toggle.checked;
        syncInvertedEdgesVisibility();
    });
}

const modeButtons = { critical: $('modeCriticalBtn'), unlock: $('modeUnlockBtn') };
Object.entries(modeButtons).forEach(([mode, button]) => button.addEventListener('click', () => {
    if (mode === currentMode) return;
    currentMode = mode;
    Object.values(modeButtons).forEach(b => b.classList.toggle('btn-active', b === button));
    updateLegend();
    renderGraph();
}));

$('scopeFilter').addEventListener('change', (e) => {
    currentScope = e.target.value;
    renderGraph();
});

const zoomBy = (factor) => cy.zoom({
    level: cy.zoom() * factor,
    renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 }
});
$('fitBtn').addEventListener('click', () => cy.fit(undefined, 40));
$('zoomInBtn').addEventListener('click', () => zoomBy(1.3));
$('zoomOutBtn').addEventListener('click', () => zoomBy(1 / 1.3));

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------
const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text).replace(/[&<>"']/g, ch => HTML_ENTITIES[ch]);
const codeName = (name) => `<code class="logic-code">${esc(name)}</code>`;
const subLine = (html) => `<div class="logic-sub">${html}</div>`;
const bulletList = (items) => `<ul class="logic-list">${items.map(html => `<li>${html}</li>`).join('')}</ul>`;
const conditionTag = (kind, text) => `<span class="req-condition-tag cond-${kind}">${text}</span>`;

function missionLink(id) {
    const node = nodeMap.get(id);
    return node ? `<a class="logic-link" onclick="selectNode('${id}')" title="${id}">${esc(node.displayName)}</a>` : codeName(id);
}

// A scene is shown by the mission it belongs to, which is what can be clicked.
function sceneLink(name, currentMission) {
    const owners = sceneOwners.get(name);
    if (!owners) return `scene ${codeName(name)}`;
    const others = owners.filter(id => id !== currentMission);
    return others.length ? `${others.map(missionLink).join(' or ')} (${codeName(name)})` : `this mission's scene ${codeName(name)}`;
}

function renderList(listId, items, emptyText, render) {
    $(listId).innerHTML = items.length ? items.map(render).join('') : `<li class="empty-state">${emptyText}</li>`;
}

// A clickable mission in one of the inspector's lists
function missionItem(id, color, tag = '', note = '') {
    const { displayName } = nodeMap.get(id);
    return `
        <li class="conn-item" onclick="selectNode('${id}')">
            <div class="conn-head"><strong style="color: var(--accent-${color});">${esc(displayName)}</strong>${tag}</div>
            ${displayName === id ? '' : `<div class="conn-note conn-id">${id}</div>`}
            ${note && `<div class="conn-note">${note}</div>`}
        </li>`;
}

// ---------------------------------------------------------------------------
// Scene logic (what a scene waits for, from scene-logic.js)
//
// `ctx` is { scene, mission }: where the text is shown, so that it can say
// "this scene" instead of a link to itself.
// ---------------------------------------------------------------------------
function areaText([low, high]) {
    const ranges = ['x', 'y', 'z'].map((axis, i) => `${axis} ${low[i].toFixed(1)} to ${high[i].toFixed(1)}`);
    const middle = low.map((v, i) => ((v + high[i]) / 2).toFixed(1));
    return `<div class="logic-coords">${ranges.join(', ')}<br>middle ${middle.join(', ')}</div>`;
}

const SWITCH_LABELS = { on: 'Switched on by', off: 'Switched off by', switch: 'Switched on or off by' };

function boxHtml({ name, areas = [], switched = [] }, ctx) {
    const switches = Object.entries(SWITCH_LABELS).map(([how, label]) => {
        const by = switched.filter(s => s.how === how && !(how === 'off' && s.name === ctx.scene));
        return by.length ? subLine(`${label}: ${by.map(s => senderHtml({ ...s, kind: s.by }, null)).join('; ')}`) : '';
    });
    return `<div class="logic-box">${codeName(name)}${areas.map(areaText).join('')}${switches.join('')}</div>`;
}

function senderHtml({ kind, name, what, pos, areas = [] }, currentMission) {
    switch (kind) {
        case 'scene': return sceneLink(name, currentMission);
        case 'launch': return `${sceneLink(name, currentMission)}, which launches it`;
        case 'mission': return missionLink(name);
        default: {
            const where = pos ? ` at ${pos.map(v => v.toFixed(1)).join(', ')}` : '';
            return `${what ? `${esc(what)} ` : ''}${codeName(name)}${where}${areas.map(areaText).join('')}`;
        }
    }
}

function senderListHtml(title, senders = [], ctx) {
    if (!senders.length) return '';
    const items = senders.map(s => senderHtml(s, ctx.mission));
    return subLine(items.length === 1 ? `${title}: ${items[0]}` : `${title} any of:${bulletList(items)}`);
}

function counterHtml({ scene, changedBy }, ctx) {
    const keeper = scene && scene !== ctx.scene ? subLine(`Counter kept by: ${sceneLink(scene, ctx.mission)}`) : '';
    const changes = changedBy.map(c => `${esc(c.how)} by ${c.scene === ctx.scene ? 'this scene' : sceneLink(c.scene, ctx.mission)}`);
    if (!changes.length) return keeper;
    return keeper + subLine(changes.length === 1 ? `The counter is ${changes[0]}` : `The counter is:${bulletList(changes)}`);
}

function conditionHtml(cond, ctx) {
    const not = cond.not ? '<span class="logic-not">Not true:</span> ' : '';
    const group = cond.all || cond.any;
    if (group) {
        const title = cond.all ? 'All of these at the same time' : 'Any one of these';
        return `<div>${not}${title}:${bulletList(group.map(c => conditionHtml(c, ctx)))}</div>`;
    }
    const { text, boxes = [], arena, arenaStartHealth, startedBy, from, unknownSender, counter } = cond;
    const health = arenaStartHealth ? `, the enemy starts it with ${arenaStartHealth.join('% or ')}% health` : '';
    return [
        `<div>${not}${esc(text)}</div>`,
        ...boxes.map(box => boxHtml(box, ctx)),
        arena ? subLine(`Fight: ${codeName(arena)}${health}`) : '',
        senderListHtml('Fight started by', startedBy, ctx),
        senderListHtml('Sent by', from, ctx),
        unknownSender ? subLine('What sends it was not found in the game files.') : '',
        counter ? counterHtml(counter, ctx) : ''
    ].join('');
}

function stepTitle(step, ctx) {
    switch (step.do) {
        case 'wait': return `<b>Waits until</b>${step.times ? ` (asked ${step.times} times in a row)` : ''}`;
        case 'jump': return `<b>Goes ${step.back ? 'back ' : ''}to ${step.goto === 0 ? 'the end of the scene' : `step ${step.goto}`}</b>`;
        case 'done': return '<b class="logic-done">Completes the mission</b>';
        case 'stop': return '<b class="logic-stop">Ends without completing</b>';
        case 'random': return `<b>Plays one of ${step.choices} parts</b>, picked at random`;
        case 'launch': return `<b>Launches</b> ${sceneLink(step.scene, ctx.mission)}`;
        case 'count': return `<b>${esc(step.text)}</b>${step.scene && step.scene !== ctx.scene ? ` of ${sceneLink(step.scene, ctx.mission)}` : ''}`;
    }
}

function stepHtml(step, ctx) {
    const alongside = step.alongside ? '<span class="logic-note">At the same time: </span>' : '';
    if (!step.if) return `<li>${alongside}${stepTitle(step, ctx)}</li>`;
    const when = ['wait', 'random'].includes(step.do) ? '' : step.untilTrue ? ' as soon as' : ' if';
    return `<li>${alongside}${stepTitle(step, ctx)}${when}<div class="logic-cond">${conditionHtml(step.if, ctx)}</div></li>`;
}

function finishText({ finish, steps }) {
    const numbers = steps.flatMap((step, i) => step.do === 'done' ? [i + 1] : []);
    const last = numbers.pop();
    const where = `step ${numbers.length ? `${numbers.join(', ')} or ` : ''}${last} above.`;
    switch (finish) {
        case 'done': return `At ${where}`;
        case 'both': return `When it has played to its end, or earlier at ${where}`;
        case 'never': return 'Never. The scene has no way to complete the mission, it only does its job each time it runs.';
        default: return 'When it has played to its end.';
    }
}

function effectText({ do: kind, name, how, health }, ctx) {
    if (kind === 'signal') return `Sends a signal to ${sceneLink(name, ctx.mission)}`;
    if (kind === 'arena') return `Fight ${codeName(name)}: ${esc(how)}${health ? `, enemy at ${health}% health` : ''}`;
    return `Switches box ${codeName(name)} ${how === 'switch' ? 'on or off' : esc(how)}`;
}

const collapsed = (summary, html) => `<details class="logic-details"><summary>${summary}</summary>${html}</details>`;
const LONG_SCENE_STEPS = 10; // longer scenes start collapsed

function sceneCardHtml(sceneName, index, total, missionId) {
    const { start, steps, effects = [], finish } = sceneLogic[sceneName];
    const ctx = { scene: sceneName, mission: missionId };
    const label = (text) => `<div class="logic-label">${text}</div>`;
    const stepList = `<ol class="logic-steps">${steps.map(step => stepHtml(step, ctx)).join('')}</ol>`;
    return `
        <li class="scene-card">
            ${total > 1 ? `<span class="logic-note">Scene ${index + 1} of ${total}</span> ` : ''}${codeName(sceneName)}
            ${label('Starts when')}
            ${conditionHtml(start, ctx)}
            ${steps.length > LONG_SCENE_STEPS ? collapsed(`While it plays: ${steps.length} steps`, stepList) : ''}
            ${steps.length && steps.length <= LONG_SCENE_STEPS ? label('While it plays') + stepList : ''}
            ${label('Completes the mission')}
            <div>${finishText({ finish, steps })}</div>
            ${effects.length ? collapsed(`What it does to others (${effects.length})`, bulletList(effects.map(fx => effectText(fx, ctx)))) : ''}
        </li>`;
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------
function sceneCompletionText({ scenes, seqModeName }) {
    const count = scenes.length;
    if (!count) {
        return 'This mission holds no scene in the game files, so there is nothing to wait for. It should complete as soon as it is unlocked: the first shapeshifter fight of the Epilogue, for example, waits for an empty mission like this one.';
    }
    const never = scenes.filter(s => sceneLogic[s.sceneName].finish === 'never').length;
    if (never) {
        const [subject, object] = count === 1 ? ['its scene has', 'scene'] : [`${never} of its ${count} scenes have`, 'scenes'];
        return `This mission never completes: ${subject} no way to finish it. No other mission waits for it, it only keeps its ${object} available.`;
    }
    if (count === 1) return 'Completes when its scene completes it. What the scene waits for:';
    return `Completes when all ${count} scenes below are done. They ${seqModeName === 'Serial' ? 'play one after another, in this order' : 'run side by side, in any order'}.`;
}

function completionHtml(node) {
    const { rule, triggers } = node.completion;
    const note = (text) => `<li class="completion-note">${text}</li>`;
    switch (rule) {
        case 'scene-termination':
            return note(sceneCompletionText(node))
                + node.scenes.map((s, i, all) => sceneCardHtml(s.sceneName, i, all.length, node.id)).join('');
        case 'internal-signal':
            return note(`Completes as soon as ${triggers.length > 1 ? 'any one of these completes' : 'this completes'}:`)
                + triggers.map(id => missionItem(id, 'amber')).join('');
        case 'gate-combine':
            return note(`Passes once ${node.gateType === 'Or' ? 'any one of the inputs above is' : 'all of the inputs above are'} met.`);
        case 'not-decoded':
            return note('This item could not be fully decoded from the dump, so its completion rule is unknown.');
        default:
            return note('Nothing inside this list is wired to complete it. What the game does with it then is not known.');
    }
}

const ACTION_TIMING = ['When unlocked', 'When completed', 'On update', 'On a scene output', 'On a mission event'];

function actionText({ op, target, targets, action }, currentMission) {
    switch (op) {
        case 'navzone': return `NavZone action ${action}${targets.length ? ` → ${targets.map(codeName).join(', ')}` : ''}`;
        case 'autosave': return 'The game saves (autosave)';
        case 'signal': return `Sends a signal to ${sceneLink(target, currentMission)}`;
        case 'game-stage': return `Sets the game stage to "${esc(target)}"`;
        case 'land-state': return `Sets the land to "${esc(target)}"`;
        default: return `${op === 'activate' ? 'Switches on' : 'Switches off'} ${target ? codeName(target) : 'something the file does not name'}`;
    }
}

const FLAG_LABELS = {
    milestone: 'Milestone',
    persistent: 'Persistent',
    alwaysLoaded: 'Always Loaded',
    resetWhenCompleted: 'Resets On Complete'
};

function flagsText(node) {
    if (node.kind === 'gate') return '—';
    const flags = Object.keys(FLAG_LABELS).filter(key => node[key]).map(key => FLAG_LABELS[key]);
    if (node.missionActType !== 'Invalid') flags.push(node.missionActType);
    return flags.join(', ') || 'None';
}

function renderInspector(node) {
    const { id, displayName, requirements, parents, children = [], actions = [], scenes = [] } = node;
    const isGate = node.kind === 'gate';
    const typeLabel = typeLabelFor(node);

    Object.entries({
        inspectName: displayName,
        inspectId: id,
        inspectHash: isGate ? `${typeLabel} owned by ${nodeMap.get(node.owner).displayName}` : node.hash,
        inspectToggleLabel: displayName,
        peekTitle: displayName,
        peekBadge: typeLabel,
        metaType: isGate ? typeLabel : node.type,
        metaSeqMode: node.seqModeName || 'None',
        metaPorts: requirements.length,
        metaFlags: flagsText(node),
        inspectRaw: JSON.stringify(scenes.length
            ? { ...node, sceneLogic: Object.fromEntries(scenes.map(s => [s.sceneName, sceneLogic[s.sceneName]])) }
            : node, null, 2)
    }).forEach(([elementId, text]) => { $(elementId).innerText = text; });

    renderList('inspectReqList', requirements, 'No unlock requirements.', ({ source, inverted, port }) => {
        const target = nodeMap.get(source);
        const tag = inverted ? conditionTag('inverted', `NOT ${port} (!)`) : conditionTag('direct', port);
        return missionItem(source, inverted ? 'red' : 'blue', tag, `Port: ${port}${target.kind === 'gate' ? ` · ${typeLabelFor(target)}` : ''}`);
    });
    renderList('inspectImplicitParentList', isGate ? [node.owner] : parents, 'No parent list — nothing implicit to satisfy.',
        parent => missionItem(parent, 'rose', '<span class="conn-note">must be active</span>'));
    $('inspectCompletionList').innerHTML = completionHtml(node);

    const driveItem = (other, link) => missionItem(other, 'pink', conditionTag('drives', [...link.kinds].map(kind => LINK_LABELS[kind]).join(', ')));
    renderList('inspectDrivenByList', driveLinks.filter(l => l.target === id), 'Its scenes do not wait for another mission.', l => driveItem(l.source, l));
    renderList('inspectDrivesList', driveLinks.filter(l => l.source === id), 'No other mission waits for its scenes.', l => driveItem(l.target, l));

    const dependents = missionNodes.flatMap(n => n.requirements.filter(r => r.source === id).map(r => ({ ...r, id: n.id })));
    renderList('inspectDepList', dependents, 'No downstream nodes require this.', dep => dep.inverted
        ? missionItem(dep.id, 'red', conditionTag('inverted', 'Requires Incomplete'))
        : missionItem(dep.id, 'purple', conditionTag('direct', dep.port === 'Unlocked' ? 'Requires Unlocked' : 'Requires Complete')));
    renderList('inspectContainsList', children, isGate ? 'Gates do not contain items.' : 'This item contains no child mission items.',
        child => missionItem(child, 'emerald'));
    renderList('inspectActionsList', actions, 'This item fires no mission actions.', ({ timing, effects }) => `
        <li class="conn-item">
            <div class="conn-note">${ACTION_TIMING[timing]}</div>
            ${effects.map(fx => `<div class="conn-action">${actionText(fx, id)}</div>`).join('')}
        </li>`);
}

function selectNode(id, centerGraph = true, highlight = true, changeZoom = true) {
    const cyNode = cy.getElementById(id); // empty if the node is not in the current scope
    if (cyNode.length && highlight) highlightNeighborhood(cyNode);
    if (cyNode.length && centerGraph) {
        const zoom = changeZoom ? Math.max(cy.zoom(), 0.75) : cy.zoom();
        cy.stop();
        cy.animate({ center: { eles: cyNode }, zoom }, { duration: 250 });
    }
    renderInspector(nodeMap.get(id));
}
window.selectNode = selectNode; // for the inline onclick handlers

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
const searchInput = $('nodeSearchInput');
$('nodeSearchList').innerHTML = missionNodes.map(n => `<option value="${esc(n.displayName)}">${n.id}</option>`).join('');

function jumpToSearch() {
    const query = searchInput.value.trim().toLowerCase();
    if (!query) return;
    const find = (matches) => missionNodes.find(n => matches(n.displayName.toLowerCase()) || matches(n.id.toLowerCase()));
    const target = find(text => text === query) || find(text => text.includes(query));
    if (target) selectNode(target.id);
}
searchInput.addEventListener('change', jumpToSearch);
searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') jumpToSearch(); });

// ---------------------------------------------------------------------------
// Inspector panel (a side panel on desktop, a sheet from the bottom on phones)
// ---------------------------------------------------------------------------
const aside = $('inspectorAside');
const appContainer = document.querySelector('.app-container');

const isInspectorOpen = () => isMobile() ? aside.classList.contains('sheet-open') : !appContainer.classList.contains('aside-collapsed');

function setInspectorOpen(open) {
    if (isMobile()) {
        aside.classList.toggle('sheet-open', open);
        $('sheetBackdrop').classList.toggle('active', open);
    } else {
        appContainer.classList.toggle('aside-collapsed', !open);
    }
    $('inspectorToggleBtn').classList.toggle('active', open);
    setTimeout(() => cy.resize(), 260); // after the CSS transition
}

$('inspectorToggleBtn').addEventListener('click', () => setInspectorOpen(!isInspectorOpen()));
$('mobilePeekBar').addEventListener('click', () => setInspectorOpen(true));
['sheetCloseBtn', 'sheetBackdrop', 'sheetDragHandle'].forEach(id => $(id).addEventListener('click', () => setInspectorOpen(false)));

// Keep --navbar-height in step with the rendered navbar and toolbar.
const headerParts = [document.querySelector('popruns-navbar'), $('appToolbar')];
function updateNavbarHeight() {
    const height = headerParts.reduce((sum, el) => sum + el.offsetHeight, 0);
    document.documentElement.style.setProperty('--navbar-height', `${height}px`);
}
const headerObserver = new ResizeObserver(updateNavbarHeight);
headerParts.forEach(el => headerObserver.observe(el));

// ---------------------------------------------------------------------------
// Copy the current view as PNG or SVG
// ---------------------------------------------------------------------------
const EXPORT_BACKGROUND = '#0b111e';

// The part of the canvas that has nodes in it, plus a margin
function viewportCrop() {
    const w = cy.width(), h = cy.height(), margin = 28;
    const nodes = cy.nodes().filter(n => {
        const box = n.renderedBoundingBox();
        return box.x2 > 0 && box.x1 < w && box.y2 > 0 && box.y1 < h;
    });
    if (!nodes.length) return { x: 0, y: 0, w, h };
    const box = nodes.union(nodes.edgesWith(nodes)).renderedBoundingBox();
    const x = Math.max(0, Math.floor(box.x1 - margin)), y = Math.max(0, Math.floor(box.y1 - margin));
    return { x, y, w: Math.min(w, Math.ceil(box.x2 + margin)) - x, h: Math.min(h, Math.ceil(box.y2 + margin)) - y };
}

async function pngBlob() {
    const crop = viewportCrop();
    const img = new Image();
    img.src = cy.png({ scale: clamp(cy.zoom() * 3.5, 3, 6), bg: EXPORT_BACKGROUND });
    await img.decode();

    const ratio = img.width / cy.width();
    const [x, y, w, h] = [crop.x, crop.y, crop.w, crop.h].map(v => Math.round(v * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(w, img.width - x);
    canvas.height = Math.min(h, img.height - y);
    canvas.getContext('2d').drawImage(img, -x, -y);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

function svgBlob() {
    const { x, y, w, h } = viewportCrop();
    const svg = new DOMParser().parseFromString(cy.svg({ bg: EXPORT_BACKGROUND }), 'image/svg+xml').documentElement;
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
}

function download(blob, extension) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `pop2008_graph_${currentScope}_${currentMode}.${extension}`;
    link.click();
    URL.revokeObjectURL(link.href);
}

function setupCopyButton(button, format, makeBlob, copy) {
    button.addEventListener('click', async () => {
        let message = 'Failed';
        try {
            const blob = await makeBlob();
            if (navigator.clipboard) await copy(blob);
            else download(blob, format.toLowerCase());
            message = navigator.clipboard ? `Copied ${format}!` : `Downloaded ${format}`;
        } catch (err) {
            console.error(`Failed to copy ${format}:`, err);
        }
        button.innerText = message;
        button.classList.toggle('btn-active', message !== 'Failed');
        setTimeout(() => {
            button.innerText = `Copy ${format}`;
            button.classList.remove('btn-active');
        }, 1800);
    });
}
setupCopyButton($('copyPngBtn'), 'PNG', pngBlob, blob => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]));
setupCopyButton($('copySvgBtn'), 'SVG', svgBlob, async blob => navigator.clipboard.writeText(await blob.text()));

// ---------------------------------------------------------------------------
// Initial render
// ---------------------------------------------------------------------------
updateLegend();
updateNavbarHeight();
cy.resize(); // the legend has just changed the size of the canvas
renderGraph();
