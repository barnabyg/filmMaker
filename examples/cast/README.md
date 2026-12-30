# The key

Use this 20-second conversation to check which picture each shot will use. The four original illustrations in this folder are reusable test inputs.

![Alice on the left, Bob on the right](wide.png)

With PowerShell 7, Node.js 24.24 or later, npm, FFmpeg and ffprobe on your path, run this from the repository root and open [Studio](http://127.0.0.1:4173). The manual check needs no planner or GPU.

```powershell
npm.cmd ci && npm.cmd start
```

1. Create a project and import all four PNGs from **examples/cast** in **Film images**. Give **wide.png** the category **Opening image** and persistent details “Alice left and Bob right”.
2. In **Cast**, add Alice with voice 1, link both Alice portraits and choose **alice.png** as default. Add Bob with voice 2 and **bob.png** as default.
3. In **Storyboard**, leave the project workflow open to different models. Add four five-second shots. Choose each workflow in **Advanced shot inputs**, enter the prompt and tick who appears.

| Shot | Workflow    | Prompt and staging                                         | Expected image                                                                  |
| ---- | ----------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1    | Wan opening | Wide. Alice on the left offers a key to Bob on the right.  | Choose **wide.png**. Mark both people **Text only** to omit separate portraits. |
| 2    | H3          | Close on Alice smiling. Bob (S2) off-screen asks “For me?” | **alice.png** only. Leave **Show Bob** clear.                                   |
| 3    | H3          | Close on Bob nodding. Bob (S2) says “Thank you.”           | **bob.png** only.                                                               |
| 4    | Wan opening | Wide. Alice waves from the left. Bob bows on the right.    | Choose **wide.png** again and omit both portraits as in shot 1.                 |

Save and reload. Change Alice’s portrait on shot 2 to **alice-right.png**. Check that only her close-up changes. A supplied wide image stays as drawn. If you already rendered the original cut, save and choose **Render → Preview corrections**. Only shot 2 should need new footage.

[The automated walkthrough](../../tests/cast-film.spec.ts) uses a controlled planner and synthetic clips. It checks both speaker cues, the uploaded pictures, recovery, approval and direct delivery. It decodes the exported picture and sound at 24 fps for 20 seconds, allowing one frame of error. The draft is 512 × 288 and the finals are 1024 × 576. These checks cannot assess likeness or speech quality. [Automatic composition remains unavailable](../../docs/cast-preflight.md).
