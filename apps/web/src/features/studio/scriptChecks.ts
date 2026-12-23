import type { Script } from '@platform/contracts';
import type { ScreensKey } from '@/features/studio-board/messages';
import type { MessageValues } from '@/i18n/icu';

export type ScriptCheck = NonNullable<Script['current']>['checks'][number];

/**
 * The words of a check in the language of the page: the server writes its message in English. Names and numbers come from
 * `params`, and from the message for a server that does not send them yet. Null: a check without a text of its own here, so
 * the message is shown as it came.
 */
export function checkWords(
  check: Pick<ScriptCheck, 'kind' | 'message'> & { params?: ScriptCheck['params'] },
): { key: ScreensKey; values: MessageValues } | null {
  const params = check.params ?? {};
  const quoted = /"(.+)"/.exec(check.message)?.[1];
  switch (check.kind) {
    case 'UNKNOWN_CHARACTER': {
      const name = params.speaker ?? quoted;
      return name === undefined ? null : { key: 'script.check.UNKNOWN_CHARACTER', values: { name } };
    }
    case 'UNKNOWN_LOCATION': {
      const name = params.location ?? quoted;
      return name === undefined ? null : { key: 'script.check.UNKNOWN_LOCATION', values: { name } };
    }
    case 'RUNTIME': {
      const said = /(\d+) s; the target is (\d+) s/.exec(check.message);
      const runtime = params.runtimeSec ?? said?.[1];
      const target = params.targetSec ?? said?.[2];
      return runtime === undefined || target === undefined
        ? null
        : { key: 'script.check.RUNTIME', values: { runtime, target } };
    }
    default:
      return null;
  }
}
