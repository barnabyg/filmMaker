import { expect, test } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createServer } from "node:net";

for (const initial of ["missing", "invalid"]) {
  test(`Windows launcher connects when the initial portable folder is ${initial}`, async ({
    page,
  }, info) => {
    test.skip(process.platform !== "win32", "Windows portable launcher");
    const probe = createServer();
    async function freePort() {
      probe.listen(0, "127.0.0.1");
      await once(probe, "listening");
      const address = probe.address();
      if (!address || typeof address === "string")
        throw Error("No studio port");
      probe.close();
      await once(probe, "close");
      return String(address.port);
    }
    const generatorPort = await freePort();
    const python = execFileSync(
      "python",
      ["-c", "import sys; print(sys.executable)"],
      { encoding: "utf8" },
    ).trim();
    const folder = info.outputPath("Portable fixture");
    const home = info.outputPath("settings");
    await mkdir(path.join(home, "filmMaker"), { recursive: true });
    if (initial === "invalid")
      await writeFile(
        path.join(home, "filmMaker/portable.txt"),
        info.outputPath("gone"),
      );
    await mkdir(path.join(folder, "python_embeded"), { recursive: true });
    await copyFile(python, path.join(folder, "python_embeded/python.exe"));
    await mkdir(path.join(folder, "ComfyUI"));
    await writeFile(
      path.join(folder, "ComfyUI/main.py"),
      `
from http.server import BaseHTTPRequestHandler, HTTPServer
import sys
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"fixture":true}')
HTTPServer(("127.0.0.1", int(sys.argv[sys.argv.index("--port")+1])), Handler).serve_forever()
`,
    );
    const port = await freePort();
    const stats = `http://127.0.0.1:${generatorPort}/system_stats`;
    const launcher = spawn(
      "pwsh.exe",
      [
        "-NoProfile",
        "-File",
        "scripts/run-local.ps1",
        "-NodePath",
        process.execPath,
        "-StudioPort",
        port,
        "-GeneratorPort",
        generatorPort,
        "-NoBrowser",
      ],
      {
        env: {
          ...process.env,
          LOCALAPPDATA: home,
          PYTHONHOME: path.dirname(python),
          PATH: `${path.dirname(python)};${process.env.PATH}`,
          FILMMAKER_PORT: port,
          FILMMAKER_LIBRARY: info.outputPath("library"),
          FILMMAKER_COMFYUI_PORTABLE: undefined,
          FILMMAKER_MANAGE_QWEN: "0",
        },
      },
    );
    let output = "";
    launcher.stderr.on("data", (data) => (output += data));
    launcher.stdout.on("data", (data) => (output += data));
    try {
      await expect
        .poll(() => output, { timeout: 30000 })
        .toContain("Studio ready");
      await page.goto(`http://127.0.0.1:${port}/configuration`);
      await page.getByLabel("ComfyUI portable folder").fill(folder);
      const save = page.getByRole("button", { name: "Save and check models" });
      if (initial === "missing") {
        const script = path.join(folder, "ComfyUI/main.py");
        const original = await readFile(script);
        await writeFile(script, "raise SystemExit(1)");
        await save.click();
        await expect(page.getByRole("alert")).toContainText("could not start", {
          timeout: 30000,
        });
        await writeFile(script, original);
      }
      await save.click();
      await expect(page.getByText(/ComfyUI is connected/)).toBeVisible({
        timeout: 30000,
      });
      expect(await (await fetch(stats)).json()).toEqual({ fixture: true });
      await page.getByRole("button", { name: "Check again" }).click();
      await expect(page.getByText(/0 of 12 present/)).toBeVisible();
      await expect(page.getByText(/Restart run.bat/)).toHaveCount(0);
    } finally {
      launcher.stdin.end("\r\n");
      try {
        await expect
          .poll(() => launcher.exitCode, { timeout: 30000 })
          .not.toBeNull();
      } finally {
        if (launcher.exitCode === null && launcher.pid) {
          console.error(output);
          execFileSync("taskkill", ["/PID", String(launcher.pid), "/T", "/F"], {
            timeout: 15000,
          });
        }
      }
      expect(launcher.exitCode, output).toBe(0);
      await info.attach("launcher.log", {
        body: output,
        contentType: "text/plain",
      });
    }
    await expect
      .poll(() =>
        fetch(stats).then(
          () => true,
          () => false,
        ),
      )
      .toBe(false);
  });
}
