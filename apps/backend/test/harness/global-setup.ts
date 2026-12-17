import { randomUUID } from 'node:crypto';
import { ensureTemplate } from './database';

/** Once per jest run, before the workers start. They inherit the two variables. */
export default async function globalSetup(): Promise<void> {
  process.env.APP_TEST_RUN = randomUUID().slice(0, 8);
  process.env.APP_TEST_TEMPLATE = await ensureTemplate();
}
