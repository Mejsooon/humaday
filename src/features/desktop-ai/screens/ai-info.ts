import type { AiKey } from "@/lib/desktop";

export type AiInfo = {
  key: AiKey;
  name: string;
  short: string;
  color: string;
  background: string;
  company: string;
  // What the person needs to have
  plan: string;
  // The program on the computer that Humaday asks
  program: string;
  programUrl: string;
};

export const CLAUDE: AiInfo = {
  key: "claude",
  name: "Claude",
  short: "CL",
  color: "#8a4b22",
  background: "#f6ece4",
  company: "Anthropic",
  plan: "Plan Pro albo wyższy i Claude Code, od 18 lat",
  program: "Claude Code",
  programUrl: "https://claude.com/product/claude-code",
};
