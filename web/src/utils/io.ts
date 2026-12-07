import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import type {
  AnalysisResult,
  CcdAlphaType,
  DesignRun,
  DesignType,
  FactorInput,
  FactorialDesign,
  ResponseDefinition,
} from '../types/doe'
import { formatPtBr, formatPValue, parseLocaleNumber } from './format'

export interface MultiRespDraft {
  included: boolean
  goal: 'maximize' | 'minimize' | 'target'
  lower: string
  upper: string
  target: string
  importance: number
}

export interface ProjectOptimizationConfig {
  optMode: 'single' | 'multi'
  optGoal: 'maximize' | 'minimize' | 'target'
  optTargetStr: string
  multiSpecs: Record<string, MultiRespDraft>
}

export interface ProjectSnapshot {
  version: 1
  projectName: string
  designType?: DesignType
  ccdAlphaType?: CcdAlphaType
  factors: FactorInput[]
  responses: ResponseDefinition[]
  replicates: number
  centerPoints: number
  randomize: boolean
  seed: number | null
  design: FactorialDesign | null
  activeResponseId: string
  alpha: number
  selectedTermsByResponse: Record<string, string[]>
  optimization?: ProjectOptimizationConfig
}

export interface PlanMatProjectFileV1 {
  schemaVersion: 1
  app: 'PlanMat'
  savedAt: string
  state: ProjectSnapshot
}

export interface ImportResponsesResult {
  updatedRuns: DesignRun[]
  matchedRows: number
  totalRuns: number
  matchedResponses: string[]
  missingResponses: string[]
  invalidCells: number
  pairedBy: 'std_order' | 'run_order' | 'row_index'
  warnings: string[]
}

function pointTypeLabel(pointType: DesignRun['point_type']): string {
  switch (pointType) {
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

function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'planmat'
  )
}

function formatDateStamp(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

function normalizeHeaderKey(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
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

function responseColumnLabel(resp: ResponseDefinition): string {
  return resp.unit ? `${resp.name} (${resp.unit})` : resp.name
}

export function exportMatrixCsv(
  projectName: string,
  design: FactorialDesign,
  responses: ResponseDefinition[],
) {
  const rows = design.runs.map((run) => {
    const row: Record<string, string | number> = {
      Ordem_Execucao: run.run_order,
      Ordem_Padrao: run.std_order,
      Tipo_Ponto: pointTypeLabel(run.point_type),
      Replica: run.replicate,
    }
    for (const f of design.factors) {
      const realLabel = f.unit ? `${f.code} (${f.unit})` : f.code
      row[realLabel] = formatPtBr(run.real[f.code], 4).replace(/\./g, '')
      row[`${f.code}_cod`] = run.coded[f.code]
    }
    for (const r of responses) {
      const val = run.responses?.[r.id]
      row[responseColumnLabel(r)] =
        val === null || val === undefined || Number.isNaN(val)
          ? ''
          : String(val).replace('.', ',')
    }
    return row
  })

  const csv = Papa.unparse(rows, { delimiter: ';' })
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  triggerDownload(blob, `${slugify(projectName)}-matriz.csv`)
}

export function exportMatrixXlsx(
  projectName: string,
  design: FactorialDesign,
  responses: ResponseDefinition[],
) {
  const hasBlock = design.runs.some((r) => {
    const b = (r as DesignRun & { block?: number | string }).block
    return b !== undefined && b !== null
  })

  const matrixRows = design.runs.map((run) => {
    const row: Record<string, string | number> = {
      'Ordem Padrão': run.std_order,
      'Ordem de Execução': run.run_order,
    }
    if (hasBlock) {
      const b = (run as DesignRun & { block?: number | string }).block
      row['Bloco'] = b ?? ''
    }
    row['Tipo de Ponto'] = pointTypeLabel(run.point_type)
    row['Réplica'] = run.replicate

    for (const f of design.factors) {
      const realLabel = f.unit
        ? `${f.code} - ${f.name} (${f.unit})`
        : `${f.code} - ${f.name}`
      row[realLabel] = run.real[f.code]
    }
    for (const r of responses) {
      const val = run.responses?.[r.id]
      row[responseColumnLabel(r)] =
        val !== null && val !== undefined && Number.isFinite(val) ? val : ''
    }
    return row
  })

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(matrixRows)
  const headers = matrixRows.length > 0 ? Object.keys(matrixRows[0]) : []
  ws['!cols'] = headers.map((h) => ({
    wch: Math.max(14, Math.min(34, h.length + 4)),
  }))
  XLSX.utils.book_append_sheet(wb, ws, 'Matriz')
  XLSX.writeFile(wb, `${slugify(projectName)}-matriz.xlsx`)
}

export function exportProjectXlsx(
  projectName: string,
  design: FactorialDesign,
  responses: ResponseDefinition[],
  analysesByResponse: Record<string, AnalysisResult | undefined>,
) {
  const matrixRows = design.runs.map((run) => {
    const row: Record<string, string | number | null> = {
      'Ordem Execução': run.run_order,
      'Ordem Padrão': run.std_order,
      'Tipo de Ponto': pointTypeLabel(run.point_type),
      Réplica: run.replicate,
    }
    for (const f of design.factors) {
      const realLabel = f.unit ? `${f.code} - ${f.name} (${f.unit})` : `${f.code} - ${f.name}`
      row[realLabel] = run.real[f.code]
      row[`${f.code} (cod)`] = run.coded[f.code]
    }
    for (const r of responses) {
      const val = run.responses?.[r.id]
      row[responseColumnLabel(r)] = val ?? null
    }
    return row
  })

  const anovaRows: Array<Record<string, string | number | null>> = []
  for (const r of responses) {
    const res = analysesByResponse[r.id]
    if (!res) continue
    for (const row of res.anova) {
      anovaRows.push({
        Resposta: r.name,
        Fonte: row.source,
        SQ: row.ss,
        GL: row.df,
        QM: row.ms,
        F: row.f_value,
        'Valor-p': row.p_value !== null ? formatPValue(row.p_value) : '-',
        Significativo:
          row.significant === null ? '-' : row.significant ? 'Sim' : 'Não',
      })
    }
  }

  if (anovaRows.length === 0) {
    anovaRows.push({
      Informação: 'Nenhuma análise ANOVA executada até o momento.',
    })
  }

  const wb = XLSX.utils.book_new()
  const wsMatrix = XLSX.utils.json_to_sheet(matrixRows)
  const wsAnova = XLSX.utils.json_to_sheet(anovaRows)
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matriz')
  XLSX.utils.book_append_sheet(wb, wsAnova, 'ANOVA')
  XLSX.writeFile(wb, `${slugify(projectName)}.xlsx`)
}

export function exportProjectJson(snapshot: ProjectSnapshot) {
  const payload: PlanMatProjectFileV1 = {
    schemaVersion: 1,
    app: 'PlanMat',
    savedAt: new Date().toISOString(),
    state: snapshot,
  }
  const json = JSON.stringify(payload, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' })
  const baseName = slugify(snapshot.projectName)
  const dateStamp = formatDateStamp()
  triggerDownload(blob, `${baseName}-${dateStamp}.planmat.json`)
}

export async function importProjectJson(file: File): Promise<ProjectSnapshot> {
  const text = await file.text()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(
      'Arquivo JSON inválido ou corrompido. Selecione um arquivo .planmat.json válido.',
    )
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Arquivo de projeto inválido: o conteúdo raiz deve ser um objeto JSON.')
  }

  if (parsed.schemaVersion === undefined || parsed.schemaVersion === null) {
    throw new Error(
      'Arquivo de projeto inválido: campo obrigatório "schemaVersion" ausente.',
    )
  }

  if (parsed.schemaVersion !== 1) {
    throw new Error(
      `Versão de projeto não suportada (schemaVersion: ${String(parsed.schemaVersion)}).`,
    )
  }

  if (parsed.app !== 'PlanMat') {
    throw new Error('Arquivo incompatível: o campo "app" deve ser "PlanMat".')
  }

  if (!isPlainObject(parsed.state)) {
    throw new Error('Arquivo de projeto inválido: campo "state" ausente ou malformado.')
  }

  const state = parsed.state

  if (!Array.isArray(state.factors) || state.factors.length < 2) {
    throw new Error('Arquivo de projeto inválido: são necessários ao menos 2 fatores.')
  }

  for (const f of state.factors) {
    if (
      !isPlainObject(f) ||
      typeof f.code !== 'string' ||
      typeof f.name !== 'string' ||
      typeof f.low !== 'number' ||
      !Number.isFinite(f.low) ||
      typeof f.high !== 'number' ||
      !Number.isFinite(f.high)
    ) {
      throw new Error('Arquivo de projeto inválido: definição de fator malformada.')
    }
  }

  if (!Array.isArray(state.responses) || state.responses.length < 1) {
    throw new Error('Arquivo de projeto inválido: é necessária ao menos 1 resposta.')
  }

  for (const r of state.responses) {
    if (
      !isPlainObject(r) ||
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      typeof r.name !== 'string'
    ) {
      throw new Error('Arquivo de projeto inválido: definição de resposta malformada.')
    }
  }

  if (state.design !== undefined && state.design !== null) {
    if (
      !isPlainObject(state.design) ||
      !Array.isArray(state.design.runs) ||
      !Array.isArray(state.design.factors)
    ) {
      throw new Error('Arquivo de projeto inválido: matriz experimental corrompida.')
    }
  }

  const normalizedFactors = (state.factors as unknown as FactorInput[]).map((f) => ({
    code: f.code,
    name: f.name,
    unit: typeof f.unit === 'string' ? f.unit : '',
    low: f.low,
    high: f.high,
  }))

  const normalizedResponses = (state.responses as unknown as ResponseDefinition[]).map(
    (r) => ({
      id: r.id,
      name: r.name,
      unit: typeof r.unit === 'string' ? r.unit : '',
    }),
  )

  const designObj = (state.design as FactorialDesign | null | undefined) ?? null

  const optimization = isPlainObject(state.optimization)
    ? {
        optMode:
          state.optimization.optMode === 'multi' ? ('multi' as const) : ('single' as const),
        optGoal:
          state.optimization.optGoal === 'minimize' ||
          state.optimization.optGoal === 'target'
            ? (state.optimization.optGoal as 'minimize' | 'target')
            : ('maximize' as const),
        optTargetStr:
          typeof state.optimization.optTargetStr === 'string'
            ? state.optimization.optTargetStr
            : '',
        multiSpecs: isPlainObject(state.optimization.multiSpecs)
          ? (state.optimization.multiSpecs as Record<string, MultiRespDraft>)
          : {},
      }
    : undefined

  return {
    version: 1,
    projectName:
      typeof state.projectName === 'string' && state.projectName.trim()
        ? state.projectName
        : 'Projeto importado',
    designType:
      (state.designType as DesignType | undefined) ||
      designObj?.design_type ||
      'factorial_2k',
    ccdAlphaType:
      (state.ccdAlphaType as CcdAlphaType | undefined) ||
      designObj?.alpha_type ||
      'rotatable',
    factors: normalizedFactors,
    responses: normalizedResponses,
    replicates: Number(state.replicates) || 1,
    centerPoints: Math.max(0, Number(state.centerPoints) || 0),
    randomize: Boolean(state.randomize),
    seed:
      typeof state.seed === 'number' && Number.isFinite(state.seed)
        ? state.seed
        : null,
    design: designObj,
    activeResponseId:
      typeof state.activeResponseId === 'string' &&
      normalizedResponses.some((r) => r.id === state.activeResponseId)
        ? state.activeResponseId
        : normalizedResponses[0].id,
    alpha:
      typeof state.alpha === 'number' && Number.isFinite(state.alpha)
        ? state.alpha
        : 0.05,
    selectedTermsByResponse: isPlainObject(state.selectedTermsByResponse)
      ? (state.selectedTermsByResponse as Record<string, string[]>)
      : {},
    optimization,
  }
}

export async function importResponsesFile(
  file: File,
  design: FactorialDesign,
  responses: ResponseDefinition[],
): Promise<ImportResponsesResult> {
  const lowerName = file.name.toLowerCase()
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')

  let rows: Array<Record<string, unknown>> = []
  let headers: string[] = []

  if (isExcel) {
    const buffer = await file.arrayBuffer()
    const wb = XLSX.read(buffer, { type: 'array' })
    if (!wb.SheetNames.length) {
      throw new Error('A planilha Excel não contém nenhuma aba.')
    }
    const targetSheetName =
      wb.SheetNames.find((n) => normalizeHeaderKey(n) === 'matriz') ??
      wb.SheetNames[0]
    const ws = wb.Sheets[targetSheetName]
    rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
    const rawHeaderRow = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })[0]
    if (Array.isArray(rawHeaderRow) && rawHeaderRow.length > 0) {
      headers = rawHeaderRow
        .map((cell) => String(cell ?? '').trim())
        .filter(Boolean)
    } else if (rows.length > 0) {
      headers = Object.keys(rows[0])
    }
  } else {
    const text = await file.text()
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
    })
    rows = parsed.data || []
    headers = parsed.meta.fields || (rows.length > 0 ? Object.keys(rows[0]) : [])
  }

  if (rows.length === 0 || headers.length === 0) {
    throw new Error('O arquivo importado está vazio ou sem cabeçalho válido.')
  }

  const stdOrderKey = headers.find((h) => {
    const n = normalizeHeaderKey(h)
    return n === 'ordem padrao' || n === 'std order' || n === 'padrao'
  })
  const runOrderKey = headers.find((h) => {
    const n = normalizeHeaderKey(h)
    return (
      n === 'ordem de execucao' ||
      n === 'ordem execucao' ||
      n === 'run order' ||
      n === 'execucao'
    )
  })

  const responseColMap = new Map<string, string>()
  const matchedResponses: string[] = []
  const missingResponses: string[] = []

  for (const r of responses) {
    const normLabel = normalizeHeaderKey(responseColumnLabel(r))
    const normName = normalizeHeaderKey(r.name)
    const normId = normalizeHeaderKey(r.id)
    const found = headers.find((h) => {
      const nh = normalizeHeaderKey(h)
      return (
        nh === normLabel ||
        nh === normName ||
        nh === normId ||
        (normName.length > 0 && nh.startsWith(`${normName} (`))
      )
    })
    if (found) {
      responseColMap.set(r.id, found)
      matchedResponses.push(r.name)
    } else {
      missingResponses.push(r.name)
    }
  }

  if (responseColMap.size === 0) {
    const expected = responses.map((r) => responseColumnLabel(r)).join(', ')
    throw new Error(
      `Nenhuma coluna de resposta foi reconhecida no arquivo. Esperado: ${expected}.`,
    )
  }

  const warnings: string[] = []
  let pairedBy: 'std_order' | 'run_order' | 'row_index' = 'std_order'

  const byStd = new Map<number, Record<string, unknown>>()
  const byRun = new Map<number, Record<string, unknown>>()

  const parseOrderInt = (raw: unknown): number | null => {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.round(raw)
    }
    if (typeof raw === 'string' && raw.trim() !== '') {
      const n = parseLocaleNumber(raw)
      if (n !== null && !Number.isNaN(n)) return Math.round(n)
    }
    return null
  }

  if (stdOrderKey) {
    pairedBy = 'std_order'
    for (const row of rows) {
      const ord = parseOrderInt(row[stdOrderKey])
      if (ord !== null) byStd.set(ord, row)
    }
  } else if (runOrderKey) {
    pairedBy = 'run_order'
    for (const row of rows) {
      const ord = parseOrderInt(row[runOrderKey])
      if (ord !== null) byRun.set(ord, row)
    }
    warnings.push(
      'Coluna "Ordem Padrão" não encontrada; pareamento realizado por "Ordem de Execução".',
    )
  } else {
    pairedBy = 'row_index'
    warnings.push(
      'Coluna "Ordem Padrão" não encontrada; linhas pareadas pela ordem do arquivo.',
    )
  }

  let matchedRows = 0
  let invalidCells = 0

  const updatedRuns = design.runs.map((run, idx) => {
    const fileRow =
      pairedBy === 'std_order'
        ? byStd.get(run.std_order)
        : pairedBy === 'run_order'
          ? byRun.get(run.run_order)
          : rows[idx]

    if (!fileRow) return run
    matchedRows++

    const nextResponses = { ...(run.responses || {}) }
    for (const [respId, colName] of responseColMap.entries()) {
      const raw = fileRow[colName]
      if (raw === undefined || raw === null || raw === '') {
        nextResponses[respId] = null
      } else if (typeof raw === 'number') {
        if (Number.isFinite(raw)) {
          nextResponses[respId] = raw
        } else {
          invalidCells++
        }
      } else {
        const val = parseLocaleNumber(String(raw))
        if (val === null) {
          nextResponses[respId] = null
        } else if (!Number.isNaN(val)) {
          nextResponses[respId] = val
        } else {
          invalidCells++
        }
      }
    }
    return { ...run, responses: nextResponses }
  })

  if (matchedRows < design.runs.length) {
    warnings.push(
      `${design.runs.length - matchedRows} ensaio(s) da matriz não foram encontrados no arquivo.`,
    )
  }
  if (rows.length > design.runs.length) {
    warnings.push(
      `O arquivo possui ${rows.length} linhas, acima dos ${design.runs.length} ensaios da matriz atual (linhas excedentes ignoradas).`,
    )
  }
  if (missingResponses.length > 0) {
    warnings.push(
      `Coluna(s) de resposta ausente(s) no arquivo: ${missingResponses.join(', ')}.`,
    )
  }
  if (invalidCells > 0) {
    warnings.push(
      `${invalidCells} célula(s) com valor não numérico foram ignoradas.`,
    )
  }

  return {
    updatedRuns,
    matchedRows,
    totalRuns: design.runs.length,
    matchedResponses,
    missingResponses,
    invalidCells,
    pairedBy,
    warnings,
  }
}

export async function importResponsesCsv(
  file: File,
  design: FactorialDesign,
  responses: ResponseDefinition[],
): Promise<{
  updatedRuns: DesignRun[]
  matchedRows: number
  matchedResponses: string[]
}> {
  const text = await file.text()
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  })

  if (!parsed.data || parsed.data.length === 0) {
    throw new Error('O arquivo CSV está vazio ou sem cabeçalho válido.')
  }

  const headers = parsed.meta.fields || []
  const normalizeHeader = (h: string) => h.trim().toLowerCase()

  const stdOrderKey = headers.find((h) => {
    const n = normalizeHeader(h)
    return n === 'ordem_padrao' || n === 'ordem padrão' || n === 'std_order'
  })
  const runOrderKey = headers.find((h) => {
    const n = normalizeHeader(h)
    return n === 'ordem_execucao' || n === 'ordem execução' || n === 'run_order'
  })

  if (!stdOrderKey && !runOrderKey) {
    throw new Error(
      'Coluna de identificação não encontrada (use Ordem_Padrao ou Ordem_Execucao).',
    )
  }

  const responseColMap = new Map<string, string>()
  for (const r of responses) {
    const candidates = [
      normalizeHeader(responseColumnLabel(r)),
      normalizeHeader(r.name),
      normalizeHeader(r.id),
    ]
    const found = headers.find((h) => candidates.includes(normalizeHeader(h)))
    if (found) {
      responseColMap.set(r.id, found)
    }
  }

  if (responseColMap.size === 0) {
    throw new Error(
      'Nenhuma coluna de resposta do CSV corresponde às respostas cadastradas.',
    )
  }

  const byStd = new Map<number, Record<string, string>>()
  const byRun = new Map<number, Record<string, string>>()
  for (const row of parsed.data) {
    if (stdOrderKey && row[stdOrderKey]) {
      const n = parseLocaleNumber(row[stdOrderKey])
      if (n !== null && !Number.isNaN(n)) byStd.set(Math.round(n), row)
    }
    if (runOrderKey && row[runOrderKey]) {
      const n = parseLocaleNumber(row[runOrderKey])
      if (n !== null && !Number.isNaN(n)) byRun.set(Math.round(n), row)
    }
  }

  let matchedRows = 0
  const updatedRuns = design.runs.map((run) => {
    const csvRow = byStd.get(run.std_order) ?? byRun.get(run.run_order)
    if (!csvRow) return run
    matchedRows++
    const nextResponses = { ...(run.responses || {}) }
    for (const [respId, colName] of responseColMap.entries()) {
      const raw = csvRow[colName] ?? ''
      const val = parseLocaleNumber(raw)
      if (val === null) {
        nextResponses[respId] = null
      } else if (!Number.isNaN(val)) {
        nextResponses[respId] = val
      }
    }
    return { ...run, responses: nextResponses }
  })

  return {
    updatedRuns,
    matchedRows,
    matchedResponses: Array.from(responseColMap.keys()),
  }
}
