import { dropRun } from './database';

export default async function globalTeardown(): Promise<void> {
  if (process.env.APP_TEST_RUN) await dropRun(process.env.APP_TEST_RUN);
}
