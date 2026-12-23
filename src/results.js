// Drivers stream rows into one budget per execution, including multi-statement batches.
function collector(limit) {
  let remaining = 8 * 1024 * 1024
  const sets = []
  function start(columns) {
    const set = { columns, rows: [], truncated: false }
    sets.push(set)
    return set
  }
  function append(set, values) {
    if (set.truncated) return
    if (set.rows.length >= limit) {
      set.truncated = true
      return
    }
    const row = values.map(display)
    for (const text of row) remaining -= 8 + (text === null ? 0 : Buffer.byteLength(text))
    if (remaining < 0) set.truncated = true
    else set.rows.push(row)
  }
  return { sets, start, append }
}

function display(value) {
  if (value == null) return null
  if (value instanceof Date) return value.toISOString()
  if (Buffer.isBuffer(value)) return '0x' + value.toString('hex')
  if (typeof value === 'object') return JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v)
  return String(value)
}

module.exports = { collector }
