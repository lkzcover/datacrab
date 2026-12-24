# DataCrab

Browse PostgreSQL and Microsoft SQL Server in VS Code. Find a table by column name, open a preview, then edit the SQL and run it in the same tab. Filter, sort and copy the rows you need.

![Expand the orders table, filter for paid orders, sort by total and copy the four matching rows.](docs/marketplace/datacrab.gif)

[Get started](#installation) · [12-second demo (MP4)](https://raw.githubusercontent.com/lkzcover/datacrab/main/docs/marketplace/datacrab.mp4) · [Report an issue](https://github.com/lkzcover/datacrab/issues)

_The demo and screenshots use sample data and simulated query results._

## Find a table by column name

Remember the column but forgot the table? Type `ordered_at` in the sidebar to see which tables and views contain it. Click a table name to preview up to 100 rows. DataCrab opens the generated SQL above the results, ready to edit.

![Dark theme showing a search for ordered_at in PostgreSQL and the four paid orders sorted by total.](docs/marketplace/postgresql.png)

Click the arrow beside a table to see its columns and data types. Search also matches schema, table and view names. After a schema change, click **Refresh** and reopen the preview.

In the sidebar and preview headers, a gold key marks primary key columns and a tree icon marks other index key columns. Hover over a column for details. PostgreSQL also shows these icons in custom queries when the server identifies the source column and its table is in the loaded catalog.

## Run a query

Click **New query** or run **DataCrab: New Query** from the Command Palette. The editor suggests SQL keywords and names from the loaded catalog. Select a statement and press **⌘Enter** on macOS or **Ctrl+Enter** on Windows and Linux. With no selection, **Run** executes the whole tab.

![Light theme showing a SQL Server query that groups orders by status and calculates the count and total for each group.](docs/marketplace/sql-server.png)

- **Compare results.** Run several statements together and use the result picker to switch between them. Drag the bottom right corner of the editor to give the grid more room.
- **Narrow the results.** Type in **Filter rows** to search the loaded rows. Click a column header to sort, then click again to reverse the order.
- **Inspect a value.** Double-click a cell to read or copy its full contents. To copy all visible rows with column headers, click the copy icon beside the filter. Paste the tab-separated values into a spreadsheet.

## Installation

DataCrab requires desktop VS Code 1.110 or later and a trusted workspace. Both database drivers are included.

In **Extensions**, open **… → Install from VSIX…** and select the DataCrab package. To build it from source, see [Development](#development).

Click the DataCrab icon in the Activity Bar or run **DataCrab: Open Databases** from the Command Palette (**⌘⇧P** on macOS or **Ctrl+Shift+P** on Windows and Linux).

## Connect to a database

1. **Choose a driver.** Select **PostgreSQL** or **SQL Server**. DataCrab fills in the default port and database. SQL Server uses SQL authentication over TCP.
2. **Enter the connection details.** Give the connection a recognizable name, then check the host and port. Enter a database name or clear **Database** to browse all accessible databases on the server. Enter your username and password.
3. **Check TLS.** Keep **Verify server certificate** when possible. **Trust server certificate** encrypts traffic but skips the server identity check. Use **Off** only for local development without TLS.
4. **Test and save.** Click **Test**, then **Save & connect**. Both run `SELECT 1` for a named database or fetch the database list for a server.

| Driver | Default port | Default database |
| --- | ---: | --- |
| PostgreSQL | 5432 | `postgres` |
| SQL Server | 1433 | `master` |

### Browse a server

With **Database** blank, DataCrab connects to `postgres` or `master` to list databases your account can access. If your login cannot connect to that default database, enter a specific database name. PostgreSQL templates and databases closed to connections are omitted.

Expand a database to load its schemas, tables and views. Search matches database names and objects in already loaded databases. **Refresh** reloads the list and clears cached schemas.

Click a table to preview it in its database. For **New query**, choose a database from the picker. Each SQL tab keeps its own database, shown in the tab title.

### Switch connections

Click the connection name at the top of the sidebar to switch databases. Existing SQL tabs stay connected to the profile shown above each query. DataCrab remembers your last selection for each workspace.

Use **+** to add a connection or the pencil to edit or remove one. Re-enter the password when changing the host, port, database, user, driver or TLS mode. After editing a profile, open a new query tab.

### PostgreSQL declines TLS

If you see “The server does not support SSL connections”, check the server with `SHOW ssl` from an existing session. For a local development server with `ssl = off`, choose **TLS → Off** and click **Test**. **Trust server certificate** still requires TLS.

## What happens when you run SQL

**The grid is read-only. SQL statements can change data.** Use a read-only login for browsing. Each run opens a fresh connection, so keep a transaction in one batch. Omit the client-side `GO` separator in SQL Server. **Stop** closes the connection and cannot guarantee rollback. Check the server before retrying a write.

DataCrab keeps up to 1,000 rows per result set and 8 MiB of display data per run. These limits apply to the grid. Use `WHERE`, `LIMIT` or `TOP` to reduce the work the database does. The sidebar loads up to 25,000 catalog rows per database. Connections time out after 8 seconds and statements or requests after 30 seconds.

## Privacy

DataCrab stores connection profiles and passwords in VS Code SecretStorage. The extension host connects directly to the database you choose. DataCrab requires no separate account and sends no telemetry.

## Development

Use Node.js 22.12 or later and npm. Open the extension folder in VS Code, run `npm ci` and press **F5**. The launch task bundles the extension and CodeMirror editor with esbuild.

Run `make` or `make build` to create `./builds/datacrab-<version>.vsix`. Make runs `npm ci` if the local `vsce` executable is missing.

To run the tests from a fresh checkout, use the following commands.

```sh
npm ci
npx playwright install chromium
npm test
```

The tests cover driver behavior, saved profiles and both webviews in Chromium. SQL Server events are simulated. Run `DATACRAB_PREVIEW=1 npm test` to save UI screenshots in `test-results/`.

- `node test/postgres.js` runs the PostgreSQL integration test in a temporary Docker container on loopback and removes it afterward.
- `sh test/host.sh` checks activation and commands in a temporary VS Code profile on macOS after building.

See [Adding a database driver](docs/drivers.md) for the adapter contract.
