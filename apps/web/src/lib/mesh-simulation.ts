/** Failure simulation on a computed proposal: pure graph/coverage bookkeeping.
 * It re-uses the model's links and per-node coverage; it does not re-run CNN/GNN
 * and does not model hardware, power, weather or real radio availability.
 */
import type { Candidate, MeshLink } from "./client-mesh-core";
import type { NetworkPlan } from "./network-mesh-core";

export type SimulationBase = {
    nodes: Candidate[];
    links: MeshLink[];
    nodeCoverage?: Record<string, number[]>;
    targetCount: number;
    buildingCells?: [number, number][];
    buildingTargetCount: number;
};
export type SimulationOutcome = {
    failedIds: string[];
    activeIds: string[];
    components: string[][];
    /** Largest surviving connected subnet; the reference "network". */
    mainIds: string[];
    /** Active nodes cut off from the main subnet. */
    isolatedIds: string[];
    reachableRatio: number;
    links: MeshLink[];
    coveredCells: number[];
    areaRatio: number | null;
    buildingRatio: number | null;
};
export type RobustnessRow = {
    failures: number;
    meanReachable: number;
    worstReachable: number;
    meanArea: number | null;
    worstArea: number | null;
    exact: boolean;
    samples: number;
};

export function simulationBase(plan: NetworkPlan): SimulationBase {
    const cached = baseCache.get(plan);
    if (cached) return cached;
    const base = {
        nodes: plan.selected_nodes,
        links: plan.selected_links,
        nodeCoverage: plan.node_coverage,
        targetCount: plan.target_count,
        buildingCells: plan.building_cells,
        buildingTargetCount: plan.building_target_count,
    };
    baseCache.set(plan, base);
    return base;
}
/** Stable identity per result so memoized robustness runs once per proposal. */
const baseCache = new WeakMap<NetworkPlan, SimulationBase>();

function components(ids: string[], links: MeshLink[]) {
    const allowed = new Set(ids),
        adjacency = new Map(ids.map((id) => [id, [] as string[]]));
    for (const l of links)
        if (allowed.has(l.source) && allowed.has(l.target)) {
            adjacency.get(l.source)!.push(l.target);
            adjacency.get(l.target)!.push(l.source);
        }
    const seen = new Set<string>(),
        groups: string[][] = [];
    for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const queue = [id];
        for (let i = 0; i < queue.length; i++)
            for (const n of adjacency.get(queue[i])!)
                if (!seen.has(n)) {
                    seen.add(n);
                    queue.push(n);
                }
        groups.push(queue.sort());
    }
    return groups.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
}

export function simulateFailures(
    base: SimulationBase,
    failed: Iterable<string>,
): SimulationOutcome {
    const down = new Set(failed),
        all = base.nodes.map((n) => n.id),
        activeIds = all.filter((id) => !down.has(id)),
        groups = components(activeIds, base.links),
        mainIds = groups[0] ?? [],
        main = new Set(mainIds);
    const links = base.links.filter(
        (l) => !down.has(l.source) && !down.has(l.target),
    );
    const covered = new Set<number>();
    if (base.nodeCoverage)
        for (const id of mainIds)
            for (const cell of base.nodeCoverage[id] ?? []) covered.add(cell);
    let buildings: number | null = null;
    if (base.nodeCoverage && base.buildingCells && base.buildingTargetCount) {
        let count = 0;
        for (const [cell, n] of base.buildingCells)
            if (covered.has(cell)) count += n;
        buildings = count / base.buildingTargetCount;
    }
    return {
        failedIds: all.filter((id) => down.has(id)),
        activeIds,
        components: groups,
        mainIds,
        isolatedIds: activeIds.filter((id) => !main.has(id)),
        reachableRatio: all.length ? mainIds.length / all.length : 0,
        links,
        coveredCells: [...covered].sort((a, b) => a - b),
        areaRatio:
            base.nodeCoverage && base.targetCount
                ? covered.size / base.targetCount
                : null,
        buildingRatio: buildings,
    };
}

/** Single-failure impact per node, most damaging first. */
export function criticalNodes(base: SimulationBase) {
    return base.nodes
        .map((n) => {
            const o = simulateFailures(base, [n.id]);
            return {
                id: n.id,
                reachableRatio: o.reachableRatio,
                areaRatio: o.areaRatio,
                splits: o.components.length > 1,
            };
        })
        .sort(
            (a, b) =>
                a.reachableRatio - b.reachableRatio ||
                (a.areaRatio ?? 0) - (b.areaRatio ?? 0) ||
                (a.id < b.id ? -1 : 1),
        );
}

function binomial(n: number, k: number) {
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return Math.round(r);
}
function combinations(n: number, k: number, visit: (idx: number[]) => void) {
    const idx = Array.from({ length: k }, (_, i) => i);
    while (true) {
        visit(idx);
        let i = k - 1;
        while (i >= 0 && idx[i] === n - k + i) i--;
        if (i < 0) return;
        idx[i]++;
        for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
}
/** Deterministic PRNG so repeated simulations show identical numbers. */
export function seededRandom(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function randomFailures(
    ids: string[],
    count: number,
    random: () => number,
) {
    const pool = [...ids];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, Math.max(0, Math.min(count, pool.length)));
}

/** k-failure robustness: exhaustive when small, otherwise a fixed-seed sample. */
export function robustness(
    base: SimulationBase,
    maxFailures = 3,
    exactLimit = 2000,
    samples = 400,
    seed = 1,
): RobustnessRow[] {
    const ids = base.nodes.map((n) => n.id),
        rows: RobustnessRow[] = [];
    for (let k = 1; k <= Math.min(maxFailures, ids.length - 1); k++) {
        const exact = binomial(ids.length, k) <= exactLimit;
        let n = 0,
            reach = 0,
            worstReach = 1,
            area = 0,
            worstArea = 1;
        const visit = (failed: string[]) => {
            const o = simulateFailures(base, failed);
            n++;
            reach += o.reachableRatio;
            worstReach = Math.min(worstReach, o.reachableRatio);
            if (o.areaRatio !== null) {
                area += o.areaRatio;
                worstArea = Math.min(worstArea, o.areaRatio);
            }
        };
        if (exact)
            combinations(ids.length, k, (idx) => visit(idx.map((i) => ids[i])));
        else {
            const random = seededRandom(seed + k);
            for (let s = 0; s < samples; s++)
                visit(randomFailures(ids, k, random));
        }
        const hasArea = !!base.nodeCoverage;
        rows.push({
            failures: k,
            meanReachable: reach / n,
            worstReachable: worstReach,
            meanArea: hasArea ? area / n : null,
            worstArea: hasArea ? worstArea : null,
            exact,
            samples: n,
        });
    }
    return rows;
}

const EARTH_M = 6371008.8;
export function distanceM(a: number[], b: number[]) {
    const rad = Math.PI / 180,
        dLat = (b[1] - a[1]) * rad,
        dLon = (b[0] - a[0]) * rad,
        h =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(a[1] * rad) *
                Math.cos(b[1] * rad) *
                Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Area outage (e.g. power cut): every node within radius of the centre. */
export function nodesInRadius(
    nodes: Candidate[],
    center: [number, number],
    radiusM: number,
) {
    return nodes
        .filter((n) => distanceM(n.wgs84, center) <= radiusM)
        .map((n) => n.id);
}
/** Building outage: all nodes mounted on the same building. */
export function nodesOnBuilding(nodes: Candidate[], buildingId: string) {
    return nodes.filter((n) => n.building_id === buildingId).map((n) => n.id);
}

/** Coarse single-failure grade for the UI badge; graph-only, not a field rating. */
export function resilienceGrade(base: SimulationBase) {
    const critical = criticalNodes(base),
        splits = critical.filter((c) => c.splits).length,
        worst = critical.length
            ? Math.min(...critical.map((c) => c.reachableRatio))
            : 1;
    if (base.nodes.length < 2)
        return {
            label: "Zu klein",
            variant: "outline" as const,
            splits,
            worst,
        };
    if (!splits && worst >= 0.75)
        return { label: "Robust", variant: "default" as const, splits, worst };
    if (worst < 0.5)
        return {
            label: "Anfällig",
            variant: "destructive" as const,
            splits,
            worst,
        };
    return {
        label: "Eingeschränkt",
        variant: "secondary" as const,
        splits,
        worst,
    };
}
