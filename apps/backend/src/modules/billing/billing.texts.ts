/**
 * Texts that a buyer accepts, with the version that goes back with the checkout and is stored on the order. A new
 * wording needs a new version. English until legal approves the translations (openIssues of W2-3).
 */
export const WITHDRAWAL_TEXT = {
  version: 'wd-2026-12',
  text:
    'I ask for the coins to be delivered at once, and I know that I lose my right of withdrawal once they are in my ' +
    'wallet.',
} as const;

export const RENEWAL_TERMS_VERSION = 'rt-2026-12';

/** BR-626: price, period, first charge and how to cancel, shown before a renewing plan is bought. */
export function renewalTermsText(): string {
  return (
    'The plan renews automatically at the end of every period at the price shown, which is charged to the card you pay ' +
    'with now. The first renewal is charged on the last day of the first period. You can cancel at any time in your ' +
    'account; the plan then stays until the end of the paid period, and nothing more is charged.'
  );
}

