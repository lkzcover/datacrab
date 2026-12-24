const vscode = require('vscode')
const fs = require('node:fs')
const { randomBytes } = require('node:crypto')
const { choices, driver, browse, run, listDatabases } = require('./drivers')
const { load, publicProfile, parse, store } = require('./profiles')
const { window, commands, Uri } = vscode

function page(context, webview, name) {
  const media = Uri.joinPath(context.extensionUri, 'media')
  const dist = Uri.joinPath(context.extensionUri, 'dist')
  webview.options = { enableScripts: true, localResourceRoots: [media, dist] }
  webview.html = fs.readFileSync(Uri.joinPath(media, name + '.html').fsPath, 'utf8')
    .replaceAll('{{source}}', webview.cspSource)
    .replaceAll('{{media}}', webview.asWebviewUri(media).toString())
    .replaceAll('{{dist}}', webview.asWebviewUri(dist).toString())
    .replaceAll('{{nonce}}', randomBytes(18).toString('base64'))
}

function openQuery(context, { password, ...profile }, tables = [], table) {
  const db = driver(profile.driver)
  const initial = table ? db.preview(table) : ''
  const sourceKeys = new Map()
  for (const item of tables) {
    for (const column of item.columns) {
      if (column.source && column.key) sourceKeys.set(column.source, column.key)
    }
  }
  const previewKeys = new Map(table?.columns.map(column => [column.name, column.key]))
  const panel = window.createWebviewPanel('datacrab.sql', (table?.name || 'SQL') + ' · ' + profile.name + ' / ' + profile.database,
    vscode.ViewColumn.Active, { retainContextWhenHidden: true })
  const webview = panel.webview
  let job, disposed = false
  let first = true
  panel.onDidDispose(() => {
    disposed = true
    job?.abort()
  })
  context.subscriptions.push(panel)
  async function execute(sql) {
    if (job || disposed) return
    job = new AbortController()
    const start = Date.now()
    try {
      const current = (await load(context.secrets)).find(p => p.id === profile.id)
      if (current?.revision !== profile.revision) throw new Error('Connection changed or removed. Open a new query.')
      const results = await run({ ...current, database: profile.database }, sql, job.signal)
      const sets = results.map(({ sources, ...set }) => {
        // Without source IDs, names are reliable only in the generated single-table preview.
        if (sources) set.columnKeys = sources.map(source => sourceKeys.get(source))
        else if (table && sql.trim() === initial) set.columnKeys = set.columns.map(name => previewKeys.get(name))
        return set
      })
      if (!disposed) await webview.postMessage({ type: 'results', sets, ms: Date.now() - start })
    } catch (error) {
      if (!disposed) await webview.postMessage({ type: 'error', message: error.message })
    } finally {
      job = undefined
    }
  }
  webview.onDidReceiveMessage(async message => {
    if (message?.type === 'ready') {
      await webview.postMessage({ type: 'init', profile: publicProfile(profile), dialect: db.dialect,
        label: db.label, tables, tableName: table?.name, initial, preview: !!table && first })
      if (table && first) {
        first = false
        await execute(initial)
      }
    } else if (message?.type === 'run') await execute(message.sql)
    else if (message?.type === 'stop') job?.abort()
  })
  page(context, webview, 'query')
}

function activate(context) {
  const { secrets, subscriptions } = context
  let sidebar, ready = false, pendingAdd = false, selected, databases, browsing
  const catalogs = new Map()
  const post = message => sidebar?.webview.postMessage(message)

  async function loadCatalog(database) {
    if (!databases?.includes(database) || catalogs.has(database)) return
    const { signal } = browsing
    catalogs.set(database, null)
    try {
      const data = await browse({ ...selected, database }, signal)
      if (signal.aborted) return
      catalogs.set(database, data.tables)
      await post({ type: 'catalog', database, ...data })
    } catch (error) {
      if (signal.aborted) return
      catalogs.delete(database)
      await post({ type: 'failure', database, message: error.message })
    }
  }

  async function newQuery(profile) {
    const active = () => profile.id === selected?.id && profile.revision === selected.revision
    let database = profile.database
    if (!database) {
      const names = active() && databases ? databases : await listDatabases(profile, new AbortController().signal)
      if (!names.length) return window.showInformationMessage('No accessible databases.')
      database = await window.showQuickPick(names, { placeHolder: 'Select a database on ' + profile.name })
      if (!database) return
    }
    const tables = active() ? catalogs.get(database) : undefined
    openQuery(context, { ...profile, database }, tables ?? [])
  }

  async function refresh(id = selected?.id ?? context.workspaceState.get('activeConnection'), discovered) {
    browsing?.abort()
    const controller = browsing = new AbortController()
    databases = undefined
    catalogs.clear()
    const list = await load(secrets)
    if (controller.signal.aborted) return
    selected = list.find(p => p.id === id) || list[0]
    await context.workspaceState.update('activeConnection', selected?.id)
    if (controller.signal.aborted) return
    const add = pendingAdd
    pendingAdd = false
    await post({ type: 'profiles', profiles: list.map(publicProfile), choices, selected: selected?.id, add })
    if (!selected || controller.signal.aborted) return
    if (selected.database) {
      databases = [selected.database]
      return loadCatalog(selected.database)
    }
    try {
      const names = discovered && discovered.revision === selected.revision
        ? discovered.names : await listDatabases(selected, controller.signal)
      if (controller.signal.aborted) return
      databases = names
      await post({ type: 'databases', databases })
    } catch (error) {
      if (!controller.signal.aborted) await post({ type: 'failure', message: error.message })
    }
  }

  async function handle(message) {
    switch (message?.type) {
      case 'ready':
        ready = true
        return refresh()
      case 'select':
        return refresh(message.id)
      case 'expand':
        if (selected?.id === message.id) return loadCatalog(message.database)
        return
      case 'query':
        if (selected && selected.id === message.id) return newQuery(selected)
        return
      case 'preview': {
        if (!selected || selected.id !== message.id) return
        const database = selected.database || message.database
        const catalog = catalogs.get(database)
        const table = catalog?.[message.index]
        if (Number.isInteger(message.index) && table) {
          openQuery(context, { ...selected, database }, catalog, table)
        }
        return
      }
      case 'test':
      case 'save': {
        const previous = message.input.id ? selected : undefined
        if (message.input.id && previous?.id !== message.input.id) throw new Error('Select the connection again.')
        const profile = parse(message.input, previous)
        const { signal } = new AbortController()
        let names
        if (profile.database) await run(profile, 'SELECT 1', signal)
        else names = await listDatabases(profile, signal)
        if (message.type === 'test') return post({ type: 'tested' })
        await store(secrets, profile, previous)
        return refresh(profile.id, { revision: profile.revision, names })
      }
      case 'remove': {
        const previous = selected
        if (!previous || previous.id !== message.id) return
        const action = await window.showWarningMessage('Remove “' + previous.name + '” from DataCrab?',
          { modal: true, detail: 'This deletes the saved connection and password only.' }, 'Remove')
        if (action !== 'Remove') return post({ type: 'cancelled' })
        await store(secrets, null, previous)
        return refresh()
      }
    }
  }

  subscriptions.push(window.registerWebviewViewProvider('datacrab.explorer', {
    resolveWebviewView(view) {
      sidebar = view
      view.onDidDispose(() => {
        ready = false
        sidebar = undefined
        browsing?.abort()
      })
      view.webview.onDidReceiveMessage(message => handle(message).catch(error =>
        post({ type: 'error', message: error.message })))
      page(context, view.webview, 'explorer')
    }
  }, { webviewOptions: { retainContextWhenHidden: true } }))
  const open = () => commands.executeCommand('datacrab.explorer.focus')
  const add = async () => {
    if (ready) await post({ type: 'add' })
    else pendingAdd = true
    await open()
  }
  const register = (id, action) => subscriptions.push(commands.registerCommand('datacrab.' + id, action))
  register('open', open)
  register('add', add)
  register('refresh', () => ready ? refresh() : open())
  register('query', async () => {
    const list = await load(secrets)
    if (!list.length) return add()
    const choice = list.length === 1 ? list[0] : (await window.showQuickPick(
      list.map(profile => ({ label: profile.name, description: (profile.database || 'All databases') + ' · ' + profile.host, profile })),
      { placeHolder: 'Select a database connection' }))?.profile
    if (choice) return newQuery(choice)
  })
}

module.exports = { activate }
