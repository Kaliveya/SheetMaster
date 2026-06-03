export interface Point { x: number; y: number }

export interface Segment {
  x1: number; y1: number
  x2: number; y2: number
  type: 'horizontal' | 'vertical'
}

export interface MergeRange {
  r1: number; c1: number
  r2: number; c2: number
}

export interface TableGrid {
  rows: number
  cols: number
  xLines: number[]
  yLines: number[]
  merges: MergeRange[]
}

export interface RawStroke { points: Point[] }

const ANGLE_TOLERANCE = 15   // degrees
const CLUSTER_DISTANCE = 12  // px — nearby parallel lines merged into one
const MIN_LINE_LENGTH = 20   // px
const POS_TOL = 16           // how far a segment's axis may be from a grid line
const COVER_TOL = 22         // how far endpoints may fall short of cell boundaries

function strokeToSegment(stroke: RawStroke): Segment | null {
  const pts = stroke.points
  if (pts.length < 2) return null
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const dx = maxX - minX, dy = maxY - minY
  if (Math.sqrt(dx * dx + dy * dy) < MIN_LINE_LENGTH) return null
  const deg = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI)
  if (deg <= ANGLE_TOLERANCE || deg >= 180 - ANGLE_TOLERANCE)
    return { x1: minX, y1: (minY + maxY) / 2, x2: maxX, y2: (minY + maxY) / 2, type: 'horizontal' }
  if (deg >= 90 - ANGLE_TOLERANCE && deg <= 90 + ANGLE_TOLERANCE)
    return { x1: (minX + maxX) / 2, y1: minY, x2: (minX + maxX) / 2, y2: maxY, type: 'vertical' }
  return null
}

function clusterValues(values: number[]): number[] {
  if (!values.length) return []
  const sorted = [...values].sort((a, b) => a - b)
  const out = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - out[out.length - 1] < CLUSTER_DISTANCE)
      out[out.length - 1] = (out[out.length - 1] + sorted[i]) / 2
    else out.push(sorted[i])
  }
  return out
}

/**
 * Check whether any segment of `type` lies at `pos` (±POS_TOL) and
 * covers the range [lo, hi] (within COVER_TOL at each end).
 */
function edgeCovered(
  segs: Segment[],
  type: 'horizontal' | 'vertical',
  pos: number,
  lo: number,
  hi: number,
): boolean {
  return segs.some(s => {
    if (s.type !== type) return false
    if (type === 'horizontal')
      return Math.abs(s.y1 - pos) < POS_TOL && s.x1 <= lo + COVER_TOL && s.x2 >= hi - COVER_TOL
    return Math.abs(s.x1 - pos) < POS_TOL && s.y1 <= lo + COVER_TOL && s.y2 >= hi - COVER_TOL
  })
}

/**
 * Detect merged cells by finding interior edges that are absent in the sketch.
 * Uses Union-Find: adjacent cells sharing a missing boundary are unioned.
 * Each connected component with >1 cell becomes a MergeRange.
 */
function detectMerges(segs: Segment[], xLines: number[], yLines: number[]): MergeRange[] {
  const R = yLines.length - 1
  const C = xLines.length - 1
  const parent = Array.from({ length: R * C }, (_, i) => i)
  const rank = new Array(R * C).fill(0)

  function find(i: number): number {
    if (parent[i] !== i) parent[i] = find(parent[i])
    return parent[i]
  }
  function union(i: number, j: number) {
    const pi = find(i), pj = find(j)
    if (pi === pj) return
    if (rank[pi] < rank[pj]) parent[pi] = pj
    else if (rank[pi] > rank[pj]) parent[pj] = pi
    else { parent[pj] = pi; rank[pi]++ }
  }

  const idx = (r: number, c: number) => r * C + c

  // Missing interior horizontal edge → vertical merge between (r-1,c) and (r,c)
  for (let r = 1; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (!edgeCovered(segs, 'horizontal', yLines[r], xLines[c], xLines[c + 1]))
        union(idx(r - 1, c), idx(r, c))
    }
  }

  // Missing interior vertical edge → horizontal merge between (r,c-1) and (r,c)
  for (let c = 1; c < C; c++) {
    for (let r = 0; r < R; r++) {
      if (!edgeCovered(segs, 'vertical', xLines[c], yLines[r], yLines[r + 1]))
        union(idx(r, c - 1), idx(r, c))
    }
  }

  // Collect bounding box of each connected component
  const groups = new Map<number, { r1: number; c1: number; r2: number; c2: number; n: number }>()
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const root = find(idx(r, c))
      if (!groups.has(root)) {
        groups.set(root, { r1: r, c1: c, r2: r, c2: c, n: 1 })
      } else {
        const g = groups.get(root)!
        g.r1 = Math.min(g.r1, r); g.c1 = Math.min(g.c1, c)
        g.r2 = Math.max(g.r2, r); g.c2 = Math.max(g.c2, c)
        g.n++
      }
    }
  }

  return Array.from(groups.values())
    .filter(g => g.n > 1)
    .map(({ r1, c1, r2, c2 }) => ({ r1, c1, r2, c2 }))
}

export function recognizeTable(strokes: RawStroke[]): TableGrid | null {
  const segs = strokes.map(strokeToSegment).filter((s): s is Segment => s !== null)
  const hSegs = segs.filter(s => s.type === 'horizontal')
  const vSegs = segs.filter(s => s.type === 'vertical')
  if (hSegs.length < 2 || vSegs.length < 2) return null

  const yLines = clusterValues(hSegs.map(s => s.y1))
  const xLines = clusterValues(vSegs.map(s => s.x1))
  if (yLines.length < 2 || xLines.length < 2) return null

  return {
    rows: yLines.length - 1,
    cols: xLines.length - 1,
    xLines,
    yLines,
    merges: detectMerges(segs, xLines, yLines),
  }
}
