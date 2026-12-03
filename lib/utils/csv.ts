// lib/utils/csv.ts
// Builds a CSV that opens correctly in Excel and Google Sheets, and cannot run formulas.
//
// A cell that starts with = + - @ (or a tab / carriage return) is treated as a formula by
// spreadsheets, so a member who names their listing `=HYPERLINK("http://evil",...)` could attack
// whoever opens an export. Such cells are prefixed with an apostrophe, the standard defence.

export type Cell = string | number | boolean | null | undefined | Date

const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ''
  let text = value instanceof Date ? value.toISOString() : String(value)
  // A plain negative number is data, not a formula.
  if (FORMULA_START.test(text) && !(typeof value === 'number' && Number.isFinite(value))) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Header row plus data rows, CRLF line endings, with a byte-order mark so Excel reads UTF-8 (Gujarati, Hindi) correctly. */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(','))
  return `﻿${lines.join('\r\n')}\r\n`
}

/**
 * Reads CSV text (as exported by Excel, Google Sheets and banks): quoted cells, doubled quotes,
 * commas and line breaks inside quotes, CRLF or LF, and a leading byte-order mark.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const input = text.replace(/^﻿/, '')

  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}
