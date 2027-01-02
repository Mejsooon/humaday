"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { useConfirm } from "@/components/controls";
import { KpiRow } from "@/components/kpi-row";
import { PageHeading } from "@/components/page-heading";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CourseDialog } from "./course-dialog";
import { CourseFeature } from "./course-feature";
import type { CourseChange } from "./course-model";
import { CourseSheet } from "./course-sheet";
import { CertificatesPanel, ReadingPanel, StudyWeek, TermsPanel } from "./courses-side";
import { CoursesTable } from "./courses-table";
import { saveCourse, saveLearnGoal, useLearnSaves } from "./learn-saves";
import { coursesKpis, featuredCourse, type Course, type LearnData } from "./model";
import { LearnSwitch } from "./readouts";
import { TermDialog } from "./term-form";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";

export type CoursesDialog = { kind: "add" } | { kind: "edit"; course: Course } | { kind: "term" };

// `?kurs=<id>` opens the sheet, also on an already open screen; closing it and an unknown course clear the address, and
// going back to an address without a course closes the sheet that this address opened.
export function useCoursePanel(openCourse: string | null, courses: Course[]) {
  const { replace } = useRouter();
  const [state, setState] = useState({ path: openCourse, panel: openCourse });
  if (state.path !== openCourse) setState({ path: openCourse, panel: openCourse ?? (state.panel === state.path ? null : state.panel) });
  const unknown = openCourse !== null && courses.every((c) => c.id !== openCourse);
  useEffect(() => {
    if (unknown) replace("/nauka/kursy", { scroll: false });
  }, [unknown, replace]);
  return {
    panel: courses.find((c) => c.id === state.panel),
    openPanel: (id: string) => setState((s) => ({ ...s, panel: id })),
    closePanel: () => {
      setState((s) => ({ ...s, panel: null }));
      if (openCourse !== null) replace("/nauka/kursy", { scroll: false });
    },
  };
}

export function CoursesView({ data: serverData, openCourse }: { data: LearnData; openCourse: string | null }) {
  const data = useLearnSaves(serverData);
  const { courses } = data;
  const change = (c: Course, ch: CourseChange, text?: string) => saveCourse(data, c, ch, text);
  const next = (c: Course) => void saveCourse(data, c, { kind: "progress", to: c.done + 1 }, undefined, true);

  const { panel, openPanel, closePanel } = useCoursePanel(openCourse, courses);
  const [dialog, setDialog] = useState<CoursesDialog | null>(null);
  const add = () => setDialog({ kind: "add" });
  const open = (c: Course) => openPanel(c.id);

  const { confirm, confirmDialog } = useConfirm();
  function askOrChange(c: Course, ch: CourseChange, text?: string) {
    if (ch.kind !== "delete") return void change(c, ch, text);
    confirm({
      title: `Usunąć kurs „${c.title}”?`,
      description: `Trafi do Kosza na 30 dni z lekcjami i terminami.${c.nextBlock ? " Przyszłe bloki nauki znikną na stałe." : ""}`,
      confirmLabel: "Usuń kurs",
      onConfirm: () => {
        closePanel();
        void change(c, ch);
      },
    });
  }

  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Course["status"]>("active");
  const [addedId, setAddedId] = useState<string | null>(null);
  const course = featuredCourse(courses, selected);

  async function start(c: Course) {
    setSelected(c.id);
    setTab("active");
    const started = await change(c, { kind: "status", to: "active" });
    if (started) return;
    // It did not start: the previous choice returns unless the user changed it in the meantime
    setSelected((id) => (id === c.id ? selected : id));
    setTab((t) => (t === "active" ? tab : t));
  }

  return (
    <div className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title="Kursy"
        webParent="Nauka"
        webParentHref="/nauka"
        webAction={
          <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={add}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Dodaj kurs
          </Button>
        }
      />

      <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
        <PageHeading label="01 · Nauka · kursy" title="Nauka" after="kursy" spaceBelow>
          <TermsPanel data={data} onOpen={open} onAddTerm={() => setDialog({ kind: "term" })} />
          <CertificatesPanel data={data} />
          <ReadingPanel data={data} />
          <LearnSwitch active="courses" />
        </PageHeading>

        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow label="Odczyt nauki" items={coursesKpis(data, course?.id)} />
        </div>

        <div className={cn("[animation-delay:80ms]", ENTRANCE)}>
          <CourseFeature data={data} course={course} onPick={setSelected} onNext={next} onOpen={open} onAdd={add} />
        </div>
        <div className={cn("[animation-delay:120ms]", ENTRANCE)}>
          <CoursesTable
            data={data}
            tab={tab}
            addedId={addedId}
            onHighlighted={() => setAddedId(null)}
            onTab={setTab}
            onNext={next}
            onStart={(c) => void start(c)}
            onChange={askOrChange}
            onOpen={open}
            onEdit={(course) => setDialog({ kind: "edit", course })}
            onAdd={add}
          />
        </div>
        <div className={cn("[animation-delay:160ms]", ENTRANCE)}>
          <StudyWeek data={data} onGoal={saveLearnGoal} />
        </div>
      </div>
      {panel && (
        <CourseSheet
          key={panel.id}
          data={data}
          course={panel}
          onNext={next}
          onChange={askOrChange}
          onEdit={(course) => setDialog({ kind: "edit", course })}
          onClose={closePanel}
        />
      )}
      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <CourseDialog
          data={data}
          course={dialog.kind === "edit" ? dialog.course : null}
          onClose={() => setDialog(null)}
          onChange={change}
          onAdded={(id, status) => {
            setAddedId(id);
            setTab(status);
            if (status === "active") setSelected(id);
          }}
        />
      )}
      {confirmDialog}
      {dialog?.kind === "term" && <TermDialog data={data} courseId={course?.id} onClose={() => setDialog(null)} />}
    </div>
  );
}
