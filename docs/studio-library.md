# Studio Characters

From the repository root with Node.js 24.13 or newer and PowerShell 7, launch a local studio without a generator.

```powershell
npm.cmd ci && npm.cmd start
```

Open [the studio](http://127.0.0.1:4173/), choose **Characters** and save **Professor Shaw** with just a name. Select the initial in the gallery. Add fixed appearance, default costume and notes, then rename the Character. Create a second Character with the same name. Both should appear after restarting. Choose **Retire Character** on one and confirm. Only the other should remain available. Creating or deleting a project leaves the studio collection intact.

To start with an empty collection, set `FILMMAKER_LIBRARY` to a fresh directory before launching. Keep the previous directory to return to it. There is no conversion of development films.

## Storage and API

- `GET /api/characters` lists active Characters by name. `POST /api/characters` accepts JSON with `name` (1–200 characters), optional `appearance`, `costume` and `notes` (up to 4000 characters each). It returns the saved details with `id`, `revisionId` and `parentId`.
- Send the full details with the existing `id` and current `revisionId` to edit. Each save appends an immutable snapshot identified by a fresh UUID. Its parent is the preceding revision of that identity, or null at creation. The snapshot and current pointer commit together. Stale writes fail.
- `POST /api/characters/{id}/retire` takes the current `revisionId`. Retirement hides the entry from selection and retains all snapshots. Project deletion owns only project data.

## Contract for media, film selection and portable archives

The following conventions govern subsequent media and transfer features.

- Give every Character, Setting, portrait and view an independent UUID. Renaming, replacing or restoring keeps that identity. Matching names, filenames or checksums never merge identities. Replacement and restoration append descendants. Earlier revisions remain available.
- Track descriptions, portrait collections, voices and Setting views independently. Each collection snapshot identifies its labelled members, their revisions and its selected default or explicit absence. Films pin exact revisions per selection so they can adopt one change at a time. Film overrides and speaker cues stay local.
- The studio owns immutable original bytes outside project directories. Store SHA-256 checksums, byte lengths, media types and original filenames with the associations. Identical bytes can share storage. Retain every original needed by any historical revision or film.
- Version 1 is a ZIP containing `manifest.json` and portable relative paths `media/<sha256>`. Include the selected entries, current pointers, all revisions and parent links, defaults, descriptions, notes, associations and every referenced original exactly once. Exclude film data, unpromoted candidates and unrelated entries.
- Stage and validate the complete archive and dependencies before preview. Compare UUIDs and ancestry, skip identical revisions, keep local descendants by default and offer incoming descendants for adoption. Flag divergent histories and same-name distinct identities. A separate copy remaps all identities and links. Recheck the destination before committing accepted changes atomically, leaving films pinned and cancellation or failure recoverable.
