"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Ellipsis, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button, ConfirmDialog, EmptyState } from "@/components/controls";
import { NAV_MODULES } from "@/components/shell/nav-items";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { setModule } from "./actions";
import { ACCOUNT_MODULES, moduleOfHref, type AccountModule } from "./model";
import { ModulesContext } from "./modules-context";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

// Without useTransition: an async transition would hold back opening another tab until the save ends
function useSaving() {
  const [pending, setPending] = React.useState(false);
  return [pending, (save: () => Promise<void>) => {
    setPending(true);
    void save().finally(() => setPending(false));
  }] as const;
}

async function addModule(key: AccountModule, label: string): Promise<boolean> {
  const result = await setModule(key, true).catch(() => null);
  if (result?.ok) {
    toast(`${label}: dodane do konta`);
    return true;
  }
  toast.error(result?.message ?? SAVE_ERROR);
  return false;
}

export function AddModuleMenu({ modules }: { modules: AccountModule[] }) {
  const router = useRouter();
  const [pending, save] = useSaving();
  const available = ACCOUNT_MODULES.filter((m) => !modules.includes(m.key));

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          icon
          aria-label="Dodaj moduł"
          title="Dodaj moduł"
          className="text-muted-foreground aria-expanded:bg-black/[.06] aria-expanded:text-foreground"
        >
          <Plus size={14} aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 rounded-[8px]">
        <DropdownMenuLabel className="kk-12 px-2.5 py-2 text-xs font-normal">
          Dostępne moduły
        </DropdownMenuLabel>
        {available.map((m) => {
          const Icon = NAV_MODULES.find((n) => n.key === m.key)!.icon;
          return (
            <DropdownMenuItem
              key={m.key}
              disabled={pending}
              onSelect={() =>
                save(async () => {
                  const from = window.location.pathname;
                  // Whoever opened another tab in the meantime stays there
                  if ((await addModule(m.key, m.label)) && window.location.pathname === from) router.push(m.href);
                })
              }
              className="gap-3 rounded-[4px]"
            >
              <Icon size={16} aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">{m.label}</span>
                <span className="block text-xs text-muted-foreground">{m.about}</span>
              </span>
            </DropdownMenuItem>
          );
        })}
        {available.length === 0 && <p className="m-0 px-2.5 pb-2 text-[13px] text-muted-foreground">Masz już wszystkie moduły.</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Removing hides the module; its data waits until the module is added again
export function ModuleMenu({
  moduleKey,
  label,
  className,
}: {
  moduleKey: AccountModule;
  label: string;
  className?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [pending, save] = useSaving();

  function remove() {
    setError(undefined);
    save(async () => {
      const result = await setModule(moduleKey, false).catch(() => null);
      if (!result?.ok) {
        setError(result?.message ?? SAVE_ERROR);
        return;
      }
      setConfirming(false);
      toast(`${label}: usunięte z konta. Dane czekają.`);
      if (moduleOfHref(window.location.pathname) === moduleKey) router.push("/dzis");
    });
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger aria-label={`Menu modułu ${label}`} className={className}>
          <Ellipsis size={16} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-[8px]">
          <DropdownMenuItem onSelect={() => setConfirming(true)} className="rounded-[4px] text-[13px]">
            Usuń z konta…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Usunąć moduł „${label}” z konta?`}
        description="Zniknie z paska, szukania, Dziś i Kalendarza, a jego powiadomienia ucichną. Danych nie usuwamy: wrócą, gdy dodasz moduł ponownie."
        error={error}
        pending={pending}
        destructive={false}
        confirmLabel="Usuń z konta"
        onConfirm={remove}
      />
    </>
  );
}

// A bookmark, a link or a typed address can lead to a module that is not on the account
export function ModuleGate({ modules, children }: { modules: AccountModule[]; children: React.ReactNode }) {
  const [pending, save] = useSaving();
  const key = moduleOfHref(usePathname());
  if (key === null || modules.includes(key)) return <ModulesContext value={modules}>{children}</ModulesContext>;
  const accountModule = ACCOUNT_MODULES.find((m) => m.key === key)!;
  const Icon = NAV_MODULES.find((n) => n.key === key)!.icon;
  return (
    <div className="grid flex-1 place-items-center p-6">
      <EmptyState
        titleAs="h1"
        icon={<Icon size={18} aria-hidden="true" />}
        title={`Modułu „${accountModule.label}” nie ma na Twoim koncie`}
        description={`${accountModule.about}. Jeśli był tu wcześniej, jego dane czekają.`}
      >
        <div className="mt-2 flex gap-2">
          <Button variant="primary" disabled={pending} onClick={() => save(async () => void (await addModule(key, accountModule.label)))}>
            Dodaj moduł
          </Button>
          <Button asChild variant="ghost">
            <Link href="/dzis">Wróć do Dziś</Link>
          </Button>
        </div>
      </EmptyState>
    </div>
  );
}
