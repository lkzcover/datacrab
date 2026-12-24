const { Client, Query } = require('pg')
const { collector } = require('../results')

function quote(name) {
  return '"' + name.replaceAll('"', '""') + '"'
}

async function execute(profile, sql, limit, signal) {
  const { host, port, database, user, password, tls } = profile
  const client = new Client({
    host, port, database, user, password: () => password,
    ssl: tls === 'off' ? false : { rejectUnauthorized: tls === 'verify' },
    application_name: 'DataCrab', connectionTimeoutMillis: 8000, statement_timeout: 30000,
    // Preserve the server's textual precision for dates, numbers, arrays and JSON.
    types: { getTypeParser: () => value => value }
  })
  const close = () => client.end().catch(() => {})
  signal.addEventListener('abort', close, { once: true })
  client.on('error', close)
  try {
    await client.connect().catch(error => {
      if (error.message !== 'The server does not support SSL connections') throw error
      const local = ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase())
      throw new Error('PostgreSQL declined TLS. ' + (local
        ? 'For a local server without SSL, select TLS → Off and click Test.'
        : 'Check the host and port, or enable SSL on the server.'))
    })
    signal.throwIfAborted()
    const output = collector(limit)
    const byResult = new Map()
    const results = await new Promise((resolve, reject) => {
      const query = new Query({ text: sql, rowMode: 'array' })
      query.on('row', (row, result) => {
        if (!byResult.has(result)) byResult.set(result, output.start(result.fields.map(f => f.name)))
        output.append(byResult.get(result), row)
      })
      query.once('error', reject)
      query.once('end', resolve)
      client.query(query)
    })
    return [results].flat().map(result => ({
      ...(byResult.get(result) || output.start(result.fields.map(f => f.name))),
      sources: result.fields.map(f => f.tableID && f.columnID ? f.tableID + ':' + f.columnID : null),
      command: result.command, count: result.rowCount
    }))
  } finally {
    signal.removeEventListener('abort', close)
    await close()
  }
}

module.exports = {
  id: 'postgres', label: 'PostgreSQL', dialect: 'PostgreSQL', port: 5432, database: 'postgres',
  execute,
  databases: `SELECT datname FROM pg_catalog.pg_database
    WHERE datallowconn AND NOT datistemplate AND has_database_privilege(oid, 'CONNECT')
    ORDER BY datname`,
  catalog: `SELECT n.nspname, c.relname,
      CASE WHEN c.relkind IN ('v', 'm') THEN 'view' ELSE 'table' END,
      a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod),
      CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END,
      idx.key_kind, idx.indrelid::text || ':' || idx.attnum
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN (
      SELECT i.indrelid, k.attnum,
        CASE WHEN bool_or(i.indisprimary) THEN 'primary' ELSE 'index' END AS key_kind
      FROM pg_catalog.pg_index i
      CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, pos)
      WHERE i.indisvalid AND k.pos <= i.indnkeyatts AND k.attnum > 0
      GROUP BY i.indrelid, k.attnum
    ) idx ON idx.indrelid = a.attrelid AND idx.attnum = a.attnum
    WHERE c.relkind IN ('r','p','v','m','f') AND n.nspname !~ '^pg_'
      AND n.nspname <> 'information_schema' AND has_schema_privilege(n.oid, 'USAGE')
      AND has_table_privilege(c.oid, 'SELECT')
    ORDER BY n.nspname, c.relname, a.attnum`,
  preview: ({ schema, name }) => `SELECT *\nFROM ${quote(schema)}.${quote(name)}\nLIMIT 100;`
}
