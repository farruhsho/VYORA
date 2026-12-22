import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { TestApp, type SignedIn } from '../harness';
import { ContextService } from '../../src/kernel/context/request-context';
import type { DomainEvents } from '../../src/kernel/events/domain-events';
import { OnDomainEvent } from '../../src/kernel/events/outbox.service';
import { SettingsService } from '../../src/kernel/settings/settings.service';
import { CatalogModule } from '../../src/modules/catalog/catalog.module';
import { MediaModule } from '../../src/modules/media/media.module';
import { RightsModule } from '../../src/modules/rights/rights.module';
import { GatesService } from '../../src/modules/studio-core/gates.service';
import { ProjectsService } from '../../src/modules/studio-core/projects.service';
import { StudioCoreModule } from '../../src/modules/studio-core/studio-core.module';
import { StoryGatesService } from '../../src/modules/studio/story/story-gates.service';
import {
  ArtifactDependants,
  ArtifactSources,
  type ArtifactRef,
  type GateCommand,
} from '../../src/modules/studio-core/studio-core.types';

const sha = (text: string = randomUUID()) => createHash('sha256').update(text).digest('hex');

/** Stands in for the studio modules of a later wave: scripts with a version, and storyboards made from them. */
@Injectable()
class Scripts implements OnModuleInit {
  readonly versions = new Map<string, { hash: string; makerIds: string[]; version: number }>();
  readonly storyboards = new Map<string, ArtifactRef>();
  readonly reported: string[] = [];

  constructor(
    private readonly sources: ArtifactSources,
    private readonly dependants: ArtifactDependants,
  ) {}

  @OnDomainEvent('artifact.stale', { id: 'test.stale' })
  onStale({ artifact }: DomainEvents['artifact.stale']): Promise<void> {
    this.reported.push(artifact.id);
    return Promise.resolve();
  }

  onModuleInit(): void {
    this.sources.register('SCRIPT_VERSION', {
      current: (_tx, { id }) => Promise.resolve(this.versions.get(id) ?? null),
    });
    this.sources.register('STORYBOARD', {
      current: (_tx, { id }) => {
        const found = [...this.storyboards.values()].find((storyboard) => storyboard.id === id);
        return Promise.resolve(found ? { hash: found.hash, makerIds: [] } : null);
      },
    });
    this.dependants.register('storyboards', {
      markStale: (_tx, changed) => {
        const storyboard = this.storyboards.get(changed.id);
        return Promise.resolve(storyboard ? [storyboard] : []);
      },
    });
  }
}
@Module({ imports: [StudioCoreModule], providers: [Scripts] })
class ScriptsModule {}

let app: TestApp;
let owner: SignedIn;
let creator: SignedIn;
let scripts: Scripts;
let gates: GatesService;
beforeAll(async () => {
  app = await TestApp.start({
    imports: [MediaModule, RightsModule, CatalogModule, StudioCoreModule, ScriptsModule],
    // The story module of the app registers the real SCRIPT_VERSION and SCENE sources; this spec tests the gates
    // against its own fake sources, so the real registration is left out here.
    override: (builder) =>
      builder.overrideProvider(StoryGatesService).useValue({ onModuleInit: () => undefined }),
  });
  owner = await app.make.staff('owner');
  creator = await app.make.staff('creator');
  scripts = app.get(Scripts);
  gates = app.get(GatesService);
});
afterAll(() => app.close());

const newProject = (ownerId = creator.user.id) =>
  app.prisma.productionProject.create({
    data: { title: 'The lighthouse', originalLanguageCode: 'en-US', ownerId },
  });
/** A script that the creator wrote. */
const newScript = async (projectId?: string): Promise<ArtifactRef> => {
  const artifact: ArtifactRef = {
    type: 'SCRIPT_VERSION',
    id: randomUUID(),
    hash: sha(),
    projectId: projectId ?? (await newProject()).id,
    episodeId: null,
    languageCode: null,
  };
  scripts.versions.set(artifact.id, { hash: artifact.hash, makerIds: [creator.user.id], version: 3 });
  return artifact;
};
const decide = (by: SignedIn, artifact: ArtifactRef, command: Partial<GateCommand> = {}) =>
  app.asPerson(by, () =>
    app.prisma.inTransaction((tx) =>
      gates.decide(tx, {
        gate: 'G1_SCRIPT',
        artifact,
        decision: 'APPROVED',
        comment: null,
        actor: app.get(ContextService).user(),
        ...command,
      }),
    ),
  );
const changed = (artifact: ArtifactRef) =>
  app.asSystem(() => app.prisma.inTransaction((tx) => gates.artifactChanged(tx, artifact)));

describe('a decision', () => {
  it('counts for the exact version that the reviewer saw', async () => {
    const script = await newScript();
    await expect(gates.require(null, 'G1_SCRIPT', script)).rejects.toMatchObject({
      code: 'GATE_NOT_PASSED',
      details: { gate: 'G1_SCRIPT' },
    });
    await decide(owner, script);
    await expect(gates.require(null, 'G1_SCRIPT', script)).resolves.toBeUndefined();
    expect(await gates.isApproved(null, 'G3_STORYBOARD', script)).toBe(false);
    expect(await gates.isApproved(null, 'G1_SCRIPT', { ...script, hash: sha() })).toBe(false);

    // Somebody saved a new version while the reviewer was reading the old one.
    scripts.versions.set(script.id, { hash: sha(), makerIds: [creator.user.id], version: 4 });
    await expect(decide(owner, script)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { currentVersion: 4 },
    });
    await expect(decide(owner, { ...script, id: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('is replaced by the next one and stays in the history', async () => {
    const script = await newScript();
    await decide(owner, script);
    await decide(owner, script, { decision: 'CHANGES_REQUESTED', comment: 'The second act has no turn' });
    expect(await gates.isApproved(null, 'G1_SCRIPT', script)).toBe(false);
    await decide(owner, script);
    expect(await gates.isApproved(null, 'G1_SCRIPT', script)).toBe(true);
    const rows = await app.prisma.gateApproval.findMany({
      where: { artifactId: script.id },
      orderBy: { id: 'asc' },
    });
    expect(rows.map(({ decision, invalidatedAt }) => [decision, invalidatedAt === null])).toEqual([
      ['APPROVED', false],
      ['CHANGES_REQUESTED', true],
      ['APPROVED', true],
    ]);
    const entries = await app.prisma.auditLog.findMany({
      where: { action: 'studio.gate.decide', entityId: { in: rows.map(({ id }) => id) } },
    });
    expect(entries).toHaveLength(3);
  });

  it('about the own work is refused, unless the platform allows and marks it', async () => {
    const script = await newScript();
    await expect(decide(creator, script)).rejects.toMatchObject({ code: 'SELF_APPROVAL_FORBIDDEN' });
    // Sending the own work back harms nobody.
    await decide(creator, script, { decision: 'CHANGES_REQUESTED', comment: 'I will write it again' });

    const settings = app.get(SettingsService);
    const reason = { reasonCode: 'TEST' as const, reasonText: 'One person does everything here' };
    const allow = (value: boolean) =>
      app.asPerson(owner, () =>
        app.prisma.inTransaction((tx) => settings.set(tx, 'studio.allow_self_approval', value, reason)),
      );
    await allow(true);
    await decide(creator, script);
    await allow(false);
    const { id } = await app.prisma.gateApproval.findFirstOrThrow({
      where: { artifactId: script.id, decision: 'APPROVED' },
    });
    expect(await app.prisma.auditLog.findFirstOrThrow({ where: { entityId: id } })).toMatchObject({
      flagged: true,
    });
  });
});

describe('a changed artifact', () => {
  it('voids its approvals, marks the finished work as stale and goes on with what was made from it', async () => {
    const { id: projectId } = await newProject();
    const script = await newScript(projectId);
    const storyboard: ArtifactRef = { ...script, type: 'STORYBOARD', id: randomUUID(), hash: sha() };
    scripts.storyboards.set(script.id, storyboard);
    const untouched = await newScript(projectId);
    await decide(owner, script);
    await decide(owner, storyboard, { gate: 'G3_STORYBOARD' });
    await decide(owner, untouched);

    const run = (stage: 'STORYBOARD' | 'VIDEO_GENERATION' | 'SHOT_PROMPTS', input: ArtifactRef) =>
      app.prisma.productionStageRun.create({
        data: {
          projectId,
          stage,
          subjectKey: randomUUID(),
          state: 'SUCCEEDED',
          inputHashes: { input: input.hash },
          startedAt: app.clock.now(),
          finishedAt: app.clock.now(),
        },
      });
    const drawn = await run('STORYBOARD', script);
    const shot = await run('VIDEO_GENERATION', storyboard);
    const other = await run('SHOT_PROMPTS', untouched);

    await changed(script);
    expect(await gates.isApproved(null, 'G1_SCRIPT', script)).toBe(false);
    expect(await gates.isApproved(null, 'G3_STORYBOARD', storyboard)).toBe(false);
    expect(await gates.isApproved(null, 'G1_SCRIPT', untouched)).toBe(true);
    const states = await app.prisma.productionStageRun.findMany({ where: { projectId } });
    const stateOf = (id: string) => states.find((row) => row.id === id)!.state;
    expect([drawn, shot, other].map(({ id }) => stateOf(id))).toEqual(['STALE', 'STALE', 'SUCCEEDED']);
    await app.jobs.drain(['events.handle']);
    expect([...scripts.reported].sort()).toEqual([script.id, storyboard.id].sort());
  });

  it('ends when two artifacts depend on each other', async () => {
    const script = await newScript();
    const storyboard: ArtifactRef = { ...script, type: 'STORYBOARD', id: randomUUID(), hash: sha() };
    scripts.storyboards.set(script.id, storyboard);
    scripts.storyboards.set(storyboard.id, script);
    await decide(owner, script);
    await changed(script);
    expect(await gates.isApproved(null, 'G1_SCRIPT', script)).toBe(false);
  });
});

describe('projects', () => {
  it('exist only for the people who work on them', async () => {
    const projects = app.get(ProjectsService);
    const { id } = await newProject();
    const colleague = await app.make.staff('creator');
    const open = (by: SignedIn) =>
      app.asPerson(by, () =>
        projects.requireProject(app.get(ContextService).user(), id, 'studio.project.read'),
      );
    expect(await open(creator)).toMatchObject({ id, ownerId: creator.user.id });
    expect(await open(owner)).toMatchObject({ id });
    await expect(open(colleague)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await app.prisma.projectMember.create({
      data: { projectId: id, userId: colleague.user.id, role: 'WRITER' },
    });
    expect(await open(colleague)).toMatchObject({ id });
    expect(await projects.memberProjectIds(colleague.user.id)).toEqual([id]);
    // A person without the permission learns nothing from the membership.
    const manager = await app.make.staff('content_manager');
    await expect(open(manager)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('are found by their episodes, and an upload has none', async () => {
    const projects = app.get(ProjectsService);
    const title = async () => {
      const series = await app.prisma.series.create({
        data: {
          slug: `title-${randomUUID()}`,
          originalLanguageCode: 'en-US',
          ownerUserId: creator.user.id,
          freeEpisodeCount: 10,
        },
      });
      const season = await app.prisma.season.create({ data: { seriesId: series.id, seasonNumber: 1 } });
      const episode = await app.prisma.episode.create({
        data: {
          seriesId: series.id,
          seasonId: season.id,
          seasonNumber: 1,
          episodeNumber: 1,
          originalLanguageCode: 'en-US',
        },
      });
      return { seriesId: series.id, episodeId: episode.id };
    };
    const [made, uploaded] = [await title(), await title()];
    const { id } = await newProject();
    await app.prisma.productionProject.update({ where: { id }, data: { seriesId: made.seriesId } });
    expect(await projects.ofEpisode(made.episodeId)).toMatchObject({ id });
    expect(await projects.ofEpisode(uploaded.episodeId)).toBeNull();
  });
});
