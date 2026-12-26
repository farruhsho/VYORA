import { describe, expect, it } from 'vitest';
import { checkWords } from './scriptChecks';

describe('checkWords', () => {
  it('takes names and numbers from the fields, and from the message of an older server', () => {
    const place = { key: 'script.check.UNKNOWN_LOCATION', values: { name: 'Крыша' } };
    expect(checkWords({ kind: 'UNKNOWN_LOCATION', message: 'x', params: { location: 'Крыша' } })).toEqual(
      place,
    );
    expect(
      checkWords({ kind: 'UNKNOWN_LOCATION', message: 'The location "Крыша" is not in this project' }),
    ).toEqual(place);
    expect(
      checkWords({ kind: 'RUNTIME', message: 'The estimated runtime is 95 s; the target is 60 s' }),
    ).toEqual({ key: 'script.check.RUNTIME', values: { runtime: '95', target: '60' } });
  });

  it('leaves a message it has no words for as it came', () => {
    expect(checkWords({ kind: 'UNKNOWN_CHARACTER', message: 'Somebody speaks' })).toBeNull();
    expect(checkWords({ kind: 'CONTINUITY', message: 'She wore a red coat' })).toBeNull();
  });
});
