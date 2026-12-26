'use client';

import { FormField, useField } from '@/components/ui/FormField';
import { fieldFrame } from '@/components/ui/Input';

/** A day in the calendar of the browser, as `2026-12-18`, the form the finance filters of the API take. */
export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <FormField label={label}>
      <DateInput value={value} onChange={onChange} />
    </FormField>
  );
}

function DateInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const field = useField();
  return (
    <div className={`${fieldFrame(false, false)} min-h-11`}>
      <input
        id={field.id}
        type="date"
        value={value}
        max="9999-12-31"
        onChange={(event) => onChange(event.target.value)}
        className="h-full w-full min-w-0 bg-transparent py-2 text-(--vy-input-fg) outline-none"
      />
    </div>
  );
}
