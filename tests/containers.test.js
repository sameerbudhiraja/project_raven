import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

test('fresh database, migration, backend readiness and frontend proxy', async (t) => {
  const project = 'raven-test-' + randomUUID();
  const key = 'pk_test_' + Buffer.from('fixture.clerk.accounts.dev$').toString('base64');
  const env = {
    ...process.env,
    IMAGE_PREFIX: '',
    IMAGE_TAG: 'test',
    FRONTEND_PORT: '0',
    PUBLIC_ORIGIN: 'http://localhost:5173',
    CLERK_PUBLISHABLE_KEY: key,
    CLERK_SECRET_KEY: 'sk_test_fixture',
    CLERK_ISSUER: '',
    CLERK_AUDIENCE: '',
    CURSOR_SECRET: randomUUID(),
    POSTGRES_PASSWORD: randomUUID(),
  };
  // Use a unique Compose project and skip the local database override.
  function compose(...args) {
    return execFileSync(
      'docker',
      ['compose', '-p', project, '-f', 'compose.yaml', '--env-file', '.env.example', ...args],
      { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
    ).trim();
  }
  t.after(() => {
    compose('down', '--volumes');
  });
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '90');
  // The API can reach the private outbound service. It must reject a
  // non-public destination without making any connection to it.
  assert.equal(
    compose(
      'exec',
      '-T',
      'backend',
      'node',
      '-e',
      `
    fetch(process.env.EGRESS_ORIGIN+'/read',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({url:'https://api.example.com',address:'127.0.0.1',limit:1024})
    }).then(response=>console.log(response.status));
  `,
    ),
    '422',
  );
  compose(
    'exec',
    '-T',
    'egress',
    'node',
    '-e',
    `
    if(process.env.CLERK_SECRET_KEY || process.env.DATABASE_URL || process.env.CURSOR_SECRET) process.exit(1);
  `,
  );
  const origin = 'http://' + compose('port', 'frontend', '8080');
  const get = (path) => fetch(origin + path, { signal: AbortSignal.timeout(10000) });

  const route = await get('/apps/example/settings');
  assert.equal(route.status, 200);
  assert.match(await route.text(), /<div id="root">/);
  const config = await get('/config.json');
  assert.deepEqual(await config.json(), { clerkPublishableKey: key });
  const response = await get('/api/v1/me');
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'UNAUTHENTICATED');
  assert.ok(response.headers.get('x-request-id'));
  // This Compose project and its database are disposable. Interrupt publication
  // and execution separately. The reserved .invalid suffix is rejected locally.
  const sql = (query) =>
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-XAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'raven',
      '-d',
      'raven',
      '-c',
      query,
    );
  async function waitFor(query, expected, seconds = 25) {
    let actual = '';
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
      actual = sql(query);
      if (actual === expected) return;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    assert.equal(actual, expected);
  }
  compose('stop', 'worker');
  sql(`
    INSERT INTO "Account" (id,"clerkSubject","updatedAt") VALUES ('owner','fixture',now());
    INSERT INTO "Application" (id,"ownerId","serviceName",environment,"updatedAt") VALUES ('app','owner','fixture','staging',now());
    INSERT INTO "Monitor" (id,"appId",url,"intervalSec","expectedStatus",state,"verifiedHost","proofUntil","nextDueAt","updatedAt")
      VALUES ('demo','app','https://fixture.invalid/health',300,200,'ACTIVE','fixture.invalid',now()+interval '1 hour',now(),now());
    CREATE FUNCTION hold_first_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.state='LEASED' AND OLD.attempts=1 THEN PERFORM pg_sleep(15); END IF;
        RETURN NEW;
      END;
    $$;
    CREATE TRIGGER hold_worker BEFORE UPDATE ON "CheckJob" FOR EACH ROW EXECUTE FUNCTION hold_first_attempt();
  `);
  await waitFor(`SELECT count(*) FROM "CheckJob" WHERE "publishedAt" IS NOT NULL`, '1');
  // Redis has no persistence and belongs exclusively to this generated project.
  compose('restart', 'redis');
  compose('start', 'worker');
  await waitFor(`SELECT count(*) FROM "CheckJob" WHERE state='LEASED' AND attempts=1`, '1');
  compose('kill', '-s', 'SIGKILL', 'worker');
  sql('DROP TRIGGER hold_worker ON "CheckJob"');
  // Advance only the fixture's lease expiry, without waiting 20 seconds.
  sql(`UPDATE "CheckJob" SET "leaseUntil"=now(),"dispatchAt"=now() WHERE state='LEASED'`);
  compose('start', 'worker');
  await waitFor(
    `SELECT count(*) FROM "CheckJob" WHERE state='FINAL' AND outcome='UNKNOWN' AND attempts=3`,
    '1',
  );
  compose('restart', 'worker');
  assert.equal(sql('SELECT count(*) FROM "CheckJob"'), '1');
  assert.equal(sql('SELECT sum(unknown) FROM "HourlyStat"'), '1');
  assert.equal(sql('SELECT count(*) FROM "Incident"'), '0');
});
