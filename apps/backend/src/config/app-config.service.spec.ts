import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { AppConfig } from './app-config.service';
import { validateEnv, type Env } from './env';

const random = () => randomBytes(48).toString('base64url');

/** Docker Compose passes every optional variable as an empty string (`${VAR:-}`). */
describe('AppConfig with empty optional variables', () => {
  const raw = {
    DATABASE_URL: 'postgresql://app:app_dev_only@localhost:54329/app_dev?schema=public',
    JWT_ACCESS_SECRET: random(),
    PLAYBACK_TOKEN_SECRET: random(),
    IP_HASH_SECRET: random(),
    CREDENTIALS_MASTER_KEY: randomBytes(32).toString('base64'),
    DEV_COUNTRY_CODE: '',
    TRUSTED_COUNTRY_HEADER: '',
    SMTP_URL: '',
  };
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('reads an empty value as not set, although process.env still holds it', () => {
    Object.assign(process.env, raw);
    const validated = validateEnv(raw);
    const config = new AppConfig(
      new ConfigService<Env, true>(validated as unknown as Env) as ConfigService<Env, true>,
    );
    expect(config.get('DEV_COUNTRY_CODE')).toBeUndefined();
    expect(config.get('TRUSTED_COUNTRY_HEADER')).toBeUndefined();
    expect(config.get('SMTP_URL')).toBeUndefined();
    expect(config.get('JWT_ACCESS_SECRET')).toBe(raw.JWT_ACCESS_SECRET);
  });
});
