import { existsSync } from 'node:fs';

// Tests always run against the separate test database configured in .env.test
// (see .env.test.example). Never point this at development or production data.
if (existsSync('.env.test')) process.loadEnvFile('.env.test');
process.env.NODE_ENV = 'test';
process.env.DISABLE_LOGIN_RATE_LIMIT = 'true';

if (!process.env.DATABASE_URL?.includes('_test')) {
  throw new Error('Refusing to run tests: DATABASE_URL must point to a database whose name contains "_test".');
}
