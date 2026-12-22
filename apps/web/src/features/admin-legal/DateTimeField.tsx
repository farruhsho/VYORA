'use client';

import { FormField, useField } from '@/components/ui/FormField';

/** The value of a `datetime-local` field for a moment, in the local time of this browser. */
export const toLocalInput = (date: Date): string => {
  const copy = new Date(date);
  copy.setSeconds(0, 0);
  return new Date(copy.getTime() - copy.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** A date and a time in the local zone of the staff member; the API gets the moment in UTC. */
export function DateTimeField({
  label,
  helper,
  value,
  onChange,
  disabled,
}: {
  label: string;
  helper?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <FormField label={label} required helper={helper}>
      <Control value={value} onChange={onChange} disabled={disabled} />
    </FormField>
  );
}

function Control({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean | undefined;
}) {
  const field = useField();
  return (
    <input
      type="datetime-local"
      id={field.id}
      aria-describedby={field.describedBy}
      required={field.required}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-11 w-full rounded-control border border-line bg-surface-1 px-3 text-body-md"
      data-testid="app-legal-effective"
    />
  );
}
