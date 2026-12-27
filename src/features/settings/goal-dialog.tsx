"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { IsoDate } from "@/components/controls/calendar-math";
import { saveGoal } from "@/features/assistant/actions";
import { AREA_KEYS, GOAL_AREAS, MAX_GOAL_CHARS, type GoalArea } from "@/features/assistant/memory/goals";
import type { MemoryView } from "@/features/assistant/memory/memory-store";
import { LINK } from "@/features/learn/courses-side";
import { DateField, FERR, FLD, INPUT, LBL, SportDialog, useSave } from "@/features/sport/sport-dialog";
import { cn } from "@/lib/utils";
import type { GoalLinks } from "./assistant-goals";
import { Pick, Toggle } from "./section";

const NONE = "none";
const numberOf = (text: string) => Number(text.replace(/\s/g, "").replace(",", "."));

// goal: undefined = a new one
export function GoalDialog({ goal, links: { linked, options, weekStart }, today, onClose }: { goal?: MemoryView; links: GoalLinks; today: IsoDate; onClose: () => void }) {
  const [text, setText] = React.useState(goal?.text ?? "");
  const [reason, setReason] = React.useState(goal?.reason ?? "");
  const [area, setArea] = React.useState<GoalArea | null>(goal?.area ?? null);
  // A link whose thing is gone is left out
  const [linkId, setLinkId] = React.useState<string | null>(goal && linked[goal.id] ? (goal.linkId ?? null) : null);
  const [on, setOn] = React.useState<IsoDate | null>(goal?.targetOn ?? null);
  const [amount, setAmount] = React.useState(goal?.targetAmount ? String(goal.targetAmount).replace(".", ",") : "");
  const [isMain, setMain] = React.useState(goal?.isMain ?? false);
  const [error, setError] = React.useState("");
  const { pending, save: send } = useSave();
  const [nameId, reasonId, amountId, errorId] = [React.useId(), React.useId(), React.useId(), React.useId()];

  const { link: linkKind = null, linkLabel = null } = area ? GOAL_AREAS[area] : {};
  const own = goal && goal.area === area && goal.linkId && linked[goal.id] ? { id: goal.linkId, name: linked[goal.id].name } : null;
  const items = linkKind ? (options[linkKind] ?? []) : [];
  // An archived account or a finished project can still be the one that is chosen
  const choices = own && !items.some((item) => item.id === own.id) ? [own, ...items] : items;
  const areas = AREA_KEYS.filter((key) => key === goal?.area || GOAL_AREAS[key].link === null || options[GOAL_AREAS[key].link!] !== undefined);
  const isBadAmount = area === "money" && amount.trim() !== "" && !(numberOf(amount) > 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || isBadAmount) return;
    setError("");
    const result = await send(() =>
      saveGoal(goal?.id ?? null, {
        text,
        reason,
        area,
        linkKind: linkId ? linkKind : null,
        linkId,
        targetOn: on,
        targetAmount: area === "money" && amount.trim() ? Math.round(numberOf(amount) * 100) / 100 : null,
        isMain,
      }),
    );
    if (!result) return;
    if (!result.ok) return setError(result.message);
    onClose();
  }

  return (
    <SportDialog
      title={goal ? "Popraw cel" : "Nowy cel"}
      description="Wystarczy pierwsze pole. Reszta pomaga asystentowi lepiej radzić."
      pending={pending}
      onClose={onClose}
      actions={
        <Button type="submit" form={`${nameId}-form`} className="h-9 px-4" disabled={!text.trim() || isBadAmount || pending}>
          Zapisz
        </Button>
      }
    >
      <form id={`${nameId}-form`} onSubmit={save} className="flex flex-col gap-4">
        <div className={FLD}>
          <label htmlFor={nameId} className={LBL}>
            Co chcesz osiągnąć?
          </label>
          <Input id={nameId} className={cn(INPUT, "font-sans")} placeholder="np. Start na 10 km" autoComplete="off" maxLength={MAX_GOAL_CHARS} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className={FLD}>
          <label htmlFor={reasonId} className={LBL}>
            Po co Ci to?
          </label>
          <Input id={reasonId} className={cn(INPUT, "font-sans")} placeholder="Jednym zdaniem, po swojemu" autoComplete="off" maxLength={MAX_GOAL_CHARS} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className={FLD}>
            <span className={LBL}>Obszar</span>
            <Pick
              label="Obszar"
              width="100%"
              className="h-9"
              value={area ?? NONE}
              options={[{ value: NONE, label: "Bez obszaru" }, ...areas.map((key) => ({ value: key, label: GOAL_AREAS[key].label }))]}
              onChange={(next) => {
                setArea(next === NONE ? null : (next as GoalArea));
                setLinkId(null);
              }}
            />
          </div>
          <div className={FLD}>
            <span className={LBL}>Powiązane z</span>
            <Pick label="Powiązane z" width="100%" className="h-9" value={linkId ?? NONE} options={[{ value: NONE, label: "Nic" }, ...choices.map(({ id, name }) => ({ value: id, label: `${linkLabel} „${name}”` }))]} onChange={(next) => setLinkId(next === NONE ? null : next)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className={FLD}>
            <span className="flex items-baseline justify-between gap-2">
              <span className={LBL}>Do kiedy</span>
              {on && (
                <button type="button" aria-label="Wyczyść datę" className={cn(LINK, "text-xs leading-4")} onClick={() => setOn(null)}>
                  Wyczyść
                </button>
              )}
            </span>
            <DateField full label="Do kiedy" value={on} onChange={setOn} today={today} weekStart={weekStart} min={today} keep={goal?.targetOn} shortcuts={[]} className="w-full" />
          </div>
          {area === "money" && (
            <div className={FLD}>
              <label htmlFor={amountId} className={LBL}>
                Kwota w zł
              </label>
              <Input id={amountId} inputMode="decimal" className={INPUT} autoComplete="off" maxLength={12} value={amount} aria-invalid={isBadAmount} aria-describedby={isBadAmount ? errorId : undefined} onChange={(e) => setAmount(e.target.value)} />
              {isBadAmount && (
                <span id={errorId} role="alert" className={FERR}>
                  Wpisz kwotę większą od zera.
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b className="text-sm leading-5 font-medium">Najważniejszy</b>
            <span className="text-[12.5px] leading-[17px] text-muted-foreground">Gdy cele się kłócą, asystent najpierw chroni ten.</span>
          </div>
          <Toggle label="Najważniejszy" checked={isMain} onChange={setMain} />
        </div>
        {error && (
          <p role="alert" className={FERR}>
            {error}
          </p>
        )}
      </form>
    </SportDialog>
  );
}
