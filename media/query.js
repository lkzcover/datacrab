let readSql, sets, rows, sort, running = false
const shortcut = navigator.platform.includes('Mac') ? '⌘ ↵' : 'Ctrl ↵'
$('shortcut').textContent = shortcut

function status(message, error = false) {
  $('message').textContent = message
  $('message').className = error ? 'danger' : ''
  $('message').hidden = !message
  $('grid').hidden = !!message
}

function start() {
  running = true
  $('stop').hidden = false
  $('run').hidden = true
  $('sets').hidden = $('search').hidden = $('copy').hidden = true
  $('heading').hidden = false
  $('count').textContent = ''
  $('time').replaceChildren()
  $('grid').replaceChildren()
  status('Running query…')
}

function run() {
  if (running || !readSql) return
  const sql = readSql()
  if (!sql.trim()) return
  start()
  send('run', { sql })
}

function selectSet() {
  sort = undefined
  $('filter').value = ''
  render()
}

const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
function render() {
  const { columns, columnKeys, rows: source, truncated, command, count } = sets[$('sets').selectedIndex]
  $('copy').hidden = $('search').hidden = !columns.length
  if (!columns.length) {
    $('count').textContent = ''
    status((command || 'Query completed') + (count == null ? '' : ' · ' + count + ' rows affected'))
    return
  }
  const filter = $('filter').value.trim().toLowerCase()
  rows = source.filter(row => !filter || row.some(value => (value ?? 'NULL').toLowerCase().includes(filter)))
  if (sort) {
    const { index, direction } = sort
    rows.sort((a, b) => direction * compare.compare(a[index] ?? '', b[index] ?? ''))
  }
  $('count').textContent = (filter ? rows.length + ' of ' : '') + source.length +
    (source.length === 1 ? ' row' : ' rows') + (truncated ? ' · truncated' : '')
  const table = element('table')
  const head = table.createTHead().insertRow()
  head.append(element('th', '#'))
  columns.forEach((name, index) => {
    const th = element('th')
    const button = element('button', name || '(unnamed)')
    markColumn(button, columnKeys?.[index])
    if (sort?.index === index) {
      th.setAttribute('aria-sort', sort.direction > 0 ? 'ascending' : 'descending')
      button.append(sort.direction > 0 ? ' ↑' : ' ↓')
    }
    button.onclick = () => {
      sort = { index, direction: sort?.index === index ? -sort.direction : 1 }
      render()
    }
    th.append(button)
    head.append(th)
  })
  const body = table.createTBody()
  rows.forEach((row, i) => {
    const tr = body.insertRow()
    tr.append(element('th', i + 1))
    row.forEach((value, index) => {
      const td = element('td', value ?? 'NULL', value === null ? 'null' : '')
      td.title = 'Double-click to inspect'
      td.ondblclick = () => {
        $('column').textContent = columns[index] || '(unnamed)'
        $('value').textContent = value ?? 'NULL'
        $('cell').showModal()
      }
      tr.append(td)
    })
  })
  $('grid').replaceChildren(table)
  if (!rows.length) $('grid').append(element('p', filter ? 'No matching rows' : 'No rows returned', 'empty'))
  status('')
}

$('run').onclick = run
$('stop').onclick = () => send('stop')
$('filter').oninput = render
$('sets').onchange = selectSet
async function copy(button, text) {
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = 'Copied'
  } catch {
    button.textContent = 'Copy failed'
  }
  setTimeout(() => button.replaceChildren(icon('copy')), 1600)
}
$('closeCell').onclick = () => $('cell').close()
$('copyCell').onclick = () => copy($('copyCell'), $('value').textContent)
$('copy').onclick = () => {
  const { columns } = sets[$('sets').selectedIndex]
  const field = value => /[\t\n\r"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value ?? 'NULL'
  copy($('copy'), [columns, ...rows].map(row => row.map(field).join('\t')).join('\n'))
}

window.addEventListener('message', ({ data }) => {
  if (data.type === 'init') {
    const p = data.profile
    const title = [p.name, p.database, data.tableName].filter(Boolean).join(' / ')
    $('name').textContent = $('name').title = title
    $('target').textContent = p.user + '@' + p.host + ':' + p.port
    $('driver').textContent = data.label
    readSql = createSqlEditor($('editor'), data, run)
    $('run').disabled = false
    if (data.preview) start()
    else status('Select SQL or run the full query with ' + shortcut)
    return
  }
  running = false
  $('stop').hidden = true
  $('run').hidden = false
  if (data.type === 'error') return status(data.message, true)
  if (data.type !== 'results') return
  sets = data.sets
  $('time').replaceChildren(icon('clock'), data.ms + ' ms')
  $('sets').replaceChildren(...sets.map((_, i) => new Option('Result ' + (i + 1))))
  $('sets').hidden = sets.length <= 1
  $('heading').hidden = !$('sets').hidden
  selectSet()
})
send('ready')
