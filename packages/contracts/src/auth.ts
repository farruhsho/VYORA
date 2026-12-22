/**
 * Identity: guest sessions, registration, sign-in, tokens, recovery, two-step sign-in.
 * Reference file for the conventions in README.md. Routes: routes/auth.routes.ts.
 *
 * Token transport. The web app never sees a token: the API sets httpOnly cookies and returns `tokens: null`. Android and
 * iOS receive tokens in the body and send `Authorization: Bearer` and `X-Guest-Token`. The server decides by
 * X-Client-Platform, and it never puts tokens in the body of a request that was authenticated by a cookie or that
 * carries a browser Origin, so a script injected into the web app cannot ask for them.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  LanguageCodeSchema,
  TimeZoneSchema,
  text,
} from './common';
import { ClientPlatformSchema, ContentRatingSchema, LegalDocTypeSchema } from './generated/enums';

// ---- fields ------------------------------------------------------------------------------------

/** Compared case-insensitively by the server. */
export const EmailSchema = z.email().max(254);

/** Length only, no composition rules. The server also refuses common passwords (PASSWORD_REJECTED). */
export const PASSWORD_POLICY = { minLength: 10, maxLength: 128 } as const;
export const NewPasswordSchema = z.string().min(PASSWORD_POLICY.minLength).max(PASSWORD_POLICY.maxLength);
/** An existing password is never checked against the current policy. */
export const CurrentPasswordSchema = z.string().min(1).max(PASSWORD_POLICY.maxLength);

/** Single-use token from an emailed link. */
export const LinkTokenSchema = z.string().min(20).max(256);
/** Opaque ticket between two steps of one sign-in. It proves the first step and is valid for a few minutes. */
export const SignInTicketSchema = z.string().min(20).max(512);
export const TotpCodeSchema = z.string().regex(/^\d{6}$/);
export const RecoveryCodeSchema = z.string().trim().min(8).max(32);

/** Month of birth, `YYYY-MM` (V26). The server assumes the last day of the month, so nobody is taken for older. */
export const BirthMonthSchema = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/);

/** Path value of a sign-in provider; `OAuthProvider` in lower case. */
export const OAuthProviderParamSchema = z.enum(['google', 'apple']);

export const LegalVersionRefSchema = z.strictObject({
  docType: LegalDocTypeSchema,
  /** MAJOR.MINOR (BR-1410). */
  version: z
    .string()
    .max(16)
    .regex(/^\d+\.\d+$/),
});
export type LegalVersionRef = z.infer<typeof LegalVersionRefSchema>;

// ---- public configuration ----------------------------------------------------------------------

export const AuthConfigSchema = z.object({
  registrationOpen: z.boolean(),
  password: z.object({ minLength: z.int(), maxLength: z.int() }),
  /** Providers without credentials are AWAITING_CONFIGURATION and their button is hidden (D-007). */
  providers: z.array(
    z.object({
      provider: OAuthProviderParamSchema,
      status: z.enum(['AVAILABLE', 'AWAITING_CONFIGURATION', 'DISABLED']),
      clientId: z.string().nullable(),
      /**
       * The server revokes this provider's tokens when the account is deleted (Apple's REST revoke, App Review
       * 5.1.1(v)). Absent means no: the iOS app does not offer Sign in with Apple for new sign-ins until it is true.
       */
      tokenRevokedOnDeletion: z.boolean().optional(),
    }),
  ),
  /** Current versions to accept at registration. */
  requiredDocuments: z.array(LegalVersionRefSchema),
});
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

// ---- guest sessions ----------------------------------------------------------------------------

export const CreateGuestSessionRequestSchema = z.strictObject({
  uiLocale: LanguageCodeSchema.optional(),
  timeZone: TimeZoneSchema.optional(),
});
export type CreateGuestSessionRequest = z.infer<typeof CreateGuestSessionRequestSchema>;

export const GuestSessionSchema = z.object({
  id: IdSchema,
  /** Mobile only; null on the web. */
  token: z.string().nullable(),
  expiresAt: IsoDateTimeSchema,
  uiLocale: LanguageCodeSchema,
  contentLanguages: z.array(LanguageCodeSchema),
  countryCode: CountryCodeSchema.nullable(),
  maxRating: ContentRatingSchema,
  /** The consent dialog must be answered before an ad or a non-essential SDK loads (EEA, UK, CH). */
  cmpRequired: z.boolean(),
});
export type GuestSession = z.infer<typeof GuestSessionSchema>;

// ---- sessions ----------------------------------------------------------------------------------

export const SessionSummarySchema = z.object({
  id: IdSchema,
  platform: ClientPlatformSchema,
  deviceName: z.string().nullable(),
  /** Approximate, from the network address. */
  countryCode: CountryCodeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  lastSeenAt: IsoDateTimeSchema,
  isCurrent: z.boolean(),
});
export type SessionSummary = z.infer<typeof SessionSummarySchema>;

export const AuthSessionSchema = z.object({
  userId: IdSchema,
  sessionId: IdSchema,
  accessTokenExpiresAt: IsoDateTimeSchema,
  /** Mobile only; null on the web. */
  tokens: z
    .object({
      accessToken: z.string(),
      refreshToken: z.string(),
      refreshTokenExpiresAt: IsoDateTimeSchema,
    })
    .nullable(),
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;

/**
 * Result of every sign-in step. Suspended and pending-deletion accounts do get a session; GET /me shows the state and
 * only `allowRestricted` routes accept it (AUTH-008).
 */
export const SignInResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('AUTHENTICATED'), session: AuthSessionSchema }),
  /** Continue with POST /auth/mfa/challenge. */
  z.object({ status: z.literal('MFA_REQUIRED'), ticket: SignInTicketSchema, expiresAt: IsoDateTimeSchema }),
  /** Too many signed-in devices (BR-1420). Continue with POST /auth/device-limit. */
  z.object({
    status: z.literal('DEVICE_LIMIT'),
    ticket: SignInTicketSchema,
    expiresAt: IsoDateTimeSchema,
    sessions: z.array(SessionSummarySchema),
    /** The oldest session, preselected in the interface. */
    suggestedSessionId: IdSchema,
  }),
  /** First provider sign-in: age and terms are still missing, no account exists yet. Continue with POST /auth/oauth-registration. */
  z.object({
    status: z.literal('PROFILE_REQUIRED'),
    ticket: SignInTicketSchema,
    expiresAt: IsoDateTimeSchema,
    suggestedDisplayName: z.string().nullable(),
  }),
]);
export type SignInResult = z.infer<typeof SignInResultSchema>;

// ---- registration ------------------------------------------------------------------------------

const NEW_ACCOUNT_SHAPE = {
  birthMonth: BirthMonthSchema,
  /** Must cover `requiredDocuments` of the configuration (BR-1410). */
  acceptedDocuments: z.array(LegalVersionRefSchema).min(1).max(10),
  /** Separate and never preselected (J-04 step 4). */
  marketingEmailOptIn: z.boolean(),
  uiLocale: LanguageCodeSchema.optional(),
} as const;

export const RegisterRequestSchema = z.strictObject({
  email: EmailSchema,
  password: NewPasswordSchema,
  displayName: text(1, 50).optional(),
  ...NEW_ACCOUNT_SHAPE,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

/** CHECK_EMAIL = no session was opened. The email tells the owner of an existing account what to do (J-04 F1). */
export const RegisterResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('AUTHENTICATED'), session: AuthSessionSchema }),
  z.object({ status: z.literal('CHECK_EMAIL') }),
]);
export type RegisterResult = z.infer<typeof RegisterResultSchema>;

// ---- sign-in -----------------------------------------------------------------------------------

export const LoginRequestSchema = z.strictObject({ email: EmailSchema, password: CurrentPasswordSchema });
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const OAuthCredentialSchema = z.strictObject({
  idToken: z.string().min(1).max(8192),
  /** Nonce the client put into the authorization request. */
  nonce: z.string().min(8).max(256),
  /** Apple only. */
  authorizationCode: z.string().max(2048).optional(),
});
export type OAuthCredential = z.infer<typeof OAuthCredentialSchema>;

export const CompleteOAuthRequestSchema = z.strictObject({
  ticket: SignInTicketSchema,
  displayName: text(1, 50).optional(),
  ...NEW_ACCOUNT_SHAPE,
});
export type CompleteOAuthRequest = z.infer<typeof CompleteOAuthRequestSchema>;

/** Second factor: exactly one of the two. */
export const SecondFactorSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('TOTP'), code: TotpCodeSchema }),
  z.strictObject({ type: z.literal('RECOVERY_CODE'), code: RecoveryCodeSchema }),
]);
export type SecondFactor = z.infer<typeof SecondFactorSchema>;

export const MfaChallengeRequestSchema = z.strictObject({
  ticket: SignInTicketSchema,
  factor: SecondFactorSchema,
});
export type MfaChallengeRequest = z.infer<typeof MfaChallengeRequestSchema>;

export const ResolveDeviceLimitRequestSchema = z.strictObject({
  ticket: SignInTicketSchema,
  /** Session to sign out. */
  sessionId: IdSchema,
});
export type ResolveDeviceLimitRequest = z.infer<typeof ResolveDeviceLimitRequestSchema>;

/** `refreshToken` is sent by mobile only; the web relies on its cookie. */
export const RefreshRequestSchema = z.strictObject({ refreshToken: z.string().max(512).optional() });
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const LogoutAllRequestSchema = z.strictObject({
  /** True = "sign out all other devices". */
  keepCurrent: z.boolean(),
});
export type LogoutAllRequest = z.infer<typeof LogoutAllRequestSchema>;

/** Accounts with two-step sign-in on must include `factor`. */
export const ReauthRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({
    method: z.literal('PASSWORD'),
    password: CurrentPasswordSchema,
    factor: SecondFactorSchema.optional(),
  }),
  z.strictObject({
    method: z.literal('OAUTH'),
    provider: OAuthProviderParamSchema,
    credential: OAuthCredentialSchema,
    factor: SecondFactorSchema.optional(),
  }),
]);
export type ReauthRequest = z.infer<typeof ReauthRequestSchema>;

/**
 * The server keeps the time of the confirmation with the session (`sessions.authenticated_at`). So there is no new token:
 * the next request with the old one already counts as confirmed, in the browser and in the app.
 */
export const ReauthResultSchema = z.object({ validUntil: IsoDateTimeSchema });
export type ReauthResult = z.infer<typeof ReauthResultSchema>;

// ---- email links and passwords -----------------------------------------------------------------

export const VerifyEmailRequestSchema = z.strictObject({ token: LinkTokenSchema });
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

export const ForgotPasswordRequestSchema = z.strictObject({ email: EmailSchema });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.strictObject({
  token: LinkTokenSchema,
  newPassword: NewPasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

// ---- two-step sign-in --------------------------------------------------------------------------

/** Returned once. The secret cannot be read again. */
export const TotpEnrollmentSchema = z.object({
  /** Base32 setup key for manual entry. */
  secret: z.string(),
  /** Content of the QR code, which the client draws itself. */
  otpauthUri: z.string(),
});
export type TotpEnrollment = z.infer<typeof TotpEnrollmentSchema>;

export const VerifyTotpRequestSchema = z.strictObject({ code: TotpCodeSchema });
export type VerifyTotpRequest = z.infer<typeof VerifyTotpRequestSchema>;

/** Shown once. Creating a new set invalidates the old one. */
export const RecoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });
export type RecoveryCodes = z.infer<typeof RecoveryCodesSchema>;
