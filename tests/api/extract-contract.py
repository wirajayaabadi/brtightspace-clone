"""Extracts the response schemas of every /api/v1 operation from the OpenAPI file into
tests/api/contract.json, so the contract tests can validate responses without a YAML parser.
Run again whenever Brightspace_Paket_3_OpenAPI.yaml changes:  python3 tests/api/extract-contract.py
Needs PyYAML (development tool only, not an application dependency)."""
import json, pathlib, yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
doc = yaml.safe_load((ROOT / "docs/brightmatch/Brightspace_Paket_3_OpenAPI.yaml").read_text(encoding="utf-8"))
schemas = doc["components"]["schemas"]
KEEP = ("type", "enum", "format", "required", "properties", "items", "additionalProperties", "minLength", "minimum", "maximum")

def resolve(s):
    if not isinstance(s, dict):
        return s
    if "$ref" in s:
        return resolve(schemas[s["$ref"].split("/")[-1]])
    out = {k: s[k] for k in KEEP if k in s}
    if "properties" in out:
        out["properties"] = {k: resolve(v) for k, v in out["properties"].items()}
    if "items" in out:
        out["items"] = resolve(out["items"])
    return out

operations = {}
for path, item in doc["paths"].items():
    for method, op in item.items():
        if method not in ("get", "post", "patch", "put", "delete"):
            continue
        success = {}
        for code, response in op["responses"].items():
            if "$ref" in response or not code.startswith("2"):
                continue
            schema = response.get("content", {}).get("application/json", {}).get("schema")
            success[code] = resolve(schema) if schema else None
        operations[f"{method.upper()} {path}"] = {"operationId": op["operationId"], "success": success}

out = {"version": doc["info"]["version"], "error": resolve(schemas["Error"]), "operations": operations}
(ROOT / "tests/api/contract.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
print(f"{len(operations)} operations, OpenAPI {out['version']}")
