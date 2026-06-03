import * as XLSX from 'xlsx'
import { Document, Packer, Paragraph, Table, TableCell, TableRow, WidthType, BorderStyle } from 'docx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { MergeRange } from './recognizer'

export type { MergeRange }

export interface TableData {
  rows: string[][]
  merges: MergeRange[]
}

function isCovered(r: number, c: number, merges: MergeRange[]) {
  return merges.some(m =>
    r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 &&
    !(r === m.r1 && c === m.c1),
  )
}

function getMaster(r: number, c: number, merges: MergeRange[]): MergeRange | undefined {
  return merges.find(m => m.r1 === r && m.c1 === c)
}

export function exportToExcel(data: TableData, filename = 'table.xlsx') {
  const ws = XLSX.utils.aoa_to_sheet(data.rows)
  if (data.merges.length > 0) {
    ws['!merges'] = data.merges.map(m => ({
      s: { r: m.r1, c: m.c1 },
      e: { r: m.r2, c: m.c2 },
    }))
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
  XLSX.writeFile(wb, filename)
}

export function exportToHTML(data: TableData, filename = 'table.html') {
  const { rows, merges } = data
  const tableRows = rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      if (isCovered(r, c, merges)) return ''
      const m = getMaster(r, c, merges)
      const attrs = m
        ? ` rowspan="${m.r2 - m.r1 + 1}" colspan="${m.c2 - m.c1 + 1}"`
        : ''
      return `    <td${attrs}>${cell}</td>`
    }).filter(Boolean).join('\n')
    return `  <tr>\n${cells}\n  </tr>`
  }).join('\n')

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    table { border-collapse: collapse; }
    td { border: 1px solid #333; padding: 6px 12px; min-width: 60px; }
    tr:first-child td { background: #f0f5ff; font-weight: bold; }
  </style>
</head>
<body>
<table>
${tableRows}
</table>
</body>
</html>`

  download(html, filename, 'text/html')
}

export async function exportToWord(data: TableData, filename = 'table.docx') {
  const { rows, merges } = data
  const cols = rows[0]?.length ?? 1
  const cellWidth = Math.floor(9000 / cols)

  const tableRows = rows.map((row, r) => {
    const children: TableCell[] = []
    for (let c = 0; c < row.length; c++) {
      if (isCovered(r, c, merges)) continue
      const m = getMaster(r, c, merges)
      children.push(
        new TableCell({
          children: [new Paragraph(row[c])],
          width: { size: cellWidth * (m ? m.c2 - m.c1 + 1 : 1), type: WidthType.DXA },
          columnSpan: m ? m.c2 - m.c1 + 1 : 1,
          rowSpan: m ? m.r2 - m.r1 + 1 : 1,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1 },
            bottom: { style: BorderStyle.SINGLE, size: 1 },
            left: { style: BorderStyle.SINGLE, size: 1 },
            right: { style: BorderStyle.SINGLE, size: 1 },
          },
        }),
      )
    }
    return new TableRow({ children })
  })

  const doc = new Document({
    sections: [{ children: [new Table({ rows: tableRows })] }],
  })

  const blob = await Packer.toBlob(doc)
  downloadBlob(blob, filename)
}

export function exportToPDF(data: TableData, filename = 'table.pdf') {
  const doc = new jsPDF()
  const { rows, merges } = data

  // Build display rows, filling covered cells with empty string for layout
  const body = rows.slice(1).map((row, rowIdx) => {
    return row.map((cell, c) => {
      const r = rowIdx + 1
      if (isCovered(r, c, merges)) return ''
      return cell
    })
  })

  autoTable(doc, {
    head: [rows[0]],
    body,
    styles: { font: 'helvetica', fontSize: 10 },
    headStyles: { fillColor: [66, 133, 244] },
    didParseCell(hookData) {
      const r = hookData.row.index + (hookData.section === 'body' ? 1 : 0)
      const c = hookData.column.index
      const m = getMaster(r, c, merges)
      if (m) {
        hookData.cell.colSpan = m.c2 - m.c1 + 1
        hookData.cell.rowSpan = m.r2 - m.r1 + 1
      }
    },
  })
  doc.save(filename)
}

export async function copyToClipboard(data: TableData): Promise<void> {
  const { rows, merges } = data

  // TSV for Excel
  const tsv = rows.map(row => row.join('\t')).join('\n')

  // HTML table for Word (preserves merges)
  const tdStyle = 'border:1px solid #000;padding:6pt 12pt;font-size:16pt;font-family:Calibri,Arial,sans-serif;min-width:80pt;mso-table-lspace:0;'
  const tableRows = rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      if (isCovered(r, c, merges)) return ''
      const m = getMaster(r, c, merges)
      const attrs = m ? ` rowspan="${m.r2 - m.r1 + 1}" colspan="${m.c2 - m.c1 + 1}"` : ''
      return `<td${attrs} style="${tdStyle}"><span style="font-size:16pt">${cell}</span></td>`
    }).filter(Boolean).join('')
    return `<tr>${cells}</tr>`
  }).join('')
  const html = `<html><body><table style="border-collapse:collapse;font-size:16pt;font-family:Calibri,Arial,sans-serif">${tableRows}</table></body></html>`

  await navigator.clipboard.write([
    new ClipboardItem({
      'text/plain': new Blob([tsv], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    }),
  ])
}

function download(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  downloadBlob(blob, filename)
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
