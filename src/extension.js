const vscode = require('vscode')
const fs = require('node:fs')
const { randomBytes } = require('node:crypto')
const { choices, driver, browse, run } = require('./drivers')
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
  const panel = window.createWebviewPanel('datacrab.sql', (table?.name || 'SQL') + ' · ' + profile.name,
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
      const sets = await run(current, sql, job.signal)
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
        label: db.label, tables, initial, preview: !!table && first })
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
  let sidebar, ready = false, pendingAdd = false, selected, catalog, browsing
  const post = message => sidebar?.webview.postMessage(message)

  async function refresh(id = selected?.id ?? context.workspaceState.get('activeConnection')) {
    browsing?.abort()
    const controller = browsing = new AbortController()
    catalog = undefined
    const list = await load(secrets)
    if (controller.signal.aborted) return
    selected = list.find(p => p.id === id) || list[0]
    await context.workspaceState.update('activeConnection', selected?.id)
    if (controller.signal.aborted) return
    const add = pendingAdd
    pendingAdd = false
    await post({ type: 'profiles', profiles: list.map(publicProfile), choices, selected: selected?.id, add })
    if (!selected || controller.signal.aborted) return
    try {
      const data = await browse(selected, controller.signal)
      if (controller.signal.aborted) return
      catalog = data.tables
      await post({ type: 'catalog', ...data })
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
      case 'query':
        if (selected) openQuery(context, selected, catalog)
        return
      case 'preview': {
        const table = catalog?.[message.index]
        if (Number.isInteger(message.index) && table && selected?.id === message.id) {
          openQuery(context, selected, catalog, table)
        }
        return
      }
      case 'test':
      case 'save': {
        const previous = message.input.id ? selected : undefined
        if (message.input.id && previous?.id !== message.input.id) throw new Error('Select the connection again.')
        const profile = parse(message.input, previous)
        await run(profile, 'SELECT 1', new AbortController().signal)
        if (message.type === 'test') return post({ type: 'tested' })
        await store(secrets, profile, previous)
        return refresh(profile.id)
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
      list.map(profile => ({ label: profile.name, description: profile.database + ' · ' + profile.host, profile })),
      { placeHolder: 'Select a database connection' }))?.profile
    if (choice) openQuery(context, choice, choice.revision === selected?.revision ? catalog : [])
  })
}

module.exports = { activate }
