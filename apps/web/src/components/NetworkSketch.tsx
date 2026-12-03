import { useId } from "react";
import type { Site } from "@/lib/types";
import { MeshNodeGlyph } from "./MeshNodeGlyph";

const anchors = [
    [170, 208],
    [290, 105],
    [405, 230],
    [550, 115],
    [652, 247],
];

export function NetworkSketch({
    sites = [],
    selected,
    onSelect,
    compact = false,
    variant = 1,
}: {
    sites?: Site[];
    selected?: string | null;
    onSelect?: (id: string) => void;
    compact?: boolean;
    variant?: number;
}) {
    const id = useId().replaceAll(":", "");
    const points = sites.length
        ? sites.slice(0, 5)
        : Array.from({ length: 5 }, (_, i) => ({
              id: `${i}`,
              name: "",
              is_required: i === 0 || i === 4,
          }));
    return (
        <svg
            className={`network-sketch ${compact ? "compact" : ""}`}
            viewBox="0 0 820 355"
            role={onSelect ? "group" : "img"}
            aria-label="Schematische Standortübersicht. Keine OSM-Karte oder berechneten Funkverbindungen."
        >
            <defs>
                <pattern
                    id={id}
                    width="28"
                    height="28"
                    patternUnits="userSpaceOnUse"
                >
                    <circle cx="1" cy="1" r="0.65" fill="var(--border)" />
                </pattern>
            </defs>
            <rect width="820" height="355" fill={`url(#${id})`} />
            <g
                stroke="var(--sketch-line)"
                strokeWidth="1.2"
                strokeDasharray="5 7"
                fill="none"
                opacity="0.65"
            >
                <path
                    d={`M170 208L290 105L405 230L550 115L652 247${variant === 2 ? "L170 208" : ""}`}
                />
                <path d="M290 105L550 115M405 230L652 247" opacity="0.35" />
            </g>
            {points.map((site, i) => (
                <g
                    key={site.id}
                    className={
                        onSelect ? "sketch-node interactive" : "sketch-node"
                    }
                    transform={`translate(${anchors[i][0]} ${anchors[i][1]})`}
                    role={onSelect ? "button" : undefined}
                    tabIndex={onSelect ? 0 : undefined}
                    aria-label={
                        onSelect ? `Standort ${site.name} auswählen` : undefined
                    }
                    onClick={() => onSelect?.(site.id)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onSelect?.(site.id);
                        }
                    }}
                >
                    <MeshNodeGlyph
                        index={i}
                        required={site.is_required}
                        selected={selected === site.id}
                    />
                    {!compact && (
                        <>
                            <rect
                                x="-66"
                                y="28"
                                width="132"
                                height="23"
                                rx="5"
                                fill="var(--card)"
                                stroke="var(--border)"
                            />
                            <text
                                y="43"
                                textAnchor="middle"
                                fill="var(--muted-foreground)"
                                fontSize="10"
                                fontFamily="Inter"
                            >
                                {site.name}
                            </text>
                        </>
                    )}
                </g>
            ))}
        </svg>
    );
}
