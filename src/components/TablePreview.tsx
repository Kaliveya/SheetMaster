import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { TableGrid, MergeRange } from '../lib/recognizer'
import { TableData } from '../lib/exporters'
import './TablePreview.css'

interface Pos { r: number; c: number }
interface Selection { start: Pos; end: Pos }

function norm(sel: Selection) {
  return {
    r1: Math.min(sel.start.r, sel.end.r),
    c1: Math.min(sel.start.c, sel.end.c),
    r2: Math.max(sel.start.r, sel.end.r),
    c2: Math.max(sel.start.c, sel.end.c),
  }
}

function isCovered(r: number, c: number, merges: MergeRange[]) {
  return merges.some(
    m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && !(r === m.r1 && c === m.c1),
  )
}

function getMaster(r: number, c: number, merges: MergeRange[]): MergeRange | undefined {
  return merges.find(m => m.r1 === r && m.c1 === c)
}

interface Props {
  grid: TableGrid
  onChange: (data: TableData) => void
}

export default function TablePreview({ grid, onChange }: Props) {
  const [cells, setCells] = useState<string[][]>(() =>
    Array.from({ length: grid.rows }, () => Array(grid.cols).fill('')),
  )
  const [merges, setMerges] = useState<MergeRange[]>(() => grid.merges)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editingCell, setEditingCell] = useState<Pos | null>(null)
  const isSelecting = useRef(false)
  const userAdjusted = useRef(false)
  const lastRecogSig = useRef(JSON.stringify(grid.merges))

  // Auto-scale table to fit container without scrollbars
  const scrollRef = useRef<HTMLDivElement>(null)
  const tableRef  = useRef<HTMLTableElement>(null)
  const [tableScale, setTableScale] = useState(1)

  const measureScale = useCallback(() => {
    const scroll = scrollRef.current
    const table  = tableRef.current
    if (!scroll || !table) return
    // offsetWidth/offsetHeight are layout dims — unaffected by CSS transform
    const nw = table.offsetWidth, nh = table.offsetHeight
    if (!nw || !nh) return
    const aw = scroll.clientWidth  - 24   // 12px padding each side
    const ah = scroll.clientHeight - 24
    const s  = Math.min(1, aw / nw, ah / nh)
    setTableScale(prev => Math.abs(prev - s) > 0.005 ? s : prev)
  }, [])

  // Recompute before each paint when data changes
  useLayoutEffect(() => { measureScale() }, [cells, merges, measureScale])

  // Recompute when container is resized
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const ro = new ResizeObserver(measureScale)
    ro.observe(scroll)
    return () => ro.disconnect()
  }, [measureScale])

  // When grid dimensions change: reset cells (preserve content), reset merges to recognition result
  useEffect(() => {
    setCells(prev =>
      Array.from({ length: grid.rows }, (_, r) =>
        Array.from({ length: grid.cols }, (_, c) => prev[r]?.[c] ?? ''),
      ),
    )
    setMerges(grid.merges)
    lastRecogSig.current = JSON.stringify(grid.merges)
    userAdjusted.current = false
    setSelection(null)
    setEditingCell(null)
  }, [grid.rows, grid.cols]) // eslint-disable-line react-hooks/exhaustive-deps

  // When recognition detects new merges (different from last sync) and user hasn't manually
  // overridden them, sync the new recognition result.
  useEffect(() => {
    if (userAdjusted.current) return
    const sig = JSON.stringify(grid.merges)
    if (sig !== lastRecogSig.current) {
      lastRecogSig.current = sig
      setMerges(grid.merges)
    }
  }) // runs every render — cheap sig comparison guards against unnecessary setState

  // Propagate changes upward
  useEffect(() => {
    onChange({ rows: cells, merges })
  }, [cells, merges, onChange])

  // Global mouseup to stop drag-selection
  useEffect(() => {
    const stop = () => { isSelecting.current = false }
    window.addEventListener('mouseup', stop)
    return () => window.removeEventListener('mouseup', stop)
  }, [])

  function startSelect(r: number, c: number) {
    setEditingCell(null)
    isSelecting.current = true
    const m = getMaster(r, c, merges)
    if (m) {
      setSelection({ start: { r: m.r1, c: m.c1 }, end: { r: m.r2, c: m.c2 } })
    } else {
      setSelection({ start: { r, c }, end: { r, c } })
    }
  }

  function handleTableMouseMove(e: React.MouseEvent) {
    if (!isSelecting.current) return
    const td = (e.target as Element).closest('td[data-r]') as HTMLElement | null
    if (!td) return
    const r = Number(td.dataset.r)
    const c = Number(td.dataset.c)
    setSelection(prev => (prev ? { ...prev, end: { r, c } } : null))
  }

  function updateCell(r: number, c: number, val: string) {
    setCells(prev => {
      const next = prev.map(row => [...row])
      next[r][c] = val
      return next
    })
  }

  const n = selection ? norm(selection) : null

  const canMerge = n ? n.r1 !== n.r2 || n.c1 !== n.c2 : false
  const canSplit = n ? merges.some(m => m.r1 === n.r1 && m.c1 === n.c1) : false

  function mergeCells() {
    if (!n || !canMerge) return
    userAdjusted.current = true
    const { r1, c1, r2, c2 } = n
    const filtered = merges.filter(
      m => m.r2 < r1 || m.r1 > r2 || m.c2 < c1 || m.c1 > c2,
    )
    setMerges([...filtered, { r1, c1, r2, c2 }])
    // Keep content only in top-left cell
    setCells(prev => {
      const next = prev.map(row => [...row])
      for (let r = r1; r <= r2; r++)
        for (let c = c1; c <= c2; c++)
          if (r !== r1 || c !== c1) next[r][c] = ''
      return next
    })
    setSelection({ start: { r: r1, c: c1 }, end: { r: r2, c: c2 } })
  }

  function splitCells() {
    if (!n || !canSplit) return
    userAdjusted.current = true
    setMerges(merges.filter(m => !(m.r1 === n.r1 && m.c1 === n.c1)))
    setSelection({ start: { r: n.r1, c: n.c1 }, end: { r: n.r1, c: n.c1 } })
  }

  function isSelected(r: number, c: number) {
    if (!n) return false
    return r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2
  }

  return (
    <div className="table-preview-wrapper">
      <div className="preview-toolbar">
        <span className="preview-label">实时预览 — 拖拽选择后可合并单元格</span>
        <div className="merge-actions">
          <button className="btn-action merge" disabled={!canMerge} onClick={mergeCells}>
            合并单元格
          </button>
          <button className="btn-action split" disabled={!canSplit} onClick={splitCells}>
            拆分单元格
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="table-scroll"
        onMouseLeave={() => { isSelecting.current = false }}
        onMouseMove={handleTableMouseMove}
      >
        <table
          ref={tableRef}
          className="preview-table"
          onMouseDown={e => e.preventDefault()}
          style={{ transform: `scale(${tableScale})`, transformOrigin: '0 0' }}
        >
          <tbody>
            {cells.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => {
                  if (isCovered(r, c, merges)) return null
                  const m = getMaster(r, c, merges)
                  const rowSpan = m ? m.r2 - m.r1 + 1 : 1
                  const colSpan = m ? m.c2 - m.c1 + 1 : 1
                  const selected = isSelected(r, c)
                  const isEditing = editingCell?.r === r && editingCell?.c === c
                  const classes = [selected ? 'selected' : '', m ? 'merged' : ''].filter(Boolean).join(' ')

                  return (
                    <td
                      key={c}
                      rowSpan={rowSpan}
                      colSpan={colSpan}
                      className={classes}
                      data-r={r}
                      data-c={c}
                      onMouseDown={() => startSelect(r, c)}
                      onDoubleClick={() => setEditingCell({ r, c })}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={cell}
                          onChange={e => updateCell(r, c, e.target.value)}
                          onBlur={() => setEditingCell(null)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === 'Escape') setEditingCell(null)
                            if (e.key === 'Tab') {
                              e.preventDefault()
                              setEditingCell({ r, c: c + 1 < grid.cols ? c + 1 : c })
                            }
                          }}
                        />
                      ) : (
                        <div className="cell-text">{cell}</div>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid-info">
        {grid.rows} 行 × {grid.cols} 列
        {merges.length > 0 && ` · ${merges.length} 个合并区域`}
        {selection && ` · 已选 ${(n!.r2 - n!.r1 + 1)}×${(n!.c2 - n!.c1 + 1)}`}
      </div>
    </div>
  )
}
