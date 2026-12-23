/**
 * Character Bible, identity versions and lock, references, consistency checks, voices.
 * Schemas for routes/characters.routes.ts. Name prefixes: Character*, Identity*, Voice*. Conventions: README.md.
 *
 * Life of a look (brief 4): candidates -> DRAFT version -> CANDIDATE (submitted) -> APPROVED (gate G2) -> LOCKED. One
 * LOCKED version per character feeds every generation. It never changes: a new look is a new version with a reason.
 * A similarity score is evidence, not proof. Screens never say "identical" or "guaranteed".
 */
import { z } from 'zod';
import { AI_SPEND_SHAPE, AiStaffRefSchema, GenerationSettingsSchema } from './ai';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  pageQuery,
  queryBoolean,
  queryList,
  sortBy,
  text,
} from './common';
import {
  ArtifactStatusSchema,
  CharacterRoleSchema,
  IdentityCheckMethodSchema,
  IdentityStateSchema,
  QcResultSchema,
  ReferenceKindSchema,
  RightsConsentStatusSchema,
  VoiceOriginSchema,
  VoiceProfileStatusSchema,
} from './generated/enums';
import { MediaAssetSummarySchema } from './media';

// ---- identity profile --------------------------------------------------------------------------

const trait = () => text(1, 500).optional();

/** `character_identity_versions.profile`: what stays the same in every scene, light, outfit and language (brief 4). */
export const IdentityProfileSchema = z.strictObject({
  /** What makes the character recognizable at a glance. */
  visualSignature: trait(),
  faceShape: trait(),
  facialFeatures: trait(),
  eyeColor: text(1, 64).optional(),
  eyeShape: text(1, 120).optional(),
  hairColor: text(1, 64).optional(),
  hairTexture: text(1, 120).optional(),
  /** Usual style. Scene-specific hair belongs to the continuity state. */
  hairstyle: trait(),
  skin: trait(),
  /** Scars, moles, freckles. At most 20. */
  distinctiveDetails: z.array(text(1, 200)).max(20).default([]),
  build: trait(),
  proportions: trait(),
  posture: trait(),
  makeup: trait(),
  accent: text(1, 200).optional(),
  mannerisms: z.array(text(1, 200)).max(20).default([]),
});
export type IdentityProfile = z.infer<typeof IdentityProfileSchema>;

/** Reference kinds that describe a person. */
export const CharacterReferenceKindSchema = ReferenceKindSchema.exclude([
  'LOCATION',
  'PROP',
  'FIRST_FRAME',
  'LAST_FRAME',
]);

/** Primary references a version needs before it can be approved (brief 4; checked by the database). */
export const IDENTITY_REQUIRED_REFERENCES = {
  LEAD: ['FACE_FRONT', 'FACE_THREE_QUARTER', 'FACE_PROFILE', 'FULL_BODY'],
  OTHER: ['FACE_FRONT'],
} as const;

export const CharacterReferenceSchema = z.object({
  id: IdSchema,
  characterId: IdSchema,
  identityVersionId: IdSchema.nullable(),
  outfitId: IdSchema.nullable(),
  kind: ReferenceKindSchema,
  label: z.string().nullable(),
  sortOrder: z.int(),
  /** The canonical reference of its kind. */
  isPrimary: z.boolean(),
  source: z.enum(['GENERATED', 'UPLOADED']),
  generationJobId: IdSchema.nullable(),
  rejectedAt: IsoDateTimeSchema.nullable(),
  asset: MediaAssetSummarySchema,
  createdAt: IsoDateTimeSchema,
});
export type CharacterReference = z.infer<typeof CharacterReferenceSchema>;

export const ListCharacterReferencesQuerySchema = pageQuery({
  kind: queryList(ReferenceKindSchema).optional(),
  identityVersionId: IdSchema.optional(),
  outfitId: IdSchema.optional(),
  includeRejected: queryBoolean().optional(),
});
export const AddCharacterReferenceRequestSchema = z.strictObject({
  /** A READY image of this project. Its rights record was given at upload. */
  assetId: IdSchema,
  kind: CharacterReferenceKindSchema,
  label: text(1, 120).optional(),
  identityVersionId: IdSchema.optional(),
  outfitId: IdSchema.optional(),
  isPrimary: z.boolean().default(false),
});
export const UpdateCharacterReferenceRequestSchema = z
  .strictObject({
    kind: CharacterReferenceKindSchema,
    label: text(1, 120).nullable(),
    sortOrder: z.int().min(0).max(1000),
    isPrimary: z.boolean(),
    rejected: z.boolean(),
  })
  .partial();

/** Fill the missing slots of a version's reference sheet, with its selected concept as the reference. */
export const GenerateCharacterReferencesRequestSchema = z.strictObject({
  identityVersionId: IdSchema,
  kinds: z
    .array(CharacterReferenceKindSchema.exclude(['VOICE_SAMPLE']))
    .min(1)
    .max(10),
  outfitId: IdSchema.optional(),
  /** Expressions, lighting or angle to vary, for example "laughing, low key light". */
  instruction: text(1, 2000).optional(),
  modelId: IdSchema.optional(),
  settings: GenerationSettingsSchema.optional(),
  ...AI_SPEND_SHAPE,
});

// ---- outfits -----------------------------------------------------------------------------------

const CharacterAccessorySchema = z.strictObject({ name: text(1, 120), note: text(1, 500).optional() });

export const CharacterOutfitSchema = z.object({
  id: IdSchema,
  characterId: IdSchema,
  name: z.string(),
  description: z.string(),
  accessories: z.array(z.object({ name: z.string(), note: z.string().optional() })),
  hairstyle: z.string().nullable(),
  status: ArtifactStatusSchema,
  isDefault: z.boolean(),
  references: z.array(CharacterReferenceSchema),
  approvedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type CharacterOutfit = z.infer<typeof CharacterOutfitSchema>;

const CHARACTER_OUTFIT_SHAPE = {
  name: text(1, 120),
  description: text(1, 4000),
  accessories: z.array(CharacterAccessorySchema).max(30),
  hairstyle: text(1, 500).nullable(),
  isDefault: z.boolean(),
} as const;
export const CreateCharacterOutfitRequestSchema = z.strictObject({
  ...CHARACTER_OUTFIT_SHAPE,
  accessories: CHARACTER_OUTFIT_SHAPE.accessories.default([]),
  hairstyle: text(1, 500).optional(),
  isDefault: z.boolean().default(false),
});
export const UpdateCharacterOutfitRequestSchema = z.strictObject(CHARACTER_OUTFIT_SHAPE).partial();

// ---- identity versions -------------------------------------------------------------------------

export const IdentityVersionSummarySchema = z.object({
  id: IdSchema,
  characterId: IdSchema,
  version: z.int().min(1),
  state: IdentityStateSchema,
  ageYears: z.int().nullable(),
  portrait: MediaAssetSummarySchema.nullable(),
  changeReason: z.string().nullable(),
  /** Scenes generated with this version. */
  sceneCount: z.int(),
  createdBy: AiStaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  approvedBy: AiStaffRefSchema.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  lockedBy: AiStaffRefSchema.nullable(),
  lockedAt: IsoDateTimeSchema.nullable(),
  supersededAt: IsoDateTimeSchema.nullable(),
  supersedeReason: z.string().nullable(),
});
export const IdentityVersionSchema = IdentityVersionSummarySchema.extend({
  /** Sensual or adult-romance styling. Only possible from age 18 (BR-1332, no override). */
  allowsSensualStyling: z.boolean(),
  heightCm: z.int().nullable(),
  profile: IdentityProfileSchema,
  /** Inserted into every prompt that shows the character. */
  visualDescription: z.string().nullable(),
  negativePrompt: z.string().nullable(),
  sheet: MediaAssetSummarySchema.nullable(),
  references: z.array(CharacterReferenceSchema),
  basedOnVersionId: IdSchema.nullable(),
  sourceScriptVersionId: IdSchema.nullable(),
  supersededByVersionId: IdSchema.nullable(),
  /** Why it cannot be submitted or approved yet. Empty = ready. */
  missing: z.array(
    z.object({
      kind: z.enum(['REFERENCE', 'AGE', 'VISUAL_DESCRIPTION', 'CHANGE_REASON', 'LIKENESS_RELEASE']),
      referenceKind: ReferenceKindSchema.nullable(),
      message: z.string(),
    }),
  ),
});
export type IdentityVersion = z.infer<typeof IdentityVersionSchema>;

const IDENTITY_FIELDS = {
  ageYears: z.int().min(0).max(120).nullable(),
  allowsSensualStyling: z.boolean(),
  heightCm: z.int().min(30).max(300).nullable(),
  profile: IdentityProfileSchema,
  visualDescription: text(1, 8000).nullable(),
  negativePrompt: text(1, 4000).nullable(),
} as const;

/** A new draft. With `basedOnVersionId` it copies that version, which is also how an old design is restored. */
export const CreateIdentityVersionRequestSchema = z
  .strictObject({
    basedOnVersionId: IdSchema.optional(),
    /** Required when a version exists already. */
    changeReason: text(10, 1000).optional(),
    /** The screenplay version that changes the look. */
    sourceScriptVersionId: IdSchema.optional(),
    fields: z.strictObject(IDENTITY_FIELDS).partial().optional(),
  })
  .refine((v) => v.basedOnVersionId === undefined || v.changeReason !== undefined, {
    path: ['changeReason'],
    error: 'Say why the look changes',
  });
/** Only DRAFT and CANDIDATE versions can be edited. An edit of a CANDIDATE moves it back to DRAFT. */
export const UpdateIdentityVersionRequestSchema = z.strictObject(IDENTITY_FIELDS).partial();

/** Gate G2. The approval binds to the exact profile and reference set. */
export const DecideIdentityVersionRequestSchema = z
  .strictObject({
    decision: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'REJECTED']),
    comment: text(1, 4000).optional(),
  })
  .refine((d) => d.decision === 'APPROVED' || d.comment !== undefined, {
    path: ['comment'],
    error: 'Say what must change',
  });

export const LockIdentityVersionRequestSchema = z.strictObject({
  /** Required when another version is locked now. */
  supersedeReason: text(10, 1000).optional(),
});

/** Scenes that become STALE when this version is locked. Nothing is regenerated by itself (BR-1003). */
export const IdentityImpactSchema = z.object({
  currentLockedVersionId: IdSchema.nullable(),
  staleScenes: z.array(
    z.object({ sceneId: IdSchema, episodeId: IdSchema, label: z.string(), isPublished: z.boolean() }),
  ),
});
export type IdentityImpact = z.infer<typeof IdentityImpactSchema>;
export const IdentityLockResultSchema = z.object({
  version: IdentityVersionSchema,
  impact: IdentityImpactSchema,
});

export const CompareIdentityVersionsQuerySchema = z.object({ a: IdSchema, b: IdSchema });
/** `score` is null while no method is configured ("not measured"); `threshold` is null until calibration (UR-02). */
export const IdentitySimilaritySchema = z.object({
  kind: ReferenceKindSchema,
  method: IdentityCheckMethodSchema.nullable(),
  measuredBy: z.string().nullable(),
  score: z.number().nullable(),
  threshold: z.number().nullable(),
});
export const IdentityComparisonSchema = z.object({
  a: IdentityVersionSchema,
  b: IdentityVersionSchema,
  /** Text differences of the profile, voice and settings, so the comparison is not only visual. */
  differences: z.array(z.object({ field: z.string(), a: z.string().nullable(), b: z.string().nullable() })),
  similarity: z.array(IdentitySimilaritySchema),
});
export type IdentityComparison = z.infer<typeof IdentityComparisonSchema>;

// ---- appearance candidates ---------------------------------------------------------------------

/** Original beauty styles of brief 4. A starting point for the prompt, not a property of the character. */
export const CharacterStyleSchema = z.enum([
  'ELEGANT',
  'GLAMOROUS',
  'ROMANTIC',
  'FASHION_MODEL',
  'MYSTERIOUS',
  'CONFIDENT',
  'NATURAL',
  'MODERN_URBAN',
  'HISTORICAL',
  'FANTASY',
  'ATHLETIC',
  'SOPHISTICATED',
]);

export const GenerateCharacterCandidatesRequestSchema = z.strictObject({
  count: z.int().min(4).max(8).default(4),
  styles: z.array(CharacterStyleSchema).max(4).default([]),
  instruction: text(1, 2000).optional(),
  modelId: IdSchema.optional(),
  settings: GenerationSettingsSchema.optional(),
  ...AI_SPEND_SHAPE,
});
export const CharacterCandidateSchema = z.object({
  /** Id of the generation result. */
  id: IdSchema,
  characterId: IdSchema,
  generationJobId: IdSchema,
  asset: MediaAssetSummarySchema,
  prompt: z.string().nullable(),
  state: z.enum(['NEW', 'SHORTLISTED', 'SELECTED', 'REJECTED']),
  note: z.string().nullable(),
  /** Other characters of the series this face resembles. */
  similarCharacters: z.array(
    z.object({ characterId: IdSchema, name: z.string(), score: z.number().nullable() }),
  ),
  createdAt: IsoDateTimeSchema,
});
export type CharacterCandidate = z.infer<typeof CharacterCandidateSchema>;
export const ListCharacterCandidatesQuerySchema = pageQuery({
  state: queryList(CharacterCandidateSchema.shape.state).optional(),
  generationJobId: IdSchema.optional(),
});
export const DecideCharacterCandidateRequestSchema = z.strictObject({
  decision: z.enum(['SHORTLIST', 'SELECT', 'REJECT']),
  note: text(1, 1000).optional(),
});
export const CharacterCandidateDecisionSchema = z.object({
  candidate: CharacterCandidateSchema,
  /** The draft created by SELECT. */
  identityVersion: IdentityVersionSchema.nullable(),
});

// ---- voices ------------------------------------------------------------------------------------

export const VoicePronunciationSchema = z.strictObject({ term: text(1, 120), spoken: text(1, 200) });
/** How this character speaks in this language, on top of the voice itself (brief 4). */
export const VoiceDeliverySchema = z
  .strictObject({
    pitch: text(1, 120),
    tone: text(1, 200),
    rhythm: text(1, 200),
    accent: text(1, 200),
    emotionalDelivery: text(1, 500),
    providerSettings: GenerationSettingsSchema.pick({ speed: true, stability: true }),
  })
  .partial();

export const VoiceProfileSchema = z.object({
  id: IdSchema,
  /** Null = available to every project. */
  projectId: IdSchema.nullable(),
  name: z.string(),
  origin: VoiceOriginSchema,
  providerName: z.string(),
  languageCodes: z.array(LanguageCodeSchema),
  consentId: IdSchema.nullable(),
  licenseRef: z.string().nullable(),
  status: VoiceProfileStatusSchema,
  sample: MediaAssetSummarySchema.nullable(),
  /** Characters of the caller's projects that use it. Two in one series is a warning (brief 13.2). */
  usedBy: z.array(z.object({ characterId: IdSchema, name: z.string() })),
  createdAt: IsoDateTimeSchema,
});
export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export const ListVoiceProfilesQuerySchema = pageQuery({
  projectId: IdSchema.optional(),
  languageCode: LanguageCodeSchema.optional(),
  origin: queryList(VoiceOriginSchema).optional(),
  status: queryList(VoiceProfileStatusSchema).optional(),
  q: text(1, 100).optional(),
  sort: sortBy(['name', 'createdAt'], 'name'),
});

/** Register a voice that exists at the provider. A licensed voice needs its licence, a recorded actor needs a consent. */
export const CreateVoiceProfileRequestSchema = z.discriminatedUnion('origin', [
  z.strictObject({
    origin: z.literal('LIBRARY_LICENSED'),
    projectId: IdSchema.optional(),
    name: text(1, 120),
    providerId: IdSchema,
    providerVoiceId: text(1, 255),
    languageCodes: z.array(LanguageCodeSchema).min(1).max(100),
    licenseRef: text(1, 200),
    sampleAssetId: IdSchema.optional(),
  }),
  z.strictObject({
    origin: z.literal('RECORDED_ACTOR'),
    projectId: IdSchema.optional(),
    name: text(1, 120),
    providerId: IdSchema,
    providerVoiceId: text(1, 255),
    languageCodes: z.array(LanguageCodeSchema).min(1).max(100),
    consentId: IdSchema,
    licenseRef: text(1, 200).optional(),
    sampleAssetId: IdSchema.optional(),
  }),
]);
export const UpdateVoiceProfileRequestSchema = z
  .strictObject({
    name: text(1, 120),
    languageCodes: z.array(LanguageCodeSchema).min(1).max(100),
    licenseRef: text(1, 200).nullable(),
    sampleAssetId: IdSchema.nullable(),
    /** REVOKED stops new generations at once; published audio is flagged for review (BR-1335). */
    status: VoiceProfileStatusSchema.extract(['ACTIVE', 'REVOKED', 'ARCHIVED']),
  })
  .partial();

/** Make a new voice: designed from a description, or cloned from a person with an active consent record. */
export const GenerateVoiceRequestSchema = z.discriminatedUnion('origin', [
  z.strictObject({
    origin: z.literal('DESIGNED'),
    projectId: IdSchema,
    name: text(1, 120),
    description: text(20, 2000),
    languageCodes: z.array(LanguageCodeSchema).min(1).max(20),
    modelId: IdSchema.optional(),
    ...AI_SPEND_SHAPE,
  }),
  z.strictObject({
    origin: z.enum(['INSTANT_CLONE', 'PROFESSIONAL_CLONE']),
    projectId: IdSchema,
    name: text(1, 120),
    /** Its scope must cover the project and every language (BR-1109, BR-1335). */
    consentId: IdSchema,
    sampleAssetIds: z.array(IdSchema).min(1).max(20),
    languageCodes: z.array(LanguageCodeSchema).min(1).max(20),
    modelId: IdSchema.optional(),
    ...AI_SPEND_SHAPE,
  }),
]);
/** Ask for a consent record that does not exist yet. The owner creates it with the signed document. */
export const RequestVoiceConsentRequestSchema = z.strictObject({
  projectId: IdSchema,
  languageCodes: z.array(LanguageCodeSchema).min(1).max(100),
  message: text(20, 2000),
});

export const AuditionVoiceRequestSchema = z.strictObject({
  voiceProfileId: IdSchema,
  languageCode: LanguageCodeSchema,
  text: text(1, 300),
  delivery: VoiceDeliverySchema.optional(),
  pronunciation: z.array(VoicePronunciationSchema).max(50).optional(),
  ...AI_SPEND_SHAPE,
});

export const CharacterVoiceSchema = z.object({
  id: IdSchema,
  characterId: IdSchema,
  languageCode: LanguageCodeSchema,
  version: z.int().min(1),
  voice: VoiceProfileSchema.omit({ usedBy: true }),
  delivery: VoiceDeliverySchema,
  pronunciation: z.array(VoicePronunciationSchema),
  approvedBy: AiStaffRefSchema.nullable(),
  /** Null = draft. The approved, not superseded row is the voice in use. */
  approvedAt: IsoDateTimeSchema.nullable(),
  supersededAt: IsoDateTimeSchema.nullable(),
  supersedeReason: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type CharacterVoice = z.infer<typeof CharacterVoiceSchema>;

export const CharacterVoiceParamsSchema = z.object({
  characterId: IdSchema,
  languageCode: LanguageCodeSchema,
});
/** Always creates a new draft version. The voice in use stays until the draft is approved. */
export const SetCharacterVoiceRequestSchema = z.strictObject({
  voiceProfileId: IdSchema,
  delivery: VoiceDeliverySchema.default({}),
  pronunciation: z.array(VoicePronunciationSchema).max(200).default([]),
});
/** Gate G2 for one language. */
export const DecideCharacterVoiceRequestSchema = z
  .strictObject({
    decision: z.enum(['APPROVED', 'REJECTED']),
    comment: text(1, 4000).optional(),
    /** Required when an approved voice exists in this language. */
    supersedeReason: text(10, 500).optional(),
  })
  .refine((d) => d.decision === 'APPROVED' || d.comment !== undefined, {
    path: ['comment'],
    error: 'Say what must change',
  });

/** Matrix characters x languages (S14). */
export const VoiceCastingSchema = z.object({
  languages: z.array(LanguageCodeSchema),
  characters: z.array(
    z.object({
      characterId: IdSchema,
      name: z.string(),
      role: CharacterRoleSchema,
      cells: z.array(
        z.object({
          languageCode: LanguageCodeSchema,
          current: CharacterVoiceSchema.nullable(),
          draft: CharacterVoiceSchema.nullable(),
          problems: z.array(
            z.enum([
              'NO_VOICE',
              'NOT_APPROVED',
              'CONSENT_REVOKED',
              'CONSENT_SCOPE_MISSING',
              'LANGUAGE_NOT_SUPPORTED',
              'VOICE_SHARED',
            ]),
          ),
        }),
      ),
    }),
  ),
});
export type VoiceCasting = z.infer<typeof VoiceCastingSchema>;

/** A consent record as producers see it. Contact data and the document stay in the rights records of the admin panel. */
export const VoiceConsentSummarySchema = z.object({
  id: IdSchema,
  personName: z.string(),
  status: RightsConsentStatusSchema,
  scopeAllProjects: z.boolean(),
  scopeProjectIds: z.array(IdSchema),
  scopeLanguages: z.array(LanguageCodeSchema),
  allowsCloning: z.boolean(),
  allowsTranslation: z.boolean(),
  allowsLipSync: z.boolean(),
  termStart: IsoDateTimeSchema,
  termEnd: IsoDateTimeSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
});
export const ListVoiceConsentsQuerySchema = pageQuery({
  projectId: IdSchema.optional(),
  status: queryList(RightsConsentStatusSchema).optional(),
});
export const CharacterLikenessReleaseSchema = z.object({
  id: IdSchema,
  personName: z.string(),
  status: RightsConsentStatusSchema,
  scopeAllProjects: z.boolean(),
  scopeProjectIds: z.array(IdSchema),
  territories: z.array(CountryCodeSchema),
  termStart: IsoDateTimeSchema,
  termEnd: IsoDateTimeSchema.nullable(),
});

// ---- characters --------------------------------------------------------------------------------

export const CharacterSummarySchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  name: z.string(),
  slug: z.string(),
  role: CharacterRoleSchema,
  /** State of gate G2 for the whole character. */
  status: ArtifactStatusSchema,
  version: z.int(),
  /** Writer's brief: how the character looks. */
  description: z.string().nullable(),
  /** The main face picture; without one, the main picture of the next kind. */
  portrait: MediaAssetSummarySchema.nullable(),
  /** The main picture of each kind, faces first: what a card shows and what a prompt sends. */
  mainReferences: z.array(CharacterReferenceSchema),
  ageYears: z.int().nullable(),
  /** The canonical version. Null until one is locked: scenes with this character cannot be generated before. */
  lockedIdentity: z.object({ versionId: IdSchema, version: z.int() }).nullable(),
  approvedVoiceLanguages: z.array(LanguageCodeSchema),
  /** Languages of the project. */
  neededVoiceLanguages: z.array(LanguageCodeSchema),
  episodeCount: z.int(),
  openConsistencyIssues: z.int(),
  updatedAt: IsoDateTimeSchema,
});
export type CharacterSummary = z.infer<typeof CharacterSummarySchema>;

export const CharacterRelationshipSchema = z.object({
  id: IdSchema,
  fromId: IdSchema,
  toId: IdSchema,
  kind: z.string(),
  description: z.string().nullable(),
});
export const CharacterRelationshipListSchema = z.object({ items: z.array(CharacterRelationshipSchema) });

export const CharacterSchema = CharacterSummarySchema.extend({
  personality: z.string().nullable(),
  history: z.string().nullable(),
  isRealPerson: z.boolean(),
  likenessReleaseId: IdSchema.nullable(),
  outfits: z.array(CharacterOutfitSchema),
  voices: z.array(CharacterVoiceSchema),
  relationships: z.array(CharacterRelationshipSchema),
  createdAt: IsoDateTimeSchema,
});
export type Character = z.infer<typeof CharacterSchema>;

export const ListCharactersQuerySchema = pageQuery({
  role: queryList(CharacterRoleSchema).optional(),
  status: queryList(ArtifactStatusSchema).optional(),
  locked: queryBoolean().optional(),
  q: text(1, 100).optional(),
  sort: sortBy(['name', 'updatedAt', 'createdAt'], 'name'),
});

const CHARACTER_FIELDS = {
  name: text(1, 120),
  role: CharacterRoleSchema,
  description: text(1, 4000).nullable(),
  personality: text(1, 4000).nullable(),
  history: text(1, 8000).nullable(),
} as const;
export const CreateCharacterRequestSchema = z
  .strictObject({
    name: CHARACTER_FIELDS.name,
    role: CHARACTER_FIELDS.role,
    description: text(1, 4000).optional(),
    personality: text(1, 4000).optional(),
    history: text(1, 8000).optional(),
    /** Fictional age. It is stored in the first identity version and decides what styling is possible (BR-1332). */
    ageYears: z.int().min(0).max(120),
    isRealPerson: z.boolean().default(false),
    likenessReleaseId: IdSchema.optional(),
  })
  .refine((c) => !c.isRealPerson || c.likenessReleaseId !== undefined, {
    path: ['likenessReleaseId'],
    error: 'A real person needs a likeness release (BR-1331)',
  });
export type CreateCharacterRequest = z.infer<typeof CreateCharacterRequestSchema>;
/** Text about the character. An approved look changes only through identity versions. */
export const UpdateCharacterRequestSchema = z
  .strictObject({
    ...CHARACTER_FIELDS,
    /** Age of the first draft look. IDENTITY_LOCKED once a version is approved. */
    ageYears: z.int().min(0).max(120),
  })
  .partial();

export const SetCharacterRelationshipsRequestSchema = z.strictObject({
  relationships: z
    .array(z.strictObject({ toId: IdSchema, kind: text(1, 64), description: text(1, 1000).optional() }))
    .max(100),
});

export const CompareCharactersQuerySchema = z.object({ characterIds: queryList(IdSchema, 4) });
export const CharacterComparisonSchema = z.object({
  characters: z.array(
    z.object({ character: CharacterSummarySchema, references: z.array(CharacterReferenceSchema) }),
  ),
  /** How alike two characters look. High values mean viewers may confuse them. */
  pairs: z.array(
    z.object({ aId: IdSchema, bId: IdSchema, score: z.number().nullable(), tooSimilar: z.boolean() }),
  ),
});

// ---- extraction from scripts (brief 4, steps 1 to 4) -------------------------------------------

export const ExtractCharactersRequestSchema = z.strictObject({
  scriptVersionIds: z.array(IdSchema).min(1).max(20),
  ...AI_SPEND_SHAPE,
});
export const ListCharacterProposalsQuerySchema = z.object({ jobId: IdSchema });
export const CharacterProposalSchema = z.object({
  key: z.string(),
  name: z.string(),
  role: CharacterRoleSchema,
  ageYears: z.int().nullable(),
  /** True when the script leaves the age open. A person must decide before the character is created. */
  ageIsAmbiguous: z.boolean(),
  description: z.string().nullable(),
  personality: z.string().nullable(),
  mentions: z.array(z.object({ scriptVersionId: IdSchema, sceneNumber: z.int(), excerpt: z.string() })),
  /** An existing character that is probably the same person. */
  matchingCharacterId: IdSchema.nullable(),
});
export const CharacterProposalListSchema = z.object({ items: z.array(CharacterProposalSchema) });
export const ApplyCharacterProposalsRequestSchema = z.strictObject({
  jobId: IdSchema,
  items: z
    .array(
      z.discriminatedUnion('action', [
        z.strictObject({
          action: z.literal('CREATE'),
          key: text(1, 120),
          name: CHARACTER_FIELDS.name,
          role: CHARACTER_FIELDS.role,
          ageYears: z.int().min(0).max(120),
          description: text(1, 4000).optional(),
          personality: text(1, 4000).optional(),
        }),
        z.strictObject({ action: z.literal('LINK'), key: text(1, 120), characterId: IdSchema }),
        z.strictObject({ action: z.literal('IGNORE'), key: text(1, 120) }),
      ]),
    )
    .min(1)
    .max(60),
});
export const ApplyCharacterProposalsResultSchema = z.object({ created: z.array(CharacterSummarySchema) });

// ---- continuity per scene (UR-04) --------------------------------------------------------------

const ContinuityObjectInputSchema = z.strictObject({ name: text(1, 120), note: text(1, 500).optional() });

/** What may change between scenes while the identity stays. */
const CONTINUITY_FIELDS = {
  outfitId: IdSchema.nullable(),
  hair: text(1, 500).nullable(),
  injuries: text(1, 1000).nullable(),
  objects: z.array(ContinuityObjectInputSchema).max(30),
  emotionalState: text(1, 200).nullable(),
} as const;
export const SetCharacterContinuityRequestSchema = z.strictObject({
  ...CONTINUITY_FIELDS,
  /** What is different at the end of the scene. The next scene of the character starts from it. */
  exitState: z.strictObject(CONTINUITY_FIELDS).partial().nullable(),
  continuityNotes: text(1, 2000).nullable(),
});

export const CharacterContinuitySchema = z.object({
  sceneId: IdSchema,
  characterId: IdSchema,
  characterName: z.string(),
  characterVersion: z.int(),
  identityVersionId: IdSchema.nullable(),
  outfitId: IdSchema.nullable(),
  hair: z.string().nullable(),
  injuries: z.string().nullable(),
  objects: z.array(z.object({ name: z.string(), note: z.string().optional() })),
  emotionalState: z.string().nullable(),
  exitState: z
    .object({
      outfitId: IdSchema.nullable(),
      hair: z.string().nullable(),
      injuries: z.string().nullable(),
      objects: z.array(z.object({ name: z.string(), note: z.string().optional() })),
      emotionalState: z.string().nullable(),
    })
    .partial()
    .nullable(),
  continuityNotes: z.string().nullable(),
  /** The scene this state was carried over from. */
  previousSceneId: IdSchema.nullable(),
  /** Differences to that scene that no exit state explains. */
  warnings: z.array(z.object({ field: z.string(), message: z.string() })),
});
export type CharacterContinuity = z.infer<typeof CharacterContinuitySchema>;

export const ListCharacterScenesQuerySchema = pageQuery({ episodeId: IdSchema.optional() });
export const CharacterSceneSchema = z.object({
  sceneId: IdSchema,
  episodeId: IdSchema,
  episodeNumber: z.int(),
  sceneNumber: z.int(),
  heading: z.string().nullable(),
  thumbnailUrl: z.url().nullable(),
  /** True when the scene was made with an older identity or outfit (BR-1003). */
  isStale: z.boolean(),
  continuity: CharacterContinuitySchema,
});

// ---- consistency checks (UR-02) ----------------------------------------------------------------

export const IdentityDeviationSchema = z.object({
  attribute: z.string(),
  expected: z.string(),
  found: z.string(),
});
export const IdentityCheckSchema = z.object({
  id: IdSchema,
  characterId: IdSchema,
  identityVersionId: IdSchema,
  sceneId: IdSchema.nullable(),
  shotId: IdSchema.nullable(),
  generationResultId: IdSchema.nullable(),
  asset: MediaAssetSummarySchema,
  /** Frame of a clip that was checked. */
  frameMs: z.int().nullable(),
  /** The canonical reference it was compared with. */
  reference: MediaAssetSummarySchema.nullable(),
  method: IdentityCheckMethodSchema,
  /** Tool or model with its version. Null for a person. */
  measuredBy: z.string().nullable(),
  reviewer: AiStaffRefSchema.nullable(),
  /** Higher = more alike. Not proof of identity. */
  score: z.number().nullable(),
  threshold: z.number().nullable(),
  /** Null while the method has no calibrated threshold: the score is shown, a person decides. */
  verdict: QcResultSchema.nullable(),
  deviations: z.array(IdentityDeviationSchema),
  resolution: z
    .object({
      kind: z.enum(['REGENERATE', 'ACCEPT_DEVIATION', 'FALSE_POSITIVE']),
      note: z.string().nullable(),
      resolvedBy: AiStaffRefSchema.nullable(),
      resolvedAt: IsoDateTimeSchema,
    })
    .nullable(),
  createdAt: IsoDateTimeSchema,
});
export type IdentityCheck = z.infer<typeof IdentityCheckSchema>;

export const ListIdentityChecksQuerySchema = pageQuery({
  episodeId: IdSchema.optional(),
  sceneId: IdSchema.optional(),
  verdict: queryList(QcResultSchema).optional(),
  method: queryList(IdentityCheckMethodSchema).optional(),
  unresolved: queryBoolean().optional(),
  sort: sortBy(['createdAt', 'score'], '-createdAt'),
});

/** Compare takes with the canonical references. Give exactly one of the targets. */
export const RunIdentityChecksRequestSchema = z.strictObject({
  characterId: IdSchema,
  target: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('SCENES'), sceneIds: z.array(IdSchema).min(1).max(50) }),
    z.strictObject({ type: z.literal('SHOTS'), shotIds: z.array(IdSchema).min(1).max(50) }),
    z.strictObject({ type: z.literal('RESULT'), generationResultId: IdSchema }),
  ]),
  /** Default: every configured method. */
  methods: z
    .array(IdentityCheckMethodSchema.exclude(['HUMAN']))
    .min(1)
    .max(4)
    .optional(),
  ...AI_SPEND_SHAPE,
});
/** Verdict of a person, needed where no method is configured or calibrated. */
export const RecordIdentityCheckRequestSchema = z
  .strictObject({
    identityVersionId: IdSchema,
    generationResultId: IdSchema,
    frameMs: z.int().min(0).optional(),
    verdict: QcResultSchema,
    deviations: z
      .array(z.strictObject({ attribute: text(1, 64), expected: text(1, 300), found: text(1, 300) }))
      .max(30)
      .default([]),
  })
  .refine((c) => c.verdict === 'PASS' || c.deviations.length > 0, {
    path: ['deviations'],
    error: 'Name at least one deviation',
  });
/**
 * REGENERATE sends the shot back to the draft stage with the deviations as instructions. The new take is started, and
 * priced, by the shot route. The other two need a reason, for example "script: disguise in episode 9".
 */
export const ResolveIdentityCheckRequestSchema = z
  .strictObject({
    resolution: z.enum(['REGENERATE', 'ACCEPT_DEVIATION', 'FALSE_POSITIVE']),
    note: text(1, 1000).optional(),
  })
  .refine((r) => r.resolution === 'REGENERATE' || r.note !== undefined, {
    path: ['note'],
    error: 'A reason is required',
  });
