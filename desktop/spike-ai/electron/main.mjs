// Spike: the three AIs run from Electron's main process; the page can only send a name and a text and gets the answer.
// Usage: electron desktop/spike-ai/electron "claude=first question|second" "gemini=first question|second"
import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startClaude } from "../claude.mjs";
import { startChatgpt, startHumadayBridge } from "../chatgpt.mjs";
import { startGemini } from "../gemini.mjs";

const PAGE = path.join(import.meta.dirname, "page.html");
const bridge = startHumadayBridge({ onCall: (method, name) => name && console.log("  bridge:", name) });
const START = {
  claude: async () => startClaude({ bridge: await bridge }),
  chatgpt: () => startChatgpt(),
  gemini: async () => startGemini({ bridge: await bridge }),
};
const running = {};
let window;

ipcMain.handle("ai:ask", async (event, name, text) => {
  if (event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== pathToFileURL(PAGE).href) throw new Error("Unknown page");
  if (!Object.hasOwn(START, name) || typeof text !== "string" || !text || text.length > 4000) throw new Error("Bad question");
  running[name] ??= START[name]();
  const answer = await (await running[name]).ask(text);
  return answer.result ?? answer.response ?? answer.text ?? String(answer);
});

app.whenReady().then(async () => {
  window = new BrowserWindow({ width: 900, height: 700, webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  await window.loadFile(PAGE);
  const inPage = (code) => window.webContents.executeJavaScript(code);
  console.log("page sees:", await inPage(`JSON.stringify({ require: typeof require, process: typeof process, ai: Object.keys(window.ai) })`));
  console.log("bad name refused:", await inPage(`window.ai.ask("cmd", "x").then(() => false, () => true)`));
  await Promise.all(process.argv.slice(2).filter((argument) => argument.includes("=")).map(async (argument) => {
    const [name, questions] = argument.split("=");
    for (const question of questions.split("|")) {
      const asked = Date.now();
      const answer = await inPage(`window.ai.ask(${JSON.stringify(name)}, ${JSON.stringify(question)}).then((text) => { document.getElementById("log").textContent += text + "\\n\\n"; return text; }, (error) => "ERROR " + error.message)`);
      console.log(`\n## ${name}, ${((Date.now() - asked) / 1000).toFixed(1)} s > ${question}\n${answer}`);
    }
  }));
  for (const ai of await Promise.all(Object.values(running))) ai.stop?.();
  (await bridge).stop();
  setTimeout(() => app.quit(), 1500);
});
