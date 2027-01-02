"use client";

// Where to move a database or rows, and what to do with data that has no column in the target database
import { useEffect, useEffectEvent, useState } from "react";
import { Check, Search } from "lucide-react";
import { Dialog as DialogPrimitive, RadioGroup } from "radix-ui";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { listMoveDatabases, listMovePages } from "../doc-actions";
import { usePageContext, type MoveRequest } from "../page-context";
import { rowsLabel, typeLabel } from "../page-model";
import { rowsForm } from "../rows-label";
import type { MissingColumn } from "../schemas";

type Target = { id: string; title: string; note: string };

export function MoveDialog() {
  const { moveRequest } = usePageContext();
  if (!moveRequest) return null;
  return moveRequest.kind === "rows" && moveRequest.to && moveRequest.missing ? (
    <MissingColumns key={moveRequest.missing.map((m) => `${m.id}${m.rows}`).join()} from={moveRequest.from} ids={moveRequest.ids} to={moveRequest.to} missing={moveRequest.missing} />
  ) : (
    <Picker request={moveRequest} />
  );
}

function MoveFrame({ title, text, submit, disabled, pending, onSubmit, children }: { title: string; text: string; submit: string; disabled?: boolean; pending: boolean; onSubmit: () => void; children: React.ReactNode }) {
  const { askMove } = usePageContext();
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && askMove(null)}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100vh-48px)] w-[min(480px,calc(100vw-32px))] flex-col gap-0 rounded-[16px] p-0 text-sm sm:max-w-none">
        <div className="flex-none px-5 pt-5 pb-1">
          <DialogTitle className="m-0 mb-0.5 font-[family-name:var(--font-heading)] text-lg leading-6 font-medium tracking-[-.01em] wrap-anywhere">{title}</DialogTitle>
          <DialogPrimitive.Description className="m-0 leading-5 text-[#52525b]">{text}</DialogPrimitive.Description>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-3.5">{children}</div>
        <div className="flex flex-none justify-end gap-2 border-t border-[#f0f0f2] px-5 py-3.5">
          <Button variant="outline" className="h-9" disabled={pending} onClick={() => askMove(null)}>
            Anuluj
          </Button>
          <Button className="h-9" disabled={disabled || pending} onClick={onSubmit}>
            {submit}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Picker({ request }: { request: MoveRequest }) {
  const ctx = usePageContext();
  const isDatabase = request.kind === "database";
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const [pending, setPending] = useState(false);

  const load = useEffectEvent(async (): Promise<Target[] | string> => {
    if (request.kind === "database") {
      const result = await listMovePages();
      if (!result.ok) return result.message;
      // A database in a row can still go out to the page itself
      const onPage = ctx.isOnPage(request.id);
      return result.pages.filter((p) => !(onPage && p.id === ctx.pageId)).map((p) => ({ id: p.id, title: p.title, note: p.parentTitle === null ? "Strona główna" : `w: ${p.parentTitle}` }));
    }
    const result = await listMoveDatabases();
    if (!result.ok) return result.message;
    const here = (d: { pageId: string }) => d.pageId === ctx.pageId;
    return result.databases
      .filter((d) => d.id !== request.from)
      .sort((a, b) => Number(here(b)) - Number(here(a)))
      .map((d) => ({ id: d.id, title: d.title, note: `${here(d) ? "Ta strona" : `Strona: ${d.pageTitle}`} · ${rowsLabel(d.rows)}` }));
  });
  useEffect(() => {
    let active = true;
    void load()
      .catch(() => "Nie udało się wczytać listy.")
      .then((result) => {
        if (!active) return;
        if (typeof result === "string") setError(result);
        else setTargets(result);
      });
    return () => {
      active = false;
    };
  }, []);

  const wanted = query.trim().toLowerCase();
  const shown = (targets ?? []).filter((t) => t.title.toLowerCase().includes(wanted));
  const target = shown.find((t) => t.id === chosen);
  const label = isDatabase ? "Szukaj strony" : "Szukaj bazy";
  const title = request.kind === "database" ? ctx.engine(request.id)?.get().title : "";

  async function submit() {
    if (!target) return;
    setPending(true);
    const moved = request.kind === "database" ? await ctx.moveDatabase(request.id, target) : await ctx.moveRows(request.from, target, request.ids);
    setPending(false);
    if (moved) ctx.askMove(null);
  }

  return (
    <MoveFrame
      title={request.kind === "rows" ? `Przenieś ${rowsLabel(request.ids.length)}` : title ? `Przenieś bazę „${title}”` : "Przenieś bazę danych"}
      text={request.kind === "database" ? "Przejdzie z wierszami, widokami i zdjęciami na koniec wybranej strony." : `${request.ids.length === 1 ? "Przejdzie" : "Przejdą"} z treścią, zdjęciami i podwierszami.`}
      submit="Przenieś"
      disabled={!target}
      pending={pending}
      onSubmit={() => void submit()}
    >
      <label className="flex h-10 flex-none items-center gap-2 rounded-[8px] border border-border px-3 text-[#6b6b73] focus-within:border-[#a1a1aa] focus-within:shadow-[0_0_0_3px_rgba(24,24,27,.06)]">
        <Search aria-hidden="true" className="size-[15px] flex-none" />
        <input autoFocus aria-label={label} placeholder={label} value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 border-0 bg-transparent text-[#18181b] outline-none placeholder:text-[#6b6b73]" />
      </label>
      {error ? (
        <p role="alert" className="m-0 text-[#b42318]">
          {error}
        </p>
      ) : targets && !shown.length ? (
        <p role="status" className="m-0 text-[#6b6b73]">
          Nic nie pasuje
        </p>
      ) : (
        <RadioGroup.Root aria-label={label} aria-busy={!targets} value={chosen} onValueChange={setChosen} disabled={pending} className="-mx-2.5 flex max-h-[264px] min-h-10 flex-col gap-0.5 overflow-auto p-0.5">
          {shown.map((t) => (
            <RadioGroup.Item
              key={t.id}
              value={t.id}
              className="flex min-h-10 flex-none cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-1 text-left leading-5 outline-none hover:bg-black/[.04] focus-visible:shadow-focus data-[state=checked]:bg-[#ecf5ee]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t.title}</span>
                <small className="block truncate text-xs leading-4 text-[#6b6b73]">{t.note}</small>
              </span>
              <RadioGroup.Indicator>
                <Check aria-hidden="true" className="size-4 text-[#3f7350]" />
              </RadioGroup.Indicator>
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      )}
    </MoveFrame>
  );
}

const CHOICES = [
  { value: "add", title: "Dodaj brakujące kolumny", text: "Wszystkie dane przejdą razem z wierszami." },
  { value: "drop", title: "Przenieś bez tych danych", text: "Znikną na stałe z przenoszonych wierszy." },
];

function MissingColumns({ from, ids, to, missing }: { from: string; ids: string[]; to: { id: string; title: string }; missing: MissingColumn[] }) {
  const ctx = usePageContext();
  const [choice, setChoice] = useState("add");
  const [pending, setPending] = useState(false);
  async function submit() {
    setPending(true);
    const moved = await ctx.moveRows(from, to, ids, { add: choice === "add", missing });
    setPending(false);
    if (moved) ctx.askMove(null);
  }
  return (
    <MoveFrame
      title={`W bazie „${to.title || "Baza danych"}” brakuje ${missing.length} ${rowsForm(missing.length) === "one" ? "kolumny" : "kolumn"}`}
      text="Te dane nie mają tam swojego miejsca:"
      submit={choice === "add" ? "Dodaj i przenieś" : "Przenieś bez nich"}
      pending={pending}
      onSubmit={() => void submit()}
    >
      <ul className="m-0 list-none rounded-[10px] border border-border p-0">
        {missing.map((m) => (
          <li key={m.id} className="flex justify-between gap-3 px-3 py-2.5 leading-5 [&+li]:border-t [&+li]:border-[#f0f0f2]">
            <span className="min-w-0 wrap-anywhere">{m.name}</span>
            <small className="flex-none text-[13px] text-[#6b6b73]">{`${typeLabel(m.type)} · ${rowsLabel(m.rows)}`}</small>
          </li>
        ))}
      </ul>
      <RadioGroup.Root aria-label="Co zrobić z tymi danymi" value={choice} onValueChange={setChoice} disabled={pending} className="flex flex-col gap-2">
        {CHOICES.map((c) => (
          <RadioGroup.Item
            key={c.value}
            value={c.value}
            className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-border px-3 py-2.5 text-left leading-5 outline-none focus-visible:shadow-focus data-[state=checked]:border-[#3f7350] data-[state=checked]:bg-[#f6faf7]"
          >
            <i aria-hidden="true" className={cn("mt-0.5 size-4 flex-none rounded-full bg-white", choice === c.value ? "border-[5px] border-[#3f7350]" : "border border-[#8a8a86]")} />
            <span>
              <b className="block font-medium">{c.title}</b>
              <small className="block text-[13px] leading-[18px] text-[#52525b]">{c.text}</small>
            </span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </MoveFrame>
  );
}
