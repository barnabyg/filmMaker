# filmMaker

## Local ComfyUI

On Bob's Windows machine, use only `D:/ComfyUI_windows_portable_filmMaker` for live filmMaker work. Start its embedded Python on loopback port 8189 and set `COMFYUI_URL=http://127.0.0.1:8189` in the environment that launches the studio or hardware qualifications. If the dedicated instance is offline, start that installation. Use the repository's versioned API graphs. See [dedicated ComfyUI setup](docs/dedicated-comfyui.md) for the model inventory and startup commands.

## Agent skills

### Project hygiene

Codex and Claude Code check [the shared hygiene cycle](.hygiene/config.json) on startup and resume. Use the `project-hygiene` skill for status and recovery, and `setup-project-hygiene` to register a new clone.

### Issue tracker

Track issues and specs in GitHub Issues. See [Issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the five default labels defined in [Triage labels](docs/agents/triage-labels.md).

### Domain docs

This repository uses a single glossary and one directory for architecture decisions. See [Domain docs](docs/agents/domain.md).
