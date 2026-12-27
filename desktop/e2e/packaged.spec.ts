import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { chromium, expect, test, type Page } from "@playwright/test";

const MAC = process.platform === "darwin";
const MAC_APP = path.join(import.meta.dirname, "../release", process.arch === "arm64" ? "mac-arm64" : "mac", "Humaday.app");
const PROGRAM = MAC ? path.join(MAC_APP, "Contents/MacOS/Humaday") : path.join(import.meta.dirname, "../release/win-unpacked/Humaday.exe");

// Needs `pnpm dist` first. The packaged program refuses the Node inspector, so it is driven through Chromium's own port.
// It starts with no network, and an address from the environment that would work if it were (wrongly) accepted
test("the packaged program shows the offline screen and ignores another address", async () => {
  const other = createServer((_request, response) => response.end("<title>Other</title>")).listen(0, "127.0.0.1");
  await once(other, "listening");
  const userData = mkdtempSync(path.join(tmpdir(), "humaday-packaged-"));
  const port = 9377;
  const program = spawn(
    PROGRAM,
    [`--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--use-mock-keychain"],
    { env: { ...process.env, HUMADAY_APP_URL: `http://127.0.0.1:${(other.address() as { port: number }).port}` } },
  );
  const ended = once(program, "exit");
  let output = "";
  program.stderr.on("data", (text) => (output += text));
  try {
    await expect(async () => {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const page = browser.contexts()[0].pages()[0];
      await expect(page.getByRole("heading", { name: "Nie ma internetu" })).toBeVisible({ timeout: 2000 });
      expect(await page.evaluate(() => document.querySelector("img")!.naturalWidth)).toBeGreaterThan(0);
    }).toPass({ timeout: 20_000 });
  } catch (error) {
    throw new Error(`Exit code ${program.exitCode}, signal ${program.signalCode}, output: ${output.slice(-3000)}`, { cause: error });
  } finally {
    program.kill();
    await ended;
    other.close();
    rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

// Only in CI: it starts the program with the real profile and registers rhytm:// for the whole Windows account
for (const protocol of ["rhytm", "humaday"]) test(`the packaged program registers ${protocol}://`, async () => {
  test.skip(MAC, "macOS reads it from the program itself");
  test.skip(!process.env.CI, "would take over rhytm:// from the installed program");
  const program = spawn(PROGRAM);
  const ended = once(program, "exit");
  try {
    await expect.poll(() => {
      try {
        return execFileSync("reg", ["query", `HKCU\\Software\\Classes\\${protocol}\\shell\\open\\command`, "/ve"], { encoding: "utf8", stdio: "pipe" });
      } catch {
        return "";
      }
    }, { timeout: 20_000 }).toContain(`"${PROGRAM}" "%1"`);
  } finally {
    program.kill();
    await ended;
  }
});

test("the packaged program is signed, opens its links and says why it needs the microphone", () => {
  test.skip(!MAC, "only macOS");
  execFileSync("codesign", ["--verify", "--deep", "--strict", MAC_APP]);
  const info = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", path.join(MAC_APP, "Contents/Info.plist")], { encoding: "utf8" }));
  expect(info.CFBundleURLTypes[0].CFBundleURLSchemes).toEqual(["rhytm", "humaday"]);
  expect(info.NSMicrophoneUsageDescription).toContain("głosówki");
});

// Until 0.5.1 the program was called Rhytm and had another id. CI installs the real 0.5.1 from its release, and then the
// new installer the way that version starts it. Only there: it changes the programs and the settings of the account
test("an update from Rhytm 0.5.1 replaces it and keeps the profile and the settings", async () => {
  const former = process.env.FORMER_INSTALLER;
  test.skip(MAC, "macOS had no release before");
  test.skip(!process.env.CI || !former, "would replace the installed program");
  test.setTimeout(240_000);

  const release = path.join(import.meta.dirname, "../release");
  const installer = path.join(release, readdirSync(release).find((name) => /^Humaday-Setup-.*\.exe$/.test(name))!);
  const folder = path.join(process.env.LOCALAPPDATA!, "Programs/rhytm-desktop");
  const query = (...args: string[]) => {
    try {
      return execFileSync("reg", ["query", ...args], { encoding: "utf8", stdio: "pipe" });
    } catch {
      return "";
    }
  };
  const RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const LINK = "HKCU\\Software\\Classes\\rhytm";
  const installed = () => [...query("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "/s", "/v", "DisplayName").matchAll(/REG_SZ\s+((?:Rhytm|Humaday).*?)\r?$/gm)].map(([, name]) => name);
  const shortcuts = () =>
    [path.join(process.env.USERPROFILE!, "Desktop"), path.join(process.env.APPDATA!, "Microsoft/Windows/Start Menu/Programs")].map((place) => readdirSync(place).filter((name) => /^(Rhytm|Humaday)\.lnk$/.test(name)));

  // Until 0.6.0 the program opened this address. Its data stays in the profile, but the new address does not see it
  const FORMER_ADDRESS = "https://rhytm-v2.vercel.app/";
  // The address is the real one, because only there the page gets the bridge, but the answers come from the test
  async function withProgram<T>(name: string, address: string, run: (page: Page) => Promise<T>): Promise<T> {
    const port = 9378;
    const program = spawn(path.join(folder, name), [`--remote-debugging-port=${port}`, "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]);
    const ended = once(program, "exit");
    try {
      let page!: Page;
      await expect(async () => {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        page = browser.contexts()[0].pages()[0];
        await expect(page.getByRole("heading", { name: "Nie ma internetu" })).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 30_000 });
      await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<title>Page</title>" }));
      await page.goto(address);
      return await run(page);
    } finally {
      program.kill();
      await ended;
    }
  }
  const startsWithSystem = (page: Page) => page.evaluate(async () => (await (window as unknown as { rhytmDesktop: { getInfo(): Promise<{ startWithSystem: boolean }> } }).rhytmDesktop.getInfo()).startWithSystem);

  execFileSync(former!, ["/S"]);
  expect(installed()).toEqual(["Rhytm 0.5.1"]);
  await withProgram("Rhytm.exe", FORMER_ADDRESS, async (page) => {
    await page.evaluate(async () => {
      localStorage.setItem("kept", "yes");
      document.cookie = "session=kept; max-age=86400; secure";
      await (window as unknown as { rhytmDesktop: { setStartWithSystem(on: boolean): Promise<boolean> } }).rhytmDesktop.setStartWithSystem(true);
    });
    expect(await startsWithSystem(page)).toBe(true);
    // Chromium writes cookies to the disk every 30 seconds
    await page.waitForTimeout(40_000);
  });

  execFileSync(installer, ["--updated", "/S"]);
  expect(installed()).toEqual([expect.stringMatching(/^Humaday \d/)]);
  expect(shortcuts()).toEqual([["Humaday.lnk"], ["Humaday.lnk"]]);
  expect(existsSync(path.join(folder, "Rhytm.exe"))).toBe(false);
  // Before the first start: the computer may be switched off right after the update
  const program = path.join(folder, "Humaday.exe");
  expect(query(RUN, "/v", "pl.rhytm.desktop")).toContain(`"${program}" --hidden`);
  expect(query(`${LINK}\\shell\\open\\command`, "/ve")).toContain(`"${program}" "%1"`);

  await withProgram("Humaday.exe", "https://humaday.app/", async (page) => {
    expect(await startsWithSystem(page)).toBe(true);
    await page.goto(FORMER_ADDRESS);
    expect(await page.evaluate(() => [localStorage.getItem("kept"), document.cookie])).toEqual(["yes", "session=kept"]);
  });

  // The uninstaller copies itself and ends at once, so the result comes later
  execFileSync(path.join(folder, "Uninstall Humaday.exe"), ["/currentuser", "/S"]);
  await expect.poll(installed, { timeout: 30_000 }).toEqual([]);
  expect([query(RUN, "/v", "pl.rhytm.desktop"), query(LINK), query("HKCU\\Software\\Classes\\humaday")]).toEqual(["", "", ""]);
  expect(shortcuts()).toEqual([[], []]);
});
