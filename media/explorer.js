const form = $('form')
const fields = form.elements
const catalogs = new Map()
let profiles = [], choices = [], selected, editing

function tlsHint() {
  $('tlsHint').textContent = {
    verify: 'Credentials are saved in VS Code SecretStorage.',
    trust: 'Encrypted, but the server identity is not verified.',
    off: 'Traffic may be unencrypted. Use only for local development.'
  }[fields.tls.value]
}

function showForm(profile) {
  editing = profile
  form.reset()
  busy(false)
  $('browser').hidden = true
  form.hidden = false
  $('formTitle').textContent = profile ? 'Edit connection' : 'New connection'
  $('remove').hidden = $('clearLabel').hidden = !profile
  $('cancel').hidden = !profiles.length
  const defaults = choices[0]
  for (const key of ['driver', 'name', 'host', 'port', 'database', 'user', 'tls']) {
    fields[key].value = profile?.[key] ?? ({
      driver: defaults.id, name: '', host: 'localhost', port: defaults.port,
      database: defaults.database, user: '', tls: 'verify'
    })[key]
  }
  fields.password.placeholder = profile ? 'Leave blank to keep' : 'Optional'
  tlsHint()
  fields.name.focus()
}

function hideForm() {
  fields.password.value = ''
  form.hidden = true
  $('browser').hidden = false
}

function busy(value, message = '', state = '') {
  for (const field of fields) field.disabled = value
  fields.password.disabled = value || fields.clearPassword.checked
  $('feedback').className = state
  $('feedback').textContent = message
}

function submit(type) {
  if (!form.reportValidity()) return
  const input = Object.fromEntries(new FormData(form))
  input.id = editing?.id
  input.password ??= ''
  busy(true, 'Connecting…')
  send(type, { input })
}

$('driver').onchange = () => {
  const choice = choices.find(c => c.id === fields.driver.value)
  fields.port.value = choice.port
  if (fields.database.value.trim()) fields.database.value = choice.database
  fields.password.value = ''
}
form.oninput = () => { busy(false); tlsHint() }
form.onsubmit = event => { event.preventDefault(); submit('save') }
$('test').onclick = () => submit('test')
$('cancel').onclick = hideForm
$('remove').onclick = () => { busy(true); send('remove', { id: editing.id }) }
$('add').onclick = () => showForm()
$('edit').onclick = () => showForm(selected)
$('query').onclick = () => send('query', { id: selected.id })
$('profiles').onchange = event => send('select', { id: event.target.value })
$('filter').oninput = renderTree

function addDatabase(database) {
  const branch = element('details', null, 'database')
  const heading = element('summary')
  heading.title = database
  heading.append(icon('right'), icon('database'), element('strong', database, 'clip flex'))
  const info = element('div', null, 'notice')
  const tree = element('div')
  const catalog = { database, branch, info, tree, expanded: new Set(), collapsed: new Set() }
  catalogs.set(database, catalog)
  branch.append(heading, info, tree)
  branch.ontoggle = () => {
    if (!branch.isConnected || !branch.open || catalog.tables || catalog.loading) return
    catalog.loading = true
    info.className = 'notice'
    info.textContent = 'Loading schema…'
    send('expand', { id: selected.id, database })
  }
  $('tree').append(branch)
}

function renderTree() {
  const search = $('filter').value.trim().toLowerCase()
  let visible = 0
  for (const catalog of catalogs.values()) {
    const { database, branch, tables } = catalog
    const byName = branch && database.toLowerCase().includes(search)
    const filter = byName ? '' : search
    if (tables && catalog.filter !== filter) {
      catalog.matches = renderSchemas(catalog, filter)
      catalog.filter = filter
    }
    if (!branch) continue
    branch.hidden = !byName && !catalog.matches
    if (!branch.hidden) visible++
    if (!byName && catalog.matches) branch.open = true
  }
  if (!selected.database && catalogs.size) $('info').textContent = visible ? '' : 'No matches in database names or loaded schemas'
}

function renderSchemas({ database, tree, tables, expanded, collapsed }, search) {
  const matches = text => text.toLowerCase().includes(search)
  const groups = new Map()
  tables.forEach((table, index) => {
    if (!matches(table.schema + '.' + table.name) && !table.columns.some(c => matches(c.name))) return
    if (!groups.has(table.schema)) groups.set(table.schema, [])
    groups.get(table.schema).push({ table, index })
  })
  tree.replaceChildren()
  if (!groups.size) tree.append(element('p', search ? 'No matches' : 'No visible tables or views', 'empty'))
  for (const [schema, entries] of groups) {
    const section = element('details')
    const heading = element('summary')
    heading.append(icon('right'), icon('schema'), element('strong', schema, 'clip flex'), element('small', entries.length))
    section.open = !!search || !collapsed.has(schema)
    section.ontoggle = () => {
      if (!search && section.isConnected) section.open ? collapsed.delete(schema) : collapsed.add(schema)
    }
    section.append(heading)
    for (const { table, index } of entries) {
      const row = element('div', null, 'object line')
      const toggle = element('button', null, 'chevron')
      toggle.title = 'Show columns of ' + table.name
      toggle.setAttribute('aria-label', toggle.title)
      toggle.append(icon('right'))
      const preview = element('button', null, 'flex ' + table.kind)
      preview.title = 'Preview ' + schema + '.' + table.name + ' · first 100 rows'
      preview.append(icon(table.kind), element('span', table.name, 'clip flex'))
      preview.onclick = () => send('preview', { id: selected.id, index, ...(database && { database }) })
      const columns = element('div')
      function reveal(open) {
        toggle.setAttribute('aria-expanded', String(open))
        columns.replaceChildren()
        if (!open) return
        for (const column of table.columns) {
          const line = element('div', null, 'column line')
          line.title = column.name + ' · ' + column.type + (column.nullable ? '' : ' · NOT NULL')
          line.append(element('span', column.name, 'clip flex'), element('small', column.type, 'clip'))
          markColumn(line, column.key)
          columns.append(line)
        }
      }
      reveal(expanded.has(index) || (!!search && !matches(schema + '.' + table.name)))
      toggle.onclick = () => {
        const open = toggle.getAttribute('aria-expanded') !== 'true'
        open ? expanded.add(index) : expanded.delete(index)
        reveal(open)
      }
      row.append(toggle, preview)
      section.append(row, columns)
    }
    tree.append(section)
  }
  return groups.size
}

window.addEventListener('message', ({ data }) => {
  switch (data.type) {
    case 'profiles':
      profiles = data.profiles
      choices = data.choices
      selected = profiles.find(p => p.id === data.selected)
      $('driver').replaceChildren(...choices.map(c => new Option(c.label, c.id)))
      $('profiles').replaceChildren(...profiles.map(p => new Option(p.name + ' · ' + (p.database || 'All databases'), p.id)))
      catalogs.clear()
      if (selected) {
        $('profiles').value = selected.id
        $('name').textContent = selected.name
        $('target').textContent = choices.find(d => d.id === selected.driver).label + ' · ' + (selected.database || 'All databases')
        $('target').title = selected.user + '@' + selected.host + ':' + selected.port
        $('info').className = ''
        $('info').textContent = selected.database ? 'Loading schema…' : 'Loading databases…'
        $('query').disabled = !selected.database
        const hint = selected.database ? 'Find a table or column' : 'Find a database or loaded object'
        $('filter').placeholder = hint
        $('filter').setAttribute('aria-label', hint)
        $('filter').value = ''
        $('tree').replaceChildren()
        if (selected.database) catalogs.set(selected.database, {
          info: $('info'), tree: $('tree'), expanded: new Set(), collapsed: new Set()
        })
      }
      if (data.add || !selected) showForm()
      else hideForm()
      break
    case 'add': showForm(); break
    case 'tested': busy(false, 'Connection successful', 'success'); break
    case 'cancelled': busy(false); break
    case 'error': busy(false, data.message, 'danger'); break
    case 'databases':
      $('query').disabled = !data.databases.length
      $('info').textContent = data.databases.length ? '' : 'No accessible databases'
      data.databases.forEach(addDatabase)
      renderTree()
      break
    case 'failure': {
      const catalog = catalogs.get(data.database)
      if (catalog) catalog.loading = false
      const info = catalog?.info || $('info')
      info.classList.add('danger')
      info.textContent = data.message + (catalog?.branch ? ' Collapse and reopen to retry.' : '')
      break
    }
    case 'catalog': {
      const catalog = catalogs.get(data.database ?? selected.database)
      if (!catalog) return
      catalog.info.textContent = data.truncated ? 'Large schema. Only part of the catalog is shown.' : ''
      catalog.tables = data.tables
      renderTree()
      break
    }
  }
})
send('ready')
