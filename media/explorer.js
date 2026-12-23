const form = $('form')
const fields = form.elements
const expanded = new Set()
const collapsed = new Set()
let profiles = [], choices = [], selected, editing, tables = []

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
  fields.database.value = choice.database
  fields.password.value = ''
}
form.oninput = () => { busy(false); tlsHint() }
form.onsubmit = event => { event.preventDefault(); submit('save') }
$('test').onclick = () => submit('test')
$('cancel').onclick = hideForm
$('remove').onclick = () => { busy(true); send('remove', { id: editing.id }) }
$('add').onclick = () => showForm()
$('edit').onclick = () => showForm(selected)
$('query').onclick = () => send('query')
$('profiles').onchange = event => send('select', { id: event.target.value })
$('filter').oninput = renderTree

function renderTree() {
  const search = $('filter').value.trim().toLowerCase()
  const matches = text => text.toLowerCase().includes(search)
  const groups = new Map()
  tables.forEach((table, index) => {
    if (!matches(table.schema + '.' + table.name) && !table.columns.some(c => matches(c.name))) return
    if (!groups.has(table.schema)) groups.set(table.schema, [])
    groups.get(table.schema).push({ table, index })
  })
  const tree = $('tree')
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
      preview.onclick = () => send('preview', { id: selected.id, index })
      const columns = element('div')
      function reveal(open) {
        toggle.setAttribute('aria-expanded', String(open))
        columns.replaceChildren()
        if (!open) return
        for (const column of table.columns) {
          const line = element('div', null, 'column line')
          line.title = column.name + ' · ' + column.type + (column.nullable ? '' : ' · NOT NULL')
          line.append(element('span', column.name, 'clip flex'), element('small', column.type, 'clip'))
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
}

window.addEventListener('message', ({ data }) => {
  switch (data.type) {
    case 'profiles':
      profiles = data.profiles
      choices = data.choices
      selected = profiles.find(p => p.id === data.selected)
      $('driver').replaceChildren(...choices.map(c => new Option(c.label, c.id)))
      $('profiles').replaceChildren(...profiles.map(p => new Option(p.name + ' · ' + p.database, p.id)))
      if (selected) {
        $('profiles').value = selected.id
        $('name').textContent = selected.name
        $('target').textContent = choices.find(d => d.id === selected.driver).label + ' · ' + selected.database
        $('target').title = selected.user + '@' + selected.host + ':' + selected.port
        $('info').className = ''
        $('info').textContent = 'Loading schema…'
        tables = []
        expanded.clear()
        collapsed.clear()
        $('filter').value = ''
        $('tree').replaceChildren()
      }
      if (data.add || !selected) showForm()
      else hideForm()
      break
    case 'add': showForm(); break
    case 'tested': busy(false, 'Connection successful', 'success'); break
    case 'cancelled': busy(false); break
    case 'error': busy(false, data.message, 'danger'); break
    case 'failure':
      $('info').className = 'danger'
      $('info').textContent = data.message
      break
    case 'catalog':
      $('info').textContent = data.truncated ? 'Large schema. Only part of the catalog is shown.' : ''
      tables = data.tables
      renderTree()
      break
  }
})
send('ready')
