import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";

import { minutesNow } from "@/features/calendar/load-calendar";
import { hasProgramAi } from "@/features/desktop-ai/screens/require-program";
import { loadOnboarding } from "@/features/onboarding/load-onboarding";
import { openTo, stepsFor, type Step } from "@/features/onboarding/model";
import { HealthProvider } from "@/features/health/health-gate";
import { OnboardingWizard } from "@/features/onboarding/wizard";
import { createClient } from "@/lib/supabase/server";

async function StepContent({ params }: { params: Promise<{ krok: string }> }) {
  await connection();
  const { krok: stepParam } = await params;
  const step = /^[1-9]$/.test(stepParam) ? (Number(stepParam) as Step) : null;
  if (step === null) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const { data: profile } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (!profile) redirect("/onboarding");

  // An onboarded account does not return to the wizard (saving steps would change its goals and blocks)
  if (profile.onboarded_at) redirect("/dzis");
  // A Server Action redirect skips the proxy
  if (profile.age_confirmed_at === null) redirect("/zanim-zaczniesz");
  const { hasHealth, asksAbout, reached, timeZone, today, savedDay, draft } = await loadOnboarding(supabase, profile);
  if (step > openTo(reached) || !stepsFor(asksAbout).includes(step)) redirect(`/onboarding/${reached}`);

  return (
    <HealthProvider value={hasHealth}>
      <OnboardingWizard
        step={step}
        reached={reached}
        asksAbout={asksAbout}
        today={today}
        nowMin={minutesNow(timeZone)}
        savedDay={savedDay}
        hasAiStep={await hasProgramAi(user.id)}
        initialDraft={draft}
      />
    </HealthProvider>
  );
}

export default function OnboardingStepPage({ params }: { params: Promise<{ krok: string }> }) {
  return (
    <Suspense fallback={null}>
      <StepContent params={params} />
    </Suspense>
  );
}
