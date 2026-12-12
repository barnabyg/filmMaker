# filmMaker owns its ComfyUI workflows

## Context

The filmmaker edits personal ComfyUI workflows independently. An overnight job can remain in the queue while the author changes a graph. Retakes also need a record of the inputs used in an earlier render.

## Decision

Ship the Wan and H3 API graphs as versioned filmMaker assets. Build each submission from its declared profile, bind the effective shot inputs and persist the resolved graph with the take. Use the configured ComfyUI server to check capabilities, stage assets, render and retrieve media. The server supplies its installed model weights, LoRAs and nodes.

## Consequences

Editing, renaming or deleting a personal workflow in the ComfyUI editor has no effect on filmMaker. A change to a shipped graph requires a reviewed profile revision and a qualification run for the affected render path. A backend change can still affect availability or output, so preflight checks the installed capabilities before a film starts.
