import { refresh } from "next/cache";
export function refreshApp(..._: unknown[]) { void _; if (process.env.VARIANT === "none") return; try { refresh(); } catch {} }
