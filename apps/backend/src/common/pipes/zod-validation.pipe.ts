import type { ValidationIssue } from '@platform/contracts';
import { Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodError, ZodType, output } from 'zod';
import { AppError } from '../errors/app-error';

/** An unrecognized key gives UNKNOWN_FIELD (400), anything else VALIDATION_FAILED (422). `prefix` names the source. */
export function validationError(error: ZodError, prefix?: string): AppError {
  const issues: ValidationIssue[] = [];
  let unknownField = false;
  for (const issue of error.issues) {
    const path = [...(prefix ? [prefix] : []), ...issue.path.map(String)];
    if (issue.code === 'unrecognized_keys') {
      unknownField = true;
      for (const key of issue.keys) {
        issues.push({
          path: [...path, key].join('.'),
          code: issue.code,
          message: 'This field is not accepted',
        });
      }
    } else {
      issues.push({ path: path.join('.'), code: issue.code ?? 'custom', message: issue.message });
    }
  }
  return new AppError(unknownField ? 'UNKNOWN_FIELD' : 'VALIDATION_FAILED', issues);
}

export function parseOrThrow<S extends ZodType>(schema: S, value: unknown, prefix?: string): output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error, prefix);
  return result.data;
}

/** Validates one value with a contract schema. Routes do not need it: `@Route` validates params, query and body. */
@Injectable()
export class ZodValidationPipe<S extends ZodType> implements PipeTransform<unknown, output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): output<S> {
    return parseOrThrow(this.schema, value);
  }
}
