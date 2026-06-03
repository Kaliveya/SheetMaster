# SheetMaster

> 手绘表格草图 → 自动识别结构 → 实时预览编辑 → 多格式导出  
> Sketch a table by hand → auto-recognize structure → live preview & edit → export anywhere

<p align="center">
  <a href="#chinese">中文文档</a> ·
  <a href="#english">English Docs</a>
</p>

---

<a id="chinese"></a>

## 中文文档

### 目录

- [项目简介](#cn-intro)
- [功能特性](#cn-features)
- [技术栈](#cn-stack)
- [快速上手](#cn-quickstart)
- [操作说明](#cn-usage)
- [架构说明](#cn-architecture)
- [开发指南](#cn-dev)

---

<a id="cn-intro"></a>

### 项目简介

SheetMaster 是一款运行在浏览器中的表格草图工具。你只需在画布上随手画出横线和竖线，程序就能实时识别出行列结构与合并单元格，并在右侧面板自动渲染成可编辑的表格。确认结构后，一键导出为 Excel、Word、HTML 或 PDF，也可以直接复制到剪贴板后粘贴进 Excel / Word。

整个流程完全离线，无需登录，无需上传，所有计算均在浏览器本地完成。

---

<a id="cn-features"></a>

### 功能特性

#### 画布绘制
- **画笔工具**：自动将笔画吸附为水平或垂直直线，无需手动拉直
- **端点 / 线段吸附**：绘制时自动吸附到已有线段的端点或中间交叉点，精准连接
- **橡皮擦**：按笔画整体擦除，不影响其他线条
- **拖动工具**：平移画布查看大型表格
- **无限撤销 / 重做**：`Ctrl+Z` / `Ctrl+Y`（Mac：`⌘Z` / `⌘Y`）
- **触控板支持**：双指同向滑动平移，双指捏合缩放

#### 表格识别
- 实时识别行列数量，无需手动触发
- 基于 **Union-Find 算法**自动识别合并单元格：内部边界缺失 → 对应格子自动合并
- 对草图中的细微偏差有容错处理（±16 px 轴线误差，±22 px 端点容差）

#### 预览与编辑
- 实时预览，全程无需刷新
- 预览表格**自动缩放**以适配面板大小，不出现滚动条
- 双击单元格内联编辑，Tab 键切换到下一格
- 鼠标拖拽框选后手动**合并 / 拆分**单元格

#### 导出与复制
| 格式 | 说明 |
|------|------|
| Excel `.xlsx` | 保留合并区域，使用 SheetJS 生成 |
| Word `.docx` | 保留合并区域，使用 docx 库生成 |
| HTML | 含内联样式，可直接嵌入网页 |
| PDF | 使用 jsPDF + AutoTable，含表头高亮 |
| 复制到剪贴板 | 同时写入 TSV（Excel 可直接粘贴）和 HTML（Word 可直接粘贴并保留合并格） |

#### 全屏模式
- 一键全屏绘制，`Esc` 退出
- 全屏时右下角浮窗实时预览当前识别结果
- 退出全屏后在右侧面板进行合并、导出等操作

---

<a id="cn-stack"></a>

### 技术栈

| 层次 | 技术 |
|------|------|
| 框架 | React 18 + TypeScript |
| 构建工具 | Vite 6 |
| 画布渲染 | HTML5 Canvas API + CSS transform（缩放/平移） |
| 表格识别 | 自研算法（线段分类 → 聚类 → Union-Find 合并检测） |
| Excel 导出 | SheetJS (`xlsx`) |
| Word 导出 | `docx` |
| PDF 导出 | `jsPDF` + `jspdf-autotable` |

---

<a id="cn-quickstart"></a>

### 快速上手

```bash
# 克隆项目
git clone <repo-url>
cd SheetMaster

# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 构建生产包
npm run build
```

浏览器访问 `http://localhost:5173` 即可使用。

---

<a id="cn-usage"></a>

### 操作说明

#### 基本流程

1. **绘制**：选择「画笔」工具，在画布上画出至少 2 条横线和 2 条竖线
2. **识别**：右侧实时出现识别后的表格预览
3. **编辑**：双击单元格输入内容；拖拽选择后点击「合并单元格」调整结构
4. **导出**：点击对应按钮导出文件，或点击「复制」后粘贴到 Excel / Word

#### 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl/⌘ + Z` | 撤销 |
| `Ctrl/⌘ + Y` | 重做 |
| `Esc` | 退出全屏 |
| 双击单元格 | 进入编辑模式 |
| `Tab` | 编辑时切换到下一格 |
| `Enter` / `Esc` | 退出单元格编辑 |

#### 触控板手势

| 手势 | 功能 |
|------|------|
| 双指同向滑动 | 平移画布 |
| 双指捏合 / 张开 | 缩小 / 放大 |

---

<a id="cn-architecture"></a>

### 架构说明

```
src/
├── lib/
│   ├── recognizer.ts   # 核心识别引擎：笔画 → 线段 → 网格 → 合并区域
│   └── exporters.ts    # 四种导出格式 + 剪贴板复制
└── components/
    ├── DrawCanvas.tsx  # 画布（工具栏、缩放/平移、历史栈、吸附逻辑）
    ├── TablePreview.tsx# 预览（自动缩放、内联编辑、合并/拆分）
    └── ExportPanel.tsx # 导出面板（文件下载 + 剪贴板复制）
```

**识别流程**：

```
RawStroke[] → strokeToSegment() → Segment[]
                                      ↓
                          clusterValues() → xLines[], yLines[]
                                      ↓
                          detectMerges() → MergeRange[]  (Union-Find)
                                      ↓
                              TableGrid { rows, cols, merges }
```

---

<a id="cn-dev"></a>

### 开发指南

```bash
npm run dev      # 开发模式（热更新）
npm run build    # 生产构建（先 tsc 再 vite build）
npm run preview  # 预览生产包
```

类型检查：

```bash
npx tsc --noEmit
```

---

<a id="english"></a>

## English Documentation

### Table of Contents

- [Overview](#en-intro)
- [Features](#en-features)
- [Tech Stack](#en-stack)
- [Quick Start](#en-quickstart)
- [How to Use](#en-usage)
- [Architecture](#en-architecture)
- [Development](#en-dev)

---

<a id="en-intro"></a>

### Overview

SheetMaster is a browser-based table sketching tool. Draw a few horizontal and vertical lines on the canvas and the app instantly recognizes the row/column structure—including merged cells—and renders a live editable table in the right panel. Once you're happy with the structure, export to Excel, Word, HTML, or PDF with one click, or copy directly to the clipboard for pasting into Excel or Word.

Everything runs fully offline in the browser. No account, no upload, no server.

---

<a id="en-features"></a>

### Features

#### Drawing Canvas
- **Pen tool**: strokes are automatically snapped to perfectly horizontal or vertical lines
- **Geometry snapping**: while drawing, the endpoint snaps to nearby endpoints or mid-segment intersections of existing lines for precise connections
- **Eraser**: removes whole strokes without affecting others
- **Hand tool**: pan the canvas to navigate large sketches
- **Unlimited undo / redo**: `Ctrl+Z` / `Ctrl+Y` (Mac: `⌘Z` / `⌘Y`)
- **Trackpad gestures**: two-finger scroll to pan, pinch to zoom

#### Table Recognition
- Structure is recognized in real time on every stroke
- **Union-Find algorithm** detects merged cells automatically: a missing interior boundary means the adjacent cells are merged
- Tolerates natural sketch imprecision (±16 px axis tolerance, ±22 px endpoint tolerance)

#### Preview & Editing
- Live preview updates on every stroke with no manual trigger
- Preview table **auto-scales** to fit the panel—no scrollbars ever appear
- Inline cell editing on double-click; Tab to advance to the next cell
- Drag to select a range, then **merge / split** cells manually

#### Export & Copy
| Format | Notes |
|--------|-------|
| Excel `.xlsx` | Merge ranges preserved, generated with SheetJS |
| Word `.docx` | Merge ranges preserved, generated with the docx library |
| HTML | Inline styles included, ready to embed |
| PDF | jsPDF + AutoTable, with header row highlighting |
| Copy to clipboard | Writes TSV (paste directly into Excel) and HTML (paste into Word with merge cells) simultaneously |

#### Fullscreen Mode
- One-click fullscreen drawing; press `Esc` to exit
- While fullscreen, a floating panel in the bottom-right corner shows a live preview of the recognized table
- Exit fullscreen to access the full edit / export panel

---

<a id="en-stack"></a>

### Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | React 18 + TypeScript |
| Build tool | Vite 6 |
| Canvas rendering | HTML5 Canvas API + CSS transform (zoom / pan) |
| Table recognition | Custom algorithm (stroke classification → clustering → Union-Find merge detection) |
| Excel export | SheetJS (`xlsx`) |
| Word export | `docx` |
| PDF export | `jsPDF` + `jspdf-autotable` |

---

<a id="en-quickstart"></a>

### Quick Start

```bash
# Clone the repo
git clone <repo-url>
cd SheetMaster

# Install dependencies
npm install

# Start dev server
npm run dev

# Production build
npm run build
```

Open `http://localhost:5173` in your browser.

---

<a id="en-usage"></a>

### How to Use

#### Basic Workflow

1. **Draw**: select the Pen tool and draw at least 2 horizontal and 2 vertical lines on the canvas
2. **Recognize**: the table structure appears live in the right panel
3. **Edit**: double-click a cell to type; drag-select cells and click "Merge" to adjust structure
4. **Export**: click an export button to download, or click "Copy" and paste into Excel / Word

#### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Y` | Redo |
| `Esc` | Exit fullscreen |
| Double-click cell | Enter edit mode |
| `Tab` | Move to next cell while editing |
| `Enter` / `Esc` | Commit and exit cell edit |

#### Trackpad Gestures

| Gesture | Action |
|---------|--------|
| Two-finger scroll | Pan canvas |
| Pinch in / out | Zoom out / in |

---

<a id="en-architecture"></a>

### Architecture

```
src/
├── lib/
│   ├── recognizer.ts   # Core engine: strokes → segments → grid → merge ranges
│   └── exporters.ts    # Four export formats + clipboard copy
└── components/
    ├── DrawCanvas.tsx  # Canvas (toolbar, zoom/pan, history stack, snap logic)
    ├── TablePreview.tsx# Preview (auto-scale, inline edit, merge/split)
    └── ExportPanel.tsx # Export panel (file download + clipboard copy)
```

**Recognition pipeline**:

```
RawStroke[] → strokeToSegment() → Segment[]
                                      ↓
                          clusterValues() → xLines[], yLines[]
                                      ↓
                          detectMerges() → MergeRange[]  (Union-Find)
                                      ↓
                              TableGrid { rows, cols, merges }
```

The key insight for merge detection: every interior edge that *should* exist in a fully-divided grid is checked against the drawn segments. A missing edge means the two adjacent cells belong to the same merged region. Union-Find efficiently groups all connected cells and extracts their bounding rectangles as `MergeRange` objects.

---

<a id="en-dev"></a>

### Development

```bash
npm run dev      # Dev server with HMR
npm run build    # Type-check then bundle for production
npm run preview  # Preview the production build locally
```

Type check only:

```bash
npx tsc --noEmit
```

---

## License

MIT
