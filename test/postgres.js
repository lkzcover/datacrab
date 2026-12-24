const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { driver, browse, run, listDatabases } = require('../src/drivers')

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: 'pipe',
    env: { ...process.env, POSTGRES_PASSWORD: password } }).trim()
}
const password = randomBytes(20).toString('hex')

async function main() {
  const id = docker('run', '--rm', '--detach', '-e', 'POSTGRES_PASSWORD',
    '-p', '127.0.0.1::5432', 'postgres:17-alpine')
  try {
    const port = Number(docker('port', id, '5432/tcp').split(':').at(-1))
    const profile = { driver: 'postgres', host: '127.0.0.1', port, user: 'postgres', password, database: 'postgres', tls: 'off' }
    const query = (sql, signal = new AbortController().signal) => run(profile, sql, signal)
    for (let i = 0; i < 50; i++) {
      if (docker('logs', id).includes('PostgreSQL init process complete')) break
      await delay(250)
    }
    await delay(300)
    for (const tls of ['verify', 'trust']) {
      await assert.rejects(run({ ...profile, tls }, 'SELECT 1', new AbortController().signal), /TLS → Off/)
    }
    assert.deepEqual((await query('SELECT 1'))[0].rows, [['1']])
    await query('CREATE DATABASE "second store"')
    await query('CREATE DATABASE offline ALLOW_CONNECTIONS false')
    const server = { ...profile, database: '' }
    const { signal } = new AbortController()
    assert.deepEqual(await listDatabases(server, signal), ['postgres', 'second store'])
    const second = { ...server, database: 'second store' }
    await run(second, 'CREATE SCHEMA sales; CREATE TABLE sales.summary AS SELECT current_database() AS db', signal)
    const other = await browse(second, signal)
    assert.equal(other.tables.length, 1)
    assert.equal(other.tables[0].schema, 'sales')
    const sql = driver(second.driver).preview(other.tables[0])
    assert.deepEqual((await run(second, sql, signal))[0].rows, [['second store']])
    const results = await query(`CREATE TABLE "odd""name" (id integer PRIMARY KEY, note text);
      INSERT INTO "odd""name" SELECT i, NULL FROM generate_series(1,1100) i;
      CREATE VIEW summary AS SELECT * FROM "odd""name";
      SELECT 1 AS a, 2 AS a; SELECT * FROM summary WHERE false;`)
    assert.equal(results[1].count, 1100)
    assert.deepEqual(results[3].columns, ['a', 'a'])
    assert.deepEqual(results[3].rows, [['1', '2']])
    assert.deepEqual(results[4].columns, ['id', 'note'])
    const { tables } = await browse(profile, new AbortController().signal)
    assert.equal(tables.length, 2)
    assert.equal(tables[0].columns[0].nullable, false)
    assert.equal(tables[1].kind, 'view')
    const [preview] = await query(driver(profile.driver).preview(tables[0]))
    assert.equal(preview.rows.length, 100)
    assert.equal(preview.rows[0][1], null)
    assert.equal(tables[0].columns[0].key, 'primary')
    assert.equal(preview.sources[0], tables[0].columns[0].source)
    await query(`CREATE TABLE items (tenant int, id int, code text, note text, PRIMARY KEY (tenant, id));
      CREATE INDEX ON items (tenant, code) INCLUDE (note);
      CREATE UNIQUE INDEX ON items (code);
      CREATE INDEX ON items (lower(note));`)
    const { columns } = (await browse(profile, signal)).tables.find(t => t.name === 'items')
    assert.deepEqual(columns.map(c => c.key), ['primary', 'primary', 'index', null])
    const [empty] = await query('SELECT code AS id, id, upper(code) FROM items')
    assert.deepEqual(empty.sources, [columns[2].source, columns[1].source, null])
    const [large] = await query('SELECT * FROM summary')
    assert.equal(large.rows.length, 1000)
    assert.equal(large.truncated, true)
    await assert.rejects(query('SELECT x FROM missing_relation'), /does not exist/)
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 150)
    await assert.rejects(query('SELECT pg_sleep(5)', controller.signal), /Stopped/)
    console.log('PostgreSQL TLS modes, database discovery, catalogs, preview, batches, errors, row cap and stop passed')
  } finally {
    docker('stop', '-t', '1', id)
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
