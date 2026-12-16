"""Pack existing, source-bound CNN inputs for the browser; no model/data generation.

Only explicit candidate subsets are allowed. Never clips a region, invents terrain,
changes model weights or marks a result trusted. Standard library only, local output.
"""

import argparse
import base64
import hashlib
import json
import re
import struct
from pathlib import Path


def verified(path, descriptor, limit):
    if path.stat().st_size > limit or path.stat().st_size != descriptor["bytes"]:
        raise ValueError("Asset size differs from descriptor: " + path.name)
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != descriptor["sha256"]:
        raise ValueError("Asset digest differs from descriptor: " + path.name)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--label", required=True)
    parser.add_argument("--crs", required=True)
    parser.add_argument("--origin-easting", type=float, required=True)
    parser.add_argument("--origin-northing", type=float, required=True)
    parser.add_argument("--candidate-id", action="append")
    parser.add_argument("--include-building-proxy", action="store_true")
    args = parser.parse_args()
    if args.output.exists():
        raise ValueError("Existing output preserved; choose a new filename")
    manifest = args.directory / "manifest.json"
    if manifest.stat().st_size > 524288:
        raise ValueError("Manifest too large")
    packet = json.loads(manifest.read_text())
    if args.candidate_id:
        wanted = set(args.candidate_id)
        if not wanted.issubset({n["id"] for n in packet["candidates"]}):
            raise ValueError("Unknown candidate IDs")
        packet["candidates"] = [n for n in packet["candidates"] if n["id"] in wanted]
        packet["links"] = [
            e
            for e in packet["links"]
            if e["source"] in wanted and e["target"] in wanted
        ]
    if not packet["candidates"] or len(packet["candidates"]) > 128:
        raise ValueError("Expected 1–128 candidates")
    if sum(n["profile_count"] for n in packet["candidates"]) > 8192:
        raise ValueError(
            "More than 8192 profiles; choose an explicit subset or separate source case"
        )
    raw = verified(args.directory / "vertices.f64", packet["vertices"], 26896)
    if len(raw) != 26896:
        raise ValueError("Expected a 41×41 WGS84 vertex grid")
    inputs = {}
    for node in packet["candidates"]:
        if not re.fullmatch(r"[0-9a-f-]{36}", node["id"]):
            raise ValueError("Invalid candidate path")
        inputs[node["id"]] = {
            key: base64.b64encode(
                verified(
                    args.directory / node["id"] / filename,
                    node["files"][filename],
                    32 * 1024 * 1024,
                )
            ).decode("ascii")
            for key, filename in (
                ("profiles", "profiles.f32"),
                ("features", "features.f32"),
                ("indices", "indices.i32"),
                ("masks", "masks.u8"),
            )
        }
    if args.include_building_proxy:
        descriptor = json.loads(
            (args.directory / "building-proxy-v1.descriptor.json").read_text()
        )
        proxy = json.loads(
            verified(
                args.directory / "building-proxy-v1.json", descriptor, 2 * 1024 * 1024
            )
        )
        proxy["sha256"] = descriptor["sha256"]
        packet["building_proxy"] = proxy
    case = {
        "schema": "meshnetwork-prepared-mesh-case-v1",
        "source": {
            "label": args.label,
            "crs": args.crs,
            "origin_m": [args.origin_easting, args.origin_northing],
        },
        "packet": packet,
        "vertices": [n[0] for n in struct.iter_unpack("<d", raw)],
        "inputs": inputs,
    }
    data = json.dumps(case, allow_nan=False, separators=(",", ":")).encode()
    if len(data) > 32 * 1024 * 1024:
        raise ValueError("Package too large; no output written")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as output:
        output.write(data)
    print(
        json.dumps(
            {
                "bytes": len(data),
                "candidates": len(packet["candidates"]),
                "profiles": sum(n["profile_count"] for n in packet["candidates"]),
                "field_validated": False,
            }
        )
    )


if __name__ == "__main__":
    main()
