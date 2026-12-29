"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Ellipsis, Pencil, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { KpiRow } from "@/components/kpi-row";
import { PageHeading } from "@/components/page-heading";
import { SECTION_LOW_HEADING, SectionCard } from "@/components/section-card";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NumberTicker } from "@/components/ui/number-ticker";
import { foldText } from "@/features/pages/table-model";
import { restoreTransaction, trashTransaction } from "@/features/settings/trash-actions";
import { plPlural } from "@/features/sport/model";
import { SAVE_ERROR, useUndoToast } from "@/features/sport/sport-dialog";
import { SEG } from "@/features/sport/sport-filters";
import { cn } from "@/lib/utils";
import { CategoryDialog } from "./category-dialog";
import { addExpense, discardExpense } from "./expense-actions";
import { ExpenseDialog } from "./expense-dialog";
import {
  categoryColor,
  dayMonth,
  expensesText,
  formatMoney,
  inMonth,
  isPickable,
  monthKpis,
  monthStats,
  monthTitle,
  nextMonth,
  previousMonth,
  renewalsText,
  type Category,
  type Expense,
  type MonthData,
  type MonthStats,
} from "./model";
import { MoneySwitch } from "./readouts";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";
const NO_FILTER = { categoryId: null as string | null, query: "", all: false };
type Filter = typeof NO_FILTER;
const VISIBLE_ROWS = 12;

const ARROW =
  "h-[34px] rounded-none border-l border-black/10 px-2.5 first:border-l-0 hover:bg-[#f4f4f5] focus-visible:ring-inset has-[>svg]:px-2.5 disabled:pointer-events-auto disabled:cursor-default disabled:bg-white disabled:text-muted-foreground disabled:opacity-100";
// A part of the stripe that filters: 12 px of color in a 28 px click area
const SEGMENT =
  "block h-7 min-w-1.5 flex-[0_1_auto] cursor-pointer rounded-[2px/10px] border-0 bg-clip-content! py-2 outline-none transition-[opacity,filter] duration-200 first:rounded-l-[6px_14px] last:rounded-r-[6px_14px] hover:brightness-90 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#18181b] motion-reduce:transition-none";
const TH = "h-10 border-b border-black/[.07] bg-[#fafafa] px-2.5 text-left font-mono text-xs font-medium tracking-[.07em] whitespace-nowrap text-muted-foreground uppercase first:pl-6 last:pr-4";
const TD = "h-12 truncate border-t border-black/[.07] px-2.5 py-0 align-middle group-first/t:border-t-0 first:pl-6 last:pr-4";
const MENU_ITEM = "rounded-lg px-2 py-1.5 text-[13px] leading-5 font-medium text-foreground focus:bg-[#f4f4f5]";
const BADGE = "inline-flex h-5 flex-none items-center rounded-[4px] px-1.5 font-mono text-xs tracking-[.04em]";

export function MonthView({ data }: { data: MonthData }) {
  const s = monthStats(data);
  const monthName = monthTitle(data.month);
  const currentMonth = data.today.slice(0, 7);
  const [filter, setFilter] = useState(NO_FILTER);
  // Changing the month clears the filter; no `key`, because the numbers should roll, not mount again
  const [filterMonth, setFilterMonth] = useState(data.month);
  if (filterMonth !== data.month) {
    setFilterMonth(data.month);
    setFilter(NO_FILTER);
  }
  // A deleted category leaves the filter for good: undo brings it back without the filter
  if (filter.categoryId !== null && !data.categories.some((c) => c.id === filter.categoryId)) setFilter({ ...filter, categoryId: null });
  const [highlightId, setHighlightId] = useState<string | null>(null);
  // Without `edit` and `category` new ones
  const [dialog, setDialog] = useState<{ edit?: Expense } | null>(null);
  const [categoryDialog, setCategoryDialog] = useState<{ category?: Category } | null>(null);

  const before = data.month > data.firstMonth ? previousMonth(data.month) : null;
  const after = s.past ? nextMonth(data.month) : null;
  const arrows = [
    {
      month: before,
      label: before ? `Poprzedni miesiąc: ${monthTitle(before)}` : "To pierwszy miesiąc z wydatkami",
      content: <ChevronLeft aria-hidden="true" className="size-[15px]" />,
    },
    { month: s.past ? currentMonth : null, label: undefined, title: "To bieżący miesiąc", content: "Bieżący" },
    {
      month: after,
      label: after ? `Następny miesiąc: ${monthTitle(after)}` : "To bieżący miesiąc",
      content: <ChevronRight aria-hidden="true" className="size-[15px]" />,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title={monthName.charAt(0).toUpperCase() + monthName.slice(1)}
        webParent="Wydatki"
        webAction={
          <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={() => setDialog({})}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Dodaj wydatek
          </Button>
        }
      />

      <div className="box-border flex w-full flex-col gap-4 px-7 pt-6 pb-10">
        <PageHeading label={`01 · Wydatki · ${monthName} ${data.month.slice(0, 4)} · ${s.past ? "cały miesiąc" : `dzień ${s.day} z ${s.days}`}`} title="Wydatki" after={monthName} spaceBelow>
          <div role="group" aria-label="Miesiąc" className={cn(SEG, "inline-flex")}>
            {arrows.map(({ month, label, title = label, content }, i) =>
              month ? (
                <Button key={i} asChild variant="ghost" className={ARROW}>
                  <Link href={month === currentMonth ? "/wydatki" : `/wydatki?miesiac=${month}`} scroll={false} aria-label={label} title={label}>
                    {content}
                  </Link>
                </Button>
              ) : (
                <Button key={i} variant="ghost" disabled aria-label={label} title={title} className={ARROW}>
                  {content}
                </Button>
              ),
            )}
          </div>
          <MoneySwitch active="expenses" />
        </PageHeading>

        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow label="Odczyt miesiąca" items={monthKpis(data, s)} />
        </div>

        {data.expenses.length === 0 ? (
          <section aria-labelledby="empty-month" className={cn("flex flex-col items-center gap-2.5 rounded-[12px] border border-black/[.07] bg-white px-6 pt-11 pb-9 text-center shadow-xs [animation-delay:80ms]", ENTRANCE)}>
            <span className="kk-13">:: pusty miesiąc</span>
            <h2 id="empty-month" className="m-0 mt-1.5 font-[family-name:var(--font-dm-sans)] text-2xl leading-[30px] font-medium tracking-[-.02em]">
              {s.past ? "W tym miesiącu nie ma wydatków" : "Tu zobaczysz, ile i na co poszło"}
            </h2>
            <p className="m-0 mb-1.5 max-w-[520px] text-sm leading-5 text-[#52525b]">
              Dodaj wydatek tutaj albo podyktuj go w Claude, na przykład: „Zapisz: Biedronka 84 zł, kawa 16, a wczoraj taksówka 32”.
            </p>
            <div className="flex gap-2">
              <Button className="px-4" onClick={() => setDialog({})}>Dodaj wydatek</Button>
              <Button asChild variant="outline" className="border-black/10 bg-white px-4">
                <Link href="/ustawienia/polaczenia">Połącz z Claude</Link>
              </Button>
            </div>
          </section>
        ) : (
          <>
            <div className={cn("[animation-delay:120ms]", ENTRANCE)}>
              <Categories data={data} stats={s} filter={filter} onFilter={setFilter} onEdit={(category) => setCategoryDialog({ category })} onAdd={() => setCategoryDialog({})} />
            </div>
            <div className={cn("[animation-delay:160ms]", ENTRANCE)}>
              <Expenses data={data} filter={filter} onFilter={setFilter} highlightId={highlightId} onHighlight={setHighlightId} onEdit={(edit) => setDialog({ edit })} />
            </div>
          </>
        )}
      </div>

      {dialog && <ExpenseDialog data={data} edit={dialog.edit} categoryId={filter.categoryId} onClose={() => setDialog(null)} onSaved={setHighlightId} />}
      {categoryDialog && <CategoryDialog data={data} category={categoryDialog.category} onClose={() => setCategoryDialog(null)} />}
    </div>
  );
}

function Categories({
  data,
  stats: s,
  filter,
  onFilter,
  onEdit,
  onAdd,
}: {
  data: MonthData;
  stats: MonthStats;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onEdit: (c: Category) => void;
  onAdd: () => void;
}) {
  const money = (cents: number, dec?: 0 | 2) => formatMoney(cents, data.currency, dec);
  const { categoryId: selected } = filter;
  const select = (id: string) => onFilter({ ...filter, categoryId: selected === id ? null : id, all: false });
  const used = s.byCategory.filter((c) => c.spent > 0);
  // Not s.spent: a category whose refunds exceed its expenses would be subtracted from the whole
  const total = used.reduce((a, c) => a + c.spent, 0);
  const percent = (cents: number) => Math.round((cents / total) * 100);
  const selectedCategory = data.categories.find((c) => c.id === selected);
  const monthBefore = previousMonth(data.month);

  return (
    <SectionCard
      num="02"
      name="Na co poszło"
      meta={plPlural(used.length, "kategoria", "kategorie", "kategorii")}
      className={SECTION_LOW_HEADING}
      side={
        <span className="-mr-2 inline-flex items-center gap-1.5">
          {selectedCategory && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Usuń filtr: ${selectedCategory.name}`}
              className="gap-1.5 border-black/10 bg-white text-[13px] font-normal hover:bg-[#f6f6f6]"
              onClick={() => onFilter({ ...filter, categoryId: null })}
            >
              <i aria-hidden="true" className="size-2 rounded-[3px]" style={{ background: categoryColor(selectedCategory.color) }} />
              {selectedCategory.name}
              <X aria-hidden="true" className="size-3.5 text-muted-foreground" />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Dodaj kategorię" title="Dodaj kategorię" onClick={onAdd}>
            <Plus aria-hidden="true" className="size-3.5" />
          </Button>
        </span>
      }
    >
      {used.length > 0 && (
        <div role="group" aria-label="Na co poszło: filtr kategorii" className="box-content flex h-7 gap-0.5 px-6 pt-3">
          {used.map(({ category: c, spent }) => {
            const on = selected === c.id;
            const text = on ? `Usuń filtr: ${c.name}` : `${c.name} · ${money(spent, 0)} · ${percent(spent)}%`;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                aria-label={text}
                title={text}
                className={cn(SEGMENT, selected !== null && !on && "opacity-25")}
                style={{ width: `${(spent / total) * 100}%`, background: categoryColor(c.color) }}
                onClick={() => select(c.id)}
              />
            );
          })}
        </div>
      )}

      <ul className="m-0 flex list-none flex-col px-3 pt-2 pb-3">
        {s.byCategory
          .filter((c) => !s.past || c.n > 0)
          .map(({ category: c, spent, n, before }) => (
            <li
              key={c.id}
              className={cn(
                "group/k relative grid grid-cols-[260px_minmax(0,1fr)] items-center gap-5 rounded-lg px-3 py-[7px] transition-[background-color,opacity] duration-150 hover:bg-[#fcfcfb]",
                selected === c.id && "bg-[#f6faf7] shadow-[inset_0_0_0_1px_#cfe3d5] hover:bg-[#f6faf7]",
                selected !== null && selected !== c.id && "opacity-50",
              )}
            >
              <button
                type="button"
                aria-pressed={selected === c.id}
                className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent p-0 pr-7 text-left text-[#18181b] outline-none focus-visible:shadow-focus"
                onClick={() => select(c.id)}
              >
                <span aria-hidden="true" className="grid size-[30px] flex-none place-items-center rounded-md" style={{ background: `${categoryColor(c.color)}26` }}>
                  <i className="size-2 rounded-[2px]" style={{ background: categoryColor(c.color) }} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <b className="truncate text-sm leading-5 font-medium">{c.name}</b>
                  <span className="text-[13px] leading-[18px] whitespace-nowrap text-[#52525b]">{c.system === "fixed" ? renewalsText(n) : expensesText(n)}</span>
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Edytuj kategorię: ${c.name}`}
                title="Edytuj kategorię"
                className="absolute top-1/2 left-[244px] -translate-y-1/2 opacity-0 group-hover/k:opacity-100 focus-visible:opacity-100"
                onClick={() => onEdit(c)}
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </Button>
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex h-[22px] items-baseline gap-1.5">
                  <b className="font-mono text-sm font-medium whitespace-nowrap">
                    <NumberTicker value={spent} format={(v) => money(v)} />
                  </b>
                  {spent > 0 && <span className="ml-3 font-mono text-xs whitespace-nowrap text-[#6b6b73]">{`${percent(spent)}%`}</span>}
                  {monthBefore >= data.firstMonth && <span className="ml-auto font-mono text-xs whitespace-nowrap text-[#6b6b73]">{`${inMonth(monthBefore)} ${money(before, 0)}`}</span>}
                </div>
                <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-black/[.06]">
                  <i
                    className="block h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
                    style={{ width: `${spent > 0 ? (spent / total) * 100 : 0}%`, background: categoryColor(c.color) }}
                  />
                </div>
              </div>
            </li>
          ))}
      </ul>
    </SectionCard>
  );
}

function Expenses({
  data,
  filter,
  onFilter,
  highlightId,
  onHighlight,
  onEdit,
}: {
  data: MonthData;
  filter: Filter;
  onFilter: (f: Filter) => void;
  highlightId: string | null;
  onHighlight: (id: string | null) => void;
  onEdit: (e: Expense) => void;
}) {
  const undoToast = useUndoToast();
  const money = (cents: number) => formatMoney(cents, data.currency);
  const category = data.categories.find((c) => c.id === filter.categoryId);
  const query = foldText(filter.query.trim());
  const matching = data.expenses.filter((e) => (!category || e.categoryId === category.id) && (query === "" || foldText(e.description).includes(query)));

  // Rows being saved: a second click in a closing menu does not save twice, and other rows keep working
  const inFlight = useRef(new Set<string>());
  async function once<T extends { ok: boolean; message?: string }>(id: string, action: () => Promise<T>): Promise<T | null> {
    if (inFlight.current.has(id)) return null;
    inFlight.current.add(id);
    const result = await action().catch(() => null);
    inFlight.current.delete(id);
    if (result?.ok) return result;
    toast.error(result?.message ?? SAVE_ERROR);
    return null;
  }

  async function duplicate(e: Expense) {
    const result = await once(e.id, () => addExpense({ amount: e.amount, date: data.today, description: e.description, categoryId: e.categoryId ?? "" }));
    if (!result) return;
    const id = "id" in result ? result.id : undefined;
    onHighlight(id ?? null);
    undoToast(`Zduplikowano „${e.description}” na dziś`, id === undefined ? undefined : () => discardExpense(id));
  }

  async function remove(e: Expense) {
    if (!(await once(e.id, () => trashTransaction(e.id)))) return;
    // A renewal is not on the list of the trash: erased from there, it would be saved again
    undoToast(e.source === "renewal" ? `Usunięto „${e.description}” (${money(e.amount)})` : `„${e.description}” (${money(e.amount)}) w Koszu`, () => restoreTransaction(e.id));
  }

  return (
    <SectionCard
      num="03"
      name={category?.name ?? "Wydatki"}
      meta={<b>{matching.length}</b>}
      className={cn(SECTION_LOW_HEADING, "pb-1")}
      side={
        <label className="flex h-8 w-[170px] flex-none items-center gap-1.5 rounded-md border border-black/10 bg-white px-2.5 text-muted-foreground shadow-xs focus-within:border-[#3f7350] focus-within:shadow-[0_0_0_3px_rgba(63,115,80,.15)]">
          <Search aria-hidden="true" className="size-3.5 flex-none" />
          <input
            placeholder="Szukaj"
            aria-label="Szukaj wydatku"
            value={filter.query}
            onChange={(e) => onFilter({ ...filter, query: e.target.value })}
            className="w-full min-w-0 border-0 bg-transparent px-0.5 text-[13px] text-[#18181b] outline-none placeholder:text-muted-foreground"
          />
        </label>
      }
    >
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr>
            <th className={cn(TH, "w-[84px]")}>Data</th>
            <th className={TH}>Opis</th>
            <th className={cn(TH, "w-[212px]")}>Kategoria</th>
            <th className={cn(TH, "w-[124px] text-right")}>Kwota</th>
            <th className={cn(TH, "w-14")}>
              <span className="sr-only">Akcje</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {(filter.all ? matching : matching.slice(0, VISIBLE_ROWS)).map((e) => {
            const own = data.categories.find((c) => c.id === e.categoryId);
            return (
              <tr
                key={e.id}
                onAnimationEnd={(event) => event.animationName === "rh-hl" && onHighlight(null)}
                className={cn("group/t hover:bg-[#fcfcfb]", e.id === highlightId && "animate-[rh-hl_1.6s_ease-out]")}
              >
                <td className={cn(TD, "font-mono text-[13px] text-[#52525b]")}>{dayMonth(e.date)}</td>
                <td className={TD}>
                  <span className="flex min-w-0 items-center gap-2">
                    <b className="truncate font-medium" title={e.description}>
                      {e.description}
                    </b>
                    {e.source === "renewal" && <span className={cn(BADGE, "bg-[#fdf6dc] text-[#7a5a06]")}>subskrypcja</span>}
                    {e.source === "trip" && e.trip && (
                      <Link
                        href={`/podroze/${e.trip.id}`}
                        title="Otwórz wyjazd"
                        className={cn(BADGE, "max-w-[45%] bg-[#e6f4f7] text-[#155e75] no-underline outline-none hover:underline focus-visible:shadow-focus-inset")}
                      >
                        <span className="truncate">{e.trip.title}</span>
                      </Link>
                    )}
                  </span>
                </td>
                <td className={TD}>
                  <span className="flex min-w-0 items-center gap-2">
                    <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: own ? categoryColor(own.color) : "#a1a1aa" }} />
                    <span className="truncate">{own?.name ?? "—"}</span>
                  </span>
                </td>
                <td className={cn(TD, "pl-0 text-right font-mono text-[13px] font-bold")}>{money(e.amount)}</td>
                <td className={cn(TD, "overflow-visible text-right")}>
                  {/* modal={false}: "Edytuj" opens a dialog, and a modal menu would block clicks under it */}
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Akcje: ${e.description}`}>
                        <Ellipsis aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={6}
                      className="flex w-[190px] flex-col gap-0.5 rounded-[12px] border-[#e4e4e7] p-1.5 shadow-[0_16px_40px_rgba(16,24,40,.16)] data-[state=closed]:pointer-events-none data-[state=open]:[animation:rh-mnin_.18s_cubic-bezier(.16,1,.3,1)_both]!"
                    >
                      {/* A negative amount is a refund left by a deleted trip */}
                      {e.source === "own" && e.amount > 0 && (
                        <>
                          <DropdownMenuItem className={MENU_ITEM} onSelect={() => onEdit(e)}>
                            Edytuj
                          </DropdownMenuItem>
                          {own && isPickable(own) && (
                            <DropdownMenuItem className={MENU_ITEM} onSelect={() => void duplicate(e)}>
                              Duplikuj na dziś
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator className="-mx-1.5 my-1 bg-[#f0f0f2]" />
                        </>
                      )}
                      {e.source !== "own" && (
                        <DropdownMenuItem asChild className={MENU_ITEM}>
                          <Link href={e.source === "renewal" ? "/subskrypcje" : `/podroze/${e.trip?.id}`} className="no-underline">
                            {e.source === "renewal" ? "Otwórz w Subskrypcjach" : "Otwórz wyjazd"}
                          </Link>
                        </DropdownMenuItem>
                      )}
                      {e.source !== "trip" && (
                        <DropdownMenuItem className={cn(MENU_ITEM, "text-[#b42318] focus:text-[#b42318]")} onSelect={() => void remove(e)}>
                          Usuń
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {matching.length === 0 && (
        <div className="flex flex-col items-center gap-1.5 px-6 py-7 text-center">
          <b>Brak wydatków</b>
          <span className="text-[13px] leading-[18px] text-[#52525b]">Zmień filtr albo wyszukiwanie.</span>
        </div>
      )}
      {matching.length > VISIBLE_ROWS && !filter.all && (
        <div className="border-t border-black/[.07] px-6 py-2">
          <Button variant="outline" size="sm" className="w-full border-black/10 bg-white text-[13px] font-normal hover:bg-[#f6f6f6]" onClick={() => onFilter({ ...filter, all: true })}>
            {`Pokaż wszystkie (${matching.length})`}
          </Button>
        </div>
      )}
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 border-t border-black/[.07] px-6 font-mono text-xs text-muted-foreground">
        <span>{`razem: ${money(matching.reduce((a, e) => a + e.amount, 0))}`}</span>
        <span>subskrypcje i podróże wliczone</span>
      </div>
    </SectionCard>
  );
}
