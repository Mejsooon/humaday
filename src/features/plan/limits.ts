export type Plan = "free" | "pro";
export const planLabel = { free: "Free", pro: "Pro" } as const satisfies Record<Plan, string>;
export const isPlan = (value: unknown): value is Plan => typeof value === "string" && Object.hasOwn(planLabel, value);

// Changes by the connected apps in Free, enforced by use_mcp in the database (a test compares them)
export const MONTHLY_CHANGES = 250;
// The safety limits of use_mcp, for every plan
export const DAILY_READS = 5000;
export const DAILY_CHANGES = 500;

// A year costs as much as 10 months
export const PRICE = { month: "19 zł", year: "190 zł" } as const;
