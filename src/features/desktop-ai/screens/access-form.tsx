"use client";

import { useState } from "react";

import { FieldError } from "@/components/auth/parts";
import type { ChangeModule, ReadModule } from "@/features/assistant/sources";
import type { ConnectModule } from "@/features/mcp/consent";
import { AboutPersonBox, addsHealth, ConsentFooter, DataInfo, HealthConsent, ModuleTable, pickedHealth, type Choice } from "@/features/mcp/module-access";

// The button is outside the form
export const ACCESS_FORM = "desktop-ai-access";
export type Access = { read: ReadModule[]; change: ChangeModule[]; agreed: boolean; about: boolean };

// The texts are a part of the consent: a change needs a new PROGRAM_CONSENT_VERSION
export function AccessForm({ modules, asksAbout, access, onChange, onConnect, error }: { modules: ConnectModule[]; asksAbout: boolean; access: Access; onChange: (access: Access) => void; onConnect: () => void; error: string }) {
  const { read, change, agreed } = access;
  // "Połącz" was pressed without the consent
  const [isAsked, setAsked] = useState(false);
  const health = pickedHealth(modules, read);

  function choose(next: Choice) {
    const isMore = addsHealth(modules, read, next.read);
    if (isMore) setAsked(false);
    onChange({ ...access, ...next, agreed: agreed && !isMore });
  }

  return (
    <form
      id={ACCESS_FORM}
      className="[&_[data-state=checked]]:border-brand [&_[data-state=checked]]:bg-brand flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (read.length === 0) return;
        if (health.length > 0 && !agreed) return setAsked(true);
        onConnect();
      }}
    >
      {asksAbout && <AboutPersonBox checked={access.about} onChange={(about) => onChange({ ...access, about })} />}
      <ModuleTable modules={modules} read={read} change={change} onChange={choose} />
      <ConsentFooter>
        <DataInfo text="Zaznaczone dane trafią do firmy Twojego AI: OpenAI, Anthropic albo Google. ">
          <li>Dane będą podlegać zasadom tej firmy.</li>
          <li>AI nie zobaczy Haseł i Stron.</li>
          <li>Usunięcie zawsze potwierdzasz, a zmiany cofniesz przez 30 dni.</li>
          <li>Rozmowy zapisują się na Twoim koncie Humaday.</li>
          <li>Zgodę cofniesz w Ustawieniach, w zakładce Połączenia.</li>
        </DataInfo>
        <HealthConsent
          label="Zgadzam się, żeby Humaday przekazywał firmie, której AI połączę (OpenAI, Anthropic albo Google), moje dane o zdrowiu z zaznaczonych modułów."
          health={health}
          agreed={agreed}
          onChange={(on) => onChange({ ...access, agreed: on })}
          isAsked={isAsked}
        />
        {error && <FieldError>{error}</FieldError>}
      </ConsentFooter>
    </form>
  );
}
