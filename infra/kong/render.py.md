# `infra/kong/render.py`

## Purpose and CLI
Standard-library-only local config renderer. No network access, no dependencies.
`python /templates/render.py /templates/kong.yml /rendered/kong.yml`.
Imports: json, os, pathlib, re, sys, tempfile.

Read template text, find ${NAME} tokens and replace only this explicit allowlist:
SUPABASE_JWT_ISSUER, SUPABASE_JWT_SECRET, REDIS_HOST, REDIS_PORT,
REDIS_PASSWORD, REDIS_DB, REDIS_TLS. Unknown or missing names fail with exit 1.
Require nonempty issuer, signing secret, Redis host and password; ports 1..65535;
Redis DB >= 0; TLS must be literal true or false. Numeric/bool replacements remain
native YAML scalars. Encode every string using json.dumps so quotes, backslashes,
newlines and dollar signs cannot inject YAML or execute shell commands.
Do not recursively substitute the injected string values.

Write atomically via tempfile in the destination directory, flush and fsync, then
os.replace. Output mode 0444 allows the Kong runtime user to read the isolated Docker
volume; only kong-config and Kong mount it. Never write rendered secrets to Git or
print the rendered file/values. Errors name the field or file operation only.
Public functions: main(argv: list[str]) -> int and render(template: str,
environ: Mapping[str, str]) -> str. Guard invocation with __name__ == '__main__'.
Tests cover missing/unknown variables, scalar types, YAML escaping, no recursive
substitution, failed-write atomicity and secret-free error messages. Use synthetic data.
