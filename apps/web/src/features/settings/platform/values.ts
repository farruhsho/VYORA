import { settingSpec, type SettingKey } from '@platform/contracts/dist/settings';
import type { z } from 'zod';
import type { EconomyText } from '@/features/economy/text';
import type { Formatter } from '@/i18n/format';

interface Def {
  type: string;
  innerType?: z.ZodType;
  element?: z.ZodType;
  in?: z.ZodType;
  values?: readonly unknown[];
}
const defOf = (schema: z.ZodType): Def => (schema as unknown as { def: Def }).def;

/** What a person edits. Anything the form cannot draw as fields is edited as JSON. */
export type Shape =
  | { kind: 'number'; min: number | undefined; max: number | undefined }
  | { kind: 'boolean' }
  | { kind: 'string' }
  | { kind: 'enum'; options: readonly string[] }
  | { kind: 'nullable'; inner: Shape }
  | { kind: 'list'; item: Shape }
  | { kind: 'object'; fields: readonly (readonly [string, Shape])[] }
  | { kind: 'fixed'; value: unknown }
  | { kind: 'json' };

const bound = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export function shapeOf(schema: z.ZodType): Shape {
  const def = defOf(schema);
  switch (def.type) {
    case 'default':
    case 'optional':
    case 'readonly':
      return def.innerType ? shapeOf(def.innerType) : { kind: 'json' };
    case 'pipe':
      return def.in ? shapeOf(def.in) : { kind: 'json' };
    case 'number': {
      const number = schema as unknown as { minValue?: number | null; maxValue?: number | null };
      return { kind: 'number', min: bound(number.minValue), max: bound(number.maxValue) };
    }
    case 'boolean':
      return { kind: 'boolean' };
    case 'string':
      return { kind: 'string' };
    case 'enum':
      return { kind: 'enum', options: (schema as unknown as { options: string[] }).options };
    case 'literal':
      return { kind: 'fixed', value: def.values?.[0] };
    case 'nullable': {
      const inner = def.innerType ? shapeOf(def.innerType) : ({ kind: 'json' } as const);
      return inner.kind === 'json' ? inner : { kind: 'nullable', inner };
    }
    case 'array': {
      const item = def.element ? shapeOf(def.element) : ({ kind: 'json' } as const);
      return ['number', 'string', 'enum'].includes(item.kind) ? { kind: 'list', item } : { kind: 'json' };
    }
    case 'object': {
      const fields = Object.entries((schema as unknown as { shape: Record<string, z.ZodType> }).shape).map(
        ([name, field]) => [name, shapeOf(field)] as const,
      );
      return fields.every(([, field]) => field.kind !== 'json')
        ? { kind: 'object', fields }
        : { kind: 'json' };
    }
    default:
      return { kind: 'json' };
  }
}

export const settingShape = (key: SettingKey): Shape => shapeOf(settingSpec(key).schema);

/** A value that the person can start from when a nullable setting gets one. */
export function blank(shape: Shape): unknown {
  switch (shape.kind) {
    case 'number':
      return shape.min ?? 0;
    case 'boolean':
      return false;
    case 'string':
      return '';
    case 'enum':
      return shape.options[0];
    case 'nullable':
      return null;
    case 'list':
      return [];
    case 'object':
      return Object.fromEntries(shape.fields.map(([name, field]) => [name, blank(field)]));
    case 'fixed':
      return shape.value;
    case 'json':
      return {};
  }
}

/** `access.episode_price_default_coins` -> `setting_access_episode_price_default_coins`. */
const labelKey = (key: string) => `setting_${key.replaceAll('.', '_')}`;

/** The name of a setting in the language of the screen; the English description of the contract when there is none. */
export function settingLabel(e: EconomyText, key: SettingKey, description: string): string {
  const name = labelKey(key);
  return e.has(name) ? e(name) : description;
}

export function fieldLabel(e: EconomyText, name: string): string {
  const key = `field_${name}`;
  return e.has(key) ? e(key) : name;
}

/** A value of a list of choices (`AGE_16`, `ALL_EXCEPT`) in words. */
export function enumLabel(e: EconomyText, value: string): string {
  const key = `enum_${value}`;
  return e.has(key) ? e(key) : value;
}

/** One line for a value, as the list shows it. */
export function displayValue(value: unknown, shape: Shape, e: EconomyText, format: Formatter): string {
  if (value === null || value === undefined) return e('notSet');
  switch (shape.kind) {
    case 'nullable':
      return displayValue(value, shape.inner, e, format);
    case 'boolean':
      return value === true ? e('on') : e('off');
    case 'number':
      return typeof value === 'number' ? format.number(value) : String(value);
    case 'list':
      return Array.isArray(value) && value.length > 0
        ? value.map((item) => displayValue(item, shape.item, e, format)).join(', ')
        : e('none');
    case 'object':
      return shape.fields
        .map(([name, field]) => {
          const inner = (value as Record<string, unknown>)[name];
          // An amount in US cents reads as money: 20000 is $200.00, not "20 000".
          if (name === 'usdMinor' && typeof inner === 'number')
            return `${e('field_usdMinorShown')}: ${format.money({ amountMinor: inner, currency: 'USD' })}`;
          return `${fieldLabel(e, name)}: ${displayValue(inner, field, e, format)}`;
        })
        .join('; ');
    case 'json':
      return typeof value === 'object' && Object.keys(value).length === 0 ? e('none') : JSON.stringify(value);
    case 'enum':
      return typeof value === 'string' ? enumLabel(e, value) : String(value);
    default:
      return String(value);
  }
}

/** Field errors of a draft by path (`''` is the setting itself, `count` a field of it). */
export function draftErrors(key: SettingKey, value: unknown, e: EconomyText): Record<string, string> {
  const parsed = settingSpec(key).schema.safeParse(value);
  if (parsed.success) return {};
  const shape = settingShape(key);
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const path = issue.path.map(String);
    const where = path.filter((part) => !/^\d+$/.test(part)).join('.');
    errors[where] ??= messageFor(leafOf(shape, path), e);
  }
  return errors;
}

function leafOf(shape: Shape, path: readonly string[]): Shape {
  let current = shape;
  for (const part of path) {
    if (current.kind === 'nullable') current = current.inner;
    if (current.kind === 'object') current = current.fields.find(([name]) => name === part)?.[1] ?? current;
    else if (current.kind === 'list') current = current.item;
  }
  return current.kind === 'nullable' ? current.inner : current;
}

function messageFor(shape: Shape, e: EconomyText): string {
  if (shape.kind === 'list') return messageFor(shape.item, e);
  if (shape.kind !== 'number') return shape.kind === 'json' ? e('invalidJson') : e('invalidValue');
  if (shape.min !== undefined && shape.max !== undefined)
    return e('numberBetween', { min: shape.min, max: shape.max });
  return e('numberNeeded');
}

/** Typed text into the value it stands for; text that is not a number stays text, so the check can name the field. */
export function numberFrom(text: string): number | string {
  const trimmed = text.trim();
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : text;
}

export const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
