"""A small JSON Schema validator (a subset of draft 2020-12), standard library only.

Supported: type, enum, const, required, properties, additionalProperties,
items, minItems, maxItems, uniqueItems, minLength, maxLength, pattern, minimum,
maximum, exclusiveMinimum, minProperties, anyOf, oneOf, allOf, not, and $ref to
"#/$defs/..." or to a sibling file ("task.schema.json" or "file.json#/$defs/x").
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

_TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


def load_schema(path: str | Path) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


class Validator:
    def __init__(self, schema: dict, base_dir: str | Path | None = None):
        self.schema = schema
        self.base_dir = Path(base_dir) if base_dir else None
        self._files: dict[str, dict] = {}

    @classmethod
    def from_file(cls, path: str | Path) -> "Validator":
        p = Path(path)
        return cls(load_schema(p), p.parent)

    def validate(self, instance: Any) -> list[str]:
        errors: list[str] = []
        self._check(instance, self.schema, "$", errors, self.schema)
        return errors

    def _resolve(self, ref: str, root: dict) -> tuple[dict, dict]:
        file_part, _, frag = ref.partition("#")
        if file_part:
            if file_part not in self._files:
                if not self.base_dir:
                    raise ValueError(f"cannot resolve {ref!r} without a base directory")
                self._files[file_part] = load_schema(self.base_dir / file_part)
            root = self._files[file_part]
        node: Any = root
        for part in [p for p in frag.split("/") if p]:
            node = node[part.replace("~1", "/").replace("~0", "~")]
        return node, root

    def _check(self, v: Any, s: Any, path: str, errors: list[str], root: dict) -> None:
        if s is True or s == {}:
            return
        if s is False:
            errors.append(f"{path}: not allowed")
            return
        if "$ref" in s:
            target, new_root = self._resolve(s["$ref"], root)
            self._check(v, target, path, errors, new_root)
        t = s.get("type")
        if t is not None:
            ts = t if isinstance(t, list) else [t]
            if not any(_TYPES[x](v) for x in ts):
                errors.append(f"{path}: expected {'|'.join(ts)}, got {type(v).__name__}")
                return
        if "enum" in s and v not in s["enum"]:
            errors.append(f"{path}: {v!r} is not one of {s['enum']}")
        if "const" in s and v != s["const"]:
            errors.append(f"{path}: must be {s['const']!r}")
        if isinstance(v, str):
            if "minLength" in s and len(v) < s["minLength"]:
                errors.append(f"{path}: shorter than {s['minLength']}")
            if "maxLength" in s and len(v) > s["maxLength"]:
                errors.append(f"{path}: longer than {s['maxLength']}")
            if "pattern" in s and not re.search(s["pattern"], v):
                errors.append(f"{path}: {v!r} does not match {s['pattern']}")
        if _TYPES["number"](v):
            if "minimum" in s and v < s["minimum"]:
                errors.append(f"{path}: {v} < minimum {s['minimum']}")
            if "maximum" in s and v > s["maximum"]:
                errors.append(f"{path}: {v} > maximum {s['maximum']}")
            if "exclusiveMinimum" in s and v <= s["exclusiveMinimum"]:
                errors.append(f"{path}: {v} <= exclusiveMinimum {s['exclusiveMinimum']}")
        if isinstance(v, list):
            if "minItems" in s and len(v) < s["minItems"]:
                errors.append(f"{path}: fewer than {s['minItems']} items")
            if "maxItems" in s and len(v) > s["maxItems"]:
                errors.append(f"{path}: more than {s['maxItems']} items")
            if s.get("uniqueItems"):
                seen = [json.dumps(x, sort_keys=True) for x in v]
                if len(seen) != len(set(seen)):
                    errors.append(f"{path}: items are not unique")
            if "items" in s:
                for i, item in enumerate(v):
                    self._check(item, s["items"], f"{path}[{i}]", errors, root)
        if isinstance(v, dict):
            for k in s.get("required", []):
                if k not in v:
                    errors.append(f"{path}: missing required '{k}'")
            if "minProperties" in s and len(v) < s["minProperties"]:
                errors.append(f"{path}: fewer than {s['minProperties']} properties")
            props = s.get("properties", {})
            for k, sub in props.items():
                if k in v:
                    self._check(v[k], sub, f"{path}.{k}", errors, root)
            ap = s.get("additionalProperties", True)
            for k in v:
                if k in props:
                    continue
                if ap is False:
                    errors.append(f"{path}: unexpected property '{k}'")
                elif isinstance(ap, dict):
                    self._check(v[k], ap, f"{path}.{k}", errors, root)
        for sub in s.get("allOf", []):
            self._check(v, sub, path, errors, root)
        if "anyOf" in s:
            if not any(not self._sub(v, sub, path, root) for sub in s["anyOf"]):
                errors.append(f"{path}: does not match any allowed shape")
        if "oneOf" in s:
            n = sum(1 for sub in s["oneOf"] if not self._sub(v, sub, path, root))
            if n != 1:
                errors.append(f"{path}: matches {n} shapes, expected exactly one")
        if "not" in s and not self._sub(v, s["not"], path, root):
            errors.append(f"{path}: matches a forbidden shape")

    def _sub(self, v, s, path, root) -> list[str]:
        e: list[str] = []
        self._check(v, s, path, e, root)
        return e


def validate(instance: Any, schema_path: str | Path) -> list[str]:
    return Validator.from_file(schema_path).validate(instance)
