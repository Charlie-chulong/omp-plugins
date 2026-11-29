# Test fixtures

Immutable inputs shared by more than one test. Do not read state from a live
Blender/backend here; tests that need those belong in `tests/e2e/`.

- `capability.lock.json`: 34 plan families, 228 operations, and the six native OMP tool names.
- `plan_readonly.baseline.json`: frozen read-only op whitelist (same migration path).
