import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CardDescription, CardTitle } from "@/components/ui/card";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import type { NetworkInput } from "@/lib/network-mesh-core";
import { validateNetworkInput } from "@/lib/network-mesh-core";
import {
    DEFAULT_RADIO,
    RADIO_LIMITS,
    RADIO_PRESETS,
} from "@/lib/radio-presets";
import type { RadioPreset, RadioSettings } from "@/lib/radio-presets";

export function PlannerParametersPopover({
    input,
    busy,
    canRun,
    onApply,
}: {
    input: NetworkInput;
    busy: boolean;
    canRun: (input: NetworkInput) => boolean;
    onApply: (input: NetworkInput, run: boolean) => void;
}) {
    const [open, setOpen] = useState(false),
        [draft, setDraft] = useState(input),
        [error, setError] = useState("");
    const radio = draft.radio ?? DEFAULT_RADIO;
    const setRadio = (patch: Partial<RadioSettings>) =>
        setDraft({ ...draft, radio: { ...radio, ...patch } });
    const goal = (patch: Partial<NetworkInput["goals"]>) =>
        setDraft({ ...draft, goals: { ...draft.goals, ...patch } });
    const ready = canRun(draft);
    return (
        <Popover
            open={open}
            onOpenChange={(value) => {
                if (value) {
                    setDraft(structuredClone(input));
                    setError("");
                }
                setOpen(value);
            }}
        >
            <PopoverTrigger asChild>
                <Button disabled={busy} variant="outline">
                    <SlidersHorizontal size={16} />
                    Parameter
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="planner-parameters"
                aria-label="Planungsparameter"
            >
                <div className="planner-popover-head">
                    <CardTitle>Parameter</CardTitle>
                    <CardDescription>
                        Max. Nodes = neue Nodes (bis 128); bestehende zählen
                        nicht mit.
                    </CardDescription>
                </div>
                <div className="planner-parameter-section">
                    <span className="planner-parameter-label">Netz</span>
                    <div className="planner-parameter-grid">
                        <div>
                            <Label htmlFor="plan-budget">Max. Nodes</Label>
                            <Input
                                id="plan-budget"
                                type="number"
                                min={1}
                                max={128}
                                value={draft.maxNodes}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        maxNodes: Number(e.target.value),
                                    })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-hops">
                                Max. Verbindungsschritte
                            </Label>
                            <Input
                                id="plan-hops"
                                type="number"
                                min={1}
                                max={7}
                                value={draft.goals.maxHops}
                                onChange={(e) =>
                                    goal({ maxHops: Number(e.target.value) })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-failure">Ausfallschutz</Label>
                            <Select
                                value={String(draft.goals.nodeFailures)}
                                onValueChange={(value) =>
                                    goal({
                                        nodeFailures: Number(value) as 0 | 1,
                                    })
                                }
                            >
                                <SelectTrigger id="plan-failure">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="0">
                                        Nicht gefordert
                                    </SelectItem>
                                    <SelectItem value="1">
                                        Ein Node-Ausfall
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>
                <div className="planner-parameter-section">
                    <span className="planner-parameter-label">Ziele</span>
                    <div className="planner-parameter-grid">
                        <div>
                            <Label htmlFor="plan-goal">Gebäudenziel (%)</Label>
                            <Input
                                id="plan-goal"
                                type="number"
                                min={0}
                                max={100}
                                value={
                                    draft.goals.buildingCoverage === null
                                        ? ""
                                        : draft.goals.buildingCoverage * 100
                                }
                                onChange={(e) =>
                                    goal({
                                        buildingCoverage:
                                            e.target.value === ""
                                                ? null
                                                : Number(e.target.value) / 100,
                                    })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-area-goal">
                                Flächenziel (%)
                            </Label>
                            <Input
                                id="plan-area-goal"
                                type="number"
                                min={0}
                                max={100}
                                value={draft.goals.areaCoverage * 100}
                                onChange={(e) =>
                                    goal({
                                        areaCoverage:
                                            Number(e.target.value) / 100,
                                    })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-weight">Gewichtung</Label>
                            <Select
                                value={draft.goals.buildingWeighting}
                                onValueChange={(value) =>
                                    goal({
                                        buildingWeighting:
                                            value as NetworkInput["goals"]["buildingWeighting"],
                                    })
                                }
                            >
                                <SelectTrigger id="plan-weight">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="equal_buildings">
                                        Gebäude gleich
                                    </SelectItem>
                                    <SelectItem value="footprint_area">
                                        Grundfläche
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>
                <div className="planner-parameter-section">
                    <span className="planner-parameter-label">Funk</span>
                    <div className="planner-parameter-grid">
                        <div className="planner-parameter-wide">
                            <Label htmlFor="plan-radio-type">Sendertyp</Label>
                            <Select
                                value={radio.preset}
                                onValueChange={(value) =>
                                    setRadio({ preset: value as RadioPreset })
                                }
                            >
                                <SelectTrigger id="plan-radio-type">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {(
                                        Object.keys(
                                            RADIO_PRESETS,
                                        ) as RadioPreset[]
                                    ).map((key) => (
                                        <SelectItem key={key} value={key}>
                                            {RADIO_PRESETS[key].label} ·{" "}
                                            {RADIO_PRESETS[key].detail}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div>
                            <Label htmlFor="plan-tx-power">
                                Sendeleistung (dBm)
                            </Label>
                            <Input
                                id="plan-tx-power"
                                type="number"
                                min={RADIO_LIMITS.txPowerDbm[0]}
                                max={RADIO_LIMITS.txPowerDbm[1]}
                                step={1}
                                value={radio.txPowerDbm}
                                onChange={(e) =>
                                    setRadio({
                                        txPowerDbm: Number(e.target.value),
                                    })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-link-margin">
                                Link-Reserve (dB)
                            </Label>
                            <Input
                                id="plan-link-margin"
                                type="number"
                                min={RADIO_LIMITS.linkMarginDb[0]}
                                max={RADIO_LIMITS.linkMarginDb[1]}
                                step={1}
                                value={radio.linkMarginDb}
                                onChange={(e) =>
                                    setRadio({
                                        linkMarginDb: Number(e.target.value),
                                    })
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="plan-link-distance">
                                Max. Linkdistanz (km)
                            </Label>
                            <Input
                                id="plan-link-distance"
                                type="number"
                                min={RADIO_LIMITS.maxLinkKm[0]}
                                max={RADIO_LIMITS.maxLinkKm[1]}
                                step={0.1}
                                value={radio.maxLinkKm}
                                onChange={(e) =>
                                    setRadio({
                                        maxLinkKm: Number(e.target.value),
                                    })
                                }
                            />
                        </div>
                    </div>
                    <CardDescription className="planner-parameter-hint">
                        Wirkt auf Verbindungen zwischen Nodes. Die
                        Flächenabdeckung bleibt am geprüften CNN-Arbeitspunkt.
                    </CardDescription>
                </div>
                {error && (
                    <CardDescription role="alert">{error}</CardDescription>
                )}
                <div className="planner-popover-actions">
                    <Button variant="ghost" onClick={() => setOpen(false)}>
                        Abbrechen
                    </Button>
                    <Button
                        onClick={() => {
                            try {
                                validateNetworkInput(draft);
                                onApply(draft, ready);
                                setOpen(false);
                            } catch {
                                setError(
                                    "Node-Budget, Ziele und Funkwerte prüfen.",
                                );
                            }
                        }}
                    >
                        {ready ? "Neu berechnen" : "Parameter übernehmen"}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
