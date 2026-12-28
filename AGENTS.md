# filmMaker

## Local ComfyUI

Use the machine's dedicated ComfyUI installation for live filmMaker work. Resolve it with `node server/configuration.ts` in the operator's Windows environment. `FILMMAKER_COMFYUI_PORTABLE` overrides the folder saved in Configuration. If no valid folder is configured, request one instead of guessing a drive. Start that installation's embedded Python on loopback port 8189 if offline and set `COMFYUI_URL=http://127.0.0.1:8189` for the studio or hardware qualifications. Use the repository's versioned API graphs. See [dedicated ComfyUI setup](docs/dedicated-comfyui.md).

## Agent skills

### Project hygiene

Codex and Claude Code check [the shared hygiene cycle](.hygiene/config.json) on startup and resume. Use the `project-hygiene` skill for status and recovery, and `setup-project-hygiene` to register a new clone.

### Issue tracker

Track issues and specs in GitHub Issues. See [Issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the five default labels defined in [Triage labels](docs/agents/triage-labels.md).

### Domain docs

This repository uses a single glossary and one directory for architecture decisions. See [Domain docs](docs/agents/domain.md).
