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
      .replace(/^-+|-+$/g, '') || 'projeto-planmat'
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
  const json = JSON.stringify(snapshot, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' })
  triggerDownload(blob, `${slugify(snapshot.projectName)}.planmat.json`)
}

export async function importProjectJson(file: File): Promise<ProjectSnapshot> {
  const text = await file.text()
  const parsed = JSON.parse(text) as Partial<ProjectSnapshot>
  if (
    !parsed ||
    !Array.isArray(parsed.factors) ||
    !Array.isArray(parsed.responses)
  ) {
    throw new Error('Arquivo JSON inválido para o PlanMat.')
  }
  return {
    version: 1,
    projectName: parsed.projectName || 'Projeto importado',
    designType: parsed.designType || parsed.design?.design_type || 'factorial_2k',
    ccdAlphaType: parsed.ccdAlphaType || parsed.design?.alpha_type || 'rotatable',
    factors: parsed.factors,
    responses: parsed.responses,
    replicates: Number(parsed.replicates) || 1,
    centerPoints: Number(parsed.centerPoints) || 0,
    randomize: Boolean(parsed.randomize),
    seed: parsed.seed ?? null,
    design: parsed.design ?? null,
    activeResponseId:
      parsed.activeResponseId || parsed.responses[0]?.id || '',
    alpha: Number(parsed.alpha) || 0.05,
    selectedTermsByResponse: parsed.selectedTermsByResponse || {},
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
