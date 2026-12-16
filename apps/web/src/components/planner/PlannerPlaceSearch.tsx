import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { publicMapboxToken } from "@/lib/mapbox-config";

type Place = {
    title: string;
    subtitle: string;
    label: string;
    center: [number, number];
};

const COORD_PATTERN = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/;

/** Temporary Mapbox geocoding autocomplete in a floating shadcn Popover; never cached or stored. */
export function PlannerPlaceSearch({
    onLocate,
    onQueryChange,
}: {
    onLocate: (center: [number, number], zoom: number) => void;
    onQueryChange?: (query: string) => void;
}) {
    const [query, setQuery] = useState(""),
        [results, setResults] = useState<Place[]>([]),
        [status, setStatus] = useState(""),
        [loading, setLoading] = useState(false),
        [open, setOpen] = useState(false),
        [activeIndex, setActiveIndex] = useState(-1);
    const request = useRef<AbortController | null>(null),
        debounce = useRef<ReturnType<typeof setTimeout> | null>(null),
        sequence = useRef(0),
        formRef = useRef<HTMLFormElement | null>(null);

    useEffect(
        () => () => {
            if (debounce.current) clearTimeout(debounce.current);
            request.current?.abort();
            sequence.current++;
        },
        [],
    );

    function cancelPending() {
        if (debounce.current) {
            clearTimeout(debounce.current);
            debounce.current = null;
        }
        request.current?.abort();
        request.current = null;
    }

    function selectPlace(place: Place) {
        cancelPending();
        sequence.current++;
        setQuery(place.title);
        onQueryChange?.(place.title);
        setResults([]);
        setStatus("");
        setLoading(false);
        setActiveIndex(-1);
        setOpen(false);
        onLocate(place.center, 15);
    }

    async function runSearch(rawText: string, autocomplete: boolean) {
        cancelPending();
        const version = ++sequence.current,
            text = rawText.trim();
        setStatus("");
        const coords = text.match(COORD_PATTERN);
        if (coords) {
            const lat = Number(coords[1]),
                lng = Number(coords[2]);
            if (Math.abs(lat) <= 85.051129 && Math.abs(lng) <= 180) {
                setResults([]);
                setLoading(false);
                setOpen(false);
                onLocate([lng, lat], 15);
                return;
            }
            if (!autocomplete) {
                setResults([]);
                setStatus("Koordinaten als Breitengrad, Längengrad eingeben.");
                setOpen(true);
            }
            return;
        }
        if (
            text.length < 3 ||
            text.length > 120 ||
            text.includes(";") ||
            text.split(/\s+/).length > 20
        ) {
            if (!autocomplete) {
                setResults([]);
                setStatus("Mindestens drei Zeichen oder Koordinaten eingeben.");
                setOpen(true);
            }
            return;
        }
        let token: string | null;
        try {
            token = publicMapboxToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN);
        } catch {
            token = null;
        }
        if (!token) {
            if (!autocomplete) {
                setResults([]);
                setStatus(
                    "Ortssuche nicht verfügbar. Koordinaten eingeben, z. B. 48.137, 11.576.",
                );
                setOpen(true);
            }
            return;
        }
        const controller = new AbortController();
        request.current = controller;
        const timer = setTimeout(() => controller.abort(), 12000);
        setLoading(true);
        if (!autocomplete) setOpen(true);
        try {
            const params = new URLSearchParams({
                q: text,
                access_token: token,
                autocomplete: autocomplete ? "true" : "false",
                permanent: "false",
                limit: "5",
                language: "de",
            });
            const response = await fetch(
                `https://api.mapbox.com/search/geocode/v6/forward?${params}`,
                {
                    signal: controller.signal,
                    credentials: "omit",
                    referrerPolicy: "no-referrer",
                    cache: "no-store",
                },
            );
            if (
                !response.ok ||
                Number(response.headers.get("content-length")) > 65536
            )
                throw new Error("search");
            const body = await response.text();
            if (body.length > 65536) throw new Error("search");
            const data = JSON.parse(body);
            if (!Array.isArray(data.features) || data.features.length > 5)
                throw new Error("search");
            const places: Place[] = data.features.flatMap(
                (feature: {
                    geometry?: { type: string; coordinates: number[] };
                    properties?: {
                        full_address?: string;
                        name?: string;
                        name_preferred?: string;
                        place_formatted?: string;
                    };
                }) => {
                    const point = feature.geometry?.coordinates,
                        properties = feature.properties;
                    if (
                        feature.geometry?.type !== "Point" ||
                        !point ||
                        point.length !== 2 ||
                        !point.every(Number.isFinite) ||
                        Math.abs(point[0]) > 180 ||
                        Math.abs(point[1]) > 85.051129
                    )
                        return [];
                    const title =
                        properties?.name_preferred ??
                        properties?.name ??
                        properties?.full_address ??
                        "";
                    const subtitle = properties?.place_formatted ?? "";
                    const label =
                        properties?.full_address ??
                        [title, subtitle].filter(Boolean).join(", ");
                    return typeof title === "string" &&
                        title.length > 0 &&
                        typeof label === "string" &&
                        label.length < 300
                        ? [
                              {
                                  title,
                                  subtitle:
                                      subtitle && subtitle !== title
                                          ? subtitle
                                          : "",
                                  label,
                                  center: point as [number, number],
                              },
                          ]
                        : [];
                },
            );
            if (version !== sequence.current || controller.signal.aborted)
                return;
            setResults(places);
            setActiveIndex(places.length ? 0 : -1);
            setStatus(places.length ? "" : "Kein passender Ort gefunden.");
            setOpen(true);
        } catch {
            if (version === sequence.current && !controller.signal.aborted) {
                setResults([]);
                setActiveIndex(-1);
                if (!autocomplete) {
                    setStatus(
                        "Ortssuche derzeit nicht verfügbar. Koordinaten eingeben.",
                    );
                    setOpen(true);
                } else {
                    setOpen(false);
                }
            }
        } finally {
            clearTimeout(timer);
            if (version === sequence.current) setLoading(false);
        }
    }

    function handleChange(next: string) {
        cancelPending();
        sequence.current++;
        setQuery(next);
        onQueryChange?.(next);
        setStatus("");
        setLoading(false);
        setActiveIndex(-1);
        const trimmed = next.trim();
        if (
            trimmed.length < 3 ||
            trimmed.length > 120 ||
            trimmed.includes(";") ||
            COORD_PATTERN.test(trimmed)
        ) {
            setResults([]);
            setOpen(false);
            return;
        }
        debounce.current = setTimeout(() => {
            debounce.current = null;
            void runSearch(trimmed, true);
        }, 300);
    }

    const popoverVisible = open && (loading || results.length > 0 || !!status);

    return (
        <div className="mesh-planner-place-search">
            <Popover open={popoverVisible} onOpenChange={setOpen}>
                <PopoverAnchor asChild>
                    <form
                        ref={formRef}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (
                                open &&
                                results.length > 0 &&
                                activeIndex >= 0 &&
                                activeIndex < results.length
                            ) {
                                selectPlace(results[activeIndex]);
                                return;
                            }
                            void runSearch(query, false);
                        }}
                    >
                        <Label htmlFor="area-location" className="sr-only">
                            Ort oder Koordinaten
                        </Label>
                        <Input
                            id="area-location"
                            placeholder="Ort suchen, z. B. München"
                            autoComplete="off"
                            role="combobox"
                            aria-expanded={popoverVisible}
                            aria-autocomplete="list"
                            aria-controls="planner-place-listbox"
                            maxLength={120}
                            value={query}
                            onFocus={() => {
                                if (results.length > 0 || status) setOpen(true);
                            }}
                            onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                    setOpen(false);
                                    return;
                                }
                                if (!results.length) return;
                                if (event.key === "ArrowDown") {
                                    event.preventDefault();
                                    setOpen(true);
                                    setActiveIndex(
                                        (index) => (index + 1) % results.length,
                                    );
                                } else if (event.key === "ArrowUp") {
                                    event.preventDefault();
                                    setOpen(true);
                                    setActiveIndex((index) =>
                                        index <= 0
                                            ? results.length - 1
                                            : index - 1,
                                    );
                                }
                            }}
                            onChange={(event) =>
                                handleChange(event.target.value)
                            }
                        />
                        <Button type="submit" variant="outline">
                            {loading ? (
                                <Loader2 size={16} className="animate-spin" />
                            ) : (
                                <Search size={16} />
                            )}
                            Suchen
                        </Button>
                    </form>
                </PopoverAnchor>
                <PopoverContent
                    align="start"
                    side="bottom"
                    sideOffset={8}
                    className="planner-search-popover"
                    onOpenAutoFocus={(event) => event.preventDefault()}
                    onInteractOutside={(event) => {
                        if (formRef.current?.contains(event.target as Node))
                            event.preventDefault();
                    }}
                >
                    {loading && !results.length && (
                        <div className="planner-search-state" role="status">
                            Ort wird gesucht …
                        </div>
                    )}
                    {!loading && status && !results.length && (
                        <div className="planner-search-state" role="status">
                            {status}
                        </div>
                    )}
                    {!!results.length && (
                        <>
                            <div
                                id="planner-place-listbox"
                                role="listbox"
                                aria-label="Ortsvorschläge"
                                className="planner-search-list"
                            >
                                {results.map((place, index) => (
                                    <Button
                                        key={`${place.label}-${index}`}
                                        type="button"
                                        variant="ghost"
                                        role="option"
                                        aria-selected={index === activeIndex}
                                        data-active={
                                            index === activeIndex || undefined
                                        }
                                        className="planner-search-option"
                                        onMouseEnter={() =>
                                            setActiveIndex(index)
                                        }
                                        onClick={() => selectPlace(place)}
                                    >
                                        <MapPin
                                            size={15}
                                            className="planner-search-pin"
                                        />
                                        <span className="planner-search-text">
                                            <span className="planner-search-title">
                                                {place.title}
                                            </span>
                                            {place.subtitle && (
                                                <span className="planner-search-subtitle">
                                                    {place.subtitle}
                                                </span>
                                            )}
                                        </span>
                                    </Button>
                                ))}
                            </div>
                            <Separator className="my-1" />
                            <div className="planner-search-footer">
                                © Mapbox
                            </div>
                        </>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );
}
