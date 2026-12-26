import type { AiErrorClass } from '@prisma/client';
import type { ProviderError, ProviderErrorCode } from './adapters/adapter.types';

export const ERROR_CLASS: Readonly<Record<ProviderErrorCode, AiErrorClass>> = {
  INVALID_INPUT: 'INVALID_INPUT',
  TRANSIENT: 'TRANSIENT',
  UNKNOWN_STATE: 'UNKNOWN_STATE',
  PROVIDER_CAPACITY: 'PROVIDER_CAPACITY',
  CONTENT_REJECTED: 'CONTENT_REJECTED',
  AUTH: 'AUTH_OR_QUOTA',
  NO_MONEY: 'AUTH_OR_QUOTA',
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
  importFailed: 'Файл результата не сохранился: он повреждён или компьютеру не хватило памяти',
  cancelled: 'Отменено',
  // Paid sellers (D-045). Every text says what happened to the money.
  answerPending: 'Ответ продавца не пришёл. Повторно не отправляем, чтобы не заплатить дважды',
  answerLost:
    'Ответ продавца потерян: задание могло выполниться. Повторно не отправляли, деньги учтены как потраченные полностью',
  taskExpired:
    'Продавец больше не хранит это задание (срок 24 часа). Деньги учтены как потраченные полностью',
  resultLost: 'Видео снято и оплачено, но файл результата получить не удалось',
  foreignHost: 'Видео снято и оплачено, но файл лежит не на адресах продавца, поэтому не скачан',
  // A finished take whose file is not in our library yet. It is tried again while the seller keeps the file (24 hours).
  // The host is added to the first one.
  foreignHostWaiting:
    'Видео готово, но файл лежит на незнакомом адресе. Сообщите его разработчику, пробую ещё раз',
  resultWaiting: 'Видео готово. Файл пока не скачался, пробую ещё раз',
  memoryWaiting: 'Видео готово. Не хватает памяти, пробую ещё раз',
  diskWaiting: 'Видео готово. Не хватает места на диске, пробую ещё раз',
  storageWaiting: 'Видео готово. Файл пока не сохранился, пробую ещё раз',
  sellerRefused: 'Продавец не принял настройки задания. Деньги не списаны',
  chargedRefusal: 'Продавец отклонил задание и мог взять за него деньги: учтена полная цена',
  cancelledLate: 'Отменено, но продавец уже начал работу: учтена полная цена',
  cancelTooLate:
    'Отмена пришла поздно: продавец уже снимает. Если он закончит, видео придёт и будет оплачено',
  priceChanged: 'Цена изменилась после подтверждения. Ничего не отправлено, деньги не списаны',
  confirmationOld: 'Подтверждение цены устарело, пока задание ждало очереди. Деньги не списаны',
  notReserved: 'Для задания нет резерва в лимите. Ничего не отправлено, деньги не списаны',
  limitLowered:
    'Лимит расходов уменьшили после подтверждения, и места в нём больше нет. Ничего не отправлено, деньги не списаны',
  notSent: 'Подготовка заняла слишком много времени. Ничего не отправлено, деньги не списаны',
  switchedOff: 'Генерация выключена владельцем. Ничего не отправлено, деньги не списаны',
} as const;

/** The text for a job of a paid seller. `userText` of the error wins: the seller's adapter knows the reason best. */
export function sellerTextFor(error: ProviderError): string {
  if (error.mayBeCharged) return error.userText ?? STAGE_TEXT.chargedRefusal;
  if (error.userText) return error.userText;
  switch (error.code) {
    case 'INVALID_INPUT':
      return STAGE_TEXT.sellerRefused;
    case 'CONTENT_REJECTED':
      return 'Продавец отклонил содержимое. Деньги не списаны';
    case 'AUTH':
      return 'Продавец не принял ключ. Проверьте раздел «Интеграции». Деньги не списаны';
    case 'NO_MONEY':
      return 'На счёте продавца закончились деньги. Деньги не списаны';
    case 'PROVIDER_CAPACITY':
      return 'Продавец перегружен. Деньги не списаны';
    case 'TRANSIENT':
      return 'Сбой у продавца. Деньги не списаны, задание можно запустить снова';
    case 'UNKNOWN_STATE':
      return STAGE_TEXT.answerPending;
  }
}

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
    case 'NO_MONEY':
      return STAGE_TEXT.auth;
  }
}
