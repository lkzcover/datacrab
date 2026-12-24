const { Connection, Request } = require('tedious')
const { collector } = require('../results')

function quote(name) {
  return '[' + name.replaceAll(']', ']]') + ']'
}

async function execute(profile, sql, limit, signal) {
  const { host, port, database, user, password, tls } = profile
  const connection = new Connection({
    server: host,
    authentication: { type: 'default', options: { userName: user, password } },
    options: {
      port, database, appName: 'DataCrab', connectTimeout: 8000, requestTimeout: 30000,
      encrypt: tls !== 'off', trustServerCertificate: tls === 'trust'
    }
  })
  const close = () => connection.close()
  signal.addEventListener('abort', close, { once: true })
  try {
    return await new Promise((resolve, reject) => {
      connection.on('error', reject)
      connection.once('end', () => reject(new Error('SQL Server connection closed.')))
      connection.connect(error => {
        if (error || signal.aborted) return reject(error || signal.reason)
        const output = collector(limit)
        let current
        const request = new Request(sql, (error, count) => {
          if (error) return reject(error)
          if (!output.sets.length) output.start([]).count = count
          resolve(output.sets)
        })
        request.on('columnMetadata', columns => {
          current = output.start(columns.map(c => c.colName))
        })
        request.on('row', columns => output.append(current, columns.map(c => c.value)))
        function done(count) {
          if (current) current.count = count
          else if (count != null) output.start([]).count = count
          current = undefined
        }
        request.on('done', done)
        request.on('doneInProc', done)
        connection.execSqlBatch(request)
      })
    })
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}

module.exports = {
  id: 'mssql', label: 'SQL Server', dialect: 'MSSQL', port: 1433, database: 'master',
  execute,
  databases: `SELECT name FROM sys.databases
    WHERE state = 0 AND HAS_DBACCESS(name) = 1
    ORDER BY name`,
  catalog: `SELECT s.name, o.name, CASE WHEN o.type = 'V' THEN 'view' ELSE 'table' END,
      c.name, TYPE_NAME(c.user_type_id), CASE WHEN c.is_nullable = 0 THEN 'NO' ELSE 'YES' END,
      idx.key_kind
    FROM sys.objects o
    JOIN sys.schemas s ON s.schema_id = o.schema_id
    JOIN sys.columns c ON c.object_id = o.object_id
    LEFT JOIN (
      SELECT ic.object_id, ic.column_id,
        CASE WHEN MAX(CAST(i.is_primary_key AS int)) = 1 THEN 'primary' ELSE 'index' END AS key_kind
      FROM sys.index_columns ic
      JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      WHERE ic.key_ordinal > 0 AND i.is_disabled = 0 AND i.is_hypothetical = 0
      GROUP BY ic.object_id, ic.column_id
    ) idx ON idx.object_id = c.object_id AND idx.column_id = c.column_id
    WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0
    ORDER BY s.name, o.name, c.column_id`,
  preview: ({ schema, name }) => `SELECT TOP (100) *\nFROM ${quote(schema)}.${quote(name)};`
}
