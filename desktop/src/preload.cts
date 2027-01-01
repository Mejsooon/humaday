import { contextBridge, ipcRenderer } from "electron";

import type { AiBridge, AiEvent } from "./ai/types.js" with { "resolution-mode": "import" };

// The only things the page may do with the computer. The web has the same type in src/lib/desktop.ts. Older programs
// open newer pages, so functions are added here but never removed or changed.
type Command = "add-block" | "log-run" | "lock-vault" | "check-notifications";

const listeners = new Set<(command: Command) => void>();
ipcRenderer.on("command", (_event, command: Command) => listeners.forEach((listener) => listener(command)));

const aiListeners = new Set<(event: AiEvent) => void>();
ipcRenderer.on("ai-event", (_event, event: AiEvent) => aiListeners.forEach((listener) => listener(event)));

const ai: AiBridge = {
  check: (ai) => ipcRenderer.invoke("ai-check", ai),
  signIn: (ai) => ipcRenderer.invoke("ai-sign-in", ai),
  files: true,
  ask: (question) => ipcRenderer.invoke("ai-ask", question),
  stop: () => ipcRenderer.invoke("ai-stop"),
  onEvent(listener) {
    aiListeners.add(listener);
    return () => void aiListeners.delete(listener);
  },
};

const bridge = {
  platform: process.platform,
  getInfo: () => ipcRenderer.invoke("get-info"),
  setStartWithSystem: (on: boolean) => ipcRenderer.invoke("set-start-with-system", on),
  setNotifications: (on: boolean) => ipcRenderer.invoke("set-notifications", on),
  notify: (notification: { title: string; body: string; url: string }) => ipcRenderer.invoke("notify", notification),
  secretCopied: () => ipcRenderer.invoke("secret-copied"),
  clearSecret: () => ipcRenderer.invoke("clear-secret"),
  onCommand(listener: (command: Command) => void) {
    listeners.add(listener);
    ipcRenderer.send("ready-for-commands");
    return () => void listeners.delete(listener);
  },
  // Only there it was tried with Claude Code
  ...(process.platform === "win32" && { ai }),
};

// Not on the offline screen, which is a local file
const origin = process.argv.find((argument) => argument.startsWith("--humaday-origin="))?.slice("--humaday-origin=".length);
if (location.origin === origin) contextBridge.exposeInMainWorld("rhytmDesktop", bridge);
