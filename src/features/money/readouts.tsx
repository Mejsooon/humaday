"use client";

import Link from "next/link";

import { SEG } from "@/features/sport/sport-filters";
import { cn } from "@/lib/utils";

const VIEWS = [
  ["expenses", "Wydatki", "/wydatki"],
  ["subscriptions", "Subskrypcje", "/subskrypcje"],
] as const;

export function MoneySwitch({ active }: { active: "expenses" | "subscriptions" }) {
  return <ModuleSwitch label="Widok modułu Wydatki" items={VIEWS} active={active} />;
}

export function ModuleSwitch({
  label,
  items,
  active,
}: {
  label: string;
  items: readonly (readonly [key: string, name: string, href: string])[];
  active: string;
}) {
  return (
    <nav aria-label={label} className={cn(SEG, "inline-flex")}>
      {items.map(([k, name, href]) => (
        <Link
          key={k}
          href={href}
          aria-current={k === active ? "page" : undefined}
          className={cn(
            "inline-flex h-[38px] items-center border-l border-black/10 px-3.5 text-sm font-medium whitespace-nowrap text-[#52525b] no-underline outline-none first:border-l-0 hover:bg-black/[.04] hover:text-[#18181b] focus-visible:shadow-focus-inset",
            k === active && "bg-black/[.06] text-[#18181b]",
          )}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
