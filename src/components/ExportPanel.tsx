import { useState } from 'react'
import { TableData, exportToExcel, exportToHTML, exportToWord, exportToPDF, copyToClipboard } from '../lib/exporters'
import './ExportPanel.css'

interface Props {
  data: TableData | null
}

export default function ExportPanel({ data }: Props) {
  const disabled = !data || data.rows.length === 0
  const [copied, setCopied] = useState(false)

  const handle = (fn: () => void) => {
    if (disabled) return
    fn()
  }

  async function handleCopy() {
    if (disabled || !data) return
    await copyToClipboard(data)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="export-panel">
      <button
        className={`btn-export copy${copied ? ' copied' : ''}`}
        disabled={disabled}
        onClick={handleCopy}
      >
        {copied ? '已复制 ✓' : '复制'}
      </button>
      <span className="export-sep" />
      <span className="export-label">导出为：</span>
      <button
        className="btn-export excel"
        disabled={disabled}
        onClick={() => handle(() => exportToExcel(data!))}
      >
        Excel
      </button>
      <button
        className="btn-export word"
        disabled={disabled}
        onClick={() => handle(() => exportToWord(data!))}
      >
        Word
      </button>
      <button
        className="btn-export html"
        disabled={disabled}
        onClick={() => handle(() => exportToHTML(data!))}
      >
        HTML
      </button>
      <button
        className="btn-export pdf"
        disabled={disabled}
        onClick={() => handle(() => exportToPDF(data!))}
      >
        PDF
      </button>
    </div>
  )
}
