import { MESH_GLYPH_PALETTE as PALETTE } from "@/lib/mesh-style";
import "../mesh-glyph-art.css";

type Point = { x: number; y: number };
type Ink = { nodes: string; links: string; dotted: string };

/** Fixed seed, bounded work, and batched paths: generated once, not on render. */
function composeGlyphCloud(): Ink[] {
    let seed = 0x4d455348;
    const random = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    };
    const inks = PALETTE.map(() => ({ nodes: "", links: "", dotted: "" }));
    const snap = (value: number) => Math.round(value / 2) * 2;
    const square = (x: number, y: number, size: number) =>
        `M${x - size / 2} ${y - size / 2}h${size}v${size}h-${size}Z`;
    const isQuiet = ({ x, y }: Point) =>
        ((x - 500) / 216) ** 2 + ((y - 490) / 282) ** 2 < 1.12;

    for (let cluster = 0; cluster < 36; cluster += 1) {
        // Interrupted contour, not a symmetrical ring or a regular grid.
        if ([3, 4, 17, 23, 30].includes(cluster)) continue;
        const angle = (cluster / 36) * Math.PI * 2 + (random() - 0.5) * 0.14;
        const radius = 342 + Math.sin(angle * 3 + 0.8) * 24 + random() * 32;
        const anchor = {
            x: snap(500 + Math.cos(angle) * radius),
            y: snap(490 + Math.sin(angle) * radius * 1.02),
        };
        const fuller = Math.sin(angle * 2) > 0.25;
        const count = fuller
            ? 23 + Math.floor(random() * 12)
            : 12 + Math.floor(random() * 10);
        const baseColor =
            (cluster * 5 + Math.floor(random() * 3)) % PALETTE.length;
        const points: Point[] = [anchor];

        for (let node = 0; node < count; node += 1) {
            // Occasionally fork from an earlier node to form little tangles.
            const from =
                points[
                    node % 4 === 0
                        ? Math.floor(random() * points.length)
                        : points.length - 1
                ];
            const horizontal = random() > 0.5;
            const direction = random() > 0.5 ? 1 : -1;
            const step = (3 + Math.floor(random() * 5)) * 4;
            const to = {
                x: snap(
                    from.x +
                        (horizontal ? direction * step : (random() - 0.5) * 16),
                ),
                y: snap(
                    from.y +
                        (horizontal ? (random() - 0.5) * 16 : direction * step),
                ),
            };
            if (
                isQuiet(to) ||
                Math.abs(to.x - anchor.x) > 76 ||
                Math.abs(to.y - anchor.y) > 70 ||
                to.x < 42 ||
                to.x > 958 ||
                to.y < 42 ||
                to.y > 958
            )
                continue;

            points.push(to);
            const color =
                random() < 0.18
                    ? Math.floor(random() * PALETTE.length)
                    : baseColor;
            const ink = inks[color];
            const size = random() < 0.16 ? 6 : random() < 0.4 ? 3 : 4;
            ink.nodes += square(to.x, to.y, size);
            if (node === 0) ink.nodes += square(from.x, from.y, 4);

            // Only short orthogonal connections, with occasional missing links.
            if (random() > 0.17) {
                const link = horizontal
                    ? `M${from.x} ${from.y}H${to.x}V${to.y}`
                    : `M${from.x} ${from.y}V${to.y}H${to.x}`;
                if (random() < 0.36) ink.dotted += link;
                else ink.links += link;
            }
            // Tiny detached pixels break up the circuit-like clusters.
            if (random() < 0.24) {
                const satellite = {
                    x: snap(to.x + (random() - 0.5) * 60),
                    y: snap(to.y + (random() - 0.5) * 60),
                };
                if (!isQuiet(satellite)) {
                    inks[(color + 2) % PALETTE.length].nodes += square(
                        satellite.x,
                        satellite.y,
                        2,
                    );
                }
            }
        }
    }
    return inks;
}

const GLYPH_CLOUD = composeGlyphCloud();

export type MeshGlyphArtworkProps = {
    className?: string;
};

/** Decorative background only. Place within a positioned, isolated parent. */
export function MeshGlyphArtwork({ className = "" }: MeshGlyphArtworkProps) {
    return (
        <div
            className={`mesh-glyph-art ${className}`.trim()}
            aria-hidden="true"
        >
            <svg
                className="mesh-glyph-art__canvas"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 1000 1000"
                width="1000"
                height="1000"
                fill="none"
                focusable="false"
                aria-hidden="true"
                shapeRendering="crispEdges"
            >
                {GLYPH_CLOUD.map((ink, index) => (
                    <g
                        key={PALETTE[index]}
                        stroke={PALETTE[index]}
                        strokeWidth="1"
                    >
                        <path d={ink.links} opacity="0.42" />
                        <path
                            d={ink.dotted}
                            opacity="0.55"
                            strokeDasharray="2 5"
                        />
                        <path
                            d={ink.nodes}
                            fill={PALETTE[index]}
                            stroke="none"
                        />
                    </g>
                ))}
            </svg>
        </div>
    );
}
