# Adding a database driver

DataCrab keeps database clients in the extension host. The sidebar and query webviews use plain data and never import a client. The host reads saved passwords from SecretStorage and sends only public profile fields to webviews.

## Adapter

Create a CommonJS module in `src/drivers/` and add it to the list in `src/drivers/index.js`. Follow the PostgreSQL or SQL Server module.

| Export | Contract |
| --- | --- |
| `id` | Stable identifier stored with the connection |
| `label`, `port`, `database` | Display name and defaults for the connection form |
| `dialect` | CodeMirror SQL dialect name. Unrecognized names fall back to standard SQL. |
| `databases` | SQL returning one accessible database name per row, ordered by name |
| `catalog` | SQL returning rows ordered by namespace, object and column position |
| `preview({ schema, name })` | SQL selecting up to 100 rows. Quote each identifier separately and escape embedded delimiters. |
| `execute(profile, sql, limit, signal)` | Promise of result sets for one execution. Close resources after success, failure and abort. |

The common form supplies host, port, database, user, password and TLS mode (`verify`, `trust`, `off`). Implement the modes explicitly. Reject unsupported options. The connection test uses `SELECT 1` for a named database. An empty database selects server mode. The host runs `databases` on the driver's default database for testing and discovery, then passes a concrete database name to `execute` for each catalog, preview and query.

## Data shapes

Start each catalog row with the namespace, object name, kind (`table` or `view`), column name, display type and nullability (`YES` or `NO`). Use the database as the namespace for engines without schemas. The shared browser groups consecutive rows into objects.

The optional seventh field is the column's key type (`primary`, `index` or null). Return one row per column, giving primary keys precedence. Mark every key column of a composite index and skip columns stored only through `INCLUDE`.

If the driver reports source columns, use an eighth catalog field for the database-wide source ID and return a parallel `sources` array in each result set. Use null for unknown sources. PostgreSQL uses the table OID and attribute number joined by `:`. Drivers without `sources` get column icons by name only when running the original preview SQL.

Use `collector(limit)` from `src/results.js` to stream rows into result sets. Call `start(columns)` even when there are no rows, then `append(set, values)` for each row. Column names and row values are parallel arrays to preserve duplicate column names. Values become strings or null. For writes, use an empty column array and set `count` to the affected row count. Return the sets in execution order.

## Verification

For a future ClickHouse driver, map its database and table metadata into the catalog shape, choose a transport and implement its TLS options. Register the adapter and use the standard SQL editor or add a dialect mapping in `src/editor.js`. No sidebar or grid changes are needed for this contract.

Test quoting, empty results, errors, truncation, large integers, cancellation and cleanup. Verify a live connection, catalog and preview against a disposable server before release. Run `npm test` and inspect the VSIX created by `make`.
