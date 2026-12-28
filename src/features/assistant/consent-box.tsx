import { useId } from "react";

import { FieldError } from "@/components/auth/parts";
import { Checkbox } from "@/components/ui/checkbox";

// Never ticked in advance. error: shown after the person went on without ticking it.
export function ConsentBox({ label, checked, onChange, error, className = "text-sm leading-5" }: { label: string; checked: boolean; onChange: (on: boolean) => void; error?: string | false; className?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2.5">
        <Checkbox id={id} className="mt-px aria-invalid:ring-[3px]" checked={checked} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onCheckedChange={(on) => onChange(on === true)} />
        <label htmlFor={id} className={className}>
          {label}
        </label>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
