import { formatNumber, type ExtendableRun, type WeekGoal } from "./week-model";

// "plan pokrywa cel" when the extension leaves nothing missing for other goals (it covers km itself)
export function extendText(item: ExtendableRun, km: number, goals: WeekGoal[]) {
  const covered = goals.every((g) => g.key === "km" || g.missing === 0);
  return `„${item.title}” wydłużony do ${formatNumber(km)} km${covered ? " · plan pokrywa cel" : ""}`;
}
