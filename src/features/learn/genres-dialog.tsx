"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { useConfirm } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { plPlural } from "@/features/sport/model";
import { FERR, FLD, LBL, INPUT, SportDialog } from "@/features/sport/sport-dialog";
import { CHIP } from "@/features/today/move-dialog";
import { cn } from "@/lib/utils";
import { removeGenreSave, saveBookGenre, saveGenreChange, saveNewGenre } from "./learn-saves";
import { NO_AUTHOR, type Genre, type LearnData } from "./model";
import { GENRE_COLORS } from "./schemas";

// In the order of GENRE_COLORS
const COLOR_NAMES = ["Szałwia", "Las", "Oliwka", "Żółty", "Pomarańcz", "Cegła", "Róż", "Lawenda", "Niebieski", "Morski", "Piasek", "Grafit"];
// Books shown at once in "Uzupełnij": after the import hundreds may have no genre, each with a dozen buttons
const BATCH = 20;

export const LABEL = cn(LBL, "leading-5");
export const DIALOG_CHIP = cn(CHIP, "px-[13px] text-sm font-normal");

const books = (n: number) => plPlural(n, "książka", "książki", "książek");

export function GenreChip({ genre }: { genre: Genre }) {
  return (
    <ToggleGroupItem value={genre.id} className={cn(DIALOG_CHIP, "max-w-full gap-1.5")}>
      <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: genre.color }} />
      <span className="truncate">{genre.name}</span>
    </ToggleGroupItem>
  );
}

export function GenreForm({
  genres,
  genre,
  onSave,
  onCancel,
}: {
  genres: Genre[];
  genre: Genre | null;
  onSave: (g: Pick<Genre, "name" | "color">) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(genre?.name ?? "");
  const [color, setColor] = useState(genre?.color ?? GENRE_COLORS.find((k) => !genres.some((g) => g.color === k)) ?? GENRE_COLORS[0]);
  const [tried, setTried] = useState(false);

  const typed = name.trim();
  const lower = typed.toLowerCase();
  const nameError =
    typed === ""
      ? "Wpisz nazwę gatunku."
      : lower === "bez gatunku" || genres.some((g) => g.id !== genre?.id && g.name.toLowerCase() === lower)
        ? "Taki gatunek już jest."
        : "";
  const error = tried ? nameError : "";

  function save() {
    setTried(true);
    if (nameError) return document.getElementById("gf-n")?.focus();
    onSave({ name: typed, color });
  }

  return (
    <div className="flex flex-none flex-col gap-3.5 rounded-[8px] border border-black/[.07] bg-[#fafaf8] p-4">
      <div className={FLD}>
        <label htmlFor="gf-n" className={LABEL}>
          {genre ? "Nazwa gatunku" : "Nowy gatunek"}
        </label>
        <Input
          id="gf-n"
          autoFocus
          autoComplete="off"
          maxLength={40}
          placeholder="np. Reportaż"
          value={name}
          aria-invalid={error !== ""}
          aria-describedby={error ? "gf-error" : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // The form closes at once, and the same press would click the button that gets the focus
            e.preventDefault();
            save();
          }}
          className={cn(INPUT, "bg-white font-sans")}
        />
        {error && (
          <span id="gf-error" role="alert" className={FERR}>
            {error}
          </span>
        )}
      </div>
      <ToggleGroup type="single" aria-label="Kolor" value={color} onValueChange={(v) => v && setColor(v)} spacing={2} className="w-full flex-wrap p-[3px]">
        {GENRE_COLORS.map((hex, i) => {
          const busy = genres.some((g) => g.color === hex && g.id !== genre?.id);
          return (
            <ToggleGroupItem
              key={hex}
              value={hex}
              aria-label={`${COLOR_NAMES[i]}${busy ? " (zajęty)" : ""}`}
              className={cn(
                "size-7 min-w-0 rounded-[6px] p-0 transition-[box-shadow,scale] hover:scale-108 focus-visible:opacity-100 data-[state=on]:opacity-100 data-[state=on]:shadow-[0_0_0_2px_#fff,0_0_0_4px_#18181b]",
                busy && "opacity-[.32]",
              )}
              // The inline color wins over the "on" background of ToggleGroup
              style={{ background: hex }}
            />
          );
        })}
      </ToggleGroup>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" className="border-black/10 bg-white px-3.5" onClick={onCancel}>
          Anuluj
        </Button>
        <Button size="sm" className="px-3.5" onClick={save}>
          {genre ? "Zapisz" : "Dodaj"}
        </Button>
      </div>
    </div>
  );
}

export function GenresDialog({ data, onClose }: { data: LearnData; onClose: () => void }) {
  const [form, setForm] = useState<string | null>(null);
  // A form closed just now: its button returns to the screen together with the focus
  const [closed, setClosed] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirm();

  function remove({ id, name }: Genre, count: number) {
    if (count === 0) return removeGenreSave(id);
    confirm({
      title: `Usunąć gatunek „${name}”?`,
      description: `Zniknie na stałe. ${plPlural(count, "książka zostanie", "książki zostaną", "książek zostanie")} bez gatunku.`,
      confirmLabel: "Usuń gatunek",
      onConfirm: () => removeGenreSave(id),
    });
  }

  function open(f: string) {
    setForm(f);
    setClosed(null);
  }

  function close() {
    setForm(null);
    setClosed(form);
  }

  function save(g: Pick<Genre, "name" | "color">) {
    const before = data.genres.find((x) => x.id === form);
    if (before) saveGenreChange({ id: before.id, ...g });
    else saveNewGenre(g);
    close();
  }

  return (
    <SportDialog
      className="w-[min(500px,calc(100vw-32px))]"
      title="Gatunki"
      description="Książki z usuniętego gatunku zostają bez gatunku."
      pending={false}
      cancelLabel={null}
      onClose={onClose}
      onEscapeKeyDown={(e) => {
        if (form === null) return;
        e.preventDefault();
        close();
      }}
      actions={
        <Button className="px-4" onClick={onClose}>
          Gotowe
        </Button>
      }
    >
      <ul className="m-0 flex flex-none list-none flex-col p-0">
        {data.genres.map((g) => {
          const n = data.books.filter((b) => b.genreId === g.id).length;
          return (
            <li key={g.id} className="border-t border-black/[.07] first:border-t-0">
              {form === g.id ? (
                <div className="py-2">
                  <GenreForm genres={data.genres} genre={g} onSave={save} onCancel={close} />
                </div>
              ) : (
                <div className="flex min-h-[52px] items-center gap-2.5">
                  <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: g.color }} />
                  <b className="min-w-0 flex-1 truncate text-sm font-medium" title={g.name}>
                    {g.name}
                  </b>
                  <span className="text-xs leading-4 text-[#52525b] tabular-nums">{n > 0 && books(n)}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edytuj gatunek: ${g.name}`}
                    autoFocus={closed === g.id}
                    onClick={() => open(g.id)}
                    className="size-9 rounded-md text-muted-foreground hover:bg-[#f4f4f5] hover:text-[#18181b]"
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Usuń gatunek: ${g.name}`}
                    onClick={() => remove(g, n)}
                    className="size-9 rounded-md text-muted-foreground hover:bg-[#f4f4f5] hover:text-[#b42318]"
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {form === "new" && <GenreForm genres={data.genres} genre={null} onSave={save} onCancel={close} />}
      {form === null && (
        <Button
          size="sm"
          variant="outline"
          className="flex-none self-start border-black/10 bg-white has-[>svg]:px-3.5"
          autoFocus={closed === "new"}
          onClick={() => open("new")}
        >
          <Plus aria-hidden="true" className="size-[13px]" />
          Nowy gatunek
        </Button>
      )}
      {confirmDialog}
    </SportDialog>
  );
}

export function FillGenresDialog({ data, onClose }: { data: LearnData; onClose: () => void }) {
  const isKnown = (id: string | null) => id !== null && data.genres.some((g) => g.id === id);
  // The list from the moment of opening: a filled book does not vanish from under the cursor
  const [list] = useState(() => data.books.filter((b) => !isKnown(b.genreId)).map((b) => b.id));
  const [count, setCount] = useState(BATCH);
  const left = data.books.filter((b) => !isKnown(b.genreId)).length;

  return (
    <SportDialog
      title="Uzupełnij gatunki"
      description="Wybór zapisuje się od razu. Możesz pominąć dowolną książkę."
      pending={false}
      cancelLabel={null}
      onClose={onClose}
      info={
        <span role="status" className="mr-auto text-xs leading-4 text-[#52525b]">
          {left > 0 ? `Zostało: ${books(left)}` : "Wszystkie książki mają gatunek."}
        </span>
      }
      actions={
        <Button className="px-4" onClick={onClose}>
          Gotowe
        </Button>
      }
    >
      <ul className="m-0 flex flex-none list-none flex-col p-0">
        {list.slice(0, count).map((id) => {
          const b = data.books.find((x) => x.id === id);
          return (
            b && (
              <li key={id} className="flex flex-col gap-3 border-t border-black/[.07] py-5 first:border-t-0 first:pt-0">
                <div>
                  <b className="block text-sm leading-5 font-medium break-words">{b.title}</b>
                  <span className="block text-xs leading-4 text-[#52525b]">{b.author || NO_AUTHOR}</span>
                </div>
                <ToggleGroup
                  type="single"
                  aria-label={`Gatunek: ${b.title}`}
                  value={b.genreId ?? ""}
                  onValueChange={(v) => saveBookGenre(b, v || null)}
                  spacing={2}
                  className="w-full flex-wrap gap-x-1.5 *:px-2.5"
                >
                  {data.genres.map((g) => (
                    <GenreChip key={g.id} genre={g} />
                  ))}
                </ToggleGroup>
              </li>
            )
          );
        })}
      </ul>
      {list.length > count && (
        <Button size="sm" variant="outline" className="flex-none self-start border-black/10 bg-white px-3.5" onClick={() => setCount(count + BATCH)}>
          {`Pokaż następne (${list.length - count})`}
        </Button>
      )}
    </SportDialog>
  );
}
