# Resize studio panes

Drag the handle between panes to adjust the width. Double-click the handle to restore that pane’s default width. To use the keyboard, Tab to the separator and press Left or Right. Hold Shift for larger steps. Home and End select the narrowest and widest usable sizes for the named pane. Enter restores its default.

Create, Storyboard, Test render, Render setup, the rendering queue and Review & export remember their widths separately in this browser. Compare & trim keeps both monitors equal. The studio keeps separate preferences for the two desktop widths, using the wider layout from 2240 CSS pixels. Maximised and full-screen windows on the same display share widths. Smaller windows may limit the range to keep controls available. If browser storage is blocked, changes may be temporary.

## Try it

On a configured Windows PC, run this command from the repository root.

```powershell
.\run.bat
```

Open a saved film in Storyboard. Adjust the shot list with the keyboard, reload and check that its width returns and the revision is still saved. Type in the shot prompt and drag the inspector handle. Move the window between displays and back. The draft, selection, insertion point and inspector width should return intact. Double-click the handle to reset. In Review & export, pause partway through a cut and resize the tools. The same frame should stay on screen.
