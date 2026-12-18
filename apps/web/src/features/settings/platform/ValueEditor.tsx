'use client';

import { useState } from 'react';
import { Checkbox, Switch } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { blank, enumLabel, fieldLabel, numberFrom, type Shape } from './values';

interface Props {
  shape: Shape;
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  /** By path, from `draftErrors`. */
  errors: Readonly<Record<string, string>>;
  path?: string;
  helper?: string;
}

/** Fields for one setting value, drawn from the schema of its key. The server checks the value again. */
export function ValueEditor({ shape, value, onChange, label, errors, path = '', helper }: Props) {
  const e = useEconomyText();
  const error = errors[path];
  switch (shape.kind) {
    case 'number':
      return (
        <FormField
          label={label}
          error={error}
          helper={
            helper ??
            (shape.min !== undefined && shape.max !== undefined
              ? e('numberBetween', { min: shape.min, max: shape.max })
              : undefined)
          }
        >
          <Input
            type="number"
            value={value === null || value === undefined ? '' : String(value)}
            onChange={(text) => onChange(numberFrom(text))}
          />
        </FormField>
      );
    case 'boolean':
      return <Switch checked={value === true} onChange={onChange} label={label} description={helper} />;
    case 'string':
      return (
        <FormField label={label} error={error} helper={helper}>
          <Input value={typeof value === 'string' ? value : ''} onChange={onChange} autoComplete="off" />
        </FormField>
      );
    case 'enum':
      return (
        <FormField label={label} error={error} helper={helper}>
          <Select
            value={typeof value === 'string' ? value : ''}
            onChange={onChange}
            options={shape.options.map((option) => ({ value: option, label: enumLabel(e, option) }))}
          />
        </FormField>
      );
    case 'nullable':
      return (
        <div className="grid gap-3">
          <Checkbox
            checked={value !== null && value !== undefined}
            onChange={(set) => onChange(set ? blank(shape.inner) : null)}
            label={label}
            description={value === null || value === undefined ? e('nullableHint') : helper}
          />
          {value !== null && value !== undefined && (
            <ValueEditor
              shape={shape.inner}
              value={value}
              onChange={onChange}
              label={e('valueOf', { name: label })}
              errors={errors}
              path={path}
            />
          )}
        </div>
      );
    case 'list':
      return <ListField shape={shape} value={value} onChange={onChange} label={label} error={error} />;
    case 'object':
      return (
        <fieldset className="grid gap-4">
          <legend className="mb-3 text-label-lg">{label}</legend>
          {shape.fields.map(([name, field]) => (
            <ValueEditor
              key={name}
              shape={field}
              value={(value as Record<string, unknown> | null)?.[name]}
              onChange={(next) => onChange({ ...(value as Record<string, unknown>), [name]: next })}
              label={fieldLabel(e, name)}
              errors={errors}
              path={path ? `${path}.${name}` : name}
            />
          ))}
        </fieldset>
      );
    case 'fixed':
      return (
        <FormField label={label} helper={e('fixedHint')}>
          <Input value={String(shape.value)} onChange={() => undefined} readOnly />
        </FormField>
      );
    case 'json':
      return <JsonField value={value} onChange={onChange} label={label} error={error} />;
  }
}

/** Comma-separated: `5, 5, 10, 10, 15, 15, 30`. The typed text stays as it is while the person types. */
function ListField({
  shape,
  value,
  onChange,
  label,
  error,
}: {
  shape: Extract<Shape, { kind: 'list' }>;
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  error: string | undefined;
}) {
  const e = useEconomyText();
  const [text, setText] = useState(() => (Array.isArray(value) ? value.join(', ') : ''));
  return (
    <FormField label={label} error={error} helper={e('listHint')}>
      <Input
        value={text}
        onChange={(next) => {
          setText(next);
          const items = next
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
          onChange(shape.item.kind === 'number' ? items.map(numberFrom) : items);
        }}
        autoComplete="off"
      />
    </FormField>
  );
}

function JsonField({
  value,
  onChange,
  label,
  error,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  error: string | undefined;
}) {
  const e = useEconomyText();
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  return (
    <FormField label={label} error={error} helper={e('jsonHint')}>
      <Input
        multiline
        value={text}
        onChange={(next) => {
          setText(next);
          try {
            onChange(JSON.parse(next));
          } catch {
            // Not JSON yet: the check of the draft names the field.
            onChange(next);
          }
        }}
        autoComplete="off"
      />
    </FormField>
  );
}
