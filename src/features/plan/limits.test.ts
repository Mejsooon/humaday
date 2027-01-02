import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { DAILY_CHANGES, DAILY_READS, MONTHLY_CHANGES } from "./limits";

it("the limits of connected apps match use_mcp in the migration", () => {
  const sql = readFileSync("supabase/migrations/20270201100000_two_plans.sql", "utf8");
  const body = sql.slice(sql.indexOf("function public.use_mcp"));
  expect(body).toContain(`v_max := ${MONTHLY_CHANGES};`);
  expect(body).toContain(`when 'read' then ${DAILY_READS} else ${DAILY_CHANGES} end`);
});
