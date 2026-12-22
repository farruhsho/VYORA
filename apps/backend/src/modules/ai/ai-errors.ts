import type { AiErrorClass } from '@prisma/client';
import type { ProviderErrorCode } from './adapters/adapter.types';

export const ERROR_CLASS: Readonly<Record<ProviderErrorCode, AiErrorClass>> = {
  INVALID_INPUT: 'INVALID_INPUT',
  TRANSIENT: 'TRANSIENT',
  UNKNOWN_STATE: 'UNKNOWN_STATE',
  PROVIDER_CAPACITY: 'PROVIDER_CAPACITY',
  CONTENT_REJECTED: 'CONTENT_REJECTED',
  AUTH: 'AUTH_OR_QUOTA',
};

/** Texts the studio shows as the stage of a take (spec 12). The raw provider message stays on the attempt. */
export const STAGE_TEXT = {
  unknownState: 'Статус неизвестен — сверяем с ComfyUI, повторно не отправляем',
  notFound: 'Не найдено в ComfyUI',
  outOfMemory: 'Не хватило видеопамяти',
  notRunning: 'ComfyUI не запущен',
  invalidInput: 'ComfyUI отклонил граф',
  contentRejected: 'Провайдер отклонил содержимое',
  auth: 'Провайдер отказал в доступе',
  timedOut: 'Превышено время генерации',
  importFailed: 'Файл результата не прошёл проверку',
  cancelled: 'Отменено',
} as const;

/** The text for a job that ended with this provider error. */
export function stageTextFor(code: ProviderErrorCode, message: string): string {
  switch (code) {
    case 'UNKNOWN_STATE':
      return STAGE_TEXT.unknownState;
    case 'PROVIDER_CAPACITY':
      // «GPU занята: {owner}» comes from the adapter as it is.
      return /out of memory|oom|видеопамят/i.test(message) ? STAGE_TEXT.outOfMemory : message.slice(0, 2000);
    case 'TRANSIENT':
      return /ECONNREFUSED|не запущен|refused/i.test(message)
        ? STAGE_TEXT.notRunning
        : message.slice(0, 2000);
    case 'INVALID_INPUT':
      return STAGE_TEXT.invalidInput;
    case 'CONTENT_REJECTED':
      return STAGE_TEXT.contentRejected;
    case 'AUTH':
      return STAGE_TEXT.auth;
  }
}
