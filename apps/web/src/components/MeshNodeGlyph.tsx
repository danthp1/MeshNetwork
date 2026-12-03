import { MESH_GLYPH_PALETTE } from "@/lib/mesh-style";

export function MeshNodeGlyph({
    index,
    required,
    selected,
}: {
    index: number;
    required: boolean;
    selected: boolean;
}) {
    return (
        <g aria-hidden="true" shapeRendering="crispEdges">
            <rect x="-24" y="-24" width="48" height="48" fill="transparent" />
            <rect
                className="mesh-node-frame"
                x="-12"
                y="-12"
                width="24"
                height="24"
                fill={MESH_GLYPH_PALETTE[index % MESH_GLYPH_PALETTE.length]}
                stroke={
                    selected
                        ? "var(--foreground)"
                        : required
                          ? "var(--primary)"
                          : "var(--muted-foreground)"
                }
                strokeWidth={selected ? 2 : 1}
            />
        </g>
    );
}
