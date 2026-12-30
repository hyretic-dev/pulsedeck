import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp, createHttpAdapter, setupOpenApi } from '../src/app.bootstrap';
import {
  AUTH_USER_REPOSITORY,
  LOGIN_RATE_LIMITER,
  MAIL_RATE_LIMITER,
  MAIL_SENDER,
  MAINTENANCE_PURGER,
  READINESS_CHECK,
  REFRESH_TOKEN_STORE,
  VERIFICATION_TOKEN_STORE,
} from '../src/auth/auth.tokens';
import type { MailSender } from '../src/auth/mail.sender';
import { BcryptPasswordHasher } from '../src/auth/password-hasher';
import { TokenService } from '../src/auth/token.service';
import { SecurityLog } from '../src/common/security-log';
import { InMemoryRateLimiter } from './in-memory.rate-limiter';
import { APP_CONFIG } from '../src/config/configuration';
import { PG_POOL } from '../src/infrastructure/postgres/pg.pool';
import type { Membership } from '../src/tenancy/membership';
import { MEMBER_LINKER, MEMBERSHIP_REPOSITORY } from '../src/tenancy/tenancy.tokens';
import {
  InMemoryAuthUserRepository,
  InMemoryRefreshTokenStore,
  InMemoryVerificationTokenStore,
} from './auth-memory-stores';

export interface TestPorts {
  users: InMemoryAuthUserRepository;
  refreshTokens: InMemoryRefreshTokenStore;
  verificationTokens: InMemoryVerificationTokenStore;
  mailer: MailSender;
  loginLimiter: InMemoryRateLimiter;
  mailLimiter: InMemoryRateLimiter;
}

export interface TestApp {
  app: INestApplication;
  ports: TestPorts;
  /** JSON-Zeilen des Zugriffslogs. */
  accessLog: string[];
  /** JSON-Zeilen der Sicherheitsereignisse (SecurityLog). */
  securityLog: string[];
}

const TEST_CONFIG = {
  port: 0,
  appBaseUrl: 'https://app.pulsedeck.example',
  jwt: {
    secret: new TextEncoder().encode('test-secret-test-secret-test-secret-1234'),
    issuer: 'pulsedeck-test',
    audience: 'pulsedeck-app',
    accessTtlSeconds: 900,
  },
  databaseUrl: 'postgres://test:test@localhost:5432/test',
  mail: { transport: 'log' },
  maintenanceToken: 'wartungstoken',
  minResponseMs: 0,
  poolMax: 2,
  rateLimits: {
    login: { max: 5, windowMs: 15 * 60 * 1000 },
    mail: { max: 3, windowMs: 60 * 60 * 1000 },
  },
  secretsKey: null,
  jobs: { enabled: false, tickMs: 15_000 },
  smtpAllowPrivateHosts: false,
  push: null,
  timeZone: 'Europe/Berlin',
  storage: { dir: '/tmp/pulsedeck-test-files', maxUploadBytes: 1024 * 1024 },
  ai: null,
  docsFile: null,
  realtime: { enabled: false, heartbeatMs: 25_000, recheckMs: 60_000, maxPerUser: 5 },
  corsOrigins: [] as string[],
  logEnv: 'development',
};

/** Nest-App mit In-Memory-Ports; identische Konfiguration wie main (Präfix, Pipes, Filter). */
export async function buildTestApp(
  overrides: Partial<typeof TEST_CONFIG> = {}
): Promise<TestApp> {
  const config = { ...TEST_CONFIG, ...overrides };
  const users = new InMemoryAuthUserRepository();
  const refreshTokens = new InMemoryRefreshTokenStore();
  const verificationTokens = new InMemoryVerificationTokenStore();
  const mailer: MailSender = {
    sendVerificationEmail: vi.fn(),
    sendMagicLinkEmail: vi.fn(),
    sendInvitationEmail: vi.fn().mockResolvedValue(undefined),
    sendPasswordResetEmail: vi.fn(),
  };
  const loginLimiter = new InMemoryRateLimiter(TEST_CONFIG.rateLimits.login);
  const mailLimiter = new InMemoryRateLimiter(TEST_CONFIG.rateLimits.mail);

  const securityLog: string[] = [];
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SecurityLog)
    .useValue(
      new SecurityLog({
        service: 'pulsedeck-backend',
        env: 'development',
        write: (zeile) => securityLog.push(zeile),
        now: () => new Date(),
        drossel: { max: 1_000, fensterMs: 60_000, maxQuellen: 10_000 },
      })
    )
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(PG_POOL)
    .useValue({ end: () => Promise.resolve() })
    .overrideProvider(AUTH_USER_REPOSITORY)
    .useValue(users)
    .overrideProvider(REFRESH_TOKEN_STORE)
    .useValue(refreshTokens)
    .overrideProvider(VERIFICATION_TOKEN_STORE)
    .useValue(verificationTokens)
    .overrideProvider(MAIL_SENDER)
    .useValue(mailer)
    .overrideProvider(LOGIN_RATE_LIMITER)
    .useValue(loginLimiter)
    .overrideProvider(MAIL_RATE_LIMITER)
    .useValue(mailLimiter)
    .overrideProvider(READINESS_CHECK)
    .useValue(() => Promise.resolve())
    .overrideProvider(MEMBER_LINKER)
    .useValue({ linkByVerifiedEmail: async () => 0, findInvitationTargets: async () => [] })
    .overrideProvider(MEMBERSHIP_REPOSITORY)
    .useValue({ listForUser: async () => [], find: async () => null, listRoles: async () => [] })
    .overrideProvider(MAINTENANCE_PURGER)
    .useValue({ purgeExpiredTokens: vi.fn() })
    .overrideProvider(BcryptPasswordHasher)
    .useValue({
      verify: (password: string, hash: string) => hash === `hash(${password})`,
      hash: (password: string) => `hash(${password})`,
    })
    .compile();

  const app = moduleRef.createNestApplication(createHttpAdapter());
  const accessLog: string[] = [];
  configureApp(app, { writeAccessLog: (zeile) => accessLog.push(zeile), corsOrigins: config.corsOrigins });
  setupOpenApi(app);

  return { app, accessLog, securityLog, ports: { users, refreshTokens, verificationTokens, mailer, loginLimiter, mailLimiter } };
}

/** Zugriffstoken, wie es der Login mit der Testkonfiguration ausstellt. */
export function zugriffstoken(userId: string): Promise<string> {
  return new TokenService(TEST_CONFIG.jwt).signAccessToken(userId);
}

/** Geprüfte Mitgliedschaft eines einfachen Mitglieds ohne Zusatzrechte in `orgId`. */
export function mitgliedschaft(userId: string, orgId: string): Membership {
  const zeitpunkt = new Date('2026-01-01T00:00:00Z');
  return {
    member: {
      id: 'b1d2c3e4-0000-4000-8000-000000000001',
      organization_id: orgId,
      user_id: userId,
      name: 'Test Mitglied',
      role: null,
      department: null,
      status: 'Active',
      email: 'mitglied@example.org',
      join_date: '2026-01-01',
      avatar_url: null,
      app_role: 'member',
      permissions: [],
      role_id: 'b1d2c3e4-0000-4000-8000-000000000002',
      street: null,
      zip_code: null,
      city: null,
      phone: null,
      birthday: null,
      custom_info: null,
      contact_channels: {},
      calendar_token: null,
      created_at: zeitpunkt,
      updated_at: zeitpunkt,
    },
    orgRole: {
      id: 'b1d2c3e4-0000-4000-8000-000000000002',
      organization_id: orgId,
      name: 'Mitglied',
      description: null,
      permissions: [],
      is_system_admin: false,
      is_default: true,
      created_at: zeitpunkt,
      updated_at: zeitpunkt,
    },
    isOwner: false,
  };
}
