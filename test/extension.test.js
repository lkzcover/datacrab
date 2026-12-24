const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const { driver } = require('../src/drivers')
const { load } = require('../src/profiles')

function view() {
  const messages = []
  const webview = {
    messages, asWebviewUri: uri => uri.fsPath,
    onDidReceiveMessage(handler) { this.send = handler },
    postMessage(message) { messages.push(message) }
  }
  return { webview, onDidDispose() {} }
}

test('server preview and new query stay bound to their own database across refresh', async t => {
  const commands = new Map(), panels = [], secrets = new Map()
  let provider
  const vscode = {
    Uri: { joinPath: (base, name) => ({ fsPath: path.join(base.fsPath, name) }) },
    ViewColumn: { Active: 1 },
    commands: { registerCommand: (key, fn) => commands.set(key, fn) },
    window: {
      registerWebviewViewProvider(key, value) { provider = value },
      createWebviewPanel() {
        const panel = view()
        panels.push(panel.webview)
        return panel
      },
      showQuickPick(names) {
        assert.deepEqual(names, ['archive', 'store'])
        return 'store'
      }
    }
  }
  const original = Module._load
  const mock = t.mock.method(Module, '_load', function (name, ...args) {
    return name === 'vscode' ? vscode : original.call(this, name, ...args)
  })
  const { activate } = require('../src/extension')
  mock.mock.restore()
  const db = driver('postgres')
  const queries = []
  t.mock.method(db, 'execute', async ({ database }, sql) => {
    queries.push([database, sql])
    if (sql === db.databases) return [{ rows: [['archive'], ['store']] }]
    if (sql === db.catalog) return [{ rows: [['public', 'items', 'table', database + '_id', 'int', 'NO', 'primary', '1:1']] }]
    if (sql === 'SELECT 1 AS store_id, store_id AS id FROM items') {
      return [{ columns: ['store_id', 'id'], sources: [null, '1:1'], rows: [] }]
    }
    return [{ columns: [database + '_id'], rows: [] }]
  })
  secrets.store = secrets.set
  const workspaceState = new Map()
  workspaceState.update = workspaceState.set
  activate({ subscriptions: [], extensionUri: { fsPath: process.cwd() }, secrets, workspaceState })
  const sidebar = view()
  provider.resolveWebviewView(sidebar)
  const { send, messages } = sidebar.webview
  await send({ type: 'ready' })
  await send({ type: 'save', input: { driver: db.id, name: 'Local', host: 'localhost', port: db.port,
    user: 'dev', password: 'test-password', database: '', tls: 'off' } })
  const [{ id, database }] = await load(secrets)
  assert.equal(database, '')
  assert.deepEqual(messages.at(-1), { type: 'databases', databases: ['archive', 'store'] })
  await send({ type: 'expand', id, database: 'unknown' })
  assert.deepEqual(queries, [['postgres', db.databases]])
  for (const name of ['archive', 'store']) await send({ type: 'expand', id, database: name })
  await send({ type: 'preview', id, database: 'archive', index: 0 })
  const [preview] = panels
  await preview.send({ type: 'ready' })
  assert.equal(preview.messages[0].tables[0].columns[0].name, 'archive_id')
  assert.equal(preview.messages[0].profile.database, 'archive')
  assert.equal(preview.messages[0].tableName, 'items')
  assert.deepEqual(preview.messages.at(-1).sets[0].columnKeys, ['primary'])
  assert.deepEqual(queries.at(-1), ['archive', db.preview({ schema: 'public', name: 'items' })])
  await commands.get('datacrab.query')()
  const query = panels[1]
  await query.send({ type: 'ready' })
  assert.equal(query.messages[0].tables[0].columns[0].name, 'store_id')
  assert.equal(query.messages[0].profile.database, 'store')
  assert.equal(query.messages[0].tableName, undefined)
  await commands.get('datacrab.refresh')()
  const sql = 'SELECT 1 AS store_id, store_id AS id FROM items'
  await query.send({ type: 'run', sql })
  await preview.send({ type: 'run', sql: 'SELECT 2 AS archive_id' })
  assert.deepEqual(queries.slice(-2), [['store', sql], ['archive', 'SELECT 2 AS archive_id']])
  assert.deepEqual(query.messages.at(-1).sets[0].columnKeys, [undefined, 'primary'])
  assert.equal(preview.messages.at(-1).sets[0].columnKeys, undefined)
})
