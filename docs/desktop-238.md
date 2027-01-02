# Characters and Settings

Use **Characters** for people and **Settings · Places** for locations. **Configuration** manages the app and its services. The same libraries are available inside a film.

Search by name, fixed appearance or layout. Open an entry to keep the list beside its details. Search again without leaving the editor. If you have edits, switching entries or starting another entry asks whether to discard them. Cancel the prompt to keep editing. The editor’s own **Cancel** discards your edits and returns to the gallery.

You can inspect a portrait beside a voice reference. For a Setting with several views, select a named thumbnail to enlarge it. Previewing a view leaves the default unchanged. Choose **Default view** on the desired view and save to change it.

**Save** updates the shared library. Existing films keep their pinned revisions until you accept an update. Return to the gallery to import or export the library.

## Manual check

From the repository root on a configured Windows PC, run

```powershell
.\run.bat
```

Open Characters and create two entries. Change Notes on the first, search for the second, press Tab and then Enter. Cancel the discard prompt. The second entry should retain focus and the first should still show your draft. Save and reopen it to verify the notes. In Settings, add two named views from the sample JPEGs in `examples/cyclist`. Preview the second with Enter and check that the first remains the default. At 1920 × 900 both Save and Cancel should stay visible as you scroll through media.
