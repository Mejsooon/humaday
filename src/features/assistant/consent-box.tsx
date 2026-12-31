import { useId, type ReactNode } from "react";

import { FieldError } from "@/components/auth/parts";
import { Checkbox } from "@/components/ui/checkbox";

// Never ticked in advance. error: shown after the person went on without ticking it. children: after the label, for
// example a button that must not tick the box.
export function ConsentBox({ label, checked, onChange, error, className = "text-sm leading-5", children }: { label: string; checked: boolean; onChange: (on: boolean) => void; error?: string | false; className?: string; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2.5">
        <Checkbox id={id} className="mt-px aria-invalid:ring-[3px]" checked={checked} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onCheckedChange={(on) => onChange(on === true)} />
        <div className={className}>
          <label htmlFor={id}>{label}</label>
          {children}
        </div>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
