# Editing a shot

In Storyboard, select a shot card to focus its render prompt. The inspector keeps the shot number, title and duration above the scrolling fields. Tab from the duration to the section buttons and press Enter to jump to a section.

- **Shot** returns to the prompt. For a locked shot it goes to Back to shot, near Unlock shot.
- **Shot cast** appears when the film has Cast members.
- **References** takes you to the image controls.
- **Continuity** opens continuity facts when available, or jumps to Continuity intent.
- **Advanced** opens the scene and workflow controls. Tab through these to reach shot details and dialogue.

From the prompt, press Tab then Enter to expand it. Escape or Close editor keeps your edits and returns focus to Expand editor. Press Shift+Tab to resume typing at the same position. Use Save storyboard to persist the changes.

## Manual check

On a configured Windows PC, run this from the repository root.

```powershell
.\run.bat
```

Open a film with two unlocked shots. Edit the middle of the second prompt in the expanded editor, close it and resume typing. Use Advanced and Tab from Continuity intent to Shot dialogue. The whole field, shot title and timing should remain visible together. Save and reopen to verify only the second shot changed.
