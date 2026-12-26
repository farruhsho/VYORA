import { ScreenplaySchema, routes, type Script } from '@platform/contracts';
import {
  scenesOfScript,
  screenplayFromText,
  shotsTooLong,
  textFromScreenplay,
} from '@platform/contracts/dist/script-text';
import { contentHash } from '../../kernel/util/canonical-json';
import { PromptSafetyService } from '../../modules/ai/prompt-safety.service';
import { StoryEpisodesService } from '../../modules/studio/story/story-episodes.service';
import { StoryProjectsService } from '../../modules/studio/story/story-projects.service';
import { StoryScriptsService } from '../../modules/studio/story/story-scripts.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { Desk } from './desk';

export interface ScriptRequest {
  /** The script as the editor of the studio shows it (`script-text.ts` of the contracts). */
  text: string;
  /** Title of the project. The command continues in the project of this account that has the same title. */
  title: string;
  logline?: string | undefined;
  languageCode: string;
  episodeNumber: number;
  episodeTitle?: string | undefined;
}

export interface LoadedScript {
  projectId: string;
  episodeId: string;
  version: number;
  scenes: number;
  shots: number;
  seconds: number;
  /** False when the newest frozen version already says the same. */
  isNew: boolean;
}

/**
 * Puts a finished script into the studio: the project, the episode and a frozen version of the script. It stops at the
 * gate G1 on purpose: a person reads the script and approves it in the studio.
 */
export async function loadScript(desk: Desk, request: ScriptRequest): Promise<LoadedScript> {
  // In the form in which it is stored, so that a second run recognises its own text.
  const content = ScreenplaySchema.parse(screenplayFromText(request.text, (n) => `${n}`));
  const plan = scenesOfScript(content);
  const shots = plan.flatMap((scene) => scene.shots);
  await refuseUnusable(desk, content, shots);
  const seconds = Math.round(shots.reduce((sum, { durationMs }) => sum + durationMs, 0) / 1000);

  const projectId = await projectOf(desk, request, seconds);
  const episodeId = await episodeOf(desk, projectId, request);
  const scripts = desk.get(StoryScriptsService);
  const before: Script = await scripts.get(desk.actor, episodeId);
  const loaded = { projectId, episodeId, scenes: plan.length, shots: shots.length, seconds };
  if (before.current && isSame(before.current.content, content))
    return { ...loaded, version: before.current.version, isNew: false };
  // A person has gone on from this text in the studio: the old words must not come back on top of theirs.
  const older = await olderVersion(desk, episodeId, content);
  if (older !== null)
    throw new Error(
      `This text is version ${older} already. Version ${before.current?.version} is newer: change that one in the studio`,
    );
  // Somebody is writing: their words are not replaced. The same words are left from a run that broke off.
  if (before.draft && !isSame(before.draft.content, content))
    throw new Error(
      'The episode has an open draft of the script. Freeze it as a version in the studio, then run this again',
    );
  const { revision } =
    before.draft ??
    (await desk.do(routes.studio.saveScriptDraft, { content, revision: 0 }, (actor, body) =>
      scripts.saveDraft(actor, episodeId, body),
    ));
  const { version } = await desk.do(routes.studio.createScriptVersion, { revision }, (actor, body) =>
    scripts.freeze(actor, episodeId, body),
  );
  return { ...loaded, version, isNew: true };
}

type Content = Parameters<typeof scenesOfScript>[0];

const isSame = (a: Content, b: Content) =>
  contentHash(textFromScreenplay(a, 'en')) === contentHash(textFromScreenplay(b, 'en'));

/** The newest frozen version with these words, or null. */
async function olderVersion(desk: Desk, episodeId: string, content: Content): Promise<number | null> {
  const frozen = await desk.get(PrismaService).scriptVersion.findMany({
    where: { script: { episodeId }, status: { not: 'DRAFT' } },
    select: { version: true, content: true },
    orderBy: { version: 'desc' },
  });
  return frozen.find((row) => isSame(ScreenplaySchema.parse(row.content), content))?.version ?? null;
}

/** Every problem is named before anything is written, by the number of its shot. */
async function refuseUnusable(
  desk: Desk,
  content: Content,
  shots: readonly { label: string; description: string; prompt: string }[],
): Promise<void> {
  if (shots.length === 0)
    throw new Error('The text has no shots. A shot starts with a line like «ШОТ 01 · 5 с»');
  const problems = shotsTooLong(content).map((label) => `Shot ${label} is too long for one block`);
  const safety = desk.get(PromptSafetyService);
  for (const { label, description, prompt } of shots) {
    if (!prompt) problems.push(`Shot ${label} has no prompt`);
    const verdict = await safety.check(prompt, description);
    if (!verdict.ok) problems.push(`Shot ${label} is not allowed (${verdict.rule})`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

async function projectOf(desk: Desk, request: ScriptRequest, seconds: number): Promise<string> {
  const title = request.title.trim();
  const own = await desk.get(PrismaService).productionProject.findFirst({
    where: { ownerId: desk.actor.userId, title, status: { notIn: ['ARCHIVED', 'COMPLETED'] } },
    select: { id: true },
    orderBy: { createdAt: 'desc' },
  });
  if (own) return own.id;
  const { id } = await desk.do(
    routes.studio.createProject,
    {
      title,
      originalLanguageCode: request.languageCode,
      ...(request.logline ? { logline: request.logline } : {}),
      targetEpisodeDurationSec: Math.max(seconds, 10),
    },
    (actor, body) => desk.get(StoryProjectsService).create(actor, body),
  );
  return id;
}

async function episodeOf(
  desk: Desk,
  projectId: string,
  { episodeNumber, episodeTitle }: ScriptRequest,
): Promise<string> {
  const project = await desk.get(PrismaService).productionProject.findUniqueOrThrow({
    where: { id: projectId },
    select: { seriesId: true },
  });
  const known = project.seriesId
    ? await desk.get(PrismaService).episode.findFirst({
        where: {
          seriesId: project.seriesId,
          kind: 'EPISODE',
          seasonNumber: 1,
          episodeNumber,
          deletedAt: null,
        },
        select: { id: true },
      })
    : null;
  if (known) return known.id;
  const { items } = await desk.do(
    routes.studio.createEpisodes,
    { episodes: [{ episodeNumber, ...(episodeTitle ? { title: episodeTitle } : {}) }] },
    (actor, body) => desk.get(StoryEpisodesService).create(actor, projectId, body),
  );
  return items[0]!.id;
}
