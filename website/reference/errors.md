# Errors

Failures print three lines and exit 1:

```text
What failed: …
Why: CODE
What you can do: …
```

Over MCP, tool failures return `isError: true` with a JSON body `{ error, message, hint }` so the model can read and recover. Schema violations are rejected by the SDK before Dex runs.

| Code | Meaning |
| --- | --- |
| `CONFIG_MISSING` / `CONFIG_INVALID` | `.dex/project.yaml` or a workspace file is absent or fails validation. The hint names the field |
| `PROJECT_UNKNOWN` / `PROJECT_AMBIGUOUS` | No project matched the id, or Dex could not infer one from the cwd |
| `IDEA_UNKNOWN` / `EPIC_UNKNOWN` / `SUBTASK_UNKNOWN` / `KEY_UNKNOWN` | A parent or target key is not in the cache |
| `CODEBASE_UNKNOWN` | The codebase id is not on this board |
| `INPUT_INVALID` | A flag or file failed validation (bad spec kind, missing title, invalid JSON) |
| `FILE_MISSING` | `--file` could not be read |
| `PORT_IN_USE` | `dex serve` could not bind |
| `SKILL_MISSING` | The bundled skill file is missing from the install |

`DEX_DEBUG=1` prints stack traces for unexpected errors.
