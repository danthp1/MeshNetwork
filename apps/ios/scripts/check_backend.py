#!/usr/bin/env python3
"""Real isolated Auth/RLS/REST check. Synthetic observations, no BLE/field claim.

All credentials stay in memory. Exact fresh users/project are cleaned finally.
Requires all field-test migrations on the approved local 553xx stack.
"""

import argparse
import json
import secrets
import subprocess
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-dir", type=Path, required=True)
    args = parser.parse_args()
    local = args.local_dir.resolve()
    configuration = json.loads(
        subprocess.check_output(
            [str(local / "scripts/supabase"), "status", "--output", "json"], cwd=local
        )
    )
    base = configuration["API_URL"].rstrip("/")
    if base != "http://127.0.0.1:55321":
        raise SystemExit("Only the isolated 55321 stack is permitted")
    service, public = (
        configuration["SERVICE_ROLE_KEY"],
        configuration["PUBLISHABLE_KEY"],
    )
    users, checks = [], []
    project = str(uuid4())

    def call(method, path, data=None, token=None, prefer=None):
        headers = {
            "apikey": public if token else service,
            "Authorization": "Bearer " + (token or service),
        }
        if prefer:
            headers["Prefer"] = prefer
        if data is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(
            base + path,
            method=method,
            headers=headers,
            data=json.dumps(data).encode() if data is not None else None,
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as response:
                raw = response.read(2_097_152)
                return response.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            error.close()
            return error.code, None

    def check(label, condition):
        if not condition:
            raise RuntimeError(label)
        checks.append(label)

    def rpc(name, data, token):
        return call("POST", "/rest/v1/rpc/" + name, data, token)

    cleanup = []
    try:
        tokens = []
        for _ in range(3):
            account = {
                "email": "field-" + str(uuid4()) + "@example.test",
                "password": secrets.token_urlsafe(32) + "Aa!",
            }
            status, user = call(
                "POST", "/auth/v1/admin/users", account | {"email_confirm": True}
            )
            check("real_auth_create", status == 200)
            users.append(user["id"])
            status, session = call(
                "POST", "/auth/v1/token?grant_type=password", account
            )
            check("real_auth_login", status == 200)
            tokens.append(session["access_token"])
        a, b, c = tokens
        status, _ = call(
            "POST",
            "/rest/v1/projects",
            {
                "id": project,
                "owner_id": users[0],
                "name": "Ephemeral native field test",
            },
            a,
        )
        check("owned_project_insert", status == 201)
        params = {
            "p_project_id": project,
            "p_latitude": 52.51,
            "p_longitude": 13.4,
            "p_sender_node_id": 123,
            "p_recording_kind": "live",
        }
        status, session = rpc("create_field_test_session", params, a)
        check(
            "owned_session_create", status == 200 and session["project_id"] == project
        )
        sid = session["id"]
        check(
            "foreign_project_create_denied",
            rpc("create_field_test_session", params, b)[0] == 403,
        )
        query = "/rest/v1/field_test_sessions?id=eq." + sid
        check("owner_session_read", len(call("GET", query, token=a)[1]) == 1)
        check("foreign_session_uniform_empty", call("GET", query, token=b)[1] == [])
        status, old = rpc("create_field_test_invite", {"p_session_id": sid}, a)
        check("owner_invite", status == 200 and len(old) == 64)
        status, invite = rpc("create_field_test_invite", {"p_session_id": sid}, a)
        check("invite_rotates", status == 200 and invite != old)
        check(
            "old_invite_denied",
            rpc("join_field_test_session", {"p_code": old}, b)[0] == 403,
        )
        status, joined = rpc("join_field_test_session", {"p_code": invite}, b)
        check("invited_walker_join", status == 200 and joined["id"] == sid)
        check("invited_walker_read", len(call("GET", query, token=b)[1]) == 1)
        check(
            "third_walker_denied",
            rpc("join_field_test_session", {"p_code": invite}, c)[0] == 403,
        )
        check(
            "same_account_second_role",
            rpc("join_field_test_session", {"p_code": invite}, a)[0] == 200,
        )
        sample = {
            "id": str(uuid4()),
            "session_id": sid,
            "segment_id": str(uuid4()),
            "sender_node_id": 123,
            "packet_id": 42,
            "sequence": 10,
            "observed_at": datetime.now(UTC).isoformat(),
            "rssi_dbm": -90,
            "snr_db": 0,
            "source": "ble",
            "latitude": None,
            "longitude": None,
            "accuracy_m": None,
            "radio_time": None,
            "user_id": users[1],
        }
        status, _ = call("POST", "/rest/v1/field_test_samples", sample, b)
        check("walker_sample_insert", status == 201)
        sq = "/rest/v1/field_test_samples?session_id=eq." + sid
        status, rows = call("GET", sq, token=a)
        check(
            "shared_owner_measurement",
            status == 200 and len(rows) == 1 and rows[0]["snr_db"] == 0,
        )
        check(
            "missing_gps_preserved",
            rows[0]["latitude"] is None and rows[0]["radio_time"] is None,
        )
        cursor = rows[0]["server_order"]
        check("server_cursor_assigned", cursor > 0)
        second = sample | {"id": str(uuid4()), "sequence": 11, "server_order": 99999999}
        check(
            "second_sample_insert",
            call("POST", "/rest/v1/field_test_samples", second, b)[0] == 201,
        )
        delta = call(
            "GET",
            sq + "&server_order=gt." + str(cursor) + "&order=server_order",
            token=a,
        )[1]
        check(
            "incremental_read_and_unforgeable_cursor",
            len(delta) == 1
            and delta[0]["sequence"] == 11
            and delta[0]["server_order"] != 99999999,
        )
        check("third_sample_empty", call("GET", sq, token=c)[1] == [])
        for label, token, changes in [
            ("third_insert_denied", c, {"user_id": users[2]}),
            ("spoofed_actor_denied", b, {"user_id": users[0]}),
            ("wrong_sender_denied", b, {"sender_node_id": 456}),
            ("csv_into_live_denied", b, {"source": "csv"}),
            ("invalid_gps_denied", b, {"latitude": 91, "longitude": 13}),
        ]:
            check(
                label,
                call(
                    "POST",
                    "/rest/v1/field_test_samples",
                    sample | {"id": str(uuid4())} | changes,
                    token,
                )[0]
                >= 400,
            )
        check(
            "duplicate_ignore_success",
            call(
                "POST",
                "/rest/v1/field_test_samples?on_conflict=id",
                [sample | {"rssi_dbm": -20}],
                b,
                "resolution=ignore-duplicates",
            )[0]
            == 201,
        )
        check(
            "duplicate_does_not_mutate",
            next(
                row for row in call("GET", sq, token=a)[1] if row["id"] == sample["id"]
            )["rssi_dbm"]
            == -90,
        )
        check(
            "sample_update_denied",
            call(
                "PATCH",
                "/rest/v1/field_test_samples?id=eq." + sample["id"],
                {"rssi_dbm": -20},
                b,
            )[0]
            == 403,
        )
        track = {
            "id": str(uuid4()),
            "session_id": sid,
            "user_id": users[1],
            "latitude": 52.511,
            "longitude": 13.41,
            "accuracy_m": 5,
            "observed_at": sample["observed_at"],
        }
        check(
            "walker_track_insert",
            call("POST", "/rest/v1/field_test_track_points", track, b)[0] == 201,
        )
        tq = "/rest/v1/field_test_track_points?session_id=eq." + sid
        check("shared_owner_route", len(call("GET", tq, token=a)[1]) == 1)
        check("third_route_empty", call("GET", tq, token=c)[1] == [])
        check(
            "sender_location_immutable",
            call("PATCH", query, {"latitude": 53}, a)[0] == 403,
        )
        check(
            "walker_finish_denied",
            rpc("finish_field_test_session", {"p_session_id": sid}, b)[0] == 403,
        )
        status, completed = rpc("finish_field_test_session", {"p_session_id": sid}, a)
        check("owner_finish", status == 200 and completed["status"] == "completed")
        check(
            "completed_insert_denied",
            call(
                "POST", "/rest/v1/field_test_samples", sample | {"id": str(uuid4())}, b
            )[0]
            == 403,
        )
        check(
            "completed_not_reopened",
            call("PATCH", query, {"status": "running"}, a)[0] >= 400,
        )
        check(
            "completed_invite_denied",
            rpc("create_field_test_invite", {"p_session_id": sid}, a)[0] == 403,
        )
        status, imported = rpc(
            "create_field_test_session", params | {"p_recording_kind": "import"}, a
        )
        check("separate_import_session", status == 200)
        imported_row = sample | {
            "id": str(uuid4()),
            "session_id": imported["id"],
            "user_id": users[0],
            "source": "csv",
        }
        check(
            "csv_import_insert",
            call("POST", "/rest/v1/field_test_samples", imported_row, a)[0] == 201,
        )
        check(
            "ble_into_import_denied",
            call(
                "POST",
                "/rest/v1/field_test_samples",
                imported_row | {"id": str(uuid4()), "source": "ble"},
                a,
            )[0]
            == 403,
        )
        status, capped = rpc("create_field_test_session", params, a)
        check("capacity_session_created", status == 200)
        bulk = [
            {
                "id": str(uuid4()),
                "session_id": capped["id"],
                "segment_id": sample["segment_id"],
                "sender_node_id": 123,
                "packet_id": 0,
                "sequence": i,
                "observed_at": sample["observed_at"],
                "source": "ble",
                "user_id": users[0],
            }
            for i in range(4096)
        ]
        check(
            "capacity_4096_records",
            call("POST", "/rest/v1/field_test_samples", bulk, a)[0] == 201,
        )
        check(
            "capacity_extra_record_denied",
            call(
                "POST",
                "/rest/v1/field_test_samples",
                bulk[0] | {"id": str(uuid4()), "sequence": 4096},
                a,
            )[0]
            >= 400,
        )
        preferences = "/rest/v1/user_preferences?user_id=eq." + users[0]
        check(
            "same_account_preferences_read",
            len(call("GET", preferences, token=a)[1]) == 1,
        )
        check(
            "same_account_preferences_save",
            call("PATCH", preferences, {"theme_mode": "dark"}, a)[0] == 204,
        )
        check("foreign_preferences_empty", call("GET", preferences, token=b)[1] == [])
        atomic_params = {k: v for k, v in params.items() if k != "p_recording_kind"}
        status, created = rpc("create_field_test_with_invite", atomic_params, a)
        check(
            "atomic_create_and_share",
            status == 200
            and len(created["code"]) == 9
            and created["session"]["project_id"] == project,
        )
        status, short_join = rpc(
            "join_field_test_by_code", {"p_code": created["code"]}, b
        )
        check(
            "short_code_real_join",
            status == 200 and short_join["session"]["id"] == created["session"]["id"],
        )
        status, rotated = rpc(
            "create_field_test_share_code",
            {"p_session_id": created["session"]["id"]},
            a,
        )
        check("short_code_rotates", status == 200 and rotated != created["code"])
        status, invalid = rpc("join_field_test_by_code", {"p_code": created["code"]}, b)
        check(
            "old_short_code_invalid",
            status == 200 and invalid["error"] == "invalid_code",
        )
        for kind in ("simulation", "live"):
            status, workflow = rpc(
                "create_field_test_draft",
                {
                    "p_project_id": project,
                    "p_name": "Shared " + kind,
                    "p_recording_kind": kind,
                },
                a,
            )
            check(
                kind + "_draft_without_device",
                status == 200
                and workflow["session"]["status"] == "draft"
                and workflow["session"]["sender_node_id"] is None,
            )
            wid = workflow["session"]["id"]
            pq = "/rest/v1/field_test_participants?session_id=eq." + wid
            aq = "/rest/v1/field_test_actions?session_id=eq." + wid
            check(
                kind + "_creator_assigned_tester",
                call("GET", pq, token=a)[1][0]["role"] == "tester",
            )
            check(
                kind + "_stranger_cannot_read_participants",
                call("GET", pq, token=c)[1] == [],
            )
            check(
                kind + "_stranger_cannot_read_actions",
                call("GET", aq, token=c)[1] == [],
            )
            status, joined = rpc(
                "join_field_test_by_code", {"p_code": workflow["code"]}, b
            )
            check(
                kind + "_partner_joins_draft",
                status == 200 and joined["session"]["id"] == wid,
            )
            members = call("GET", pq, token=b)[1]
            check(
                kind + "_two_assigned_roles",
                len(members) == 2
                and {m["role"] for m in members} == {"tester", "walker"},
            )
            status, third = rpc(
                "join_field_test_by_code", {"p_code": workflow["code"]}, c
            )
            check(
                kind + "_third_rejected",
                status == 200 and third["error"] == "walker_assigned",
            )
            sender = {
                "p_session_id": wid,
                "p_node_id": None if kind == "simulation" else 123,
                "p_latitude": 52.51,
                "p_longitude": 13.4,
            }
            check(
                kind + "_walker_cannot_configure_sender",
                rpc("configure_field_test_sender", sender, b)[0] == 403,
            )
            status, configured = rpc("configure_field_test_sender", sender, a)
            check(
                kind + "_tester_configures_sender",
                status == 200 and configured["status"] == "running",
            )

            def control(token, state, node, operation=None, session_id=wid):
                return rpc(
                    "set_field_test_participant_state",
                    {
                        "p_session_id": session_id,
                        "p_state": state,
                        "p_node_id": node,
                        "p_operation_id": operation or str(uuid4()),
                        "p_requested_at": datetime.now(UTC).isoformat(),
                    },
                    token,
                )

            tester_node = None if kind == "simulation" else 123
            walker_node = None if kind == "simulation" else 456
            operation = str(uuid4())
            status, participant = control(a, "recording", tester_node, operation)
            check(
                kind + "_tester_start_persisted",
                status == 200 and participant["state"] == "recording",
            )
            status, retry = control(a, "recording", tester_node, operation)
            check(
                kind + "_control_idempotent",
                status == 200
                and retry["revision"] == participant["revision"]
                and len(call("GET", aq, token=a)[1]) == 1,
            )
            check(
                kind + "_foreign_control_denied", control(c, "paused", None)[0] == 403
            )
            status, participant = control(b, "recording", walker_node)
            check(
                kind + "_walker_start_persisted",
                status == 200 and participant["state"] == "recording",
            )
            status, participant = control(b, "paused", walker_node)
            check(
                kind + "_walker_pause_persisted",
                status == 200 and participant["state"] == "paused",
            )
            members = call("GET", pq, token=a)[1]
            check(
                kind + "_pause_is_independent",
                next(m for m in members if m["role"] == "tester")["state"]
                == "recording",
            )
            check(kind + "_history_shared", len(call("GET", aq, token=b)[1]) == 3)
            observation = sample | {
                "id": str(uuid4()),
                "session_id": wid,
                "source": "demo" if kind == "simulation" else "ble",
            }
            check(
                kind + "_paused_outbox_accepted",
                call("POST", "/rest/v1/field_test_samples", observation, b)[0] == 201,
            )
            wq = "/rest/v1/field_test_samples?session_id=eq." + wid
            check(
                kind + "_observation_shared",
                call("GET", wq, token=a)[1][0]["source"] == observation["source"],
            )
            wrong_source = observation | {
                "id": str(uuid4()),
                "source": "ble" if kind == "simulation" else "demo",
            }
            check(
                kind + "_mixed_source_denied",
                call("POST", "/rest/v1/field_test_samples", wrong_source, b)[0] == 403,
            )
            check(
                kind + "_tester_cannot_forge_observation",
                call(
                    "POST",
                    "/rest/v1/field_test_samples",
                    observation | {"id": str(uuid4()), "user_id": users[0]},
                    a,
                )[0]
                == 403,
            )
            check(
                kind + "_role_write_denied",
                call("PATCH", pq + "&user_id=eq." + users[1], {"role": "tester"}, b)[0]
                == 403,
            )
            check(
                kind + "_complete_persisted",
                rpc("finish_field_test_session", {"p_session_id": wid}, a)[0] == 200,
            )
            check(
                kind + "_completion_pauses_both",
                all(m["state"] == "paused" for m in call("GET", pq, token=b)[1]),
            )
            check(
                kind + "_completed_rejects_restart",
                control(b, "recording", walker_node)[0] >= 400,
            )
    finally:
        if call("DELETE", "/rest/v1/projects?id=eq." + project)[0] != 204:
            cleanup.append("project_cleanup_failed")
        for uid in users:
            if call("DELETE", "/auth/v1/admin/users/" + uid)[0] != 200:
                cleanup.append("user_cleanup_failed")
    print(
        json.dumps(
            {
                "status": "PASS" if not cleanup else "CLEANUP_FAILED",
                "checks": len(checks),
                "labels": checks,
                "cleanup_errors": cleanup,
                "synthetic_observations_only": True,
            }
        )
    )
    return int(bool(cleanup))


if __name__ == "__main__":
    raise SystemExit(main())
