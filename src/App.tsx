import { useState, useCallback } from 'react'
import DrawCanvas from './components/DrawCanvas'
import TablePreview from './components/TablePreview'
import ExportPanel from './components/ExportPanel'
import { TableGrid } from './lib/recognizer'
import { TableData } from './lib/exporters'
import './App.css'

export default function App() {
  const [grid, setGrid] = useState<TableGrid | null>(null)
  const [tableData, setTableData] = useState<TableData | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [floatCollapsed, setFloatCollapsed] = useState(false)

  const handleTableRecognized = useCallback((g: TableGrid | null) => {
    setGrid(g)
    if (!g) setTableData(null)
  }, [])

  const handleDataChange = useCallback((data: TableData) => {
    setTableData(data)
  }, [])

  const toggleFullscreen = useCallback(() => setIsFullscreen(f => !f), [])

  return (
    <div className="app">
      {!isFullscreen && (
        <header className="app-header">
          <h1>SheetMaster</h1>
          <p>手绘表格 → 自动识别 → 多格式导出</p>
        </header>
      )}

      <main className="app-main">
        <section className={`panel${isFullscreen ? ' panel-fs' : ''}`}>
          {!isFullscreen && <h2 className="panel-title">1. 绘制表格草图</h2>}
          <DrawCanvas
            onTableRecognized={handleTableRecognized}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
          {!isFullscreen && !grid && (
            <div className="tip">
              提示：画笔自动吸附水平/垂直方向。至少画 2 横 + 2 竖，识别后右侧实时出现表格。<br />
              滚轮缩放 · 切换「拖动」工具平移 · Ctrl+Z 撤销 · Ctrl+Y 重做
            </div>
          )}
        </section>

        {!isFullscreen && (
          <section className="panel panel-right">
            <h2 className="panel-title">2. 编辑 &amp; 导出</h2>
            {grid ? (
              <>
                <TablePreview grid={grid} onChange={handleDataChange} />
                <ExportPanel data={tableData} />
              </>
            ) : (
              <div className="placeholder">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#bbb" strokeWidth="1.5">
                  <rect x="3" y="3" width="18" height="18" rx="2"/>
                  <line x1="3" y1="9" x2="21" y2="9"/>
                  <line x1="3" y1="15" x2="21" y2="15"/>
                  <line x1="9" y1="3" x2="9" y2="21"/>
                  <line x1="15" y1="3" x2="15" y2="21"/>
                </svg>
                <p>在左侧画布绘制后，表格将在此处显示</p>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Floating preview panel in fullscreen mode */}
      {isFullscreen && grid && (
        <div className={`float-panel${floatCollapsed ? ' float-panel--collapsed' : ''}`}>
          <div className="float-panel-head">
            <span className="float-panel-title">
              预览 · {grid.rows}行 × {grid.cols}列
            </span>
            <div className="float-panel-actions">
              <button className="btn-float" onClick={() => setFloatCollapsed(c => !c)}>
                {floatCollapsed ? '展开' : '收起'}
              </button>
              <button className="btn-float btn-exit-fs" onClick={toggleFullscreen}>
                退出全屏
              </button>
            </div>
          </div>
          {!floatCollapsed && (
            <div className="float-panel-body">
              <TablePreview grid={grid} onChange={handleDataChange} />
              <ExportPanel data={tableData} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
