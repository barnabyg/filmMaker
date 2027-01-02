# Film images

Open **Film images** from any project stage. Choose or drop PNG or JPEG files into **Import reference**. Select a thumbnail on the left to see the whole image in the centre. Edit its name, category and persistent details on the right. Long galleries and longer forms scroll independently.

Use Tab to move between controls and Enter to choose a thumbnail. Press Escape or choose **Close images** to return to the control that opened the browser. The gallery keeps its scroll position while the project stays open.

In Storyboard, use the available assignment button to change a single shot. **Replace image everywhere** shows how many shots would change. Unlock affected shots before replacing, and unlink or replace an assigned image before removing it. Existing takes keep their media. Choose **Save storyboard** to keep your edits.

## Manual check

On a configured Windows PC, run this from the repository root in PowerShell 7.

```powershell
.\run.bat
```

Create a project and import the three JPEGs from `examples/cyclist`. At 1920 × 900, check that the thumbnails, preview, name, category, persistent details, import and close controls fit together. Rename an image and change its details. Press Escape, save the storyboard and reopen the project. Confirm the new name and details are still there.
