# filmMaker

## Local ComfyUI

Use the machine's dedicated ComfyUI installation for live filmMaker work. Resolve it with `node server/configuration.ts` in the operator's Windows environment. `FILMMAKER_COMFYUI_PORTABLE` overrides the folder saved in Configuration. If no valid folder is configured, request one instead of guessing a drive. Start that installation's embedded Python on loopback port 8189 if offline and set `COMFYUI_URL=http://127.0.0.1:8189` for the studio or hardware qualifications. Use the repository's versioned API graphs. See [dedicated ComfyUI setup](docs/dedicated-comfyui.md).

The saved folder belongs to the Windows account and is shared across worktrees. If an isolated shell has a different `LOCALAPPDATA`, check the setting in the operator's environment before changing it. For an older checkout, follow [Worktrees and older revisions](docs/dedicated-comfyui.md#worktrees-and-older-revisions) before launching. Keep the graphs and qualification code from the revision under test.

## Testing filmMaker

Test what filmMaker controls, from preserving the brief and submitting the right inputs to recovering jobs, keeping the film editable and exporting a playable cut. Prefer controlled fixtures or existing footage. When a live run is needed, use the lowest resolution that exercises the workflow, normally 512 × 288 for landscape H3. Use a larger size when the requested deliverable or the specific question depends on resolution. See [choosing a test resolution](docs/long-films.md#choosing-a-test-resolution).

## Agent skills

### Project hygiene

Codex and Claude Code check [the shared hygiene cycle](.hygiene/config.json) on startup and resume. Use the `project-hygiene` skill for status and recovery, and `setup-project-hygiene` to register a new clone.

### Issue tracker

Track issues and specs in GitHub Issues. See [Issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the five default labels defined in [Triage labels](docs/agents/triage-labels.md).

### Domain docs

This repository uses a single glossary and one directory for architecture decisions. See [Domain docs](docs/agents/domain.md).
