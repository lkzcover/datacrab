const vscode = acquireVsCodeApi()
const $ = id => document.getElementById(id)
const send = (type, payload = {}) => vscode.postMessage({ type, ...payload })
function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (className) node.className = className
  return node
}

const paths = {
  database: 'M3 5a9 3.5 0 1 0 18 0a9 3.5 0 1 0-18 0M3 5v14c0 4.6 18 4.6 18 0V5M3 12c0 4.6 18 4.6 18 0',
  edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  query: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  right: 'M9 5l7 7-7 7',
  table: 'M3 4h18v16H3zM3 9h18M9 9v11M3 14h18',
  primary: 'M10 10a6 6 0 1 1 4 4l-2 2H9v3H6v2H3v-4zM17 7h.01',
  index: 'M9 3h6v5H9zM12 8v4M5 16v-4h14v4M2 16h6v5H2zM16 16h6v5h-6z',
  view: 'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  schema: 'M12 3l10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  run: 'M6 4v16l13-8z',
  stop: 'M5 5h14v14H5z',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  plus: 'M5 12h14M12 5v14',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  down: 'M5 9l7 7 7-7'
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
function markColumn(node, key) {
  if (key !== 'primary' && key !== 'index') return
  const label = key === 'primary' ? 'Primary key' : 'Indexed column'
  const marker = element('span', null, 'column-key ' + key)
  marker.setAttribute('role', 'img')
  marker.setAttribute('aria-label', label)
  marker.append(icon(key))
  node.prepend(marker)
  node.title = node.title ? node.title + ' · ' + label : label
}
for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon))
