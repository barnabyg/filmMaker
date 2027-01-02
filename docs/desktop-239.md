# Check studio services

Open **Configuration** for the planner, local model and rendering service. **Settings** is the library of film locations.

- **Check planner** refreshes the saved provider and queries the local model. For OpenAI and custom servers, **configured** means the studio has the relevant settings. The remote connection stays unchecked. This action sends no brief to those services.
- **Save planner** changes the provider for all projects. After changing KoboldCpp settings, follow any restart instructions before checking the local model.
- Under **ComfyUI**, **Check connection** queries the running server. It does not start a render or change the portable folder. A successful connection does not guarantee that the required models are installed.
- **Save and check models** validates the portable folder. Only save trusted installations because the Windows launcher may start the embedded Python. **Check again** rescans the saved files. Scroll the required models list to find missing files.

## Manual check

From the repository root on a configured Windows PC, run

```powershell
.\run.bat
```

Open Configuration in a maximised browser. Tab to Check planner and press Enter, then do the same for Check connection. Both results should remain visible above the fold. With ComfyUI running, expect a connected message. With the service offline, expect advice to start it and check its address. Neither action should change saved settings.
