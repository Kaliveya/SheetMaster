import { useEffect, useRef, useCallback, useState } from 'react'
import { recognizeTable, TableGrid, RawStroke, Point } from '../lib/recognizer'
import './DrawCanvas.css'

interface Props {
  onTableRecognized: (grid: TableGrid | null) => void
  isFullscreen?: boolean
  onToggleFullscreen?: () => void
}

const CANVAS_W = 2000
const CANVAS_H = 1400
const ERASER_R = 18
const MIN_SCALE = 0.1
const MAX_SCALE = 5

type Tool = 'pen' | 'eraser' | 'hand'

// ── geometry helpers ──────────────────────────────────────────────────────────

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

function strokeHit(stroke: RawStroke, path: Point[]): boolean {
  const pts = stroke.points
  for (const ep of path)
    for (let i = 0; i < pts.length - 1; i++)
      if (distToSeg(ep, pts[i], pts[i + 1]) < ERASER_R) return true
  return false
}

function snap(origin: Point, cur: Point): Point {
  const dx = cur.x - origin.x, dy = cur.y - origin.y
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: cur.x, y: origin.y }
    : { x: origin.x, y: cur.y }
}

// Snap to nearest endpoint or line segment within SNAP_SCREEN_PX screen pixels
const SNAP_SCREEN_PX = 14
function getSnapPoint(pt: Point, strokes: RawStroke[], scale: number): Point | null {
  const r = SNAP_SCREEN_PX / scale
  let best: Point | null = null
  let bestDist = r

  // Pass 1: endpoints (higher priority)
  for (const s of strokes) {
    if (s.points.length < 2) continue
    const a = s.points[0], b = s.points[s.points.length - 1]
    for (const ep of [a, b]) {
      const d = Math.hypot(pt.x - ep.x, pt.y - ep.y)
      if (d < bestDist) { bestDist = d; best = ep }
    }
  }
  if (best) return best

  // Pass 2: projection onto segment interior (T-intersections)
  for (const s of strokes) {
    if (s.points.length < 2) continue
    const a = s.points[0], b = s.points[s.points.length - 1]
    const dx = b.x - a.x, dy = b.y - a.y
    const lenSq = dx * dx + dy * dy
    if (lenSq === 0) continue
    const t = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq
    if (t <= 0.01 || t >= 0.99) continue
    const px = a.x + t * dx, py = a.y + t * dy
    const d = Math.hypot(pt.x - px, pt.y - py)
    if (d < bestDist) { bestDist = d; best = { x: px, y: py } }
  }
  return best
}

// ── component ─────────────────────────────────────────────────────────────────

export default function DrawCanvas({ onTableRecognized, isFullscreen, onToggleFullscreen }: Props) {
  const canvasRef    = useRef<HTMLCanvasElement>(null)
  const innerRef     = useRef<HTMLDivElement>(null)
  const viewportRef  = useRef<HTMLDivElement>(null)

  // drawing
  const drawing      = useRef(false)
  const strokeOrigin = useRef<Point | null>(null)
  const rawPath      = useRef<Point[]>([])
  const allStrokes   = useRef<RawStroke[]>([])

  // undo / redo
  const hist    = useRef<RawStroke[][]>([[]])
  const hIdx    = useRef(0)
  const [hState, setHState] = useState({ idx: 0, len: 1 })
  const syncH = useCallback(() => setHState({ idx: hIdx.current, len: hist.current.length }), [])

  // tool
  const [tool, setTool] = useState<Tool>('pen')
  const toolRef = useRef<Tool>('pen')
  toolRef.current = tool

  // eraser circle
  const [eraserPos, setEraserPos] = useState<Point | null>(null)

  // transform  (tx, ty in screen px; scale dimensionless)
  const [xf, setXf]   = useState({ tx: 0, ty: 0, s: 1 })
  const xfRef         = useRef({ tx: 0, ty: 0, s: 1 })
  xfRef.current = xf

  // pan drag
  const panStart = useRef<{ mx: number; my: number; tx: number; ty: number } | null>(null)
  const [panning, setPanning] = useState(false)

  // ── canvas helpers ────────────────────────────────────────────────────────

  /** Convert screen pointer coords → canvas px coords */
  const getPos = (e: MouseEvent | TouchEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const cx = 'touches' in e ? e.touches[0].clientX : (e as MouseEvent).clientX
    const cy = 'touches' in e ? e.touches[0].clientY : (e as MouseEvent).clientY
    return {
      x: (cx - rect.left) * (CANVAS_W / rect.width),
      y: (cy - rect.top)  * (CANVAS_H / rect.height),
    }
  }

  const redraw = useCallback((preview?: { a: Point; b: Point; snapPt?: Point }) => {
    const cv = canvasRef.current
    if (!cv) return
    const ctx = cv.getContext('2d')!
    const s = xfRef.current.s
    const lw = 2 / s
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
    ctx.strokeStyle = '#1a1a1a'
    ctx.lineWidth = lw
    ctx.lineCap = 'round'
    ctx.setLineDash([])
    for (const st of allStrokes.current) {
      if (st.points.length < 2) continue
      ctx.beginPath()
      ctx.moveTo(st.points[0].x, st.points[0].y)
      for (const p of st.points.slice(1)) ctx.lineTo(p.x, p.y)
      ctx.stroke()
    }
    if (preview) {
      ctx.strokeStyle = '#4263eb'
      ctx.setLineDash([10 / s, 5 / s])
      ctx.beginPath()
      ctx.moveTo(preview.a.x, preview.a.y)
      ctx.lineTo(preview.b.x, preview.b.y)
      ctx.stroke()
      ctx.setLineDash([])
      // Snap indicator: filled circle at snap target
      if (preview.snapPt) {
        const r = 5 / s
        ctx.fillStyle = '#4263eb'
        ctx.beginPath()
        ctx.arc(preview.snapPt.x, preview.snapPt.y, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }, [])

  const commit = useCallback((strokes: RawStroke[]) => {
    allStrokes.current = strokes
    const next = hist.current.slice(0, hIdx.current + 1)
    next.push(strokes.map(s => ({ points: [...s.points] })))
    hist.current = next
    hIdx.current = next.length - 1
    syncH()
  }, [syncH])

  const apply = useCallback((strokes: RawStroke[]) => {
    allStrokes.current = strokes
    redraw()
    onTableRecognized(recognizeTable(strokes))
  }, [redraw, onTableRecognized])

  const undo = useCallback(() => {
    if (hIdx.current <= 0) return
    hIdx.current--; syncH()
    apply(hist.current[hIdx.current])
  }, [apply, syncH])

  const redo = useCallback(() => {
    if (hIdx.current >= hist.current.length - 1) return
    hIdx.current++; syncH()
    apply(hist.current[hIdx.current])
  }, [apply, syncH])

  const clear = useCallback(() => {
    commit([])
    redraw()
    onTableRecognized(null)
  }, [commit, redraw, onTableRecognized])

  // ── drawing events (on canvas) ────────────────────────────────────────────

  const onDown = useCallback((e: MouseEvent | TouchEvent) => {
    if (toolRef.current === 'hand') return
    e.preventDefault()
    drawing.current = true
    const pt = getPos(e)
    const snapped = getSnapPoint(pt, allStrokes.current, xfRef.current.s) ?? pt
    strokeOrigin.current = snapped
    rawPath.current = [snapped]
  }, [])

  const onMove = useCallback((e: MouseEvent | TouchEvent) => {
    if (toolRef.current === 'hand') return
    e.preventDefault()
    const pt = getPos(e)

    if (toolRef.current === 'eraser') {
      setEraserPos(pt)
      if (!drawing.current) return
      rawPath.current.push(pt)
      const ctx = canvasRef.current!.getContext('2d')!
      const lw = 2 / xfRef.current.s
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
      ctx.strokeStyle = '#1a1a1a'
      ctx.lineWidth = lw
      ctx.lineCap = 'round'
      ctx.setLineDash([])
      for (const s of allStrokes.current.filter(s => !strokeHit(s, rawPath.current))) {
        if (s.points.length < 2) continue
        ctx.beginPath(); ctx.moveTo(s.points[0].x, s.points[0].y)
        for (const p of s.points.slice(1)) ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      return
    }

    if (!drawing.current || !strokeOrigin.current) return
    rawPath.current.push(pt)
    const hvPt = snap(strokeOrigin.current, pt)
    const snapPt = getSnapPoint(hvPt, allStrokes.current, xfRef.current.s)
    redraw({ a: strokeOrigin.current, b: snapPt ?? hvPt, snapPt: snapPt ?? undefined })
  }, [redraw])

  const onUp = useCallback(() => {
    if (!drawing.current) return
    drawing.current = false
    setEraserPos(null)

    if (toolRef.current === 'eraser') {
      const kept = allStrokes.current.filter(s => !strokeHit(s, rawPath.current))
      if (kept.length !== allStrokes.current.length) {
        commit(kept); apply(kept)
      } else {
        redraw()
      }
    } else if (toolRef.current === 'pen' && strokeOrigin.current) {
      const last = rawPath.current.at(-1)
      if (last) {
        const hvPt = snap(strokeOrigin.current, last)
        const end = getSnapPoint(hvPt, allStrokes.current, xfRef.current.s) ?? hvPt
        const dx = end.x - strokeOrigin.current.x
        const dy = end.y - strokeOrigin.current.y
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          const st = { points: [strokeOrigin.current, end] }
          const next = [...allStrokes.current, st]
          commit(next)
          onTableRecognized(recognizeTable(next))
        }
      }
      redraw()
    }

    strokeOrigin.current = null
    rawPath.current = []
  }, [commit, apply, redraw, onTableRecognized])

  // ── pan / zoom (on viewport) ──────────────────────────────────────────────

  const onPanDown = useCallback((e: MouseEvent) => {
    if (toolRef.current !== 'hand') return
    e.preventDefault()
    setPanning(true)
    panStart.current = { mx: e.clientX, my: e.clientY, tx: xfRef.current.tx, ty: xfRef.current.ty }
  }, [])

  const onPanMove = useCallback((e: MouseEvent) => {
    if (!panStart.current) return
    const dx = e.clientX - panStart.current.mx
    const dy = e.clientY - panStart.current.my
    const next = { ...xfRef.current, tx: panStart.current.tx + dx, ty: panStart.current.ty + dy }
    xfRef.current = next
    if (innerRef.current)
      innerRef.current.style.transform = `translate(${next.tx}px,${next.ty}px) scale(${next.s})`
  }, [])

  const onPanUp = useCallback(() => {
    if (!panStart.current) return
    panStart.current = null
    setPanning(false)
    setXf({ ...xfRef.current })
  }, [])

  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey) {
      // Pinch gesture (two fingers opposite direction) → zoom
      const vp = viewportRef.current!
      const r  = vp.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      const f  = e.deltaY < 0 ? 1.08 : 1 / 1.08
      setXf(prev => {
        const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.s * f))
        const ratio = s / prev.s
        return { tx: mx - (mx - prev.tx) * ratio, ty: my - (my - prev.ty) * ratio, s }
      })
    } else {
      // Two-finger scroll (same direction) → pan
      setXf(prev => ({ ...prev, tx: prev.tx - e.deltaX, ty: prev.ty - e.deltaY }))
    }
  }, [])

  const fitView = useCallback(() => {
    const vp = viewportRef.current
    if (!vp) return
    const s  = Math.min(vp.offsetWidth / CANVAS_W, vp.offsetHeight / CANVAS_H) * 0.96
    setXf({ tx: (vp.offsetWidth - CANVAS_W * s) / 2, ty: (vp.offsetHeight - CANVAS_H * s) / 2, s })
  }, [])

  // ── effects ───────────────────────────────────────────────────────────────

  useEffect(() => { fitView() }, [fitView])
  useEffect(() => { fitView() }, [fitView, isFullscreen])

  useEffect(() => {
    const cv = canvasRef.current!
    cv.addEventListener('mousedown', onDown)
    cv.addEventListener('mousemove', onMove)
    cv.addEventListener('mouseleave', () => setEraserPos(null))
    window.addEventListener('mouseup', onUp)
    cv.addEventListener('touchstart', onDown, { passive: false })
    cv.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onUp)
    return () => {
      cv.removeEventListener('mousedown', onDown)
      cv.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      cv.removeEventListener('touchstart', onDown)
      cv.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onUp)
    }
  }, [onDown, onMove, onUp])

  useEffect(() => {
    const vp = viewportRef.current!
    vp.addEventListener('mousedown', onPanDown)
    window.addEventListener('mousemove', onPanMove)
    window.addEventListener('mouseup', onPanUp)
    vp.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      vp.removeEventListener('mousedown', onPanDown)
      window.removeEventListener('mousemove', onPanMove)
      window.removeEventListener('mouseup', onPanUp)
      vp.removeEventListener('wheel', onWheel)
    }
  }, [onPanDown, onPanMove, onPanUp, onWheel])

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.shiftKey && e.key === 'z') { e.preventDefault(); undo() }
      if (mod && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) { e.preventDefault(); redo() }
      if (e.key === 'Escape' && isFullscreen) onToggleFullscreen?.()
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [undo, redo, isFullscreen, onToggleFullscreen])

  // ── render ─────────────────────────────────────────────────────────────────

  const canUndo = hState.idx > 0
  const canRedo = hState.idx < hState.len - 1
  const vpCursor = tool === 'hand' ? (panning ? 'grabbing' : 'grab') : tool === 'eraser' ? 'none' : 'crosshair'

  return (
    <div className="draw-canvas-wrapper">

      {/* toolbar */}
      <div className="canvas-toolbar">
        <div className="tool-group">
          <button className={`btn-tool${tool === 'pen'    ? ' active' : ''}`} onClick={() => setTool('pen')}    title="画笔"><PenIcon />    画笔</button>
          <button className={`btn-tool${tool === 'eraser' ? ' active' : ''}`} onClick={() => setTool('eraser')} title="橡皮擦"><EraserIcon /> 橡皮擦</button>
          <button className={`btn-tool${tool === 'hand'   ? ' active' : ''}`} onClick={() => setTool('hand')}   title="平移画布"><HandIcon />   拖动</button>
        </div>
        <div className="tool-group">
          <button className="btn-tool" disabled={!canUndo} onClick={undo} title="撤销 Ctrl+Z"><UndoIcon /> 撤销</button>
          <button className="btn-tool" disabled={!canRedo} onClick={redo} title="重做 Ctrl+Y"><RedoIcon /> 重做</button>
          <button className="btn-clear" onClick={clear}>清空</button>
          {onToggleFullscreen && (
            <button className="btn-tool" onClick={onToggleFullscreen} title={isFullscreen ? '退出全屏 Esc' : '全屏'}>
              {isFullscreen ? <ExitFsIcon /> : <FsIcon />}
              {isFullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </div>

      {/* viewport */}
      <div ref={viewportRef} className="canvas-viewport" style={{ cursor: vpCursor }}>
        <div
          ref={innerRef}
          style={{
            position: 'absolute',
            transformOrigin: '0 0',
            transform: `translate(${xf.tx}px,${xf.ty}px) scale(${xf.s})`,
          }}
        >
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            style={{ display: 'block', background: '#fff', boxShadow: '0 2px 20px rgba(0,0,0,.18)', borderRadius: '2px' }}
          />
          {tool === 'eraser' && eraserPos && (
            <div className="eraser-cursor" style={{
              left: eraserPos.x - ERASER_R, top: eraserPos.y - ERASER_R,
              width: ERASER_R * 2, height: ERASER_R * 2,
            }} />
          )}
        </div>
      </div>

      {/* footer */}
      <div className="canvas-footer">
        <div className="zoom-controls">
          <button className="btn-zoom" onClick={() => setXf(p => ({ ...p, s: Math.max(MIN_SCALE, p.s / 1.25) }))} title="缩小">−</button>
          <span className="zoom-pct" onClick={fitView} title="适应视口">{Math.round(xf.s * 100)}%</span>
          <button className="btn-zoom" onClick={() => setXf(p => ({ ...p, s: Math.min(MAX_SCALE, p.s * 1.25) }))} title="放大">+</button>
        </div>
      </div>

    </div>
  )
}

// ── tiny SVG icons ────────────────────────────────────────────────────────────

const ic = (d: string) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)

const PenIcon    = () => ic('M12 20h9 M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z')
const EraserIcon = () => ic('M20 20H7L3 16l10-10 7 7-2.5 2.5 M6 11l7 7')
const HandIcon   = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 11V6a2 2 0 00-4 0v5M14 10V4a2 2 0 00-4 0v6M10 10.5V6a2 2 0 00-4 0v8M6 14a2 2 0 000 4h.5c0 0 4 2 5.5 2h2a6 6 0 006-6v-1a2 2 0 00-2-2H8a2 2 0 00-2 2v1z"/></svg>
const UndoIcon   = () => ic('M3 7v6h6 M3 13C5 8 9 5 14 5a9 9 0 019 9')
const RedoIcon   = () => ic('M21 7v6h-6 M21 13c-2-5-6-8-11-8a9 9 0 00-9 9')
const FsIcon     = () => ic('M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3')
const ExitFsIcon = () => ic('M8 3v3a2 2 0 01-2 2H3m18 0h-3a2 2 0 01-2-2V3m0 18v-3a2 2 0 012-2h3M3 16h3a2 2 0 012 2v3')
