import { basicSetup } from 'codemirror'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { sql, StandardSQL, PostgreSQL, MSSQL } from '@codemirror/lang-sql'

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--purple)' },
  { tag: [tags.string, tags.number, tags.bool], color: 'var(--green)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.operator], color: 'var(--accent)' }
])

window.createSqlEditor = (parent, data, run) => {
  const schema = Object.create(null)
  for (const table of data.tables) {
    const group = schema[table.schema] ??= Object.create(null)
    group[table.name] = table.columns.map(c => c.name)
  }
  const dialect = { PostgreSQL, MSSQL }[data.dialect] || StandardSQL
  const view = new EditorView({
    doc: data.initial, parent,
    extensions: [
      EditorView.cspNonce.of(document.querySelector('script[nonce]').nonce),
      keymap.of([{ key: 'Mod-Enter', run: () => { run(); return true } }]),
      basicSetup, sql({ dialect, schema, upperCaseKeywords: true }),
      syntaxHighlighting(colors), placeholder('Write a SQL query…')
    ]
  })
  view.focus()
  return () => {
    const { doc, selection } = view.state
    const range = selection.main
    return range.empty ? doc.toString() : doc.sliceString(range.from, range.to)
  }
}
