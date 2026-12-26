import type { AiJobInput } from '@platform/contracts';
import { composeClip, divide, totalSeconds } from '@platform/contracts/dist/one-prompt';

/** Three shots of one clip, 11 seconds, with a name that is replaced on the way. */
export const FILM_PROMPT =
  'Night, heavy rain. A black luxury sedan drives along an empty city road. ' +
  'Inside the car Alex Morgan looks at his phone. He puts the phone away and closes his eyes.';

/** What the form sends for one prompt that became the shots of one clip. */
export function filmInput(text = FILM_PROMPT) {
  const division = divide(text);
  if (division.kind !== 'film') throw new Error('This text has nothing to divide');
  const { plan } = division;
  return {
    prompt: composeClip(plan, { how: 'shots', known: [], sound: false }),
    settings: {
      durationSec: totalSeconds(plan, 'shots'),
      onePrompt: { text, how: 'shots' as const, plan },
    },
  } satisfies AiJobInput;
}
