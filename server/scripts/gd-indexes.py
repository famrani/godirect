"""Merge indexes into an existing strict JSON RTDB rules export. No network access."""
import argparse
import json
from pathlib import Path


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate key {key}")
        result[key] = value
    return result


def child(node, key):
    # Never shadow an existing wildcard with a new literal child.
    wild = [k for k in node if k.startswith("$")]
    if len(wild) > 1:
        raise ValueError("Multiple wildcards at one level")
    if key not in node and wild:
        key = wild[0]
    return node.setdefault(key, {})


def index(node, *fields):
    old = node.get(".indexOn", [])
    if isinstance(old, str):
        old = [old]
    if not isinstance(old, list) or not all(isinstance(k, str) for k in old):
        raise ValueError("Invalid .indexOn")
    if not set(fields).issubset(old):
        node[".indexOn"] = list(dict.fromkeys(old + list(fields)))


def merge(doc):
    root = doc["rules"]
    if not isinstance(root, dict) or not root:
        raise ValueError("Expected existing RTDB rules")
    for key, fields in {
        "owners": ["sitePrefix"],
        "backendusers": ["gdSignupSource/ownerId"],
        "payments": ["ownerId", "assetId", "bookingId", "customerUid"],
        "messageThreads": ["ownerId", "assetId", "customerId", "recipientId"],
        "reviews": ["assetId", "bookingId"],
    }.items():
        index(child(root, key), *fields)
    for kind in ("boat", "property", "car", "parking", "pool"):
        index(child(child(root, "assets"), kind), "ownerId", "prefix", "published")
        branch = child(child(root, "bookings"), kind)
        index(child(branch, "$assetId"), "customerId", "ownerId", "assetId", "startAt")
        for key, node in branch.items():
            if not key.startswith((".", "$")):
                index(node, "customerId", "ownerId", "assetId", "startAt")
    return doc


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("existing", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    doc = json.loads(args.existing.read_text(encoding="utf-8"), object_pairs_hook=unique)
    result = json.dumps(merge(doc), ensure_ascii=False, indent=2, allow_nan=False)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(result + "\n")
