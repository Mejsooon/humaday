import { APP_NAME } from "@/lib/brand";

// The desktop app adds this to its user agent (desktop/src/main.ts)
export function isDesktopApp(ua: string | null): boolean {
  return ua?.includes("RhytmDesktop/") ?? false;
}

// The desktop app that can ask the AI programs of the person: on Windows since 0.8.0
export function isAiApp(ua: string | null): boolean {
  const [major, minor] = (ua?.split("RhytmDesktop/")[1] ?? "").split(".").map(Number);
  return ua !== null && ua.includes("Windows") && (major > 0 || minor >= 8);
}

export function describeUserAgent(ua: string | null): {
  label: string;
  mobile: boolean;
} {
  const text = ua ?? "";

  // Order matters: Edge and Opera also contain "Chrome/", and Chrome contains "Safari/"
  let browser = "Przeglądarka";
  if (isDesktopApp(ua)) browser = APP_NAME;
  else if (text.includes("Edg/")) browser = "Edge";
  else if (text.includes("OPR/")) browser = "Opera";
  else if (text.includes("Firefox/") || text.includes("FxiOS"))
    browser = "Firefox";
  else if (text.includes("CriOS") || text.includes("Chrome/"))
    browser = "Chrome";
  else if (text.includes("Safari/")) browser = "Safari";

  // Android also contains "Linux", iPhone and iPad "Mac OS X", so check phones before computers
  let system = "nieznany system";
  if (text.includes("iPhone")) system = "iPhone";
  else if (text.includes("iPad")) system = "iPad";
  else if (text.includes("Android")) system = "Android";
  else if (text.includes("Windows")) system = "Windows";
  else if (text.includes("Macintosh")) system = "macOS";
  else if (text.includes("CrOS")) system = "ChromeOS";
  else if (text.includes("Linux")) system = "Linux";

  return {
    label: `${browser} · ${system}`,
    mobile: system === "iPhone" || system === "iPad" || system === "Android",
  };
}
