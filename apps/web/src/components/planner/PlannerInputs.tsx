import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import type { NetworkGoals, NetworkInput } from "@/lib/network-mesh-core";
import { advancedSummary, fieldErrors } from "@/lib/planner-view";

export function PlannerInputs({
    input,
    locked,
    onChange,
}: {
    input: NetworkInput;
    locked: boolean;
    onChange: (input: NetworkInput) => void;
}) {
    const goals = input.goals,
        errors = fieldErrors(input);
    const goal = (patch: Partial<NetworkGoals>) =>
        onChange({ ...input, goals: { ...goals, ...patch } });
    const error = (key: string) =>
        errors[key] ? (
            <p id={`error-${key}`} role="alert">
                {errors[key]}
            </p>
        ) : null;
    return (
        <section className="mesh-planner-inputs" aria-label="Planungsvorgaben">
            <h2>Vorgaben</h2>
            {error("name")}
            <div>
                <Label htmlFor="node-budget">Max. Nodes gesamt</Label>
                <Input
                    id="node-budget"
                    type="number"
                    min={1}
                    max={128}
                    value={input.maxNodes}
                    disabled={locked}
                    aria-invalid={!!errors.maxNodes}
                    aria-describedby="budget-help error-maxNodes"
                    onChange={(e) =>
                        onChange({ ...input, maxNodes: Number(e.target.value) })
                    }
                />
                <p id="budget-help">
                    Bestand zählt mit. {input.selectedIds.length} Bestand · bis
                    zu {Math.max(0, input.maxNodes - input.selectedIds.length)}{" "}
                    neue
                </p>
                {error("maxNodes")}
            </div>
            <div>
                <Label htmlFor="building-goal">
                    {goals.buildingWeighting === "equal_buildings"
                        ? "Gebäudenziel (%)"
                        : "Grundflächenziel (%)"}
                </Label>
                <Input
                    id="building-goal"
                    type="number"
                    min={0}
                    max={100}
                    value={
                        goals.buildingCoverage === null
                            ? ""
                            : goals.buildingCoverage * 100
                    }
                    disabled={locked}
                    aria-invalid={!!errors.buildingCoverage}
                    onChange={(e) =>
                        goal({
                            buildingCoverage:
                                e.target.value === ""
                                    ? null
                                    : Number(e.target.value) / 100,
                        })
                    }
                />
                <p>
                    {(goals.buildingCoverage ?? 0) === 0
                        ? "Kein Gebäudeziel festgelegt."
                        : "Modellversorgung im Außenbereich nahe Gebäuden."}
                </p>
                {error("buildingCoverage")}
            </div>
            <div>
                <Label htmlFor="building-weight">Gewichtung</Label>
                <Select
                    value={goals.buildingWeighting}
                    disabled={locked}
                    onValueChange={(v) =>
                        goal({
                            buildingWeighting:
                                v as NetworkGoals["buildingWeighting"],
                        })
                    }
                >
                    <SelectTrigger id="building-weight">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="mesh-planner-select">
                        <SelectItem value="equal_buildings">
                            Gebäude gleich
                        </SelectItem>
                        <SelectItem value="footprint_area">
                            Nach Grundfläche
                        </SelectItem>
                    </SelectContent>
                </Select>
                <p>
                    {goals.buildingWeighting === "equal_buildings"
                        ? "Ein OSM-Hauptgebäude zählt als eine Proxy-Einheit – keine Einwohnerzahl."
                        : "Anteil der summierten Gebäudegrundflächen, keine bewohnte Fläche."}
                </p>
            </div>
            <div>
                <Label htmlFor="failure-goal">Ausfallschutz</Label>
                <Select
                    value={String(goals.nodeFailures)}
                    disabled={locked}
                    onValueChange={(v) =>
                        goal({ nodeFailures: Number(v) as 0 | 1 })
                    }
                >
                    <SelectTrigger id="failure-goal">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="mesh-planner-select">
                        <SelectItem value="0">Nicht gefordert</SelectItem>
                        <SelectItem value="1">
                            Verbindung nach 1 Node-Ausfall
                        </SelectItem>
                    </SelectContent>
                </Select>
                <p>
                    Prüft nur die Netzstruktur, nicht Funkempfang nach Ausfall.
                </p>
                {goals.nodeFailures === 1 && input.maxNodes < 3 && (
                    <p>
                        Dafür sind mindestens 3 Nodes nötig; Teilvorschlag
                        möglich.
                    </p>
                )}
            </div>
            <details className="mesh-planner-details">
                <summary>
                    Erweitert<span>{advancedSummary(goals)}</span>
                </summary>
                <div className="mesh-planner-check">
                    <Checkbox
                        id="area-enabled"
                        checked={goals.areaCoverage > 0}
                        disabled={locked}
                        onCheckedChange={(on) =>
                            goal({ areaCoverage: on === true ? 0.8 : 0 })
                        }
                    />
                    <Label htmlFor="area-enabled">
                        Zusätzliches Outdoor-Flächenziel
                    </Label>
                </div>
                {goals.areaCoverage > 0 && (
                    <div>
                        <Label htmlFor="area-goal">Flächenziel (%)</Label>
                        <Input
                            id="area-goal"
                            type="number"
                            min={0}
                            max={100}
                            value={goals.areaCoverage * 100}
                            disabled={locked}
                            onChange={(e) =>
                                goal({
                                    areaCoverage: Number(e.target.value) / 100,
                                })
                            }
                        />
                        {error("areaCoverage")}
                    </div>
                )}
                <div>
                    <Label htmlFor="hop-goal">Max. Verbindungsschritte</Label>
                    <Input
                        id="hop-goal"
                        type="number"
                        min={1}
                        max={7}
                        value={goals.maxHops}
                        disabled={locked}
                        onChange={(e) =>
                            goal({ maxHops: Number(e.target.value) })
                        }
                    />
                    <p>
                        Technische Graph-Hops: längster kürzester Weg im
                        vorgeschlagenen Netz.
                    </p>
                    {error("maxHops")}
                </div>
            </details>
        </section>
    );
}
