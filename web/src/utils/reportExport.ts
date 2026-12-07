import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import JSZip from 'jszip'
import Plotly from 'plotly.js-dist-min'
import type {
  AnalysisResult,
  CcdAlphaType,
  ConfirmExperimentResult,
  DesignRun,
  DesignType,
  FactorInput,
  FactorialDesign,
  MultiOptimizationResult,
  OptimizationResult,
  ResponseDefinition,
} from '../types/doe'
import { formatPValue, formatPtBr } from './format'

export interface ExportSections {
  cadastro: boolean
  matriz: boolean
  analise: boolean
  otimizacao: boolean
}

export interface CapturedPlot {
  title: string
  filename: string
  dataUrl: string
}

export interface ReportExportData {
  projectName: string
  designType: DesignType
  ccdAlphaType: CcdAlphaType
  factors: FactorInput[]
  responses: ResponseDefinition[]
  replicates: number
  centerPoints: number
  randomize: boolean
  seed: number | null
  design: FactorialDesign | null
  activeResponse: ResponseDefinition | undefined
  analysis: AnalysisResult | null
  optMode: 'single' | 'multi'
  optResult: OptimizationResult | null
  multiOptResult: MultiOptimizationResult | null
  confirmResult: ConfirmExperimentResult | null
  confirmResponseName: string
}

function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'relatorio-planmat'
  )
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function designTypeText(designType: DesignType, alphaType?: CcdAlphaType): string {
  if (designType === 'ccd') {
    return alphaType === 'face_centered'
      ? 'Composto Central (CCD — Centrado nas Faces)'
      : 'Composto Central (CCD — Rotacionável)'
  }
  if (designType === 'box_behnken') {
    return 'Box-Behnken (RSM)'
  }
  return 'Fatorial Completo 2^k'
}

function pointTypeText(pt: DesignRun['point_type']): string {
  switch (pt) {
    case 'center':
      return 'Central'
    case 'axial':
      return 'Axial'
    case 'edge':
      return 'Borda'
    default:
      return 'Fatorial'
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function escapeLatex(text: string): string {
  const map: Record<string, string> = {
    '\\': '\\textbackslash{}',
    '{': '\\{',
    '}': '\\}',
    '%': '\\%',
    _: '\\_',
    '&': '\\&',
    '#': '\\#',
    $: '\\$',
    '^': '\\textasciicircum{}',
    '~': '\\textasciitilde{}',
    '°': '\\textdegree{}',
    '²': '\\textsuperscript{2}',
    '³': '\\textsuperscript{3}',
    '·': '$\\cdot$',
    α: '$\\alpha$',
    '±': '$\\pm$',
    'ᵏ': '\\textsuperscript{k}',
  }
  return text.replace(/[\\{}%_&#$^~°²³·α±ᵏ]/g, (ch) => map[ch] ?? ch)
}

function formatEquationLatex(eqStr: string): string {
  const eqIdx = eqStr.indexOf('=')
  if (eqIdx === -1) return escapeLatex(eqStr)
  const lhs = eqStr.slice(0, eqIdx).trim()
  const rhs = eqStr
    .slice(eqIdx + 1)
    .trim()
    .replace(/·/g, ' \\cdot ')
    .replace(/²/g, '^2')
    .replace(/,/g, '{,}')
  return `\\text{${escapeLatex(lhs)}} = ${rhs}`
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || ''
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

type PlotlyDivElement = HTMLElement & {
  __planmat3DCamera?: unknown
  data?: unknown[]
  _fullLayout?: {
    scene?: {
      _scene?: {
        getCamera?: () => unknown
      }
    }
  }
  layout?: {
    paper_bgcolor?: string
    plot_bgcolor?: string
    font?: { color?: string }
    xaxis?: { gridcolor?: string; zerolinecolor?: string }
    yaxis?: { gridcolor?: string; zerolinecolor?: string }
    scene?: {
      camera?: unknown
      xaxis?: { gridcolor?: string }
      yaxis?: { gridcolor?: string }
      zaxis?: { gridcolor?: string }
    }
  }
}

export async function capturePlotlyImages(): Promise<CapturedPlot[]> {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('[data-plotly-chart="true"]'),
  )
  const captured: CapturedPlot[] = []
  const usedNames = new Set<string>()

  for (const el of nodes) {
    const gd = el as PlotlyDivElement
    if (!gd.data || gd.data.length === 0) continue

    const title = el.dataset.plotlyTitle || 'Gráfico'
    const rawSlug = slugify(el.dataset.plotlyFilename || title)
    let filename = `${rawSlug}.png`
    let idx = 2
    while (usedNames.has(filename)) {
      filename = `${rawSlug}-${idx++}.png`
    }
    usedNames.add(filename)

    const prevPaper = gd.layout?.paper_bgcolor ?? 'rgba(0,0,0,0)'
    const prevPlot = gd.layout?.plot_bgcolor ?? 'rgba(0,0,0,0)'
    const prevFontColor = gd.layout?.font?.color ?? '#1e293b'
    const prevXGrid = gd.layout?.xaxis?.gridcolor ?? '#e2e8f0'
    const prevYGrid = gd.layout?.yaxis?.gridcolor ?? '#e2e8f0'

    const has3dScene = Boolean(gd._fullLayout?.scene)
    const rawCam = has3dScene
      ? gd._fullLayout?.scene?._scene?.getCamera?.() ??
        gd.__planmat3DCamera ??
        gd.layout?.scene?.camera
      : null
    const savedCamera = rawCam ? JSON.parse(JSON.stringify(rawCam)) : null
    if (savedCamera) {
      gd.__planmat3DCamera = JSON.parse(JSON.stringify(savedCamera))
    }

    const prevSceneXGrid = gd.layout?.scene?.xaxis?.gridcolor ?? '#e2e8f0'
    const prevSceneYGrid = gd.layout?.scene?.yaxis?.gridcolor ?? '#e2e8f0'
    const prevSceneZGrid = gd.layout?.scene?.zaxis?.gridcolor ?? '#e2e8f0'

    const lightUpdate: Record<string, unknown> = {
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#ffffff',
      'font.color': '#0f172a',
      'xaxis.gridcolor': '#e2e8f0',
      'yaxis.gridcolor': '#e2e8f0',
    }
    const restoreUpdate: Record<string, unknown> = {
      paper_bgcolor: prevPaper,
      plot_bgcolor: prevPlot,
      'font.color': prevFontColor,
      'xaxis.gridcolor': prevXGrid,
      'yaxis.gridcolor': prevYGrid,
    }

    if (has3dScene) {
      lightUpdate['scene.xaxis.gridcolor'] = '#e2e8f0'
      lightUpdate['scene.yaxis.gridcolor'] = '#e2e8f0'
      lightUpdate['scene.zaxis.gridcolor'] = '#e2e8f0'
      restoreUpdate['scene.xaxis.gridcolor'] = prevSceneXGrid
      restoreUpdate['scene.yaxis.gridcolor'] = prevSceneYGrid
      restoreUpdate['scene.zaxis.gridcolor'] = prevSceneZGrid
      if (savedCamera) {
        lightUpdate['scene.camera'] = JSON.parse(JSON.stringify(savedCamera))
        restoreUpdate['scene.camera'] = JSON.parse(JSON.stringify(savedCamera))
      }
    }

    try {
      await Plotly.relayout(el, lightUpdate as Partial<Plotly.Layout>)
      if (has3dScene) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        )
      }

      const dataUrl = await Plotly.toImage(el, {
        format: 'png',
        width: 900,
        height: 520,
        scale: 2,
      })
      captured.push({ title, filename, dataUrl })
    } catch {
      // ignora gráfico que falhar na captura
    } finally {
      try {
        await Plotly.relayout(el, restoreUpdate as Partial<Plotly.Layout>)
      } catch {
        // ignora
      }
    }
  }

  return captured
}

function makeDocxTable(headers: string[], rows: string[][]): Table {
  const border = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'CBD5E1',
  }
  const borders = {
    top: border,
    bottom: border,
    left: border,
    right: border,
  }

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          borders,
          shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
          children: [
            new Paragraph({
              children: [new TextRun({ text: h, bold: true, size: 18 })],
            }),
          ],
        }),
    ),
  })

  const bodyRows = rows.map(
    (r) =>
      new TableRow({
        children: r.map(
          (cell) =>
            new TableCell({
              borders,
              children: [
                new Paragraph({
                  children: [new TextRun({ text: cell, size: 18 })],
                }),
              ],
            }),
        ),
      }),
  )

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  })
}

export async function exportReportDocx(
  data: ReportExportData,
  sections: ExportSections,
): Promise<void> {
  const plots = sections.analise ? await capturePlotlyImages() : []
  const children: Array<Paragraph | Table> = []

  children.push(
    new Paragraph({
      text: `Relatório Experimental DoE — ${data.projectName}`,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Gerado pelo PlanMat em ${new Date().toLocaleDateString('pt-BR')}`,
          italics: true,
          color: '64748B',
          size: 20,
        }),
      ],
      spacing: { after: 240 },
    }),
  )

  if (sections.cadastro) {
    children.push(
      new Paragraph({
        text: '1. Cadastro do Experimento',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 200, after: 120 },
      }),
      new Paragraph({
        children: [
          new TextRun({ text: 'Delineamento: ', bold: true }),
          new TextRun(designTypeText(data.designType, data.ccdAlphaType)),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({ text: 'Réplicas: ', bold: true }),
          new TextRun(
            `${data.designType === 'box_behnken' ? 1 : data.replicates} | `,
          ),
          new TextRun({ text: 'Pontos centrais: ', bold: true }),
          new TextRun(`${data.centerPoints} | `),
          new TextRun({ text: 'Aleatorização: ', bold: true }),
          new TextRun(
            data.randomize
              ? `Sim (seed: ${data.seed ?? 'automática'})`
              : 'Não',
          ),
        ],
        spacing: { after: 160 },
      }),
      makeDocxTable(
        ['Código', 'Fator', 'Unidade', 'Mín (-1)', 'Máx (+1)'],
        data.factors.map((f) => [
          f.code,
          f.name,
          f.unit || '-',
          formatPtBr(f.low, 4),
          formatPtBr(f.high, 4),
        ]),
      ),
      new Paragraph({ text: '', spacing: { after: 120 } }),
      makeDocxTable(
        ['Variável de Resposta', 'Unidade'],
        data.responses.map((r) => [r.name, r.unit || '-']),
      ),
    )
  }

  if (sections.matriz && data.design) {
    children.push(
      new Paragraph({
        text: '2. Matriz Experimental e Dados Medidos',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      }),
    )
    const headers = [
      'Exec.',
      'Padrão',
      'Tipo',
      ...data.design.factors.map((f) =>
        f.unit ? `${f.code} (${f.unit})` : f.code,
      ),
      ...data.responses.map((r) =>
        r.unit ? `${r.name} (${r.unit})` : r.name,
      ),
    ]
    const rows = data.design.runs.map((run) => [
      String(run.run_order),
      String(run.std_order),
      pointTypeText(run.point_type),
      ...data.design!.factors.map((f) => formatPtBr(run.real[f.code], 2)),
      ...data.responses.map((r) => formatPtBr(run.responses?.[r.id], 4)),
    ])
    children.push(makeDocxTable(headers, rows))
  }

  if (sections.analise && data.analysis) {
    const a = data.analysis
    children.push(
      new Paragraph({
        text: `3. Análise Estatística — ${a.response_name}`,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      }),
      new Paragraph({
        children: [
          new TextRun({ text: 'R²: ', bold: true }),
          new TextRun(`${formatPtBr(a.model_summary.r2 * 100, 2)}%   |   `),
          new TextRun({ text: 'R² ajustado: ', bold: true }),
          new TextRun(
            a.model_summary.r2_adj !== null
              ? `${formatPtBr(a.model_summary.r2_adj * 100, 2)}%   |   `
              : '-   |   ',
          ),
          new TextRun({ text: 'Erro padrão (s): ', bold: true }),
          new TextRun(`${formatPtBr(a.model_summary.s, 4)}   |   `),
          new TextRun({ text: 'α: ', bold: true }),
          new TextRun(formatPtBr(a.alpha, 2)),
        ],
        spacing: { after: 120 },
      }),
      new Paragraph({
        children: [
          new TextRun({ text: 'Equação Codificada: ', bold: true }),
          new TextRun({ text: a.equations.coded_str, font: 'Consolas', size: 18 }),
        ],
      }),
      new Paragraph({
        children: [
          new TextRun({ text: 'Equação Real: ', bold: true }),
          new TextRun({ text: a.equations.real_str, font: 'Consolas', size: 18 }),
        ],
        spacing: { after: 160 },
      }),
      makeDocxTable(
        ['Fonte', 'SQ', 'GL', 'QM', 'F', 'Valor-p', 'Signif.'],
        a.anova.map((row) => [
          row.source.replace('^2', '²'),
          formatPtBr(row.ss, 4),
          String(row.df),
          formatPtBr(row.ms, 4),
          formatPtBr(row.f_value, 3),
          formatPValue(row.p_value),
          row.significant === null ? '-' : row.significant ? 'Sim' : 'Não',
        ]),
      ),
    )

    if (plots.length > 0) {
      children.push(
        new Paragraph({
          text: 'Gráficos Diagnósticos e Superfície',
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 100 },
        }),
      )
      for (const plot of plots) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 60 },
            children: [
              new ImageRun({
                type: 'png',
                data: dataUrlToUint8Array(plot.dataUrl),
                transformation: { width: 520, height: 300 },
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [
              new TextRun({ text: plot.title, italics: true, size: 18 }),
            ],
          }),
        )
      }
    }
  }

  if (sections.otimizacao && (data.optResult || data.multiOptResult)) {
    children.push(
      new Paragraph({
        text: '4. Otimização e Validação na Bancada',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      }),
    )

    const factorsList = data.design?.factors || []
    if (data.optMode === 'single' && data.optResult) {
      const opt = data.optResult
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'Modo: ', bold: true }),
            new TextRun(`Resposta única (${data.activeResponse?.name || ''}) — `),
            new TextRun({ text: 'Previsão ótima: ', bold: true }),
            new TextRun(
              `${formatPtBr(opt.predicted_value, 4)} ${data.activeResponse?.unit || ''}`,
            ),
          ],
          spacing: { after: 120 },
        }),
        makeDocxTable(
          ['Fator', 'Unidade', 'Valor Real Ótimo', 'Valor Codificado'],
          factorsList.map((f) => [
            `${f.code} — ${f.name}`,
            f.unit || '-',
            formatPtBr(opt.optimal_real[f.code], 3),
            formatPtBr(opt.optimal_coded[f.code], 3),
          ]),
        ),
      )
    } else if (data.optMode === 'multi' && data.multiOptResult) {
      const multi = data.multiOptResult
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'Modo: ', bold: true }),
            new TextRun('Multi-resposta (Desejabilidade de Derringer-Suich) — '),
            new TextRun({ text: 'Desejabilidade Composta (D): ', bold: true }),
            new TextRun(
              `${formatPtBr(multi.composite_desirability, 4)} (${formatPtBr(multi.composite_desirability * 100, 1)}%)`,
            ),
          ],
          spacing: { after: 120 },
        }),
        makeDocxTable(
          ['Fator', 'Unidade', 'Valor Real Ótimo', 'Valor Codificado'],
          factorsList.map((f) => [
            `${f.code} — ${f.name}`,
            f.unit || '-',
            formatPtBr(multi.optimal_real[f.code], 3),
            formatPtBr(multi.optimal_coded[f.code], 3),
          ]),
        ),
        new Paragraph({ text: '', spacing: { after: 100 } }),
        makeDocxTable(
          ['Resposta', 'Objetivo', 'Valor Previsto', 'Desejabilidade (dᵢ)'],
          multi.responses.map((r) => [
            r.name,
            r.goal === 'maximize'
              ? 'Maximizar'
              : r.goal === 'minimize'
                ? 'Minimizar'
                : 'Alvo',
            formatPtBr(r.predicted, 4),
            `${formatPtBr(r.desirability, 4)} (${formatPtBr(r.desirability * 100, 1)}%)`,
          ]),
        ),
      )
    }

    if (data.confirmResult) {
      const c = data.confirmResult
      children.push(
        new Paragraph({
          text: 'Validação por Ensaio de Confirmação',
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
        }),
        makeDocxTable(
          [
            'Resposta',
            'Previsão',
            `IP ${Math.round((1 - c.alpha) * 100)}%`,
            `Média Bancada (m=${c.m})`,
            'Erro Relativo',
            'Status',
          ],
          [
            [
              data.confirmResponseName,
              formatPtBr(c.predicted, 4),
              `[${formatPtBr(c.pi_low, 3)}; ${formatPtBr(c.pi_high, 3)}]`,
              formatPtBr(c.observed_mean, 4),
              `${formatPtBr(c.relative_error_pct, 2)}%`,
              c.confirmed
                ? 'Modelo confirmado na bancada'
                : 'Fora do intervalo de predição',
            ],
          ],
        ),
      )
    }
  }

  const doc = new Document({
    sections: [{ children }],
  })
  const blob = await Packer.toBlob(doc)
  triggerDownload(blob, `${slugify(data.projectName)}-relatorio.docx`)
}

export async function exportReportPdf(
  data: ReportExportData,
  sections: ExportSections,
): Promise<void> {
  const plots = sections.analise ? await capturePlotlyImages() : []
  const parts: string[] = []

  parts.push(`
    <header class="doc-header">
      <h1>Relatório Experimental DoE — ${escapeHtml(data.projectName)}</h1>
      <p class="muted">Gerado pelo PlanMat em ${new Date().toLocaleDateString('pt-BR')}</p>
    </header>
  `)

  if (sections.cadastro) {
    parts.push(`
      <section>
        <h2>1. Cadastro do Experimento</h2>
        <p><strong>Delineamento:</strong> ${escapeHtml(designTypeText(data.designType, data.ccdAlphaType))} &nbsp;|&nbsp;
           <strong>Réplicas:</strong> ${data.designType === 'box_behnken' ? 1 : data.replicates} &nbsp;|&nbsp;
           <strong>Pontos centrais:</strong> ${data.centerPoints} &nbsp;|&nbsp;
           <strong>Aleatorização:</strong> ${data.randomize ? `Sim (seed: ${data.seed ?? 'automática'})` : 'Não'}</p>
        <table>
          <thead><tr><th>Código</th><th>Fator</th><th>Unidade</th><th>Mín (-1)</th><th>Máx (+1)</th></tr></thead>
          <tbody>
            ${data.factors
              .map(
                (f) =>
                  `<tr><td>${escapeHtml(f.code)}</td><td>${escapeHtml(f.name)}</td><td>${escapeHtml(f.unit || '-')}</td><td>${formatPtBr(f.low, 4)}</td><td>${formatPtBr(f.high, 4)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
        <table>
          <thead><tr><th>Variável de Resposta</th><th>Unidade</th></tr></thead>
          <tbody>
            ${data.responses
              .map(
                (r) =>
                  `<tr><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.unit || '-')}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>
    `)
  }

  if (sections.matriz && data.design) {
    parts.push(`
      <section>
        <h2>2. Matriz Experimental e Dados Medidos</h2>
        <table>
          <thead>
            <tr>
              <th>Exec.</th><th>Padrão</th><th>Tipo</th>
              ${data.design.factors.map((f) => `<th>${escapeHtml(f.unit ? `${f.code} (${f.unit})` : f.code)}</th>`).join('')}
              ${data.responses.map((r) => `<th>${escapeHtml(r.unit ? `${r.name} (${r.unit})` : r.name)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${data.design.runs
              .map(
                (run) => `
              <tr>
                <td>${run.run_order}</td>
                <td>${run.std_order}</td>
                <td>${pointTypeText(run.point_type)}</td>
                ${data.design!.factors.map((f) => `<td>${formatPtBr(run.real[f.code], 2)}</td>`).join('')}
                ${data.responses.map((r) => `<td>${formatPtBr(run.responses?.[r.id], 4)}</td>`).join('')}
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>
    `)
  }

  if (sections.analise && data.analysis) {
    const a = data.analysis
    parts.push(`
      <section>
        <h2>3. Análise Estatística — ${escapeHtml(a.response_name)}</h2>
        <div class="kpi-row">
          <div class="kpi"><span>R²</span><strong>${formatPtBr(a.model_summary.r2 * 100, 2)}%</strong></div>
          <div class="kpi"><span>R² ajustado</span><strong>${a.model_summary.r2_adj !== null ? `${formatPtBr(a.model_summary.r2_adj * 100, 2)}%` : '-'}</strong></div>
          <div class="kpi"><span>Erro padrão (s)</span><strong>${formatPtBr(a.model_summary.s, 4)}</strong></div>
          <div class="kpi"><span>Nível α</span><strong>${formatPtBr(a.alpha, 2)}</strong></div>
        </div>
        <p><strong>Equação Codificada:</strong> <code>${escapeHtml(a.equations.coded_str)}</code></p>
        <p><strong>Equação Real:</strong> <code>${escapeHtml(a.equations.real_str)}</code></p>
        <table>
          <thead><tr><th>Fonte</th><th>SQ</th><th>GL</th><th>QM</th><th>F</th><th>Valor-p</th><th>Signif.</th></tr></thead>
          <tbody>
            ${a.anova
              .map(
                (row) => `
              <tr>
                <td>${escapeHtml(row.source.replace('^2', '²'))}</td>
                <td>${formatPtBr(row.ss, 4)}</td>
                <td>${row.df}</td>
                <td>${formatPtBr(row.ms, 4)}</td>
                <td>${formatPtBr(row.f_value, 3)}</td>
                <td>${formatPValue(row.p_value)}</td>
                <td>${row.significant === null ? '-' : row.significant ? 'Sim' : 'Não'}</td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
        ${
          plots.length > 0
            ? `<div class="plots-grid">${plots
                .map(
                  (p) =>
                    `<figure><img src="${p.dataUrl}" alt="${escapeHtml(p.title)}" /><figcaption>${escapeHtml(p.title)}</figcaption></figure>`,
                )
                .join('')}</div>`
            : ''
        }
      </section>
    `)
  }

  if (sections.otimizacao && (data.optResult || data.multiOptResult)) {
    const factorsList = data.design?.factors || []
    let optHtml = ''
    if (data.optMode === 'single' && data.optResult) {
      const opt = data.optResult
      optHtml = `
        <p><strong>Objetivo:</strong> Resposta única (${escapeHtml(data.activeResponse?.name || '')}) —
           <strong>Previsão ótima:</strong> ${formatPtBr(opt.predicted_value, 4)} ${escapeHtml(data.activeResponse?.unit || '')}</p>
        <table>
          <thead><tr><th>Fator</th><th>Unidade</th><th>Valor Real Ótimo</th><th>Codificado</th></tr></thead>
          <tbody>
            ${factorsList
              .map(
                (f) =>
                  `<tr><td>${escapeHtml(`${f.code} — ${f.name}`)}</td><td>${escapeHtml(f.unit || '-')}</td><td>${formatPtBr(opt.optimal_real[f.code], 3)}</td><td>${formatPtBr(opt.optimal_coded[f.code], 3)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>`
    } else if (data.optMode === 'multi' && data.multiOptResult) {
      const multi = data.multiOptResult
      optHtml = `
        <p><strong>Desejabilidade Composta (D):</strong> ${formatPtBr(multi.composite_desirability, 4)} (${formatPtBr(multi.composite_desirability * 100, 1)}%)</p>
        <table>
          <thead><tr><th>Fator</th><th>Unidade</th><th>Valor Real Ótimo</th><th>Codificado</th></tr></thead>
          <tbody>
            ${factorsList
              .map(
                (f) =>
                  `<tr><td>${escapeHtml(`${f.code} — ${f.name}`)}</td><td>${escapeHtml(f.unit || '-')}</td><td>${formatPtBr(multi.optimal_real[f.code], 3)}</td><td>${formatPtBr(multi.optimal_coded[f.code], 3)}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
        <table>
          <thead><tr><th>Resposta</th><th>Objetivo</th><th>Valor Previsto</th><th>Desejabilidade (dᵢ)</th></tr></thead>
          <tbody>
            ${multi.responses
              .map(
                (r) =>
                  `<tr><td>${escapeHtml(r.name)}</td><td>${r.goal === 'maximize' ? 'Maximizar' : r.goal === 'minimize' ? 'Minimizar' : 'Alvo'}</td><td>${formatPtBr(r.predicted, 4)}</td><td>${formatPtBr(r.desirability, 4)} (${formatPtBr(r.desirability * 100, 1)}%)</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>`
    }

    const confirmHtml = data.confirmResult
      ? `
      <h3>Validação por Ensaio de Confirmação (${escapeHtml(data.confirmResponseName)})</h3>
      <table>
        <thead><tr><th>Previsão</th><th>IP ${Math.round((1 - data.confirmResult.alpha) * 100)}%</th><th>Média Bancada (m=${data.confirmResult.m})</th><th>Erro Relativo</th><th>Status</th></tr></thead>
        <tbody>
          <tr>
            <td>${formatPtBr(data.confirmResult.predicted, 4)}</td>
            <td>[${formatPtBr(data.confirmResult.pi_low, 3)}; ${formatPtBr(data.confirmResult.pi_high, 3)}]</td>
            <td>${formatPtBr(data.confirmResult.observed_mean, 4)}</td>
            <td>${formatPtBr(data.confirmResult.relative_error_pct, 2)}%</td>
            <td>${data.confirmResult.confirmed ? 'Modelo confirmado na bancada' : 'Fora do intervalo de predição'}</td>
          </tr>
        </tbody>
      </table>`
      : ''

    parts.push(`
      <section>
        <h2>4. Otimização e Validação na Bancada</h2>
        ${optHtml}
        ${confirmHtml}
      </section>
    `)
  }

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório — ${escapeHtml(data.projectName)}</title>
  <style>
    @page { margin: 15mm; }
    * { box-sizing: border-box; }
    body { font-family: Inter, system-ui, -apple-system, sans-serif; color: #0f172a; background: #fff; font-size: 11.5px; line-height: 1.45; margin: 0; }
    .doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 16px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    h2 { font-size: 14px; margin: 18px 0 8px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
    h3 { font-size: 12.5px; margin: 14px 0 6px; }
    .muted { color: #475569; margin: 0; font-size: 10.5px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-variant-numeric: tabular-nums; break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; font-size: 10.5px; }
    th { background: #f1f5f9; font-weight: 600; }
    code { font-family: Consolas, monospace; font-size: 10.5px; background: #f8fafc; padding: 2px 4px; border: 1px solid #e2e8f0; border-radius: 3px; }
    .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; }
    .kpi span { display: block; font-size: 9.5px; color: #475569; }
    .kpi strong { font-size: 13px; }
    .plots-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; }
    figure { margin: 0; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px; text-align: center; break-inside: avoid; }
    figure img { max-width: 100%; height: auto; }
    figcaption { font-size: 10px; color: #334155; margin-top: 4px; }
  </style>
</head>
<body>${parts.join('\n')}</body>
</html>`

  const win = window.open('', '_blank')
  if (!win) {
    throw new Error('Permita pop-ups no navegador para exportar o PDF.')
  }
  win.document.open()
  win.document.write(html)
  win.document.close()

  const images = Array.from(win.document.images)
  if (images.length > 0) {
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) resolve()
            else {
              img.onload = () => resolve()
              img.onerror = () => resolve()
            }
          }),
      ),
    )
  } else {
    await new Promise((r) => setTimeout(r, 200))
  }
  win.focus()
  win.print()
}

function buildLatexDocument(
  data: ReportExportData,
  sections: ExportSections,
  plots: CapturedPlot[],
  isZip: boolean,
): string {
  const lines: string[] = [
    '\\documentclass[12pt,a4paper]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage[brazil]{babel}',
    '\\usepackage{amsmath}',
    '\\usepackage{booktabs}',
    '\\usepackage{graphicx}',
    '\\usepackage{float}',
    '\\usepackage[margin=2.5cm]{geometry}',
    '',
    `\\title{Relatório Experimental DoE --- ${escapeLatex(data.projectName)}}`,
    '\\author{Gerado por PlanMat}',
    `\\date{${new Date().toLocaleDateString('pt-BR')}}`,
    '',
    '\\begin{document}',
    '\\maketitle',
    '',
  ]

  if (sections.cadastro) {
    lines.push(
      '\\section{Cadastro do Experimento}',
      `Delineamento adotado: \\textbf{${escapeLatex(designTypeText(data.designType, data.ccdAlphaType))}}. `,
      `Réplicas: ${data.designType === 'box_behnken' ? 1 : data.replicates}; Pontos centrais: ${data.centerPoints}; Aleatorização: ${data.randomize ? `Sim (seed: ${data.seed ?? 'automática'})` : 'Não'}.`,
      '',
      '\\begin{table}[H]',
      '\\centering',
      '\\caption{Fatores experimentais e níveis investigados.}',
      '\\begin{tabular}{lllrr}',
      '\\toprule',
      'Código & Fator & Unidade & Mín ($-1$) & Máx ($+1$) \\\\',
      '\\midrule',
      ...data.factors.map(
        (f) =>
          `${escapeLatex(f.code)} & ${escapeLatex(f.name)} & ${escapeLatex(f.unit || '-')} & ${formatPtBr(f.low, 4)} & ${formatPtBr(f.high, 4)} \\\\`,
      ),
      '\\bottomrule',
      '\\end{tabular}',
      '\\end{table}',
      '',
    )
  }

  if (sections.matriz && data.design) {
    const colSpec =
      'rrl' +
      'r'.repeat(data.design.factors.length) +
      'r'.repeat(data.responses.length)
    const headerCells = [
      'Exec.',
      'Padrão',
      'Tipo',
      ...data.design.factors.map((f) =>
        escapeLatex(f.unit ? `${f.code} (${f.unit})` : f.code),
      ),
      ...data.responses.map((r) =>
        escapeLatex(r.unit ? `${r.name} (${r.unit})` : r.name),
      ),
    ]
    lines.push(
      '\\section{Matriz Experimental e Dados}',
      '\\begin{table}[H]',
      '\\centering',
      '\\caption{Matriz experimental em unidades reais e respostas medidas.}',
      '\\resizebox{\\textwidth}{!}{%',
      `\\begin{tabular}{${colSpec}}`,
      '\\toprule',
      `${headerCells.join(' & ')} \\\\`,
      '\\midrule',
      ...data.design.runs.map((run) => {
        const cells = [
          String(run.run_order),
          String(run.std_order),
          pointTypeText(run.point_type),
          ...data.design!.factors.map((f) => formatPtBr(run.real[f.code], 2)),
          ...data.responses.map((r) => formatPtBr(run.responses?.[r.id], 4)),
        ]
        return `${cells.join(' & ')} \\\\`
      }),
      '\\bottomrule',
      '\\end{tabular}%',
      '}',
      '\\end{table}',
      '',
    )
  }

  if (sections.analise && data.analysis) {
    const a = data.analysis
    const r2AdjStr =
      a.model_summary.r2_adj !== null
        ? `${formatPtBr(a.model_summary.r2_adj * 100, 2)}\\%`
        : '-'
    lines.push(
      `\\section{Análise Estatística --- ${escapeLatex(a.response_name)}}`,
      `O modelo ajustado apresentou $R^2 = ${formatPtBr(a.model_summary.r2 * 100, 2)}\\%$, $R^2_{\\text{aj}} = ${r2AdjStr}$ e desvio padrão residual $s = ${formatPtBr(a.model_summary.s, 4)}$ ao nível $\\alpha = ${formatPtBr(a.alpha, 2)}$.`,
      '',
      'Equação em unidades codificadas:',
      '\\begin{equation}',
      formatEquationLatex(a.equations.coded_str),
      '\\end{equation}',
      '',
      'Equação em unidades reais:',
      '\\begin{equation}',
      formatEquationLatex(a.equations.real_str),
      '\\end{equation}',
      '',
      '\\begin{table}[H]',
      '\\centering',
      '\\caption{Tabela ANOVA do modelo ajustado.}',
      '\\begin{tabular}{lrrrrrc}',
      '\\toprule',
      'Fonte & SQ & GL & QM & $F$ & Valor-$p$ & Signif. \\\\',
      '\\midrule',
      ...a.anova.map((row) => {
        const sig =
          row.significant === null ? '-' : row.significant ? 'Sim' : 'Não'
        return `${escapeLatex(row.source.replace('^2', '²'))} & ${formatPtBr(row.ss, 4)} & ${row.df} & ${formatPtBr(row.ms, 4)} & ${formatPtBr(row.f_value, 3)} & ${escapeLatex(formatPValue(row.p_value))} & ${sig} \\\\`
      }),
      '\\bottomrule',
      '\\end{tabular}',
      '\\end{table}',
      '',
    )

    if (plots.length > 0) {
      for (const p of plots) {
        if (isZip) {
          lines.push(
            '\\begin{figure}[H]',
            '\\centering',
            `\\includegraphics[width=0.9\\textwidth]{figuras/${p.filename}}`,
            `\\caption{${escapeLatex(p.title)}}`,
            '\\end{figure}',
            '',
          )
        } else {
          lines.push(
            '% \\begin{figure}[H]',
            '% \\centering',
            `% \\includegraphics[width=0.9\\textwidth]{figuras/${p.filename}}`,
            `% \\caption{${escapeLatex(p.title)}}`,
            '% \\end{figure}',
            '',
          )
        }
      }
    }
  }

  if (sections.otimizacao && (data.optResult || data.multiOptResult)) {
    lines.push('\\section{Otimização e Validação na Bancada}')
    const factorsList = data.design?.factors || []
    const optCoded =
      data.optMode === 'single'
        ? data.optResult?.optimal_coded
        : data.multiOptResult?.optimal_coded
    const optReal =
      data.optMode === 'single'
        ? data.optResult?.optimal_real
        : data.multiOptResult?.optimal_real

    if (data.optMode === 'single' && data.optResult) {
      lines.push(
        `Previsão no ponto ótimo para ${escapeLatex(data.activeResponse?.name || '')}: \\textbf{${formatPtBr(data.optResult.predicted_value, 4)} ${escapeLatex(data.activeResponse?.unit || '')}}.`,
        '',
      )
    } else if (data.optMode === 'multi' && data.multiOptResult) {
      lines.push(
        `Desejabilidade composta obtida: $D = ${formatPtBr(data.multiOptResult.composite_desirability, 4)}$ (${formatPtBr(data.multiOptResult.composite_desirability * 100, 1)}\\%).`,
        '',
      )
    }

    if (optCoded && optReal) {
      lines.push(
        '\\begin{table}[H]',
        '\\centering',
        '\\caption{Combinação ótima dos fatores.}',
        '\\begin{tabular}{llrr}',
        '\\toprule',
        'Fator & Unidade & Valor Real & Valor Codificado \\\\',
        '\\midrule',
        ...factorsList.map(
          (f) =>
            `${escapeLatex(`${f.code} --- ${f.name}`)} & ${escapeLatex(f.unit || '-')} & ${formatPtBr(optReal[f.code], 3)} & ${formatPtBr(optCoded[f.code], 3)} \\\\`,
        ),
        '\\bottomrule',
        '\\end{tabular}',
        '\\end{table}',
        '',
      )
    }

    if (data.confirmResult) {
      const c = data.confirmResult
      lines.push(
        `Validação na bancada para ${escapeLatex(data.confirmResponseName)} ($m = ${c.m}$): previsão $= ${formatPtBr(c.predicted, 4)}$, $\\text{IP}_{${Math.round((1 - c.alpha) * 100)}\\%} = [${formatPtBr(c.pi_low, 3)};\\ ${formatPtBr(c.pi_high, 3)}]$, média observada $= ${formatPtBr(c.observed_mean, 4)}$ (erro relativo de ${formatPtBr(c.relative_error_pct, 2)}\\%). Status: \\textbf{${c.confirmed ? 'Modelo confirmado na bancada' : 'Fora do intervalo de predição'}}.`,
        '',
      )
    }
  }

  lines.push('\\end{document}')
  return lines.join('\n')
}

export async function exportReportLatex(
  data: ReportExportData,
  sections: ExportSections,
): Promise<void> {
  const plots = sections.analise ? await capturePlotlyImages() : []
  const tex = buildLatexDocument(data, sections, plots, false)
  const blob = new Blob([tex], { type: 'application/x-tex;charset=utf-8;' })
  triggerDownload(blob, `${slugify(data.projectName)}-relatorio.tex`)
}

export async function exportReportLatexZip(
  data: ReportExportData,
  sections: ExportSections,
): Promise<void> {
  const plots = sections.analise ? await capturePlotlyImages() : []
  const tex = buildLatexDocument(data, sections, plots, true)
  const zip = new JSZip()
  zip.file('main.tex', tex)

  if (plots.length > 0) {
    const folder = zip.folder('figuras')
    if (folder) {
      for (const p of plots) {
        folder.file(p.filename, dataUrlToUint8Array(p.dataUrl))
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  triggerDownload(blob, `${slugify(data.projectName)}-overleaf.zip`)
}
