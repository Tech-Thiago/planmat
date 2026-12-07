import { useEffect, useMemo, useRef, useState } from 'react'
import Plotly from 'plotly.js-dist-min'
import { AlertTriangle, CheckCircle2, Download, Info, SlidersHorizontal } from 'lucide-react'
import type {
  AnalysisResult,
  FactorNormalized,
  SurfaceGridResult,
} from '../types/doe'
import { doeClient } from '../worker/doeClient'
import { formatPValue, formatPtBr } from '../utils/format'

interface PlotsPanelProps {
  analysis: AnalysisResult
  factors: FactorNormalized[]
  darkMode: boolean
  engineReady: boolean
}

type Plotly3DElement = HTMLElement & {
  __planmat3DCamera?: unknown
  on?: (event: string, cb: (ev?: Record<string, unknown>) => void) => void
  removeListener?: (event: string, cb: (ev?: Record<string, unknown>) => void) => void
  _fullLayout?: {
    scene?: {
      _scene?: {
        getCamera?: () => unknown
      }
    }
  }
  layout?: {
    scene?: {
      camera?: unknown
    }
  }
}

function getCurrent3DCamera(el: HTMLElement | null): unknown {
  if (!el) return undefined
  const gd = el as Plotly3DElement
  const raw =
    gd._fullLayout?.scene?._scene?.getCamera?.() ??
    gd.__planmat3DCamera ??
    gd.layout?.scene?.camera
  return raw ? JSON.parse(JSON.stringify(raw)) : undefined
}

interface ChartCardProps {
  title: string
  subtitle?: string
  filename: string
  badge?: React.ReactNode
  controls?: React.ReactNode
  data: Plotly.Data[]
  layout: Partial<Plotly.Layout>
  height?: number
  className?: string
  publicationBg?: boolean
}

function ChartCard({
  title,
  subtitle,
  filename,
  badge,
  controls,
  data,
  layout,
  height = 340,
  className = '',
  publicationBg = false,
}: ChartCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const fullLayout: Partial<Plotly.Layout> = {
      autosize: true,
      height,
      margin: { t: 24, r: 24, b: 56, l: 60 },
      ...layout,
    }

    if (fullLayout.scene) {
      const preservedCamera = getCurrent3DCamera(el)
      if (preservedCamera) {
        fullLayout.scene = {
          ...fullLayout.scene,
          camera: preservedCamera as NonNullable<Plotly.Layout['scene']>['camera'],
        }
      }
    }

    Plotly.react(el, data, fullLayout, {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d'],
    })
  }, [data, layout, height])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const gd = el as Plotly3DElement

    const syncCamera = (ev?: Record<string, unknown>) => {
      const cam =
        ev?.['scene.camera'] ??
        gd._fullLayout?.scene?._scene?.getCamera?.() ??
        gd.layout?.scene?.camera
      if (cam) {
        gd.__planmat3DCamera = JSON.parse(JSON.stringify(cam))
      }
    }

    gd.on?.('plotly_relayout', syncCamera)
    gd.on?.('plotly_relayouting', syncCamera)

    return () => {
      gd.removeListener?.('plotly_relayout', syncCamera)
      gd.removeListener?.('plotly_relayouting', syncCamera)
    }
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    let rafId = 0
    const handleResize = () => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        if (el) {
          Plotly.Plots.resize(el)
        }
      })
    }

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize)
      observer.observe(el)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  useEffect(() => {
    const el = containerRef.current
    return () => {
      if (el) {
        Plotly.purge(el)
      }
    }
  }, [])

  const handleExport = async (format: 'png' | 'svg') => {
    const el = containerRef.current
    if (!el) return
    const gd = el as Plotly3DElement
    const savedCamera = getCurrent3DCamera(el)
    if (savedCamera) {
      gd.__planmat3DCamera = JSON.parse(JSON.stringify(savedCamera))
      await Plotly.relayout(el, {
        'scene.camera': JSON.parse(JSON.stringify(savedCamera)),
      } as Partial<Plotly.Layout>)
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      )
    }
    if (publicationBg) {
      await Plotly.relayout(el, {
        paper_bgcolor: '#ffffff',
        plot_bgcolor: '#ffffff',
      } as Partial<Plotly.Layout>)
    }
    await Plotly.downloadImage(el, {
      format,
      filename,
      width: 1000,
      height: 680,
      scale: format === 'png' ? 2 : 1,
    })
  }

  return (
    <div
      className={`overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h4>
            {badge}
          </div>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleExport('png')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Exportar PNG"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={() => handleExport('svg')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Exportar SVG"
          >
            <Download className="h-3.5 w-3.5" />
            SVG
          </button>
        </div>
      </div>
      {controls && <div className="mb-3">{controls}</div>}
      <div
        ref={containerRef}
        data-plotly-chart="true"
        data-plotly-title={title}
        data-plotly-filename={filename}
        style={{ height: `${height}px` }}
        className={`relative w-full overflow-hidden ${publicationBg ? 'rounded-lg bg-white' : ''}`}
      />
    </div>
  )
}

function normalQuantiles(n: number): number[] {
  // Aproximação de Beasley-Springer-Moro para quantis normais padrão
  const result: number[] = []
  for (let i = 0; i < n; i++) {
    const p = (i + 0.5) / n
    const a = [
      -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
      1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
    ]
    const b = [
      -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
      6.680131188771972e1, -1.328068155288572e1,
    ]
    const c = [
      -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
      -2.549732539343734, 4.374664141464968, 2.938163982698783,
    ]
    const d = [
      7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
      3.754408661907416,
    ]
    const plow = 0.02425
    const phigh = 1 - plow
    let z: number
    if (p < plow) {
      const q = Math.sqrt(-2 * Math.log(p))
      z =
        (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    } else if (p <= phigh) {
      const q = p - 0.5
      const r = q * q
      z =
        ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
          q) /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    } else {
      const q = Math.sqrt(-2 * Math.log(1 - p))
      z =
        -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    }
    result.push(z)
  }
  return result
}

type PlotPaletteId = 'default' | 'okabe-ito' | 'grayscale'
type PlotFontScale = 'normal' | 'article'
type PlotBgMode = 'theme' | 'publication'

interface PaletteConfig {
  series: string[]
  seriesDashes: Array<'solid' | 'dash' | 'dot' | 'dashdot'>
  seriesSymbols: Array<'circle' | 'square' | 'diamond' | 'triangle-up'>
  sigBar: string
  nonSigBar: string
  thresholdLine: string
  interactionLow: string
  interactionHigh: string
  residScatter: string
  residDist: string
  zeroLine: string
  surfaceColorscale: string
}

function getPaletteConfig(palette: PlotPaletteId, useLightBg: boolean): PaletteConfig {
  if (palette === 'okabe-ito') {
    return {
      series: ['#0072B2', '#D55E00', '#009E73', '#CC79A7'],
      seriesDashes: ['solid', 'solid', 'solid', 'solid'],
      seriesSymbols: ['circle', 'circle', 'circle', 'circle'],
      sigBar: '#0072B2',
      nonSigBar: '#999999',
      thresholdLine: '#D55E00',
      interactionLow: '#0072B2',
      interactionHigh: '#E69F00',
      residScatter: '#0072B2',
      residDist: '#009E73',
      zeroLine: '#D55E00',
      surfaceColorscale: 'Cividis',
    }
  }
  if (palette === 'grayscale') {
    if (useLightBg) {
      return {
        series: ['#111827', '#4b5563', '#737373', '#9ca3af'],
        seriesDashes: ['solid', 'dash', 'dot', 'dashdot'],
        seriesSymbols: ['circle', 'square', 'diamond', 'triangle-up'],
        sigBar: '#1f2937',
        nonSigBar: '#cbd5e1',
        thresholdLine: '#111827',
        interactionLow: '#111827',
        interactionHigh: '#6b7280',
        residScatter: '#1f2937',
        residDist: '#4b5563',
        zeroLine: '#111827',
        surfaceColorscale: 'Greys',
      }
    }
    return {
      series: ['#f8fafc', '#cbd5e1', '#94a3b8', '#64748b'],
      seriesDashes: ['solid', 'dash', 'dot', 'dashdot'],
      seriesSymbols: ['circle', 'square', 'diamond', 'triangle-up'],
      sigBar: '#e2e8f0',
      nonSigBar: '#475569',
      thresholdLine: '#f8fafc',
      interactionLow: '#f8fafc',
      interactionHigh: '#94a3b8',
      residScatter: '#e2e8f0',
      residDist: '#cbd5e1',
      zeroLine: '#f8fafc',
      surfaceColorscale: 'Greys',
    }
  }
  return {
    series: ['#2563eb', '#10b981', '#f59e0b', '#ec4899'],
    seriesDashes: ['solid', 'solid', 'solid', 'solid'],
    seriesSymbols: ['circle', 'circle', 'circle', 'circle'],
    sigBar: '#2563eb',
    nonSigBar: useLightBg ? '#94a3b8' : '#64748b',
    thresholdLine: '#ef4444',
    interactionLow: '#2563eb',
    interactionHigh: '#f97316',
    residScatter: '#2563eb',
    residDist: '#10b981',
    zeroLine: '#ef4444',
    surfaceColorscale: 'Viridis',
  }
}

export function PlotsPanel({
  analysis,
  factors,
  darkMode,
  engineReady,
}: PlotsPanelProps) {
  const [xFactor, setXFactor] = useState<string>(factors[0]?.code || 'A')
  const [yFactor, setYFactor] = useState<string>(factors[1]?.code || 'B')
  const [fixedCoded, setFixedCoded] = useState<Record<string, number>>({})
  const [surfaceGrid, setSurfaceGrid] = useState<SurfaceGridResult | null>(null)
  const [surfaceError, setSurfaceError] = useState<string | null>(null)
  const [residualDistMode, setResidualDistMode] = useState<'qq' | 'hist'>('qq')
  const [paletteId, setPaletteId] = useState<PlotPaletteId>('default')
  const [fontScale, setFontScale] = useState<PlotFontScale>('normal')
  const [bgMode, setBgMode] = useState<PlotBgMode>('theme')

  // Garante eixos válidos quando os fatores mudam
  useEffect(() => {
    const codes = factors.map((f) => f.code)
    if (!codes.includes(xFactor)) {
      setXFactor(codes[0] || 'A')
    }
    if (!codes.includes(yFactor) || yFactor === xFactor) {
      const alt = codes.find((c) => c !== (codes.includes(xFactor) ? xFactor : codes[0]))
      if (alt) setYFactor(alt)
    }
  }, [factors, xFactor, yFactor])

  const fixedFactors = useMemo(
    () => factors.filter((f) => f.code !== xFactor && f.code !== yFactor),
    [factors, xFactor, yFactor],
  )

  // Atualiza malha 2D/3D via worker Python
  useEffect(() => {
    if (!engineReady || factors.length < 2 || !xFactor || !yFactor || xFactor === yFactor) {
      return
    }
    let cancelled = false
    const fixedPayload: Record<string, number> = {}
    for (const f of fixedFactors) {
      fixedPayload[f.code] = fixedCoded[f.code] ?? 0
    }

    doeClient
      .surfaceGrid({
        factors,
        coded_coefs: analysis.equations.coded_coefs,
        x_factor: xFactor,
        y_factor: yFactor,
        fixed_coded: fixedPayload,
        grid_size: 25,
      })
      .then((res) => {
        if (!cancelled) {
          setSurfaceGrid(res)
          setSurfaceError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSurfaceError(err instanceof Error ? err.message : String(err))
        }
      })

    return () => {
      cancelled = true
    }
  }, [engineReady, factors, analysis.equations.coded_coefs, xFactor, yFactor, fixedFactors, fixedCoded])

  const useLightPlot = !darkMode || bgMode === 'publication'
  const isArticleFont = fontScale === 'article'
  const baseFontSize = isArticleFont ? 16 : 12
  const axisTitleSize = isArticleFont ? 18 : 13
  const tickFontSize = isArticleFont ? 14 : 11
  const legendFontSize = isArticleFont ? 14 : 12
  const chartHeight2d = isArticleFont ? 380 : 340
  const chartHeight3d = isArticleFont ? 430 : 400
  const publicationBg = bgMode === 'publication'

  const palette = useMemo(
    () => getPaletteConfig(paletteId, useLightPlot),
    [paletteId, useLightPlot],
  )

  const themeLayout = useMemo<Partial<Plotly.Layout>>(() => {
    const textColor = useLightPlot ? '#0f172a' : '#e2e8f0'
    const gridColor = useLightPlot ? '#cbd5e1' : '#334155'
    const zeroColor = useLightPlot ? '#94a3b8' : '#334155'
    return {
      paper_bgcolor: publicationBg ? '#ffffff' : 'rgba(0,0,0,0)',
      plot_bgcolor: publicationBg ? '#ffffff' : 'rgba(0,0,0,0)',
      font: {
        color: textColor,
        family: 'Inter, system-ui, sans-serif',
        size: baseFontSize,
      },
      xaxis: {
        gridcolor: gridColor,
        zerolinecolor: zeroColor,
        tickfont: { size: tickFontSize },
        title: { font: { size: axisTitleSize } },
      },
      yaxis: {
        gridcolor: gridColor,
        zerolinecolor: zeroColor,
        tickfont: { size: tickFontSize },
        title: { font: { size: axisTitleSize } },
      },
      legend: {
        font: { size: legendFontSize },
      },
    }
  }, [useLightPlot, publicationBg, baseFontSize, tickFontSize, axisTitleSize, legendFontSize])

  // 1. Pareto
  const paretoData = useMemo<Plotly.Data[]>(() => {
    const items = [...analysis.pareto.items].reverse()
    return [
      {
        type: 'bar',
        orientation: 'h',
        x: items.map((i) => i.value),
        y: items.map((i) => i.term.replace('^2', '²')),
        marker: {
          color: items.map((i) =>
            i.significant ? palette.sigBar : palette.nonSigBar,
          ),
        },
        hovertemplate: '<b>%{y}</b><br>Valor: %{x:.3f}<extra></extra>',
      },
    ]
  }, [analysis.pareto.items, palette])

  const paretoLayout = useMemo<Partial<Plotly.Layout>>(() => {
    const threshold = analysis.pareto.threshold
    const shapes: Partial<Plotly.Shape>[] =
      threshold !== null
        ? [
            {
              type: 'line',
              x0: threshold,
              x1: threshold,
              y0: -0.5,
              y1: Math.max(analysis.pareto.items.length - 0.5, 0.5),
              line: { color: palette.thresholdLine, width: 2, dash: 'dash' },
            },
          ]
        : []

    return {
      ...themeLayout,
      margin: { t: 20, r: 24, b: isArticleFont ? 68 : 56, l: 76 },
      xaxis: {
        ...themeLayout.xaxis,
        type: 'linear',
        nticks: 6,
        tickangle: 0,
        automargin: true,
        title: {
          text:
            analysis.pareto.metric === 'lenth_ratio'
              ? '|Efeito| / PSE (Lenth)'
              : '|t| padronizado',
          standoff: 12,
          font: { size: axisTitleSize },
        },
      },
      yaxis: {
        ...themeLayout.yaxis,
        type: 'category',
        automargin: true,
      },
      shapes,
    }
  }, [themeLayout, analysis.pareto, palette.thresholdLine, isArticleFont, axisTitleSize])

  // 2. Efeitos principais
  const mainEffectsData = useMemo<Plotly.Data[]>(() => {
    const traces: Plotly.Data[] = []
    factors.forEach((f, idx) => {
      const me = analysis.plots_data.main_effects[f.code]
      if (!me || me.low_mean === null || me.high_mean === null) return
      traces.push({
        type: 'scatter',
        mode: 'lines+markers',
        name: `${f.code} (${f.name})`,
        x: [`${f.code} (-1)`, `${f.code} (+1)`],
        y: [me.low_mean, me.high_mean],
        line: {
          color: palette.series[idx % palette.series.length],
          width: 2.5,
          dash: palette.seriesDashes[idx % palette.seriesDashes.length],
        },
        marker: {
          size: 8,
          symbol: palette.seriesSymbols[idx % palette.seriesSymbols.length],
        },
      })
    })
    return traces
  }, [factors, analysis.plots_data.main_effects, palette])

  // 3. Interações 2 a 2
  const interactionPairs = useMemo(() => {
    return Object.keys(analysis.plots_data.interactions)
  }, [analysis.plots_data.interactions])

  const [selectedPair, setSelectedPair] = useState<string>('')
  useEffect(() => {
    if (interactionPairs.length > 0 && !interactionPairs.includes(selectedPair)) {
      setSelectedPair(interactionPairs[0])
    }
  }, [interactionPairs, selectedPair])

  const interactionData = useMemo<Plotly.Data[]>(() => {
    const pairKey = selectedPair || interactionPairs[0]
    if (!pairKey) return []
    const vals = analysis.plots_data.interactions[pairKey]
    if (!vals) return []
    const [f1, f2] = pairKey.split(':')
    return [
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: `${f2} = -1`,
        x: [`${f1} = -1`, `${f1} = +1`],
        y: [vals['-1,-1'] ?? null, vals['+1,-1'] ?? vals['1,-1'] ?? null],
        line: { color: palette.interactionLow, width: 2.5 },
        marker: { size: 8 },
      },
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: `${f2} = +1`,
        x: [`${f1} = -1`, `${f1} = +1`],
        y: [vals['-1,+1'] ?? vals['-1,1'] ?? null, vals['+1,+1'] ?? vals['1,1'] ?? null],
        line: { color: palette.interactionHigh, width: 2.5, dash: 'dot' },
        marker: { size: 8, symbol: 'square' },
      },
    ]
  }, [selectedPair, interactionPairs, analysis.plots_data.interactions, palette])

  // 4. Resíduos vs. Ajustados
  const residVsFittedData = useMemo<Plotly.Data[]>(() => {
    return [
      {
        type: 'scatter',
        mode: 'markers',
        x: analysis.residuals.fitted.map((v) => Number(v.toFixed(6))),
        y: analysis.residuals.raw,
        text: analysis.residuals.run_orders.map((r) => `Ensaio ${r}`),
        marker: { color: palette.residScatter, size: 8 },
        hovertemplate: '%{text}<br>Ajustado: %{x:.3f}<br>Resíduo: %{y:.3f}<extra></extra>',
      },
    ]
  }, [analysis.residuals, palette.residScatter])

  // 5. QQ-Plot ou Histograma de Resíduos
  const residDistData = useMemo<Plotly.Data[]>(() => {
    const cleanRaw = analysis.residuals.raw.map(Number).filter(Number.isFinite)
    if (residualDistMode === 'hist') {
      return [
        {
          type: 'histogram',
          x: cleanRaw,
          marker: { color: palette.residDist },
          nbinsx: Math.max(5, Math.min(12, Math.ceil(Math.sqrt(cleanRaw.length) * 1.5))),
        },
      ]
    }
    const sorted = [...cleanRaw].sort((a, b) => a - b)
    const quantiles = normalQuantiles(sorted.length).map((v) => Number(v.toFixed(6)))
    return [
      {
        type: 'scatter',
        mode: 'markers',
        name: 'Resíduos',
        x: quantiles,
        y: sorted,
        marker: { color: palette.residDist, size: 8 },
        hovertemplate: 'Quantil: %{x:.2f}<br>Resíduo: %{y:.3f}<extra></extra>',
      },
    ]
  }, [analysis.residuals.raw, residualDistMode, palette.residDist])

  // 6. Contorno 2D e Superfície 3D (com validação de dimensões e finitude)
  const validSurface = useMemo(() => {
    if (!surfaceGrid) return null
    const xReal = surfaceGrid.x_real.map(Number)
    const yReal = surfaceGrid.y_real.map(Number)
    const zMat = surfaceGrid.z.map((row) => row.map(Number))
    if (
      xReal.length === 0 ||
      yReal.length === 0 ||
      zMat.length !== yReal.length ||
      zMat.some((row) => row.length !== xReal.length || row.some((v) => !Number.isFinite(v))) ||
      xReal.some((v) => !Number.isFinite(v)) ||
      yReal.some((v) => !Number.isFinite(v))
    ) {
      return null
    }
    return { xReal, yReal, zMat }
  }, [surfaceGrid])

  const contourData = useMemo<Plotly.Data[]>(() => {
    if (!validSurface) return []
    return [
      {
        type: 'contour',
        x: validSurface.xReal,
        y: validSurface.yReal,
        z: validSurface.zMat,
        colorscale: palette.surfaceColorscale,
        contours: {
          coloring: 'heatmap',
          showlabels: true,
        },
      },
    ]
  }, [validSurface, palette.surfaceColorscale])

  const surface3dData = useMemo<Plotly.Data[]>(() => {
    if (!validSurface) return []
    return [
      {
        type: 'surface',
        x: validSurface.xReal,
        y: validSurface.yReal,
        z: validSurface.zMat,
        colorscale: palette.surfaceColorscale,
      },
    ]
  }, [validSurface, palette.surfaceColorscale])

  const normality = analysis.residuals.normality
  const lof = analysis.lack_of_fit
  const shapiroFailed = Boolean(normality && normality.p_value < 0.05)
  const lofFailed = Boolean(lof && lof.p_value !== null && lof.p_value < 0.05)

  return (
    <div className="space-y-4">
      {/* Barra de controles: Modo Pronto para Periódico */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          <span>Modo Periódico</span>
          <span className="hidden font-normal text-slate-500 sm:inline dark:text-slate-400">
            (aplicado na visualização e exportação PNG/SVG)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Paleta:</span>
            <select
              value={paletteId}
              onChange={(e) => setPaletteId(e.target.value as PlotPaletteId)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="default">Padrão</option>
              <option value="okabe-ito">Okabe-Ito (daltônicos)</option>
              <option value="grayscale">Escala de cinza (P&amp;B)</option>
            </select>
          </label>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Fonte:</span>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setFontScale('normal')}
                className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                  fontScale === 'normal'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Normal
              </button>
              <button
                type="button"
                onClick={() => setFontScale('article')}
                className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                  fontScale === 'article'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Artigo (maior)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Fundo:</span>
            <div className="inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setBgMode('theme')}
                className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                  bgMode === 'theme'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Tema do app
              </button>
              <button
                type="button"
                onClick={() => setBgMode('publication')}
                className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                  bgMode === 'publication'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Claro (publicação)
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Gráfico de Pareto dos Efeitos"
          subtitle={
            analysis.pareto.threshold !== null
              ? `Limiar = ${formatPtBr(analysis.pareto.threshold, 3)}`
              : 'Sem limiar definido (modelo saturado sem PSE)'
          }
          filename={`pareto-${analysis.response_name}`}
          height={chartHeight2d}
          publicationBg={publicationBg}
          data={paretoData}
          layout={paretoLayout}
        />

        <ChartCard
          title="Efeitos Principais"
          subtitle="Média da resposta nos níveis baixo (-1) e alto (+1)"
          filename={`efeitos-principais-${analysis.response_name}`}
          height={chartHeight2d}
          publicationBg={publicationBg}
          data={mainEffectsData}
          layout={{
            ...themeLayout,
            margin: { l: 68, r: 24, t: 20, b: isArticleFont ? 86 : 74 },
            xaxis: {
              ...themeLayout.xaxis,
              type: 'category',
              tickangle: 0,
              automargin: true,
            },
            yaxis: {
              ...themeLayout.yaxis,
              type: 'linear',
              nticks: 6,
              tickangle: 0,
              automargin: true,
              title: {
                text: analysis.response_name,
                standoff: 12,
                font: { size: axisTitleSize },
              },
            },
            legend: { orientation: 'h', y: -0.26, font: { size: legendFontSize } },
          }}
        />

        {interactionPairs.length > 0 && (
          <ChartCard
            title="Interações 2 a 2"
            subtitle="Perfis de interação entre pares de fatores"
            filename={`interacao-${selectedPair}-${analysis.response_name}`}
            height={chartHeight2d}
            publicationBg={publicationBg}
            controls={
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Par de fatores:
                </label>
                <select
                  value={selectedPair}
                  onChange={(e) => setSelectedPair(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {interactionPairs.map((pair) => (
                    <option key={pair} value={pair}>
                      {pair}
                    </option>
                  ))}
                </select>
              </div>
            }
            data={interactionData}
            layout={{
              ...themeLayout,
              margin: { l: 68, r: 24, t: 20, b: isArticleFont ? 82 : 68 },
              xaxis: {
                ...themeLayout.xaxis,
                type: 'category',
                tickangle: 0,
                automargin: true,
              },
              yaxis: {
                ...themeLayout.yaxis,
                type: 'linear',
                nticks: 6,
                tickangle: 0,
                automargin: true,
                title: {
                  text: analysis.response_name,
                  standoff: 12,
                  font: { size: axisTitleSize },
                },
              },
              legend: { orientation: 'h', y: -0.24, font: { size: legendFontSize } },
            }}
          />
        )}

        <ChartCard
          title="Resíduos vs. Valores Ajustados"
          subtitle="Verificação de homocedasticidade e aleatoriedade"
          filename={`residuos-ajustados-${analysis.response_name}`}
          height={chartHeight2d}
          publicationBg={publicationBg}
          data={residVsFittedData}
          layout={{
            ...themeLayout,
            margin: { l: 64, r: 24, t: 20, b: isArticleFont ? 68 : 56 },
            xaxis: {
              ...themeLayout.xaxis,
              type: 'linear',
              title: {
                text: 'Valor ajustado',
                standoff: 12,
                font: { size: axisTitleSize },
              },
              tickformat: '.2f',
              nticks: 6,
              tickangle: 0,
              automargin: true,
            },
            yaxis: {
              ...themeLayout.yaxis,
              type: 'linear',
              title: {
                text: 'Resíduo',
                standoff: 12,
                font: { size: axisTitleSize },
              },
              tickformat: '.2f',
              nticks: 6,
              tickangle: 0,
              automargin: true,
            },
            shapes: [
              {
                type: 'line',
                xref: 'paper',
                x0: 0,
                x1: 1,
                y0: 0,
                y1: 0,
                line: { color: palette.zeroLine, width: 1.5, dash: 'dot' },
              },
            ],
          }}
        />

        <ChartCard
          title="Distribuição dos Resíduos"
          subtitle={
            residualDistMode === 'qq'
              ? 'Gráfico de probabilidade normal (QQ-Plot)'
              : 'Histograma de frequência dos resíduos'
          }
          filename={`normalidade-residuos-${analysis.response_name}`}
          height={chartHeight2d}
          publicationBg={publicationBg}
          className={interactionPairs.length > 0 ? 'lg:col-span-2' : ''}
          badge={
            normality ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  normality.normal
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {normality.test}: p = {formatPValue(normality.p_value)} (
                {normality.normal ? 'Normal' : 'Não normal'})
              </span>
            ) : null
          }
          controls={
            <div className="inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setResidualDistMode('qq')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  residualDistMode === 'qq'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                QQ-Plot
              </button>
              <button
                type="button"
                onClick={() => setResidualDistMode('hist')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  residualDistMode === 'hist'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Histograma
              </button>
            </div>
          }
          data={residDistData}
          layout={{
            ...themeLayout,
            margin: { l: 55, r: 24, t: 20, b: 56 },
            xaxis: {
              ...themeLayout.xaxis,
              type: 'linear',
              nticks: 6,
              tickformat: '.2f',
              tickangle: 0,
              automargin: true,
              title: {
                text:
                  residualDistMode === 'qq' ? 'Quantis teóricos normais' : 'Resíduo',
                standoff: 14,
                font: { size: axisTitleSize },
              },
            },
            yaxis: {
              ...themeLayout.yaxis,
              type: 'linear',
              nticks: 6,
              tickformat: residualDistMode === 'qq' ? '.2f' : undefined,
              tickangle: 0,
              automargin: true,
              title: {
                text: residualDistMode === 'qq' ? 'Resíduos ordenados' : 'Frequência',
                standoff: 12,
                font: { size: axisTitleSize },
              },
            },
          }}
        />

        {/* Diagnóstico Inteligente dos Resíduos */}
        <div
          className={`rounded-xl border p-4 shadow-xs lg:col-span-2 ${
            analysis.saturated
              ? 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/70'
              : shapiroFailed || lofFailed
                ? 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30'
                : 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {analysis.saturated ? (
                <Info className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              ) : shapiroFailed || lofFailed ? (
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              )}
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Diagnóstico Inteligente dos Resíduos
              </h4>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                analysis.saturated
                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  : shapiroFailed || lofFailed
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
              }`}
            >
              {analysis.saturated
                ? 'Modelo saturado'
                : shapiroFailed || lofFailed
                  ? 'Atenção aos pressupostos'
                  : 'Pressupostos dos resíduos adequados'}
            </span>
          </div>

          {analysis.saturated ? (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Não é possível avaliar normalidade ou falta de ajuste com 0 graus de liberdade residuais. Desmarque termos não significativos na tabela de Coeficientes para liberar o diagnóstico completo.
            </p>
          ) : shapiroFailed || lofFailed ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900 dark:text-amber-200">
              {shapiroFailed && normality && (
                <li>
                  <strong>Normalidade (Shapiro-Wilk p = {formatPValue(normality.p_value)} &lt; 0,05):</strong>{' '}
                  os resíduos fogem da distribuição normal. Verifique se há ensaios atípicos (outliers) nos gráficos acima ou teste transformações na resposta (ex.:{' '}
                  <code className="rounded bg-amber-100/80 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/50">
                    ln(y)
                  </code>{' '}
                  ou{' '}
                  <code className="rounded bg-amber-100/80 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/50">
                    sqrt(y)
                  </code>
                  ).
                </li>
              )}
              {lofFailed && lof && (
                <li>
                  <strong>Falta de Ajuste significativa (p = {formatPValue(lof.p_value)} &lt; 0,05):</strong>{' '}
                  o modelo atual não captura toda a curvatura ou variação sistemática dos dados. Considere adicionar termos quadráticos (CCD ou Box-Behnken) ou revisar a faixa experimental.
                </li>
              )}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-emerald-900 dark:text-emerald-200">
              {normality
                ? `Shapiro-Wilk p = ${formatPValue(normality.p_value)} (normalidade atendida)`
                : 'Resíduos dentro dos critérios esperados'}
              {lof && lof.p_value !== null
                ? ` • Falta de Ajuste p = ${formatPValue(lof.p_value)} (não significativa).`
                : ' • Sem réplicas suficientes para teste de Falta de Ajuste.'}
            </p>
          )}
        </div>
      </div>

      {/* Superfície de Resposta e Contorno */}
      {factors.length >= 2 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Curvas de Nível 2D e Superfície 3D
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selecione os eixos X e Y e ajuste os demais fatores (quando k &gt; 2)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                Eixo X:
                <select
                  value={xFactor}
                  onChange={(e) => {
                    const nextX = e.target.value
                    setXFactor(nextX)
                    if (nextX === yFactor) {
                      const alt = factors.find((f) => f.code !== nextX)?.code
                      if (alt) setYFactor(alt)
                    }
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {factors.map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.code} — {f.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                Eixo Y:
                <select
                  value={yFactor}
                  onChange={(e) => {
                    const nextY = e.target.value
                    setYFactor(nextY)
                    if (nextY === xFactor) {
                      const alt = factors.find((f) => f.code !== nextY)?.code
                      if (alt) setXFactor(alt)
                    }
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {factors.map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.code} — {f.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {fixedFactors.length > 0 && (
            <div className="mb-4 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 dark:bg-slate-800/60">
              {fixedFactors.map((f) => {
                const codedVal = fixedCoded[f.code] ?? 0
                const realVal = f.center + codedVal * f.half_range
                return (
                  <div key={f.code} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {f.code} ({f.name}) fixado
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatPtBr(realVal, 2)} {f.unit} (cod: {formatPtBr(codedVal, 2)})
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.1}
                      value={codedVal}
                      onChange={(e) =>
                        setFixedCoded((prev) => ({
                          ...prev,
                          [f.code]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                )
              })}
            </div>
          )}

          {surfaceError && (
            <p className="mb-3 text-xs text-red-600 dark:text-red-400">
              Erro ao gerar superfície: {surfaceError}
            </p>
          )}

          {surfaceGrid && validSurface && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartCard
                title="Curvas de Nível (2D)"
                filename={`contorno-${xFactor}-${yFactor}-${analysis.response_name}`}
                height={chartHeight3d}
                publicationBg={publicationBg}
                data={contourData}
                layout={{
                  ...themeLayout,
                  margin: { l: 68, r: 24, t: 20, b: isArticleFont ? 68 : 56 },
                  xaxis: {
                    ...themeLayout.xaxis,
                    type: 'linear',
                    nticks: 6,
                    tickangle: 0,
                    automargin: true,
                    title: {
                      text: `${surfaceGrid.x_factor.name} (${surfaceGrid.x_factor.unit || surfaceGrid.x_factor.code})`,
                      standoff: 12,
                      font: { size: axisTitleSize },
                    },
                  },
                  yaxis: {
                    ...themeLayout.yaxis,
                    type: 'linear',
                    nticks: 6,
                    tickangle: 0,
                    automargin: true,
                    title: {
                      text: `${surfaceGrid.y_factor.name} (${surfaceGrid.y_factor.unit || surfaceGrid.y_factor.code})`,
                      standoff: 12,
                      font: { size: axisTitleSize },
                    },
                  },
                }}
              />

              <ChartCard
                title="Superfície de Resposta (3D)"
                filename={`superficie-3d-${xFactor}-${yFactor}-${analysis.response_name}`}
                height={chartHeight3d}
                publicationBg={publicationBg}
                data={surface3dData}
                layout={{
                  ...themeLayout,
                  uirevision: 'keep-3d-camera',
                  margin: { l: 10, r: 10, t: 10, b: 20 },
                  scene: {
                    uirevision: 'keep-3d-camera',
                    bgcolor: publicationBg ? '#ffffff' : 'rgba(0,0,0,0)',
                    camera: {
                      eye: { x: 1.65, y: 1.65, z: 1.25 },
                    },
                    xaxis: {
                      nticks: 5,
                      tickformat: '.1f',
                      gridcolor: useLightPlot ? '#cbd5e1' : '#334155',
                      tickfont: { size: tickFontSize },
                      title: {
                        text: `${surfaceGrid.x_factor.code}${surfaceGrid.x_factor.unit ? ` (${surfaceGrid.x_factor.unit})` : ''}`,
                        font: { size: axisTitleSize },
                      },
                    },
                    yaxis: {
                      nticks: 5,
                      tickformat: '.1f',
                      gridcolor: useLightPlot ? '#cbd5e1' : '#334155',
                      tickfont: { size: tickFontSize },
                      title: {
                        text: `${surfaceGrid.y_factor.code}${surfaceGrid.y_factor.unit ? ` (${surfaceGrid.y_factor.unit})` : ''}`,
                        font: { size: axisTitleSize },
                      },
                    },
                    zaxis: {
                      nticks: 5,
                      tickformat: '.1f',
                      gridcolor: useLightPlot ? '#cbd5e1' : '#334155',
                      tickfont: { size: tickFontSize },
                      title: {
                        text: analysis.response_name,
                        font: { size: axisTitleSize },
                      },
                    },
                  },
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
