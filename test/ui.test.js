const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { chromium } = require('playwright')
const { choices } = require('../src/drivers')

let browser
before(async () => { browser = await chromium.launch() })
after(async () => { await browser?.close() })

const profile = { id: 'a', name: 'Local development', driver: 'postgres', database: 'store',
  host: 'localhost', port: 5432, user: 'dev', tls: 'off' }
const tables = ['customers', 'order_items', 'orders', 'products', 'sales_by_month'].map((name, index) => ({
  name, schema: 'public', kind: index === 4 ? 'view' : 'table',
  columns: ['id', 'name', 'email', 'created_at'].map((name, i) => ({
    name, type: ['integer', 'text', 'text', 'date'][i], key: ['primary', null, 'index', null][i]
  }))
}))
const emit = (page, data) => page.evaluate(data => window.dispatchEvent(new MessageEvent('message', { data })), data)
const last = page => page.evaluate(() => window.sent.at(-1))
async function capture(page, name) {
  if (process.env.DATACRAB_PREVIEW) await page.screenshot({ path: 'test-results/' + name + '.png' })
}

async function open(t, name, width, theme = 'dark') {
  const page = await browser.newPage({ viewport: { width, height: 640 }, permissions: ['clipboard-write', 'clipboard-read'] })
  const errors = []
  page.setDefaultTimeout(3500)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  t.after(async () => { await page.close(); assert.deepEqual(errors, []) })
  await page.addInitScript(() => {
    window.sent = []
    window.acquireVsCodeApi = () => ({ postMessage: message => window.sent.push(message) })
  })
  const origin = 'https://datacrab.test'
  await page.route('**/*', route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (file && file !== 'explorer' && file !== 'query') return route.fulfill({ path: file })
    if (!file && name === 'preview') return route.fulfill({ contentType: 'text/html', body:
      '<body style="margin:0; display:grid; grid-template-columns:290px 1fr"><iframe src="/explorer"></iframe><iframe src="/query"></iframe><style>iframe{width:100%;height:100%;border:0}</style>' })
    const html = readFileSync('media/' + (file || name) + '.html', 'utf8').replaceAll('{{nonce}}', 'dGVzdA==')
      .replaceAll('{{source}}', origin).replaceAll('{{media}}', origin + '/media').replaceAll('{{dist}}', origin + '/dist')
      .replace('<body class="', '<body class="vscode-' + theme + ' ')
    return route.fulfill({ contentType: 'text/html', body: html })
  })
  await page.goto(origin)
  if (theme === 'light') await page.evaluate(() => {
    const style = document.documentElement.style
    for (const [key, value] of Object.entries({ foreground: '#222631', descriptionForeground: '#545967',
      'editor-background': '#fff', 'sideBar-background': '#f4f6f9', 'input-background': '#fff',
      'textLink-foreground': '#036eb5', 'list-hoverBackground': '#e9edf1' })) style.setProperty('--vscode-' + key, value)
  })
  if (name !== 'preview') assert.deepEqual(await last(page), { type: 'ready' })
  return page
}

test('connection form, driver defaults, catalog, search and edit', async t => {
  const page = await open(t, 'explorer', 290)
  await emit(page, { type: 'profiles', profiles: [], choices })
  const logo = page.locator('.intro img')
  await logo.evaluate(image => image.decode())
  assert.equal(await logo.evaluate(image => new URL(image.src).pathname), '/' + require('../package.json').icon)
  await page.selectOption('#driver', 'mssql')
  assert.equal(await page.inputValue('[name=port]'), '1433')
  assert.equal(await page.inputValue('[name=database]'), 'master')
  await page.fill('[name=name]', 'Development')
  await page.fill('[name=user]', 'admin')
  await page.fill('[name=password]', 'example')
  await capture(page, 'connection')
  await page.click('#test')
  assert.equal((await last(page)).input.password, 'example')
  await emit(page, { type: 'tested' })
  await page.click('button[type=submit]')
  assert.equal((await last(page)).type, 'save')
  await emit(page, { type: 'profiles', profiles: [profile], choices, selected: 'a' })
  await emit(page, { type: 'catalog', tables })
  await page.locator('.chevron').first().click()
  assert.equal(await page.locator('.column').count(), 4)
  assert.equal(await page.locator('.column .column-key').count(), 2)
  assert.match(await page.locator('.column').first().getAttribute('title'), /id · integer · NOT NULL · Primary key/)
  assert.ok(await page.locator('.column').nth(2).getByRole('img', { name: 'Indexed column' }).isVisible())
  await capture(page, 'explorer')
  await page.fill('#filter', 'orders')
  await page.click('.table')
  assert.deepEqual(await last(page), { type: 'preview', index: 2, id: 'a' })
  await page.click('#edit')
  assert.equal(await page.inputValue('[name=password]'), '')
  assert.equal(await page.inputValue('[name=name]'), profile.name)
})

test('blank database, lazy loading and independent schemas on one server', async t => {
  const page = await open(t, 'explorer', 290)
  const server = { ...profile, database: '' }
  await emit(page, { type: 'profiles', profiles: [profile], choices, selected: 'a' })
  await page.click('#edit')
  await page.fill('[name=database]', '')
  await page.click('#test')
  assert.equal((await last(page)).input.database, '')
  await emit(page, { type: 'tested' })
  await page.click('button[type=submit]')
  assert.equal((await last(page)).input.database, '')
  await emit(page, { type: 'profiles', profiles: [server], choices, selected: 'a' })
  await emit(page, { type: 'databases', databases: ['store', 'archive'] })
  assert.match(await page.textContent('#target'), /All databases/)
  assert.equal((await last(page)).type, 'save')
  const branches = page.locator('.database')
  const store = branches.first(), archive = branches.last()
  for (const database of ['store', 'archive']) {
    await page.getByText(database, { exact: true }).click()
    await page.waitForFunction(db => window.sent.at(-1).database === db, database)
    assert.deepEqual(await last(page), { type: 'expand', id: 'a', database })
  }
  await emit(page, { type: 'catalog', database: 'archive', tables })
  await archive.locator('.chevron').first().click()
  await emit(page, { type: 'failure', database: 'store', message: 'Unavailable' })
  assert.match(await store.innerText(), /Unavailable/)
  await store.locator('summary').click()
  await store.locator('summary').click()
  await page.waitForFunction(() => window.sent.at(-1).database === 'store')
  await emit(page, { type: 'catalog', database: 'store', tables: tables.slice(0, 1) })
  assert.equal(await store.locator('.column').count(), 0)
  assert.equal(await archive.locator('.column').count(), 4)
  await capture(page, 'databases')
  await page.fill('#filter', 'orders')
  assert.equal(await store.isVisible(), false)
  await archive.locator('.table').click()
  assert.deepEqual(await last(page), { type: 'preview', id: 'a', database: 'archive', index: 2 })
  await page.click('#query')
  assert.deepEqual(await last(page), { type: 'query', id: 'a' })
  await page.click('#edit')
  assert.equal(await page.inputValue('[name=database]'), '')
})

for (const theme of ['light', 'dark']) test(theme + ' SQL mouse selection is visible and limits Copy and Run', async t => {
  const page = await open(t, 'query', 880, theme)
  await emit(page, { type: 'init', profile, label: 'PostgreSQL', dialect: 'PostgreSQL', tables,
    initial: 'SELECT 1;\nSELECT 2;' })
  assert.equal(await page.textContent('#name'), 'Local development / store')
  const line = page.locator('.cm-line').last()
  const { x, y, width, height } = await line.boundingBox()
  await page.mouse.move(x + 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 })
  await page.mouse.up()
  await page.locator('.cm-selectionBackground').waitFor()
  await capture(page, theme + '-selection')
  const background = () => line.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(await background(), 'rgba(0, 0, 0, 0)', 'Active line must not cover the selection')
  await page.keyboard.press('ControlOrMeta+c')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'SELECT 2;')
  await page.click('#run')
  assert.deepEqual(await last(page), { type: 'run', sql: 'SELECT 2;' })
  await line.click()
  await page.locator('.cm-selectionBackground').waitFor({ state: 'detached' })
  assert.notEqual(await background(), 'rgba(0, 0, 0, 0)', 'Line highlight returns after deselection')
})

for (const theme of ['light', 'dark']) test(theme + ' query, filtering, copy, sorting and batches', async t => {
  const page = await open(t, 'query', 880, theme)
  const sql = 'SELECT *\nFROM "public"."customers"\nLIMIT 100;'
  await emit(page, { type: 'init', profile, label: 'PostgreSQL', dialect: 'PostgreSQL', tables, initial: sql, tableName: 'customers' })
  assert.equal(await page.textContent('#name'), 'Local development / store / customers')
  assert.equal(await page.textContent('#target'), 'dev@localhost:5432')
  await page.click('#run')
  const line = await page.locator('.cm-line').first().boundingBox()
  const number = await page.locator('.cm-lineNumbers').getByText('1', { exact: true }).boundingBox()
  assert.ok(Math.abs(line.y - number.y) < 2, 'The first line and its number should align')
  assert.deepEqual(await last(page), { type: 'run', sql })
  const rows = ['Maya Ortiz', 'Thomas Lee', 'Ada Clark', 'Julia Green', 'Niko West', 'Amir Lin', 'Sofia Bell'].map((name, i) =>
    [String(100 + i), name, name.split(' ')[0].toLowerCase() + '@example.com', i === 3 ? null : '2026-11-0' + (i+1)])
  const set = { columns: ['id','name','email','created_at'], columnKeys: tables[0].columns.map(c => c.key), rows }
  await emit(page, { type: 'results', ms: 24, sets: [set] })
  assert.equal(await page.locator('thead .column-key').count(), 2)
  assert.ok(await page.locator('th button:text("id")').getByRole('img', { name: 'Primary key' }).isVisible())
  await capture(page, theme)
  if (theme === 'dark' && process.env.DATACRAB_PREVIEW) {
    const preview = await open(t, 'preview', 1170)
    const [, explorer, query] = preview.frames()
    await emit(explorer, { type: 'profiles', profiles: [profile], choices, selected: 'a' })
    await emit(explorer, { type: 'catalog', tables })
    await explorer.locator('.chevron').first().click()
    await emit(query, { type: 'init', profile, label: 'PostgreSQL', dialect: 'PostgreSQL', tables, initial: sql, tableName: 'customers' })
    await emit(query, { type: 'results', ms: 24, sets: [set] })
    await preview.mouse.move(0, 0)
    await capture(preview, 'overview')
  }
  await page.click('th button:text("name")')
  assert.equal(await page.locator('tbody td').first().textContent(), '102')
  await page.fill('#filter', 'julia')
  assert.equal(await page.locator('tbody tr').count(), 1)
  assert.equal(await page.locator('th button:text("email")').getAttribute('title'), 'Indexed column')
  await page.locator('tbody td').nth(1).dblclick()
  assert.equal(await page.textContent('#value'), 'Julia Green')
  await page.keyboard.press('Escape')
  await page.click('#copy')
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^id\tname\temail\tcreated_at\n103\tJulia Green.*NULL/)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ControlOrMeta+Enter')
  assert.equal((await last(page)).sql, 'S')
  await emit(page, { type: 'results', ms: 33, sets: [set, { columns: ['a'], rows: [['<script>']] }] })
  await page.selectOption('#sets', { index: 1 })
  assert.equal(await page.locator('thead .column-key').count(), 0)
  assert.equal(await page.locator('td').textContent(), '<script>')
  await page.click('#run')
  await page.click('#stop')
  assert.equal((await last(page)).type, 'stop')
  await emit(page, { type: 'error', message: 'Stopped' })
  assert.equal(await page.textContent('#message'), 'Stopped')
})
