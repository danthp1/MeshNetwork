/**
 * Joins independently calculated plan sections into ONE network for the whole
 * area: unique node ids, section-local coverage cells mapped to global cell ids,
 * and estimated roof-to-roof links between nodes of neighbouring sections.
 */
import type { Candidate, MeshLink } from "./client-mesh-core";
import type { NetworkPlan } from "./network-mesh-core";
import type { SimulationBase } from "./mesh-simulation";
import { simulateFailures } from "./mesh-simulation";
import { estimateRoofLink } from "./dynamic-mesh-source";
import type { RadioSettings } from "./radio-presets";

type Point = [number, number];
export type AreaSection = {
    id: string;
    network: NetworkPlan;
    /** 41×41 WGS84 grid vertices of the section's 40×40 cells. */
    vertices?: Float64Array;
    /** Worker output: per node the covered cells and their CNN path loss (dB). */
    nodeCoverage?: Record<string, number[]>;
    nodeCellLoss?: Record<string, number[]>;
};
export type AreaNetwork = {
    base: SimulationBase;
    /** Merged node id → section index and original node. */
    origin: Map<string, { section: number; node: Candidate }>;
    crossLinks: MeshLink[];
    /** Merged ids of the user's existing (fixed) nodes. */
    existingIds: Set<string>;
    cellRing: (cell: number) => Point[] | null;
    /** Best (lowest) CNN path loss per global cell over the given nodes: the heatmap. */
    cellLoss: (ids: Iterable<string>) => Map<number, number>;
};

const CELLS = 1600;
const MAX_CROSS_LINK_M = 2500;
const CROSS_LINKS_PER_SECTION_PAIR = 2;
const CROSS_LINKS_PER_NODE = 2;
const key = (section: string, id: string) => `${section}:${id}`;

export function mergeAreaNetwork(
    sections: AreaSection[],
    ground?: (points: Point[]) => ArrayLike<number> | null,
    radio?: RadioSettings,
): AreaNetwork {
    const nodes: Candidate[] = [],
        links: MeshLink[] = [],
        nodeCoverage: Record<string, number[]> = {},
        buildingCells: [number, number][] = [],
        origin = new Map<string, { section: number; node: Candidate }>(),
        nodeLoss = new Map<string, Map<number, number>>(),
        existingIds = new Set<string>();
    let targetCount = 0,
        buildingTargetCount = 0;
    // A node may appear in several sections: where it was placed, and as a fixed
    // border node of its neighbours. It is merged once, at the section that placed
    // it (else the first one); coverage of every occurrence is combined.
    const canonical = new Map<string, string>(),
        placedIn = new Map<string, number>();
    sections.forEach((section, index) => {
        const fixed = new Set(section.network.existing_ids ?? []);
        for (const node of section.network.selected_nodes)
            if (
                !placedIn.has(node.id) &&
                (!fixed.has(node.id) || !canonical.has(node.id))
            ) {
                canonical.set(node.id, key(section.id, node.id));
                if (!fixed.has(node.id)) placedIn.set(node.id, index);
            }
    });
    const seenLinks = new Set<string>();
    sections.forEach((section, index) => {
        const offset = index * CELLS,
            net = section.network,
            fixed = new Set(net.existing_ids ?? []);
        for (const node of net.selected_nodes) {
            const id = canonical.get(node.id)!;
            if (id === key(section.id, node.id)) {
                nodes.push({ ...node, id });
                origin.set(id, { section: index, node });
                if (fixed.has(node.id) && !placedIn.has(node.id))
                    existingIds.add(id);
            }
            nodeCoverage[id] = [
                ...(nodeCoverage[id] ?? []),
                ...(net.node_coverage?.[node.id] ?? []).map(
                    (cell) => cell + offset,
                ),
            ];
            const cells = section.nodeCoverage?.[node.id],
                losses = section.nodeCellLoss?.[node.id];
            if (cells && losses) {
                const map = nodeLoss.get(id) ?? new Map<number, number>();
                cells.forEach((cell, i) => map.set(cell + offset, losses[i]));
                nodeLoss.set(id, map);
            }
        }
        for (const link of net.selected_links) {
            const a = canonical.get(link.source),
                b = canonical.get(link.target);
            if (!a || !b || a === b) continue;
            const k = a < b ? `${a}|${b}` : `${b}|${a}`;
            if (seenLinks.has(k)) continue;
            seenLinks.add(k);
            links.push({ ...link, source: a, target: b });
        }
        for (const [cell, count] of net.building_cells ?? [])
            buildingCells.push([cell + offset, count]);
        targetCount += net.target_count;
        buildingTargetCount += net.building_target_count;
    });
    // Bucket nodes on a ~2.5 km grid so only nearby pairs are evaluated.
    const bucketDeg = MAX_CROSS_LINK_M / 111320,
        buckets = new Map<string, Candidate[]>(),
        cell = (p: Point) => [
            Math.floor(p[0] / (bucketDeg * 1.6)),
            Math.floor(p[1] / bucketDeg),
        ];
    for (const node of nodes) {
        const [x, y] = cell(node.wgs84 as Point),
            k = `${x}/${y}`;
        buckets.set(k, [...(buckets.get(k) ?? []), node]);
    }
    const candidates: MeshLink[] = [];
    for (const a of nodes) {
        const [x, y] = cell(a.wgs84 as Point),
            sa = origin.get(a.id)!.section;
        for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++)
                for (const b of buckets.get(`${x + dx}/${y + dy}`) ?? []) {
                    if (
                        b.id <= a.id ||
                        origin.get(b.id)!.section === sa ||
                        seenLinks.has(`${a.id}|${b.id}`)
                    )
                        continue;
                    const link = estimateRoofLink(a, b, ground, radio);
                    if (link.feasibility === "provisional_feasible")
                        candidates.push(link);
                }
    }
    // Buildings along border paths are unknown, so keep only the strongest few
    // ("gateway") links: per section pair and per node, best margin first.
    const perPair = new Map<string, number>(),
        perNode = new Map<string, number>(),
        crossLinks: MeshLink[] = [];
    for (const link of candidates.sort((x, y) => y.margin_db - x.margin_db)) {
        const sa = origin.get(link.source)!.section,
            sb = origin.get(link.target)!.section,
            pair = sa < sb ? `${sa}/${sb}` : `${sb}/${sa}`;
        if (
            (perPair.get(pair) ?? 0) >= CROSS_LINKS_PER_SECTION_PAIR ||
            (perNode.get(link.source) ?? 0) >= CROSS_LINKS_PER_NODE ||
            (perNode.get(link.target) ?? 0) >= CROSS_LINKS_PER_NODE
        )
            continue;
        perPair.set(pair, (perPair.get(pair) ?? 0) + 1);
        perNode.set(link.source, (perNode.get(link.source) ?? 0) + 1);
        perNode.set(link.target, (perNode.get(link.target) ?? 0) + 1);
        crossLinks.push(link);
    }
    // Bridges: subnets still apart get their best feasible border link, so the
    // area forms one network wherever any link is possible at all.
    const parent = new Map(nodes.map((n) => [n.id, n.id]));
    const find = (id: string): string => {
        let root = id;
        while (parent.get(root) !== root) root = parent.get(root)!;
        parent.set(id, root);
        return root;
    };
    const join = (a: string, b: string) => {
        const ra = find(a),
            rb = find(b);
        if (ra === rb) return false;
        parent.set(ra, rb);
        return true;
    };
    for (const link of [...links, ...crossLinks])
        if (parent.has(link.source) && parent.has(link.target))
            join(link.source, link.target);
    const chosen = new Set(crossLinks);
    for (const link of candidates)
        if (!chosen.has(link) && join(link.source, link.target))
            crossLinks.push(link);
    const cellRing = (global: number): Point[] | null => {
        const v = sections[Math.floor(global / CELLS)]?.vertices;
        if (!v) return null;
        const local = global % CELLS,
            r = Math.floor(local / 40),
            c = local % 40,
            at = (rr: number, cc: number): Point => [
                v[(rr * 41 + cc) * 2],
                v[(rr * 41 + cc) * 2 + 1],
            ];
        return [
            at(r, c),
            at(r, c + 1),
            at(r + 1, c + 1),
            at(r + 1, c),
            at(r, c),
        ];
    };
    const cellLoss = (ids: Iterable<string>) => {
        const best = new Map<number, number>();
        for (const id of ids)
            for (const [cell, loss] of nodeLoss.get(id) ?? [])
                if (Number.isFinite(loss) && !(best.get(cell)! <= loss))
                    best.set(cell, loss);
        return best;
    };
    return {
        cellLoss,
        base: {
            nodes,
            links: [...links, ...crossLinks],
            nodeCoverage,
            targetCount,
            buildingCells,
            buildingTargetCount,
        },
        origin,
        crossLinks,
        existingIds,
        cellRing,
    };
}

/**
 * Global clean-up after all sections: greedily drops placed nodes whose removal
 * neither splits the network nor lowers area or building coverage by more than
 * `tolerance`. Fixed (existing) nodes are never removed. Nodes covering the least
 * area of their own are tried first.
 */
export function redundantNodes(
    base: SimulationBase,
    fixed: ReadonlySet<string>,
    tolerance = 0.005,
): string[] {
    const baseline = simulateFailures(base, []),
        holders = new Map<number, number>();
    for (const cells of Object.values(base.nodeCoverage ?? {}))
        for (const cell of new Set(cells))
            holders.set(cell, (holders.get(cell) ?? 0) + 1);
    const own = (id: string) =>
        new Set(base.nodeCoverage?.[id] ?? []).size === 0
            ? 0
            : [...new Set(base.nodeCoverage?.[id] ?? [])].filter(
                  (cell) => holders.get(cell) === 1,
              ).length;
    const order = base.nodes
        .map((n) => n.id)
        .filter((id) => !fixed.has(id))
        .map((id) => ({ id, own: own(id) }))
        .sort((a, b) => a.own - b.own || (a.id < b.id ? -1 : 1));
    const removed: string[] = [];
    const drop = (now: number | null, before: number | null) =>
        now === null || before === null ? 0 : before - now;
    for (const { id } of order) {
        if (base.nodes.length - removed.length <= 2) break;
        const trial = simulateFailures(base, [...removed, id]);
        if (
            trial.components.length <= baseline.components.length &&
            trial.isolatedIds.length <= baseline.isolatedIds.length &&
            drop(trial.areaRatio, baseline.areaRatio) <= tolerance &&
            drop(trial.buildingRatio, baseline.buildingRatio) <= tolerance
        )
            removed.push(id);
    }
    return removed;
}
/** The same base without the given nodes and their links. */
export function withoutNodes(
    base: SimulationBase,
    ids: Iterable<string>,
): SimulationBase {
    const gone = new Set(ids);
    if (!gone.size) return base;
    return {
        ...base,
        nodes: base.nodes.filter((n) => !gone.has(n.id)),
        links: base.links.filter(
            (l) => !gone.has(l.source) && !gone.has(l.target),
        ),
        nodeCoverage: Object.fromEntries(
            Object.entries(base.nodeCoverage ?? {}).filter(
                ([id]) => !gone.has(id),
            ),
        ),
    };
}
