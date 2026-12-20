/** `npm run db:seed`. Safe to repeat, and part of every deployment after the migrations. */
import { PrismaClient } from '@prisma/client';
import { seedReferenceData } from './seed/reference-data';
import { seedAiRegistry } from './seed/ai-registry';

// Reads .env, so NODE_ENV is complete after this line.
const prisma = new PrismaClient();
// Only on request: a deployment that forgot NODE_ENV must not publish placeholder texts.
const developmentLegalTexts = ['development', 'test'].includes(process.env.NODE_ENV ?? '');

seedReferenceData(prisma, { developmentLegalTexts })
  .then(() => seedAiRegistry(prisma))
  .then(() => console.log('Reference data is up to date'))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
