"use client";

import { useState } from "react";

import { toast } from "sonner";

import { formatDatePl, type IsoDate } from "@/components/controls/calendar-math";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { hhmm, parseHour } from "@/features/sport/model";
import { DateField, FERR, FLD, INPUT, LBL as LABEL, SportDialog } from "@/features/sport/sport-dialog";
import { cn } from "@/lib/utils";
import { DIALOG_CHIP } from "./genres-dialog";
import { saveTermFields, type TermFields } from "./learn-saves";
import { PLATFORM_ICON, type LearnData, type Term } from "./model";

const FORM_ID = "term";

export function TermForm({
  value,
  data,
  onSave,
  onCancel,
}: {
  value: Term | null;
  data: Pick<LearnData, "today" | "weekStart">;
  onSave: (t: TermFields) => void;
  // Without it the dialog has the buttons: "Dodaj termin" submits the FORM_ID form
  onCancel?: () => void;
}) {
  const [typedName, setTypedName] = useState(value?.name ?? "");
  const [date, setDate] = useState<IsoDate | null>(value?.date ?? null);
  const [time, setTime] = useState(value && value.startMin !== null ? hhmm(value.startMin) : "");
  const [tried, setTried] = useState(false);
  const name = typedName.trim();
  const startMin = parseHour(time);
  const badName = name === "";
  // A past term may keep its date
  const badDate = date === null || (date < data.today && date !== value?.date);
  const badTime = time.trim() !== "" && startMin === null;

  function save() {
    setTried(true);
    if (badName) return document.getElementById("tf-name")?.focus();
    if (badDate) return document.getElementById("tf-date")?.querySelector("button")?.focus();
    if (badTime) return document.getElementById("tf-time")?.focus();
    onSave({ name, date, startMin });
  }

  return (
    <form
      id={FORM_ID}
      noValidate
      className="flex flex-none flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className={FLD}>
        <label htmlFor="tf-name" className={LABEL}>
          Nazwa
        </label>
        <Input
          id="tf-name"
          autoFocus={onCancel !== undefined}
          autoComplete="off"
          maxLength={80}
          placeholder="np. Test modułu 8"
          value={typedName}
          aria-invalid={tried && badName}
          aria-describedby={tried && badName ? "tf-name-error" : undefined}
          onChange={(e) => setTypedName(e.target.value)}
          className={cn(INPUT, "font-sans")}
        />
        {tried && badName && (
          <span id="tf-name-error" role="alert" className={FERR}>
            Wpisz nazwę terminu.
          </span>
        )}
      </div>
      <div className="grid grid-cols-[1fr_110px] gap-3">
        <div id="tf-date" className={FLD}>
          <span className={LABEL}>Data</span>
          <DateField
            value={date}
            onChange={setDate}
            today={data.today}
            weekStart={data.weekStart}
            min={data.today}
            shortcuts={[]}
            invalid={tried && badDate}
            describedBy={tried && badDate ? "tf-date-error" : undefined}
          />
        </div>
        <div className={FLD}>
          <label htmlFor="tf-time" className={LABEL}>
            Godzina
          </label>
          <Input
            id="tf-time"
            autoComplete="off"
            maxLength={5}
            placeholder="opcjonalnie"
            value={time}
            aria-invalid={tried && badTime}
            aria-describedby={tried && badTime ? "tf-time-error" : undefined}
            onChange={(e) => setTime(e.target.value)}
            className={cn(INPUT, "font-sans")}
          />
        </div>
      </div>
      {tried && badDate && (
        <span id="tf-date-error" role="alert" className={FERR}>
          Wybierz datę, nie wcześniej niż dziś.
        </span>
      )}
      {tried && badTime && (
        <span id="tf-time-error" role="alert" className={FERR}>
          Wpisz godzinę jako gg:mm albo zostaw puste.
        </span>
      )}
      <p className="m-0 text-xs leading-4 text-[#52525b]">W Kalendarzu widać go na górze dnia. Nie zajmuje czasu w planie.</p>
      {onCancel && (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" className="border-black/10 bg-white px-3.5" onClick={onCancel}>
            Anuluj
          </Button>
          <Button type="submit" size="sm" className="px-3.5">
            {value ? "Zapisz termin" : "Dodaj termin"}
          </Button>
        </div>
      )}
    </form>
  );
}

export function TermDialog({
  data,
  courseId,
  onClose,
}: {
  data: LearnData;
  courseId?: string;
  onClose: () => void;
}) {
  const courses = data.courses.filter((c) => c.status !== "fin");
  const [selected, setSelected] = useState(courseId ?? courses[0]?.id);
  return (
    <SportDialog
      className="w-[min(500px,calc(100vw-32px))]"
      title="Dodaj termin"
      description="Test, egzamin albo oddanie projektu w kursie."
      pending={false}
      onClose={onClose}
      actions={
        <Button type="submit" form={FORM_ID} className="px-4">
          Dodaj termin
        </Button>
      }
    >
      <div className={cn(FLD, "flex-none")}>
        <span className={LABEL}>Kurs</span>
        <ToggleGroup type="single" aria-label="Kurs" value={selected} onValueChange={(v) => v && setSelected(v)} spacing={2} className="w-full flex-wrap">
          {courses.map((c) => (
            <ToggleGroupItem key={c.id} value={c.id} className={cn(DIALOG_CHIP, "group/k max-w-full gap-1.5")}>
              <i
                aria-hidden="true"
                className="size-2 flex-none rounded-[2px] group-data-[state=on]/k:shadow-[0_0_0_1.5px_#fff]"
                style={{ background: PLATFORM_ICON[c.platform].color }}
              />
              <span className="truncate">{c.title}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <TermForm
        value={null}
        data={data}
        onSave={(t) => {
          // The terms of a course are in its sheet, not on this screen
          saveTermFields(selected, null, t, () => toast(`Dodano termin „${t.name}” · ${formatDatePl(t.date).slice(0, 5)}`));
          onClose();
        }}
      />
    </SportDialog>
  );
}
