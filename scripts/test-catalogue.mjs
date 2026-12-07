// Test only a disposable container: no network, host ports, or development volumes.
import { execFile, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const full = process.argv.includes('--full');
const container = `nustverse-catalogue-test-${randomBytes(6).toString('hex')}`;
const postgresImage = 'public.ecr.aws/supabase/postgres:17.12.0.002';
const authImage = 'public.ecr.aws/supabase/gotrue:v2.198.0';
const password = randomBytes(32).toString('hex');
const authSecret = randomBytes(32).toString('hex');
let created = false;

function docker(args, options = {}) {
  const result = spawnSync('docker', args, {
    cwd: root, encoding: 'utf8', timeout: 60_000, ...options,
  });
  if (result.error || result.status !== 0) {
    const message = result.error?.message || result.stderr || `Docker exited ${result.status}`;
    throw new Error(message.replaceAll(password, '[redacted]').replaceAll(authSecret, '[redacted]'));
  }
  return result.stdout.trim();
}

const psql = ['exec', container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];

function runSql(path) {
  docker(['cp', resolve(root, path), `${container}:/tmp/nustverse-check.sql`]);
  return docker([...psql, '-f', '/tmp/nustverse-check.sql']);
}

function concurrentTransactions(statements) {
  return Promise.allSettled(statements.map(statement => new Promise((resolve, reject) => {
    execFile('docker', [...psql, '-c', statement], { timeout: 20_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || error.message));
      else resolve(stdout);
    });
  })));
}

function requireSuccess(results) {
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
}

try {
  // --pull=never avoids surprise downloads. The image comes from local Supabase setup.
  docker(['run', '--detach', '--rm', '--pull=never', '--name', container,
    '--network', 'none', '--env', 'POSTGRES_PASSWORD', postgresImage], {
    env: { ...process.env, POSTGRES_PASSWORD: password },
  });
  created = true;
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      // TCP is available only after the image's temporary initialization server stops.
      docker(['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
      ready = true;
      break;
    } catch {
      await delay(1_000);
    }
  }
  if (!ready) throw new Error('The isolated PostgreSQL test container did not become ready.');

  if (full) {
    // Auth's real migrations populate its managed schema inside the isolated namespace.
    docker(['exec', '-i', container, 'psql', '-X', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
      input: `ALTER ROLE supabase_auth_admin PASSWORD '${password}';\n`,
    });
    docker(['run', '--rm', '--pull=never', '--network', `container:${container}`,
      '--env', 'GOTRUE_DB_DATABASE_URL', '--env', 'GOTRUE_DB_DRIVER=postgres',
      '--env', 'GOTRUE_DB_NAMESPACE=auth', '--env', 'API_EXTERNAL_URL=http://127.0.0.1',
      '--env', 'GOTRUE_SITE_URL=http://127.0.0.1', '--env', 'GOTRUE_JWT_SECRET',
      authImage, 'auth', 'migrate'], {
      env: { ...process.env, GOTRUE_JWT_SECRET: authSecret,
        GOTRUE_DB_DATABASE_URL: `postgres://supabase_auth_admin:${password}@127.0.0.1:5432/postgres?sslmode=disable` },
    });
  }

  const migrations = readdirSync(resolve(root, 'supabase/migrations'))
    .filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
  for (const migration of (full ? migrations : migrations.slice(0, 1))) {
    if (full && migration.startsWith('20261125000900_')) {
      runSql('supabase/tests/fixtures/legacy_batch_requests.sql');
    }
    runSql(`supabase/migrations/${migration}`);
    console.log(`Applied ${migration}`);
  }
  console.log(runSql('supabase/tests/academic_catalogue.sql'));
  if (full) {
    console.log(runSql('supabase/tests/resource_workflow.sql'));
    console.log(runSql('supabase/tests/support_upgrade.sql'));
    console.log(runSql('supabase/tests/domain_school_lock.sql'));
    runSql('supabase/tests/fixtures/concurrent_workflow.sql');
    const submission = "SELECT app_private.submit_resource('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001')";
    requireSuccess(await concurrentTransactions([
      `BEGIN; ${submission}; SELECT pg_sleep(1); COMMIT;`,
      submission,
    ]));
    const hash = 'a'.repeat(64);
    const claim = file => `UPDATE public.resource_files SET sha256 = '${hash}', antivirus_result = 'clean' WHERE id = '${file}'`;
    const claims = await concurrentTransactions([
      `BEGIN; ${claim('40000000-0000-0000-0000-000000000001')}; SELECT pg_sleep(1); COMMIT;`,
      claim('40000000-0000-0000-0000-000000000002'),
    ]);
    const rejected = claims.filter(result => result.status === 'rejected');
    if (rejected.length !== 1 || !/file_hash_claims_pkey/.test(rejected[0].reason.message)) {
      throw new Error(`Expected one duplicate hash claim rejection: ${JSON.stringify(claims.map(result => result.reason?.message ?? result.status))}`);
    }
    const report = user => `INSERT INTO public.resource_reports(user_id, resource_id, reason)
      VALUES ('10000000-0000-0000-0000-00000000000${user}','20000000-0000-0000-0000-000000000003','Synthetic report')`;
    requireSuccess(await concurrentTransactions([
      `BEGIN; ${report(1)}; SELECT pg_sleep(1); COMMIT;`, report(2), report(3),
    ]));
    console.log(runSql('supabase/tests/concurrency_assertions.sql'));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      docker(['stop', container]);
      console.log('Disposable test container removed; development database untouched.');
    } catch (error) {
      console.error(`Could not stop ${container}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
