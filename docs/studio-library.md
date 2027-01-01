# Studio Characters and Settings

From the repository root in PowerShell 7, use Node.js 24.13 or newer with npm, FFmpeg and ffprobe on the path. Gallery and editing checks work without a generator. For a live render, start the [dedicated generator](dedicated-comfyui.md) on port 8189 with the H3 workflow installed.

```powershell
npm.cmd ci && npm.cmd start
```

Open [the studio](http://127.0.0.1:4173/), choose **Characters** and save **Professor Shaw** with just a name. Select the initial in the gallery. Add fixed appearance, default costume and notes, then rename the Character. Create a second Character with the same name. Both should appear after restarting. Choose **Retire Character** on one and confirm. Only the other should remain available. Creating or deleting a project leaves the studio collection intact.

To permanently remove an unused Character or Setting, open it in its library, choose **Delete Character** or **Delete Setting** and confirm. This deletes the library entry and all its revisions. Shared media and existing backups are kept. Save any pending Cast or Film Settings changes first. If a saved film uses any revision, **Saved films** lists it and deletion is blocked. Use **Retire Character** or **Retire Setting** to keep existing films intact and hide the entry from new selections.

For a clean development studio, use the [isolated launch command](#import-a-library) below. Keep your original folder. Existing development films are neither converted nor deleted.

## Choose cast and settings in a film

Create two Characters and one Setting, then start a project and write a scenario. In **Create → In this film**, use **Choose characters**, select both cards and choose **Add 2 characters**. Use **Choose settings** and **Add 1 setting**. Check the names and counts. The planner receives the cast and settings automatically. **Film images** is for additional guidance. When names match, the picker adds a number to the film name. Use **Edit for this film** to change it.

Open **Characters** or **Settings** in the studio header. Edit a shared entry or add another one to this film from its card. **Return to** the film and check the scenario is intact. Use **Save storyboard** and reopen the project. **Cast & settings** gives access to the same panels in Storyboard.

## Settings

Choose **Settings** from the studio header, then **New Setting**. Name the station and record what stays true across shots. Leave time of day, lighting and weather for the film.

- **Layout** describes where things are. **Distinguishing features** lists recognisable details. Both inform storyboard planning, view generation and automatic video prompts.
- **Notes** give the storyboard planner background and continuity guidance. They are never appended directly to view or video prompts.
- **View description** describes one angle or composition. Generate and regenerate use the current layout and features, including unsaved edits, so you can omit them here. The description stays separate for planning and automatic video prompts when the view is selected. Text-only shots omit the view description.

`POST /api/studio-images/generate` accepts optional `layout` and `features` strings for `kind: "view"` (up to 4000 characters each). The view description remains required. Portrait generation ignores these fields.

Describe the ticket office and upload its picture. Add a platform view using another upload or **Generate view** with the configured generator. Choose the platform as default and save. Restart the studio and check that one station appears with the platform thumbnail. Open it and confirm both descriptions. To remove the default, select another view or explicitly clear the default first. Save after replacing, removing or restoring a version. **Retire Setting** removes the place from new selections while retaining its history and media.

`GET /api/settings` lists active Settings. `POST /api/settings` accepts `name` (1–200 characters), optional `layout`, `features`, `notes` (up to 4000 characters each) and `images` using the same format as portraits. Supply the current `id` and `revisionId` when editing. Send the current `revisionId` to `POST /api/settings/{id}/retire` to retire a Setting.

### Choosing a place for a film

In **Create**, enter a scenario, then use **Choose settings** or **New setting**. Saving a new place adds it to the studio and selects it in the brief. Choose a preferred view or **Text only** and **Save storyboard**. In a second film choose a different view of the station. Change the studio default and layout, then reopen each film. Each keeps its saved description and view. Unlink assignments before removing a Setting from a film. The library still offers the original entry.

`POST /api/projects/{id}/settings` accepts a current studio `id` and `revisionId`. Append its result to the storyboard’s `filmSettings` and save. Shots use the returned film-local `id` as `settingId`. Omit `preferredViewId` to inherit the pinned default, use a project image ID from `setting.views` for a specific view, or use `null` for text only.

## Film images and shot inputs

Use **Film images** for opening frames, props, costumes and style guidance. A group opening frame does not add anyone to Cast. Select an opening frame for Wan or use a prop in the H3 Setting input. For people, choose **Visible cast** and select a linked portrait. For places, choose **Shot Setting** and a view. A shot choice takes precedence over a film preference, then the saved studio default. Keep temporary lighting and weather in the shot. H3 supports two distinct portraits and one Setting input. Voice slots follow dialogue order independently.

## Generated people and places

With H3 planning, Wan image generation and the planner configured, describe a cyclist entering a station and sitting on its platform. In **Create**, enable **Create missing references with Wan** and choose **Plan timed beats**. If generation fails, retry with the same brief to reuse completed images. Choose **Use this plan**. Check the cyclist in **Cast** and the station in **Settings**. Repeated appearances share one film selection.

These candidates stay in the film until you choose **Save to library** for each one. Save the storyboard to keep its link to the shared revision. Reopen the film and check that each shot still has its previous pictures. Create a second film and select both entries from the library.

`POST /api/projects/{id}/promote` accepts the project's Character `pinId` or its film Setting as `selection`. Replace the Cast member's `character` or the film Setting with the returned pin or selection and save the storyboard. The original film selection IDs and project image IDs stay unchanged.

## Character voices

Install FFmpeg and ffprobe on the system path to validate recordings. Open **Characters**, choose a speaker and upload a PCM WAV or MP3 of up to 30 seconds and 16 MiB. Play the draft and choose **Save Character**. A portrait is optional. Speaker cues belong to individual films.

Try replacing the recording and choosing **Cancel**. Reopen the speaker and check the original still plays. Save a different recording, then remove it and save again. Restart the studio, open the same Character and restore either version. Play the selection and save to keep it. Earlier versions remain available.

- In a Character save, omit `voiceChange` to keep the recording, send `{filename, base64}` to upload original bytes, `null` to remove it or a previous voice revision ID to restore it.
- `GET /api/characters/{id}/voices` lists independent voice revisions in order, including removals. Each has a stable voice ID, revision and parent IDs, and an optional recording with filename, type, size, SHA-256 and duration in seconds. Use `GET /api/studio-media/{sha256}` for playback.

## Portraits and views

**Fixed appearance** describes lasting traits. **Default costume** describes the usual outfit. Both guide storyboard planning, portrait generation and automatic video prompts. A shot can override the costume. **Costume at shot start** describes the opening frame only. For example, start with a hat and put “removes the hat” in Action. In Continuity facts, leave the costume end blank to keep the ending open. The next shot defaults to the last known outfit, so set its start to “bareheaded” or record the visible change and “bareheaded” end in the removal shot. Update any matching Cast override or portrait as well. The film name identifies the character in planning and automatic video prompts. **Notes** give the planner context and are never appended directly to portrait or video prompts.

Use **Portrait description** for the pose, expression and angle. Generate and regenerate combine it with the current appearance and costume, including unsaved edits. Only the description is saved with the portrait. The planner can use it to choose a reference. Automatic video prompts do not append the portrait description.

`POST /api/studio-images/generate` accepts optional `appearance` and `costume` strings for `kind: "portrait"` (up to 4000 characters each). The portrait description remains required. View generation ignores these fields.

In a new Character, describe a portrait and upload `examples/cyclist/rider.jpg`. The first portrait becomes the default. Add a second image, select its default option and save. Reopen the Character, replace the second image, save and reopen. Restore its first version and save again. Expect the earlier picture in the gallery and both versions available when editing. Choose another default or clear the selection before removing the current default.

Upload PNG or JPEG files up to 32 MiB each. Save in stages for large images, since one JSON save including encoded recordings and images is limited to 64 MiB. With the [dedicated generator](dedicated-comfyui.md), enter the visible details in the description and choose **Generate portrait**. Generation uses the low Wan still preset. Cancel discards the result even if the generator has already started. Previews and edits become permanent together on save.

- `POST /api/studio-images/generate` takes `kind` (portrait or view) and `description` and returns an upload object with a filename and base64 data URL in `src`.
- Omit `images` on save to retain the collection. To edit, return its complete `items` and `defaultId` (null to clear). Each item has an `id`, `description`, `removed` flag and ordered `versions`. Include an `upload` to add or replace, or `restore` with a previous item revision ID. Use a unique temporary ID for a new item. The server assigns permanent IDs and retains the original bytes and history. Read originals at `GET /api/studio-media/{sha256}`.

## Cast in a film

Open **Cast** in the film brief and choose a Character or **New Character**. Saving a new Character adds it to both the studio and the film. Choose a different Cast name if another member already uses it. **Create film-only character** creates a film-only role.

Use **Edit** in Cast to choose a costume, portrait, recording or voice number for this film. Choose **None** for a text-only default. To use an off-screen voice, link dialogue in the storyboard and leave the speaker out of the visible Cast. Save the storyboard to keep the selections. Later Character edits leave this film unchanged.

`POST /api/projects/{projectId}/cast` accepts the active Character’s `id` and `revisionId`. It copies the selected media to project storage and returns a new Cast member. Keep the returned member ID for shot and dialogue links and the `character.pinId` for its immutable defaults when saving the storyboard.

## Storage and API

- `GET /api/characters` lists active Characters by name. `POST /api/characters` accepts JSON with `name` (1–200 characters), optional `appearance`, `costume` and `notes` (up to 4000 characters each). It returns the saved details with `id`, `revisionId` and `parentId`.
- Send the full details with the existing `id` and current `revisionId` to edit. Each save appends an immutable snapshot identified by a fresh UUID. Its parent is the preceding revision of that identity, or null at creation. The snapshot and current pointer commit together. Stale writes fail.
- `POST /api/characters/{id}/retire` takes the current `revisionId`. Retirement hides the entry from selection and retains all snapshots. Project deletion owns only project data.

## Export a library

From either gallery choose **Export library**. Select the entire collection, Characters only, Settings only or **Choose individual entries**. For a mixed backup, tick Professor Shaw and the station. Check the thumbnails and short IDs to distinguish identical names. Select **Download ZIP**. Allow space for the original files. Before sharing, remember that the archive includes old notes, removed pictures and earlier recordings. Retired entries and films are excluded.

Open `studio-library.zip` with a ZIP viewer. Expect one `manifest.json` and one `media/<sha256>` file per distinct original, including earlier versions. If an original is missing or damaged, the studio identifies the entry and stops before downloading.

### ZIP version 1

Send JSON to `POST /api/studio-export` with `scope` set to `all`, `characters`, `settings` or `selection`. For `selection`, include `ids` as a non-empty array of active entry UUIDs. An invalid or empty selection fails with a JSON error. A successful response is `application/zip`.

The UTF-8 manifest follows [StudioManifest](../shared/studio-archive.ts). Its top level has `version` (number 1) and `entries` (array). Each entry contains its `kind` (`character` or `setting`), `id`, `currentRevisionId` and `revisions`. Every revision is a complete Character or Setting API snapshot including identity, revision ID, parent ID and image collection. Parents precede children. Follow the current pointer to identify the active snapshot. A missing voice recording or an image marked removed retains the history in earlier snapshots.

Resolve each `images.items[].versions[].media` and `voice.recording` to the relative ZIP member `media/<sha256>` using its lowercase SHA-256 hex digest. Check the original byte count against `size`. The `filename` is a display name with directory information stripped. Identical originals share a member regardless of display name or owner.

## Contract for media, film selection and portable archives

The following conventions govern subsequent media and transfer features.

- Give every Character, Setting, portrait and view an independent UUID. Renaming, replacing or restoring keeps that identity. Matching names, filenames or checksums never merge identities. Replacement and restoration append descendants. Earlier revisions remain available.
- Track descriptions, portrait collections, voices and Setting views independently. Each collection snapshot identifies its labelled members, their revisions and its selected default or explicit absence. Films pin exact revisions per selection so they can adopt one change at a time. Film overrides and speaker cues stay local.
- The studio owns immutable original bytes outside project directories. Store SHA-256 checksums, byte lengths, media types and original filenames with the associations. Identical bytes can share storage. Retain every original needed by any historical revision or film.
- Version 1 is a ZIP containing `manifest.json` and portable relative paths `media/<sha256>`. Include the selected entries, current pointers, all revisions and parent links, defaults, descriptions, notes, associations and every referenced original exactly once. Exclude film data, unpromoted candidates and unrelated entries.
- Stage and validate the complete archive and dependencies before preview. Compare UUIDs and ancestry, skip identical revisions, keep local descendants by default and offer incoming descendants for adoption. Flag divergent histories and same-name distinct identities. A separate copy remaps all identities and links. Recheck the destination before committing accepted changes atomically, leaving films pinned and cancellation or failure recoverable.

## Import a library

With FFmpeg and ffprobe on the path, open either gallery and choose **Import library**. Choose a Studio ZIP to preview entry names, short IDs, proposed changes, original file count and unpacked size. **Cancel import** discards the preview. **Confirm import** checks the ZIP and destination again before saving the originals and history together. If the library changes, select the file again. Identical entries are skipped. Compare the names, changed fields and revision IDs before confirming. Older ancestors default to **Keep local**. For newer descendants, divergent histories, additional branches and retired entries, choose explicitly.

- **Keep local** leaves this entry and its history untouched.
- **Adopt incoming** makes the archived revision current, including reactivating a retired entry. Both branches remain in future backups. Adoption is unavailable for incompatible identities or altered immutable revisions.
- **Import separate copy** adds the incoming history under new identities. Repeating the same import recognises the copy, even after a restart.

Same-name entries with distinct IDs remain separate. Imports leave film selections pinned.

To check a backup, stop the source Studio. From the repository root, run this command in a fresh PowerShell 7 window to launch a separate empty library.

```powershell
$env:FILMMAKER_LIBRARY = Join-Path $env:TEMP ([guid]::NewGuid().ToString()); npm.cmd ci && npm.cmd start
```

Open [Characters](http://127.0.0.1:4173/characters), preview the ZIP, cancel and verify the gallery stays empty. Import again and confirm. Restart in the same window with `npm.cmd start`. Play a saved voice, inspect the default Setting view and preview an older portrait. Cancel those edits. Preview the same archive again and expect every entry to show **Skip**. Confirm again and check that the gallery counts stay the same. Restore the earlier portrait and save. Create a new project and select the restored Character in **Cast** and station in **Choose settings**. Add an H3 shot, tick the speaker in **Visible cast**, select the station in **Shot Setting** and write a short prompt. Check the portrait and view, then save. With the generator running, choose **Render → Render final now** and play the result in **Review & export**. The film should work with only the imported collection. Stop the temporary studio and close the PowerShell window to return to your usual library.

Send the ZIP as `application/octet-stream` to `POST /api/studio-import` for an [ImportPreview](../shared/studio-archive.ts). To commit, repeat the same request with the preview token in `X-Studio-Preview`. For decisions, send `X-Studio-Decisions` in preview order, one character per entry. Use `-` for Add and Skip, `K` for keep, `A` for adopt and `C` for copy. The server processes one archive at a time. Both uploaded and unpacked size are limited to 256 MiB, with up to 4096 originals, a 16 MiB manifest containing at most 500,000 JSON values, 32 MiB and 64 megapixels per image, and the usual voice limits. Studio checks archive and manifest size limits before download, including space for ZIP headers. For larger collections export smaller selections. Archive filenames are never used as extraction paths.

## Adopt an update in one film

When a shared Character changes, the film’s **Cast** button shows **Update available**. Hover over the notice to see the names. The film keeps its saved versions until you accept an update. After accepting, choose **Save storyboard**. If the film already has a cut, use **Render → Preview corrections** to see which shots need rendering. A voice recording affects linked dialogue. A portrait affects shots that use that picture.

In **Characters** or **Settings**, open a saved entry. **Saved films** shows which projects have selected it and the short revision IDs of their details and media. Select a film to open it. Changes made in the library stay there until you adopt them.

From **Cast** or the film’s **Settings**, choose **Review update**. Compare the descriptions, changed media, overrides and assigned shots. **Keep current** makes no changes. **Voice only** updates the recording. **Portraits only** updates pictures, name and descriptive details. Use **Update both** to take both changes or **Update Setting** for a location. Film overrides stay in place unless you check **Replace film overrides**. A replacement follows the selected portrait or view. A removed picture stays pinned where it was assigned. Pick a surviving picture or text only to resolve it.

Choose **Save storyboard**, reopen the film and inspect the shot inputs. Locked shots keep the earlier inputs. Queued jobs, earlier takes and cuts remain unchanged. Open another film using the same entry to confirm it still uses its own revision. Removing a selection requires unlinking it first. Retiring the shared entry hides it from future selection and keeps existing films usable.

`GET /api/studio-usage/{id}` lists current saved film selections. To update, supply the latest studio `id` and `revisionId` to the film’s selection endpoint. For Cast include the previous `pinId` and `update` set to `voice`, `portraits` or `both`. For Settings include the prior selection as `previous`. Supply `retain` with assigned project image IDs to preserve removed images. Save the returned pin with the original film-local links.
