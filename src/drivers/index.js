const drivers = [require('./postgres'), require('./mssql')]
const choices = drivers.map(({ id, label, port, database, dialect }) => ({ id, label, port, database, dialect }))

function driver(id) {
  const found = drivers.find(d => d.id === id)
  if (!found) throw new Error('Unknown database driver.')
  return found
}

async function run(profile, sql, signal, limit = 1000) {
  if (typeof sql !== 'string' || !sql.trim()) throw new Error('Enter a SQL statement.')
  signal.throwIfAborted()
  try {
    const result = await driver(profile.driver).execute(profile, sql, limit, signal)
    signal.throwIfAborted()
    return result
  } catch (error) {
    if (signal.aborted) throw new Error('Stopped waiting for the query. Check the server before retrying writes.')
    const message = error.message || 'Database operation failed.'
    throw new Error(profile.password ? message.replaceAll(profile.password, '••••') : message)
  }
}

async function browse(profile, signal) {
  const [result] = await run(profile, driver(profile.driver).catalog, signal, 25000)
  const tables = []
  for (const [schema, name, kind, column, type, nullable] of result.rows) {
    let table = tables.at(-1)
    if (!table || table.schema !== schema || table.name !== name) {
      table = { schema, name, kind, columns: [] }
      tables.push(table)
    }
    if (column != null) table.columns.push({ name: column, type, nullable: nullable === 'YES' })
  }
  return { tables, truncated: result.truncated }
}

module.exports = { driver, choices, run, browse }
