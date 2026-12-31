"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { KpiRow } from "@/components/kpi-row";
import { PageHeading } from "@/components/page-heading";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BookDialog } from "./book-dialog";
import { CoursesPanel, GenresPanel, RecentPanel } from "./books-side";
import { Challenge } from "./challenge";
import { FillGenresDialog, GenresDialog } from "./genres-dialog";
import { saveBookGoal, saveBookPage, useLearnSaves } from "./learn-saves";
import { Library } from "./library";
import { booksKpis, type Book, type LearnData } from "./model";
import { ReadingNow } from "./reading-now";
import { LearnSwitch } from "./readouts";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";

export type BooksDialog = { kind: "add" } | { kind: "edit" | "finish"; book: Book } | { kind: "genres" } | { kind: "fill" };

export function BooksView({ data: serverData }: { data: LearnData }) {
  const data = useLearnSaves(serverData);

  const [dialog, setDialog] = useState<BooksDialog | null>(null);
  const close = () => setDialog(null);
  const [addedId, setAddedId] = useState<string | null>(null);

  const year = data.today.slice(0, 4);

  return (
    <div className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title="Książki"
        webParent="Nauka"
        webAction={
          <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={() => setDialog({ kind: "add" })}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Dodaj książkę
          </Button>
        }
      />

      <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
        <PageHeading label={`01 · Nauka · książki · wyzwanie ${year}`} title="Nauka" after="książki" spaceBelow>
          <GenresPanel data={data} onEditGenres={() => setDialog({ kind: "genres" })} onFillGenres={() => setDialog({ kind: "fill" })} />
          <RecentPanel data={data} />
          <CoursesPanel data={data} />
          <LearnSwitch active="books" />
        </PageHeading>

        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow label="Odczyt nauki" items={booksKpis(data)} />
        </div>

        <div className={cn("[animation-delay:80ms]", ENTRANCE)}>
          <Challenge data={data} onGoal={saveBookGoal} />
        </div>
        <div className={cn("[animation-delay:120ms]", ENTRANCE)}>
          <ReadingNow
            data={data}
            onPage={saveBookPage}
            onEdit={(book) => setDialog({ kind: "edit", book })}
            onFinish={(book) => setDialog({ kind: "finish", book })}
            onAdd={() => setDialog({ kind: "add" })}
          />
        </div>
        <div className={cn("[animation-delay:160ms]", ENTRANCE)}>
          <Library
            data={data}
            addedId={addedId}
            onHighlighted={() => setAddedId(null)}
            onAdd={() => setDialog({ kind: "add" })}
            onEdit={(book) => setDialog({ kind: "edit", book })}
            onFinish={(book) => setDialog({ kind: "finish", book })}
          />
        </div>
      </div>
      {dialog?.kind === "genres" ? (
        <GenresDialog data={data} onClose={close} />
      ) : dialog?.kind === "fill" ? (
        <FillGenresDialog data={data} onClose={close} />
      ) : (
        dialog && <BookDialog data={data} mode={dialog} onClose={close} onAdded={setAddedId} />
      )}
    </div>
  );
}
