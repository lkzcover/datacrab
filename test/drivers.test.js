const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Connection } = require('tedious')
const { driver, run, browse, choices, listDatabases } = require('../src/drivers')
const { collector } = require('../src/results')
const { parse, publicProfile, store, load } = require('../src/profiles')

const input = { name: 'Development', driver: 'mssql', user: 'reader', password: 'strong-secret',
  host: 'localhost', database: 'example', port: '1433', tls: 'verify' }

test('driver registry and quoted previews', () => {
  assert.deepEqual(choices.map(d => d.port), [5432, 1433])
  const table = { schema: 's"]', name: 't"].a' }
  assert.equal(driver('postgres').preview(table), 'SELECT *\nFROM "s""]"."t""].a"\nLIMIT 100;')
  assert.equal(driver('mssql').preview(table), 'SELECT TOP (100) *\nFROM [s"]]].[t"]].a];')
  assert.throws(() => driver('__proto__'), /Unknown/)
})

test('connection validation and password reuse', async () => {
  const profile = parse(input)
  assert.equal(profile.port, 1433)
  assert.ok(!('password' in publicProfile(profile)))
  const edit = { ...input, password: '' }
  assert.equal(parse({ ...input, database: '  ' }).database, '')
  assert.throws(() => parse({ ...edit, database: '' }, profile), /Re-enter/)
  assert.equal(parse({ ...edit, name: 'New name' }, profile).password, input.password)
  for (const patch of [{ driver: 'postgres' }, { host: 'elsewhere' }, { port: 1434 }, { tls: 'off' }, { user: 'admin' }]) {
    assert.throws(() => parse({ ...edit, ...patch }, profile), /Re-enter/)
  }
  assert.equal(parse({ ...edit, clearPassword: true }, profile).password, '')
  for (const patch of [{ port: 0 }, { port: 1.2 }, { port: 65536 }, { tls: 'unknown' }, { host: 'host/path' }]) {
    assert.throws(() => parse({ ...input, ...patch }))
  }
  const storage = new Map()
  const secrets = { get: key => storage.get(key), store: (key, value) => storage.set(key, value) }
  await store(secrets, profile)
  const [saved] = await load(secrets)
  assert.deepEqual(saved, profile)
  const changed = parse(edit, saved)
  await store(secrets, changed, saved)
  await assert.rejects(store(secrets, null, saved), /changed/)
  await store(secrets, null, changed)
  assert.deepEqual(await load(secrets), [])
})

test('row and byte limits, preserving SQL NULL, empty text and binary', () => {
  const output = collector(1)
  const set = output.start(['a', 'a', 'b', 'c'])
  output.append(set, [null, '', Buffer.from([0, 255]), 123n])
  assert.deepEqual(set.rows, [[null, '', '0x00ff', '123']])
  output.append(set, [1])
  assert.equal(set.truncated, true)
  const large = output.start(['a'])
  output.append(large, ['x'.repeat(8 * 1024 * 1024)])
  assert.equal(large.truncated, true)
  assert.deepEqual(large.rows, [])
})

test('SQL Server discovery uses master without changing the saved target', async t => {
  const profile = parse({ ...input, database: '' })
  const { signal } = new AbortController()
  t.mock.method(Connection.prototype, 'close', () => {})
  t.mock.method(Connection.prototype, 'connect', function (callback) {
    assert.equal(this.config.options.database, 'master')
    callback()
  })
  t.mock.method(Connection.prototype, 'execSqlBatch', request => {
    assert.match(request.sqlTextOrProcedure, /sys\.databases/)
    assert.match(request.sqlTextOrProcedure, /HAS_DBACCESS/)
    request.emit('columnMetadata', [{ colName: 'name' }])
    for (const value of ['master', 'store']) request.emit('row', [{ value }])
    request.emit('done', 2)
    request.callback(null, 2)
  })
  assert.deepEqual(await listDatabases(profile, signal), ['master', 'store'])
  assert.equal(profile.database, '')
  await assert.rejects(run(profile, 'SELECT 1', signal), /Select a database/)
})

test('SQL Server request events, catalog, duplicate columns, errors and cleanup', async t => {
  const profile = parse(input)
  const signal = new AbortController().signal
  const close = t.mock.method(Connection.prototype, 'close', () => {})
  t.mock.method(Connection.prototype, 'connect', function (callback) {
    assert.equal(this.config.options.encrypt, true)
    assert.equal(this.config.options.trustServerCertificate, false)
    assert.equal(this.config.options.database, 'example')
    callback()
  })
  t.mock.method(Connection.prototype, 'execSqlBatch', function (request) {
    function respond(names, rows) {
      request.emit('columnMetadata', names.map(colName => ({ colName })))
      for (const row of rows) request.emit('row', row.map(value => ({ value })))
      request.emit('done', rows.length)
    }
    if (request.sqlTextOrProcedure === 'bad') return request.callback(new Error('Error: ' + profile.password))
    if (request.sqlTextOrProcedure === driver('mssql').catalog) {
      respond(['s','o','k','c','t','n','key'], [
        ['dbo','item','table','id','int','NO','primary'],
        ['dbo','item','table','name','varchar','YES','index'],
        ['dbo','item','table','note','varchar','YES',null]
      ])
    } else {
      respond(['x','x'], [[1, 2], [3, null]])
      respond(['empty'], [])
    }
    request.callback(null, 2)
  })
  const { tables } = await browse(profile, signal)
  assert.equal(tables.length, 1)
  assert.equal(tables[0].columns[1].nullable, true)
  assert.deepEqual(tables[0].columns.map(c => c.key), ['primary', 'index', null])
  const sets = await run(profile, 'SELECT 1', signal)
  assert.deepEqual(sets[0].columns, ['x','x'])
  assert.deepEqual(sets[0].rows, [['1','2'], ['3',null]])
  assert.deepEqual(sets[1].columns, ['empty'])
  await assert.rejects(run(profile, 'bad', signal), /Error: ••••/)
  assert.equal(close.mock.callCount(), 3)
})
