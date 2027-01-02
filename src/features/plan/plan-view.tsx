"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import { CreditCard } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Pill, Section, Seg } from "@/features/settings/section";
import { SportDialog } from "@/features/sport/sport-dialog";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { DAILY_CHANGES, DAILY_READS, MONTHLY_CHANGES, planLabel, PRICE, type Plan } from "./limits";

type Period = "month" | "year";

const PERIODS = [
  { value: "month", label: "Miesięcznie" },
  { value: "year", label: "Rocznie −17%" },
] as const;
const price = (p: Period) => `${PRICE[p]} / ${p === "month" ? "mies." : "rok"}`;

type Feature = { name: string; free: string; pro: string; isSoon?: boolean; needsConnections?: boolean };
// isSoon: not there yet, so the table does not promise it as working
const FEATURES: Feature[] = [
  { name: "Moduły i wpisy", free: "bez limitu", pro: "bez limitu" },
  { name: "Urządzenia", free: "jedno naraz", pro: "wszystkie naraz", isSoon: true },
  { name: "AI w programie na Windows · z Twoim kontem ChatGPT, Claude albo Gemini", free: "tak", pro: "tak", isSoon: true },
  { name: "Twoje dane w Claude i ChatGPT · na stronie i w aplikacji na telefon", free: `${MONTHLY_CHANGES} zmian / mies.`, pro: "tak", needsConnections: true },
  { name: "Historia statystyk", free: "pełna", pro: "pełna", isSoon: true },
  { name: "Import z Garmin i Amazfit", free: "—", pro: "tak", isSoon: true },
  { name: "Plany treningowe od trenera", free: "—", pro: "tak", isSoon: true },
];

const TH = "h-12 border-b border-black/[.07] bg-[#fafafa] px-4 max-[1439px]:px-2 font-mono text-xs font-medium tracking-[.07em] whitespace-nowrap text-muted-foreground uppercase first:pl-7 last:pr-7";
const TD = "h-14 border-t border-black/[.07] px-4 py-3 max-[1439px]:px-2 first:pl-7 last:pr-7";
const FREE = "w-[170px] max-[1439px]:w-auto whitespace-nowrap text-right font-mono text-[12.5px] tabular-nums";
const PRO = "w-[170px] max-[1439px]:w-auto text-right font-mono text-[12.5px] tabular-nums";

function EmptyNote({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 border-t border-black/[.07] px-7 py-10 text-center text-muted-foreground">
      {children}
      <b className="mt-1 text-[13px] font-medium text-[#3f3f46]">{title}</b>
      <span className="text-xs">{description}</span>
    </div>
  );
}

// There are no payments yet: the purchase dialog shows the price and says so, and a Pro account has nothing to renew or
// cancel. connections: the account can connect Claude and ChatGPT.
export function PlanView({ plan, connections = false }: { plan: Plan; connections?: boolean }) {
  const [period, setPeriod] = useState<Period>("month");
  const [buying, setBuying] = useState(false);
  // The dialog lies above the route, and Next hides the route together with its state, so close it on leaving
  useLayoutEffect(() => () => setBuying(false), []);
  const pro = plan === "pro";
  const label = planLabel[plan];

  return (
    <>
      <Section
        testId="plan-card"
        nr="02"
        title="Obecny plan"
        description={`${pro ? "" : "Bez karty i bez limitu czasu. "}Masz wszystkie moduły i dodajesz tyle wpisów, ile chcesz.`}
        meta={
          <Pill tone={pro ? "ok" : "gray"} dot={pro}>
            {pro ? "aktywny" : label}
          </Pill>
        }
      >
        <div className="flex min-h-[100px] items-center gap-[18px] border-t border-black/[.07] px-7 py-6">
          <span aria-hidden="true" className={cn("grid size-12 flex-none place-items-center rounded-[8px] bg-[#f4f4f5] text-[#52525b]", pro && "bg-[#1d3527] text-[#f6e7a6]")}>
            <CreditCard className="size-[15px]" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <b className="font-[family-name:var(--font-heading)] text-lg leading-6 font-semibold tracking-[-.02em]">{`${APP_NAME} ${label}`}</b>
            <span className="truncate font-mono text-xs tracking-[.05em] text-muted-foreground">
              {pro ? "bez opłat, dopóki płatności nie są aktywne" : "0 zł · na zawsze · bez karty"}
            </span>
          </div>
          {!pro && <Button onClick={() => setBuying(true)}>Przejdź na Pro</Button>}
        </div>
      </Section>

      {!pro && (
        <Section
          testId="comparison-card"
          nr="03"
          title="Porównaj plany"
          name="Free · Pro"
          description="Rocznie płacisz za 10 miesięcy."
          meta={<Seg label="Okres rozliczenia" value={period} onChange={setPeriod} options={PERIODS} />}
        >
          <table className="w-full border-collapse border-t border-black/[.07] text-sm">
            <thead>
              <tr>
                <th scope="col" className={cn(TH, "text-left")}>
                  Funkcja
                </th>
                <th scope="col" className={cn(TH, "text-right")}>
                  Free
                </th>
                <th scope="col" className={cn(TH, "bg-[#eef4ef] text-right text-[#1d3527]")}>
                  Pro
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr:first-child>*]:border-t-0">
              <tr>
                <th scope="row" className={cn(TD, "text-left font-normal")}>
                  Cena
                </th>
                <td className={cn(TD, FREE, "text-[#52525b]")}>0 zł</td>
                <td className={cn(TD, PRO, "bg-[#f6faf7] font-medium text-[#1d3527]")}>{price(period)}</td>
              </tr>
              {FEATURES.filter((f) => connections || !f.needsConnections).map(({ name, free, pro: inPro, isSoon }) => (
                <tr key={name}>
                  <th scope="row" className={cn(TD, "text-left font-normal", isSoon && "text-muted-foreground")}>
                    {name} {isSoon && "(wkrótce)"}
                  </th>
                  <td className={cn(TD, FREE, isSoon ? "text-muted-foreground" : "text-[#52525b]")}>{free}</td>
                  <td className={cn(TD, PRO, "bg-[#f6faf7]", isSoon ? "text-muted-foreground" : "font-medium text-[#1d3527]")}>{inPro}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex min-h-[84px] items-center justify-end gap-6 rounded-b-[12px] border-t border-black/[.07] bg-[#fafafa] px-7 py-5">
            {connections && <p className="mr-auto text-xs text-muted-foreground">Claude i ChatGPT w Pro: do {DAILY_READS} odczytów i {DAILY_CHANGES} zmian dziennie. W becie połączenie działa też we Free, do {MONTHLY_CHANGES} zmian miesięcznie.</p>}
            <Button onClick={() => setBuying(true)}>Przejdź na Pro · {price(period)}</Button>
          </div>
        </Section>
      )}

      <Section
        nr={pro ? "03" : "04"}
        title="Metoda płatności"
        meta="wkrótce"
        description={pro ? `Płatności nie są jeszcze aktywne. ${label} działa bez opłat.` : "Karta albo BLIK, dodasz ją przy przejściu na Pro."}
      >
        <EmptyNote title="Brak zapisanej metody płatności" description="Pojawi się tu po pierwszej płatności.">
          <CreditCard aria-hidden="true" className="size-4" />
        </EmptyNote>
      </Section>
      <Section
        nr={pro ? "04" : "05"}
        title="Faktury"
        description={pro ? "PDF z danymi podanymi przy płatności." : "Do pobrania jako PDF. Dane do faktury podasz przy płatności."}
        meta="wkrótce"
      >
        <EmptyNote title="Brak faktur" description={pro ? "Pierwsza pojawi się po pierwszej płatności." : "Pierwsza pojawi się po opłaceniu Pro."} />
      </Section>

      {buying && (
        <SportDialog
          kk={`:: Plan · ${APP_NAME} Pro`}
          title={`Przejdź na ${APP_NAME} Pro`}
          description={connections ? "Claude i ChatGPT bez miesięcznego limitu zmian." : "Rocznie płacisz za 10 miesięcy."}
          pending={false}
          cancelLabel={null}
          onClose={() => setBuying(false)}
          actions={<Button onClick={() => setBuying(false)}>Rozumiem</Button>}
        >
          <div className="flex flex-col items-start gap-[18px]">
            <Seg label="Okres rozliczenia Pro" value={period} onChange={setPeriod} options={PERIODS} />
            <dl className="m-0 w-full rounded-[8px] border border-black/[.07] text-[13.5px]">
              {[
                ["Plan", `${APP_NAME} Pro`],
                ["Okres", period === "month" ? "miesięcznie" : "rocznie · 12 mies."],
                ["Cena", PRICE[period]],
              ].map(([k, v], i) => (
                <div key={k} className={cn("flex h-[46px] items-center justify-between gap-3 border-t border-black/[.07] px-4 first:border-t-0", i === 2 && "rounded-b-[8px] bg-[#fafafa]")}>
                  <dt>{k}</dt>
                  <dd className={cn("m-0 font-mono text-[12.5px] font-medium", i === 2 && "text-sm")}>{v}</dd>
                </div>
              ))}
            </dl>
            <p role="status" className="m-0 w-full rounded-[8px] bg-[#fdf8e4] px-3.5 py-2.5 text-[13px] leading-[18px] text-[#5c4608]">
              Płatności będą dostępne wkrótce. Teraz niczego nie zapłacisz ani nie zmienisz.
            </p>
          </div>
        </SportDialog>
      )}
    </>
  );
}
