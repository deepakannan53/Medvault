import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List


def sha256_hex(payload: str) -> str:
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def verify_ledger_chain(conn: sqlite3.Connection) -> Dict[str, Any]:
    rows = conn.execute(
        "SELECT block_index, prev_hash, data_hash, block_hash, entity_type, entity_id, action, actor_id, timestamp "
        "FROM blockchain_ledger ORDER BY block_index ASC"
    ).fetchall()
    expected_prev = "0" * 64
    issues: List[Dict[str, Any]] = []

    for row in rows:
        block_index, prev_hash, data_hash, block_hash, entity_type, entity_id, action, actor_id, ts = row
        if prev_hash != expected_prev:
            issues.append({"block_index": block_index, "reason": "prev_hash mismatch"})
        recomputed = sha256_hex(
            json.dumps(
                {
                    "block_index": block_index,
                    "prev_hash": prev_hash,
                    "data_hash": data_hash,
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "action": action,
                    "actor_id": actor_id,
                    "timestamp": ts,
                },
                sort_keys=True,
                separators=(",", ":"),
            )
        )
        if recomputed != block_hash:
            issues.append({"block_index": block_index, "reason": "block_hash tamper detected"})
        expected_prev = block_hash

    return {
        "valid": len(issues) == 0,
        "total_blocks": len(rows),
        "issues": issues,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }
