import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  FileSpreadsheet,
  FlaskConical,
  FolderOpen,
  Loader2,
  Moon,
  Play,
  Plus,
  Printer,
  Quote,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Table2,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { CiteModal, ValidationMethodsModal } from './components/CredibilityModals'
import { PlotsPanel } from './components/PlotsPanel'
import { DOE_PRESETS, type DoePreset } from './data/presets'
import { useI18n } from './i18n/I18nContext'
import type { Language } from './i18n/types'
import type {
  AnalysisResult,
  CcdAlphaType,
  ConfirmExperimentResult,
  DesignRun,
  DesignType,
  FactorInput,
  FactorialDesign,
  MultiOptimizationResult,
  MultiResponseSpec,
  OptimizationResult,
  ResponseDefinition,
} from './types/doe'
import { formatPValue, formatPtBr, parseLocaleNumber } from './utils/format'
import {
  exportMatrixCsv,
  exportMatrixXlsx,
  exportProjectJson,
  importProjectJson,
  importResponsesFile,
  type MultiRespDraft,
  type ProjectSnapshot,
} from './utils/io'
import {
  exportReportDocx,
  exportReportLatexZip,
  exportReportPdf,
  type ExportSections,
  type ReportExportData,
} from './utils/reportExport'
import { doeClient } from './worker/doeClient'

type TabId = 'cadastro' | 'matriz' | 'analise' | 'otimizacao'

const STORAGE_KEY = 'planmat_mvp_state_v1'
const THEME_KEY = 'planmat_theme_v1'
const FACTOR_CODES = ['A', 'B', 'C', 'D']

function buildAllModelTerms(
  factors: Array<{ code: string }>,
  includeQuadratic = false,
): string[] {
  const codes = factors.map((f) => f.code)
  const terms: string[] = []
  const k = codes.length
  const maxOrder = includeQuadratic ? Math.min(k, 2) : k

  const combine = (start: number, size: number, acc: string[]) => {
    if (acc.length === size) {
      terms.push(acc.join(':'))
      return
    }
    for (let i = start; i < k; i++) {
      combine(i + 1, size, [...acc, codes[i]])
    }
  }

  for (let order = 1; order <= maxOrder; order++) {
    combine(0, order, [])
  }
  if (includeQuadratic) {
    for (const c of codes) {
      terms.push(`${c}^2`)
    }
  }
  return terms
}

function formatTermLabel(term: string): string {
  return term.replace('^2', '²')
}

interface HierarchyViolation {
  missingParent: string
  dependentTerms: string[]
}

function findHierarchyViolations(
  selectedTerms: string[],
  allTerms: string[],
): HierarchyViolation[] {
  const selectedSet = new Set(selectedTerms)
  const allSet = new Set(allTerms)
  const grouped = new Map<string, Set<string>>()

  const addViolation = (parent: string, dependent: string) => {
    if (!allSet.has(parent) || selectedSet.has(parent)) return
    let deps = grouped.get(parent)
    if (!deps) {
      deps = new Set<string>()
      grouped.set(parent, deps)
    }
    deps.add(dependent)
  }

  for (const term of selectedTerms) {
    if (term.endsWith('^2')) {
      const base = term.slice(0, -2)
      addViolation(base, term)
    } else if (term.includes(':')) {
      const parts = term.split(':')
      const combineSubsets = (start: number, targetLen: number, acc: string[]) => {
        if (acc.length === targetLen) {
          addViolation(acc.join(':'), term)
          return
        }
        for (let i = start; i < parts.length; i++) {
          combineSubsets(i + 1, targetLen, [...acc, parts[i]])
        }
      }
      for (let len = 1; len < parts.length; len++) {
        combineSubsets(0, len, [])
      }
    }
  }

  return Array.from(grouped.entries()).map(([missingParent, deps]) => ({
    missingParent,
    dependentTerms: Array.from(deps),
  }))
}

function designTypeLabel(designType: DesignType, alphaType?: CcdAlphaType): string {
  if (designType === 'ccd') {
    return alphaType === 'face_centered'
      ? 'Composto Central (CCD — Centrado nas Faces)'
      : 'Composto Central (CCD — Rotacionável)'
  }
  if (designType === 'box_behnken') {
    return 'Box-Behnken (RSM)'
  }
  return 'Fatorial Completo 2ᵏ'
}

const DEFAULT_FACTORS: FactorInput[] = [
  { code: 'A', name: 'Temperatura', unit: '°C', low: 100, high: 200 },
  { code: 'B', name: 'Tempo', unit: 'min', low: 30, high: 90 },
]

const DEFAULT_RESPONSES: ResponseDefinition[] = [
  { id: 'resp_1', name: 'Rendimento', unit: '%' },
]

function loadSavedState(): Partial<ProjectSnapshot> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as Partial<ProjectSnapshot>
  } catch {
    return null
  }
}

export function App() {
  const { lang, setLang, t } = useI18n()
  const saved = useMemo(() => loadSavedState(), [])

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY)
      if (savedTheme) return savedTheme === 'dark'
    } catch {
      // ignora
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  })

  const [activeTab, setActiveTab] = useState<TabId>('cadastro')
  const [engineStatus, setEngineStatus] = useState<string>('Inicializando motor Python...')
  const [engineReady, setEngineReady] = useState<boolean>(false)
  const [engineError, setEngineError] = useState<string | null>(null)

  const [projectName, setProjectName] = useState<string>(
    saved?.projectName || 'Novo Estudo DoE',
  )
  const [designType, setDesignType] = useState<DesignType>(
    saved?.designType || saved?.design?.design_type || 'factorial_2k',
  )
  const [ccdAlphaType, setCcdAlphaType] = useState<CcdAlphaType>(
    saved?.ccdAlphaType || saved?.design?.alpha_type || 'rotatable',
  )
  const [factors, setFactors] = useState<FactorInput[]>(
    saved?.factors && saved.factors.length >= 2 ? saved.factors : DEFAULT_FACTORS,
  )
  const [responses, setResponses] = useState<ResponseDefinition[]>(
    saved?.responses && saved.responses.length >= 1
      ? saved.responses
      : DEFAULT_RESPONSES,
  )
  const [replicates, setReplicates] = useState<number>(saved?.replicates ?? 1)
  const [centerPoints, setCenterPoints] = useState<number>(saved?.centerPoints ?? 3)
  const [randomize, setRandomize] = useState<boolean>(saved?.randomize ?? false)
  const [seed, setSeed] = useState<string>(
    saved?.seed !== null && saved?.seed !== undefined ? String(saved.seed) : '42',
  )

  const [design, setDesign] = useState<FactorialDesign | null>(saved?.design ?? null)
  const [showCodedLevels, setShowCodedLevels] = useState<boolean>(false)
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({})

  const [activeResponseId, setActiveResponseId] = useState<string>(
    saved?.activeResponseId ||
      saved?.responses?.[0]?.id ||
      DEFAULT_RESPONSES[0].id,
  )
  const [alpha, setAlpha] = useState<number>(saved?.alpha ?? 0.05)
  const [selectedTermsByResponse, setSelectedTermsByResponse] = useState<
    Record<string, string[]>
  >(saved?.selectedTermsByResponse ?? {})

  const [analysesByResponse, setAnalysesByResponse] = useState<
    Record<string, AnalysisResult>
  >({})
  const [isGenerating, setIsGenerating] = useState<boolean>(false)
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  // Otimização
  const [optMode, setOptMode] = useState<'single' | 'multi'>(
    saved?.optimization?.optMode ?? 'single',
  )
  const [optGoal, setOptGoal] = useState<'maximize' | 'minimize' | 'target'>(
    saved?.optimization?.optGoal ?? 'maximize',
  )
  const [optTargetStr, setOptTargetStr] = useState<string>(
    saved?.optimization?.optTargetStr ?? '',
  )
  const [isOptimizing, setIsOptimizing] = useState<boolean>(false)
  const [optResult, setOptResult] = useState<OptimizationResult | null>(null)
  const [optError, setOptError] = useState<string | null>(null)

  // Multi-resposta (Desejabilidade)
  const [multiSpecs, setMultiSpecs] = useState<Record<string, MultiRespDraft>>(
    saved?.optimization?.multiSpecs ?? {},
  )
  const [multiOptResult, setMultiOptResult] = useState<MultiOptimizationResult | null>(null)
  const [isMultiOptimizing, setIsMultiOptimizing] = useState<boolean>(false)
  const [multiOptError, setMultiOptError] = useState<string | null>(null)

  const [projectIoError, setProjectIoError] = useState<string | null>(null)
  const [matrixImportFeedback, setMatrixImportFeedback] = useState<{
    type: 'success' | 'warning' | 'error'
    title: string
    details: string[]
  } | null>(null)
  const pendingProjectAnalysisRef = useRef<{
    design: FactorialDesign
    responseId: string
    responseName: string
    terms: string[]
    alpha: number
  } | null>(null)

  // Validação por Ensaio de Confirmação
  const [confirmResponseId, setConfirmResponseId] = useState<string>('')
  const [confirmObsText, setConfirmObsText] = useState<string>('')
  const [isConfirming, setIsConfirming] = useState<boolean>(false)
  const [confirmResult, setConfirmResult] = useState<ConfirmExperimentResult | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)

  // Modal de Exportação de Relatório
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false)
  const [validationModalOpen, setValidationModalOpen] = useState<boolean>(false)
  const [citeModalOpen, setCiteModalOpen] = useState<boolean>(false)
  const [exportSections, setExportSections] = useState<ExportSections>({
    cadastro: true,
    matriz: false,
    analise: false,
    otimizacao: false,
  })
  const [isExporting, setIsExporting] = useState<boolean>(false)

  const csvInputRef = useRef<HTMLInputElement | null>(null)
  const jsonInputRef = useRef<HTMLInputElement | null>(null)

  // Tema claro/escuro
  useEffect(() => {
    const root = document.documentElement
    if (darkMode) root.classList.add('dark')
    else root.classList.remove('dark')
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light')
    } catch {
      // ignora
    }
  }, [darkMode])

  // Inicializa Pyodide Worker
  useEffect(() => {
    const unsubscribe = doeClient.onStatus((msg) => {
      setEngineStatus(msg)
    })
    doeClient
      .init()
      .then(() => {
        setEngineReady(true)
        setEngineStatus('Motor estatístico pronto')
        setEngineError(null)
      })
      .catch((err) => {
        setEngineError(err instanceof Error ? err.message : String(err))
        setEngineStatus('Falha ao carregar motor Python')
      })
    return () => {
      unsubscribe()
    }
  }, [])

  const buildProjectSnapshot = useCallback(
    (): ProjectSnapshot => ({
      version: 1,
      projectName,
      designType,
      ccdAlphaType,
      factors,
      responses,
      replicates,
      centerPoints,
      randomize,
      seed: seed.trim() === '' ? null : Number(seed),
      design,
      activeResponseId,
      alpha,
      selectedTermsByResponse,
      optimization: {
        optMode,
        optGoal,
        optTargetStr,
        multiSpecs,
      },
    }),
    [
      projectName,
      designType,
      ccdAlphaType,
      factors,
      responses,
      replicates,
      centerPoints,
      randomize,
      seed,
      design,
      activeResponseId,
      alpha,
      selectedTermsByResponse,
      optMode,
      optGoal,
      optTargetStr,
      multiSpecs,
    ],
  )

  // Auto-save em localStorage
  useEffect(() => {
    const snapshot = buildProjectSnapshot()
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
    } catch {
      // ignora quota excedida
    }
  }, [buildProjectSnapshot])

  useEffect(() => {
    if (!engineReady || !pendingProjectAnalysisRef.current) return
    const pending = pendingProjectAnalysisRef.current
    pendingProjectAnalysisRef.current = null

    const runsForEngine: DesignRun[] = pending.design.runs.map((r) => ({
      ...r,
      y: r.responses?.[pending.responseId] ?? null,
    }))
    doeClient
      .analyze({
        factors: pending.design.factors,
        runs: runsForEngine,
        response_name: pending.responseName,
        included_terms: pending.terms,
        alpha: pending.alpha,
        include_curvature: true,
      })
      .then((result) => {
        setAnalysesByResponse((prev) => ({
          ...prev,
          [pending.responseId]: result,
        }))
        setAnalysisError(null)
      })
      .catch((err) => {
        setAnalysisError(
          err instanceof Error ? err.message : 'Erro ao executar análise.',
        )
      })
  }, [engineReady])

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr))
    }, 3500)
  }, [])

  // Garante activeResponseId válido
  useEffect(() => {
    if (!responses.some((r) => r.id === activeResponseId)) {
      setActiveResponseId(responses[0]?.id || '')
    }
    if (!responses.some((r) => r.id === confirmResponseId)) {
      setConfirmResponseId(responses[0]?.id || '')
    }
  }, [responses, activeResponseId, confirmResponseId])

  // Pré-preenche limites da otimização multi-resposta a partir dos valores observados
  useEffect(() => {
    if (!design) return
    setMultiSpecs((prev) => {
      const next: Record<string, MultiRespDraft> = {}
      for (const r of responses) {
        const vals = design.runs
          .map((run) => run.responses?.[r.id])
          .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v))
        const obsMin = vals.length > 0 ? Math.min(...vals) : 0
        const obsMax = vals.length > 0 ? Math.max(...vals) : 100
        const existing = prev[r.id]
        if (existing) {
          next[r.id] = existing
        } else {
          next[r.id] = {
            included: true,
            goal: 'maximize',
            lower: String(obsMin).replace('.', ','),
            upper: String(obsMax).replace('.', ','),
            target: String((obsMin + obsMax) / 2).replace('.', ','),
            importance: 3,
          }
        }
      }
      return next
    })
  }, [design, responses])

  const activeResponse = useMemo(
    () => responses.find((r) => r.id === activeResponseId) || responses[0],
    [responses, activeResponseId],
  )

  const isRsmDesign =
    design?.design_type === 'ccd' || design?.design_type === 'box_behnken'

  const allAvailableTerms = useMemo(
    () =>
      design
        ? buildAllModelTerms(design.factors, isRsmDesign)
        : buildAllModelTerms(factors, designType !== 'factorial_2k'),
    [design, factors, isRsmDesign, designType],
  )

  const currentSelectedTerms = useMemo(() => {
    const savedTerms = selectedTermsByResponse[activeResponseId]
    if (savedTerms && savedTerms.length > 0) {
      return savedTerms.filter((t) => allAvailableTerms.includes(t))
    }
    return allAvailableTerms
  }, [selectedTermsByResponse, activeResponseId, allAvailableTerms])

  const currentAnalysis = analysesByResponse[activeResponseId] || null

  const hierarchyViolations = useMemo(
    () => findHierarchyViolations(currentSelectedTerms, allAvailableTerms),
    [currentSelectedTerms, allAvailableTerms],
  )

  const hasPendingTermChanges = useMemo(() => {
    if (!currentAnalysis) return false
    if (currentSelectedTerms.length !== currentAnalysis.active_terms.length) {
      return true
    }
    const activeSet = new Set(currentAnalysis.active_terms)
    return currentSelectedTerms.some((t) => !activeSet.has(t))
  }, [currentAnalysis, currentSelectedTerms])

  const isReducedModel = useMemo(() => {
    if (currentSelectedTerms.length < allAvailableTerms.length) return true
    if (currentAnalysis && currentAnalysis.active_terms.length < allAvailableTerms.length) {
      return true
    }
    return false
  }, [currentSelectedTerms, allAvailableTerms, currentAnalysis])

  const coefByTerm = useMemo(() => {
    const map = new Map<string, AnalysisResult['coefficients'][number]>()
    if (currentAnalysis) {
      for (const c of currentAnalysis.coefficients) {
        map.set(c.term, c)
      }
    }
    return map
  }, [currentAnalysis])

  // Gerar matriz
  const handleGenerateDesign = async () => {
    if (!engineReady) return
    for (const f of factors) {
      if (!f.name.trim()) {
        showToast(`Preencha o nome do fator ${f.code}.`)
        return
      }
      if (!(f.high > f.low)) {
        showToast(`No fator ${f.code}, o nível máximo deve ser maior que o mínimo.`)
        return
      }
    }

    setIsGenerating(true)
    try {
      const parsedSeed = randomize && seed.trim() !== '' ? Number(seed) : null
      const seedVal = Number.isFinite(parsedSeed) ? parsedSeed : null
      const repVal = Math.max(1, Math.min(10, replicates))
      const cpVal = Math.max(0, Math.min(10, centerPoints))

      let nextDesign: FactorialDesign
      if (designType === 'ccd') {
        nextDesign = await doeClient.generateCcd({
          factors,
          alpha_type: ccdAlphaType,
          replicates: repVal,
          center_points: cpVal,
          randomize,
          seed: seedVal,
        })
      } else if (designType === 'box_behnken') {
        nextDesign = await doeClient.generateBoxBehnken({
          factors,
          center_points: cpVal,
          randomize,
          seed: seedVal,
        })
      } else {
        nextDesign = await doeClient.generateDesign({
          factors,
          replicates: repVal,
          center_points: cpVal,
          randomize,
          seed: seedVal,
        })
      }

      nextDesign.runs = nextDesign.runs.map((run) => ({
        ...run,
        responses: Object.fromEntries(responses.map((r) => [r.id, null])),
      }))

      setDesign(nextDesign)
      setDraftInputs({})
      setAnalysesByResponse({})
      setSelectedTermsByResponse({})
      setOptResult(null)
      setMultiOptResult(null)
      setConfirmResult(null)
      setActiveTab('matriz')
      showToast(`Matriz gerada com ${nextDesign.total_runs} ensaios.`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao gerar matriz.')
    } finally {
      setIsGenerating(false)
    }
  }

  // Carregar benchmark e executar análise ao vivo
  const handleLoadBenchmark = async (preset: DoePreset) => {
    if (!engineReady) return
    setValidationModalOpen(false)
    setIsGenerating(true)
    setAnalysisError(null)
    try {
      const presetDesignType: DesignType = preset.design_type || 'factorial_2k'
      const presetAlphaType: CcdAlphaType = preset.alpha_type || 'rotatable'

      let nextDesign: FactorialDesign
      if (presetDesignType === 'ccd') {
        nextDesign = await doeClient.generateCcd({
          factors: preset.factors,
          alpha_type: presetAlphaType,
          replicates: preset.replicates,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      } else if (presetDesignType === 'box_behnken') {
        nextDesign = await doeClient.generateBoxBehnken({
          factors: preset.factors,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      } else {
        nextDesign = await doeClient.generateDesign({
          factors: preset.factors,
          replicates: preset.replicates,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      }

      nextDesign.runs = nextDesign.runs.map((run) => {
        const respMap: Record<string, number | null> = {}
        for (const r of preset.responses) {
          respMap[r.id] = preset.valuesByStdOrder[r.id]?.[run.std_order] ?? null
        }
        return { ...run, responses: respMap }
      })

      const firstResp = preset.responses[0]
      const isRsm = presetDesignType === 'ccd' || presetDesignType === 'box_behnken'
      const fullTerms = buildAllModelTerms(nextDesign.factors, isRsm)

      setProjectName(preset.name)
      setDesignType(presetDesignType)
      setCcdAlphaType(presetAlphaType)
      setFactors(preset.factors)
      setResponses(preset.responses)
      setReplicates(preset.replicates)
      setCenterPoints(preset.center_points)
      setRandomize(preset.randomize)
      setSeed(preset.seed !== null ? String(preset.seed) : '')
      setDesign(nextDesign)
      setDraftInputs({})
      setActiveResponseId(firstResp.id)
      setSelectedTermsByResponse({ [firstResp.id]: fullTerms })
      setOptResult(null)
      setMultiOptResult(null)
      setConfirmResult(null)
      setActiveTab('analise')

      const runsForEngine: DesignRun[] = nextDesign.runs.map((r) => ({
        ...r,
        y: r.responses?.[firstResp.id] ?? null,
      }))
      const result = await doeClient.analyze({
        factors: nextDesign.factors,
        runs: runsForEngine,
        response_name: firstResp.name,
        included_terms: fullTerms,
        alpha,
        include_curvature: true,
      })
      setAnalysesByResponse({ [firstResp.id]: result })
      showToast(`Benchmark "${preset.name}" carregado e analisado ao vivo.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar benchmark.'
      setAnalysisError(msg)
      showToast(msg)
    } finally {
      setIsGenerating(false)
    }
  }

  // Carregar preset
  const handleLoadPreset = async (preset: DoePreset) => {
    if (!engineReady) return
    setIsGenerating(true)
    try {
      const presetDesignType: DesignType = preset.design_type || 'factorial_2k'
      const presetAlphaType: CcdAlphaType = preset.alpha_type || 'rotatable'

      let nextDesign: FactorialDesign
      if (presetDesignType === 'ccd') {
        nextDesign = await doeClient.generateCcd({
          factors: preset.factors,
          alpha_type: presetAlphaType,
          replicates: preset.replicates,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      } else if (presetDesignType === 'box_behnken') {
        nextDesign = await doeClient.generateBoxBehnken({
          factors: preset.factors,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      } else {
        nextDesign = await doeClient.generateDesign({
          factors: preset.factors,
          replicates: preset.replicates,
          center_points: preset.center_points,
          randomize: preset.randomize,
          seed: preset.seed,
        })
      }

      nextDesign.runs = nextDesign.runs.map((run) => {
        const respMap: Record<string, number | null> = {}
        for (const r of preset.responses) {
          respMap[r.id] = preset.valuesByStdOrder[r.id]?.[run.std_order] ?? null
        }
        return { ...run, responses: respMap }
      })

      setProjectName(preset.name)
      setDesignType(presetDesignType)
      setCcdAlphaType(presetAlphaType)
      setFactors(preset.factors)
      setResponses(preset.responses)
      setReplicates(preset.replicates)
      setCenterPoints(preset.center_points)
      setRandomize(preset.randomize)
      setSeed(preset.seed !== null ? String(preset.seed) : '')
      setDesign(nextDesign)
      setDraftInputs({})
      setActiveResponseId(preset.responses[0].id)
      setAnalysesByResponse({})
      setSelectedTermsByResponse({})
      setOptResult(null)
      setMultiOptResult(null)
      setConfirmResult(null)
      setActiveTab('matriz')
      showToast(`Preset "${preset.name}" carregado.`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao carregar preset.')
    } finally {
      setIsGenerating(false)
    }
  }

  // Atualizar célula de resposta
  const updateRunResponseValue = (
    stdOrder: number,
    respId: string,
    val: number | null,
  ) => {
    setDesign((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        runs: prev.runs.map((r) =>
          r.std_order === stdOrder
            ? { ...r, responses: { ...(r.responses || {}), [respId]: val } }
            : r,
        ),
      }
    })
  }

  const handleCellChange = (
    stdOrder: number,
    respId: string,
    raw: string,
  ) => {
    const key = `${stdOrder}:${respId}`
    setDraftInputs((prev) => ({ ...prev, [key]: raw }))
    const parsed = parseLocaleNumber(raw)
    if (parsed === null || !Number.isNaN(parsed)) {
      updateRunResponseValue(stdOrder, respId, parsed)
    }
  }

  const handleCellBlur = (stdOrder: number, respId: string) => {
    const key = `${stdOrder}:${respId}`
    setDraftInputs((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  // Colar coluna do Excel (onPaste)
  const handleCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startRespIdx: number,
  ) => {
    if (!design) return
    const text = e.clipboardData.getData('text/plain')
    if (!text.includes('\n') && !text.includes('\t')) return

    e.preventDefault()
    const rows = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''))

    setDesign((prev) => {
      if (!prev) return prev
      const nextRuns = prev.runs.map((r) => ({
        ...r,
        responses: { ...(r.responses || {}) },
      }))

      rows.forEach((line, rOffset) => {
        const targetRow = startRowIdx + rOffset
        if (targetRow >= nextRuns.length) return
        const cols = line.split('\t')
        cols.forEach((cellRaw, cOffset) => {
          const resp = responses[startRespIdx + cOffset]
          if (!resp) return
          const parsed = parseLocaleNumber(cellRaw)
          if (parsed === null || !Number.isNaN(parsed)) {
            nextRuns[targetRow].responses![resp.id] = parsed
          }
        })
      })

      return { ...prev, runs: nextRuns }
    })

    setDraftInputs({})
    showToast('Dados colados da área de transferência.')
  }

  // Executar análise
  const runAnalysis = useCallback(
    async (termsOverride?: string[]) => {
      if (!engineReady || !design || !activeResponse) return
      const runsForEngine: DesignRun[] = design.runs.map((r) => ({
        ...r,
        y: r.responses?.[activeResponse.id] ?? null,
      }))

      const filledCount = runsForEngine.filter(
        (r) => r.y !== null && r.y !== undefined && !Number.isNaN(r.y),
      ).length

      if (filledCount < 3) {
        setAnalysisError('Preencha ao menos 3 respostas válidas para analisar.')
        return
      }

      const termsToUse =
        termsOverride && termsOverride.length > 0
          ? termsOverride
          : currentSelectedTerms

      setIsAnalyzing(true)
      setAnalysisError(null)
      try {
        const result = await doeClient.analyze({
          factors: design.factors,
          runs: runsForEngine,
          response_name: activeResponse.name,
          included_terms: termsToUse,
          alpha,
          include_curvature: true,
        })
        setAnalysesByResponse((prev) => ({
          ...prev,
          [activeResponse.id]: result,
        }))
      } catch (err) {
        setAnalysisError(
          err instanceof Error ? err.message : 'Erro ao executar análise.',
        )
      } finally {
        setIsAnalyzing(false)
      }
    },
    [engineReady, design, activeResponse, currentSelectedTerms, alpha],
  )

  // Otimizar
  const handleOptimize = async () => {
    if (!engineReady || !design || !currentAnalysis) return
    let targetVal: number | null = null
    if (optGoal === 'target') {
      const parsed = parseLocaleNumber(optTargetStr)
      if (parsed === null || Number.isNaN(parsed)) {
        setOptError('Informe um valor alvo numérico válido.')
        return
      }
      targetVal = parsed
    }

    setIsOptimizing(true)
    setOptError(null)
    setConfirmResult(null)
    try {
      const res = await doeClient.optimize({
        factors: design.factors,
        coded_coefs: currentAnalysis.equations.coded_coefs,
        goal: optGoal,
        target: targetVal,
        curvature_significant: currentAnalysis.curvature?.significant ?? false,
      })
      setOptResult(res)
      setConfirmResponseId(activeResponseId)
    } catch (err) {
      setOptError(err instanceof Error ? err.message : 'Erro ao otimizar.')
    } finally {
      setIsOptimizing(false)
    }
  }

  // Otimização Multi-Resposta (Desejabilidade)
  const handleOptimizeMulti = async () => {
    if (!engineReady || !design) return
    const selected = responses.filter((r) => multiSpecs[r.id]?.included)
    if (selected.length === 0) {
      setMultiOptError('Selecione ao menos uma resposta para otimizar.')
      return
    }

    setIsMultiOptimizing(true)
    setMultiOptError(null)
    setConfirmResult(null)
    try {
      const specsPayload: MultiResponseSpec[] = []
      let curvatureAny = false
      const updatedAnalyses: Record<string, AnalysisResult> = { ...analysesByResponse }

      for (const r of selected) {
        const draft = multiSpecs[r.id]
        const lower = parseLocaleNumber(draft.lower)
        const upper = parseLocaleNumber(draft.upper)
        if (lower === null || Number.isNaN(lower) || upper === null || Number.isNaN(upper)) {
          throw new Error(`Limites inválidos na resposta "${r.name}".`)
        }
        if (upper <= lower) {
          throw new Error(`Limite superior deve ser maior que o inferior em "${r.name}".`)
        }
        let targetVal: number | null = null
        if (draft.goal === 'target') {
          const parsedT = parseLocaleNumber(draft.target)
          if (parsedT === null || Number.isNaN(parsedT)) {
            throw new Error(`Informe um valor alvo válido para "${r.name}".`)
          }
          targetVal = parsedT
        }

        const runsForEngine: DesignRun[] = design.runs.map((run) => ({
          ...run,
          y: run.responses?.[r.id] ?? null,
        }))
        const termsForResp = selectedTermsByResponse[r.id]?.length
          ? selectedTermsByResponse[r.id]
          : allAvailableTerms

        const analysisRes = await doeClient.analyze({
          factors: design.factors,
          runs: runsForEngine,
          response_name: r.name,
          included_terms: termsForResp,
          alpha,
          include_curvature: true,
        })
        updatedAnalyses[r.id] = analysisRes
        if (analysisRes.curvature?.significant) {
          curvatureAny = true
        }

        specsPayload.push({
          id: r.id,
          name: r.name,
          coded_coefs: analysisRes.equations.coded_coefs,
          goal: draft.goal,
          lower,
          upper,
          target: targetVal,
          importance: draft.importance,
        })
      }

      setAnalysesByResponse(updatedAnalyses)
      const multiRes = await doeClient.optimizeMulti({
        factors: design.factors,
        response_specs: specsPayload,
        curvature_any: curvatureAny,
      })
      setMultiOptResult(multiRes)
      setConfirmResponseId(selected[0].id)
    } catch (err) {
      setMultiOptError(err instanceof Error ? err.message : 'Erro na otimização multi-resposta.')
    } finally {
      setIsMultiOptimizing(false)
    }
  }

  // Validação por Ensaio de Confirmação
  const handleConfirmExperiment = async () => {
    if (!engineReady || !design) return
    const activeOptPoint =
      optMode === 'single' ? optResult?.optimal_coded : multiOptResult?.optimal_coded
    if (!activeOptPoint) return

    const respToConfirm =
      responses.find((r) => r.id === confirmResponseId) || activeResponse
    if (!respToConfirm) return

    const rawTokens = confirmObsText
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    if (rawTokens.length === 0 || rawTokens.length > 5) {
      setConfirmError('Digite de 1 a 5 valores medidos separados por ";" ou quebra de linha.')
      return
    }

    const obsValues: number[] = []
    for (const tok of rawTokens) {
      const val = parseLocaleNumber(tok)
      if (val === null || Number.isNaN(val)) {
        setConfirmError(`Valor inválido: "${tok}".`)
        return
      }
      obsValues.push(val)
    }

    setIsConfirming(true)
    setConfirmError(null)
    try {
      const runsForEngine: DesignRun[] = design.runs.map((run) => ({
        ...run,
        y: run.responses?.[respToConfirm.id] ?? null,
      }))
      const termsForResp = selectedTermsByResponse[respToConfirm.id]?.length
        ? selectedTermsByResponse[respToConfirm.id]
        : allAvailableTerms

      const res = await doeClient.confirmExperiment({
        factors: design.factors,
        runs: runsForEngine,
        point_coded: activeOptPoint,
        observed_values: obsValues,
        terms: termsForResp,
        alpha,
        include_curvature: true,
      })
      setConfirmResult(res)
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Erro ao validar ensaio de confirmação.')
    } finally {
      setIsConfirming(false)
    }
  }

  // Manipulação de fatores
  const handleAddFactor = () => {
    if (factors.length >= 4) return
    const nextCode = FACTOR_CODES[factors.length]
    setFactors((prev) => [
      ...prev,
      { code: nextCode, name: `Fator ${nextCode}`, unit: '', low: 0, high: 10 },
    ])
  }

  const handleRemoveFactor = (idx: number) => {
    const minFactors = designType === 'box_behnken' ? 3 : 2
    if (factors.length <= minFactors) return
    setFactors((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((f, i) => ({ ...f, code: FACTOR_CODES[i] })),
    )
  }

  const handleDesignTypeChange = (nextType: DesignType) => {
    setDesignType(nextType)
    if (nextType === 'box_behnken' && factors.length < 3) {
      setFactors((prev) => [
        ...prev,
        { code: 'C', name: 'Fator C', unit: '', low: 0, high: 10 },
      ])
      showToast('Box-Behnken exige ao menos 3 fatores: Fator C adicionado.')
    }
  }

  const handleCopyMarkdownReport = async () => {
    if (!design || !currentAnalysis) return
    const sigTerms = currentAnalysis.coefficients
      .filter((c) => c.significant)
      .map((c) => `- **${formatTermLabel(c.term)}**: coef. = ${formatPtBr(c.coef_coded, 4)}, valor-p = ${formatPValue(c.p_value)}`)
    const anovaMd = [
      '| Fonte | SQ | GL | QM | F | Valor-p | Signif. |',
      '|---|---:|---:|---:|---:|---:|:---:|',
      ...currentAnalysis.anova.map(
        (row) =>
          `| ${formatTermLabel(row.source)} | ${formatPtBr(row.ss, 4)} | ${row.df} | ${formatPtBr(row.ms, 4)} | ${formatPtBr(row.f_value, 3)} | ${formatPValue(row.p_value)} | ${row.significant === null ? '-' : row.significant ? 'Sim' : 'Não'} |`,
      ),
    ].join('\n')

    const report = [
      `# Relatório DoE — ${projectName}`,
      '',
      `- **Delineamento:** ${designTypeLabel(design.design_type, design.alpha_type)}`,
      `- **Resposta analisada:** ${currentAnalysis.response_name}${activeResponse?.unit ? ` (${activeResponse.unit})` : ''}`,
      `- **Ensaios válidos:** ${currentAnalysis.n_obs} (${currentAnalysis.n_center} centrais)`,
      `- **Nível de significância (α):** ${formatPtBr(currentAnalysis.alpha, 2)}`,
      `- **R²:** ${formatPtBr(currentAnalysis.model_summary.r2 * 100, 2)}% | **R² ajustado:** ${currentAnalysis.model_summary.r2_adj !== null ? `${formatPtBr(currentAnalysis.model_summary.r2_adj * 100, 2)}%` : '-'} | **R² pred:** ${currentAnalysis.model_summary.r2_pred !== null ? `${formatPtBr(currentAnalysis.model_summary.r2_pred * 100, 2)}%` : 'N/A (saturado)'} | **PRESS:** ${currentAnalysis.model_summary.press !== null ? formatPtBr(currentAnalysis.model_summary.press, 4) : 'N/A'} | **s:** ${formatPtBr(currentAnalysis.model_summary.s, 4)}`,
      '',
      '## Equações do Modelo',
      `- **Codificada:** \`${currentAnalysis.equations.coded_str}\``,
      `- **Real:** \`${currentAnalysis.equations.real_str}\``,
      '',
      '## Tabela ANOVA',
      anovaMd,
      '',
      '## Termos Estatisticamente Significativos',
      sigTerms.length > 0 ? sigTerms.join('\n') : '- Nenhum termo significativo ao nível α informado.',
    ].join('\n')

    try {
      await navigator.clipboard.writeText(report)
      showToast('Relatório Markdown copiado para a área de transferência!')
    } catch {
      showToast('Não foi possível acessar a área de transferência.')
    }
  }

  const openExportModal = () => {
    setExportSections({
      cadastro: true,
      matriz: Boolean(design),
      analise: Boolean(currentAnalysis),
      otimizacao: Boolean(optResult || multiOptResult),
    })
    setExportModalOpen(true)
  }

  const handleRunExport = async (format: 'docx' | 'pdf' | 'latexZip') => {
    const confirmRespName =
      responses.find((r) => r.id === confirmResponseId)?.name ||
      activeResponse?.name ||
      ''
    const payload: ReportExportData = {
      projectName,
      designType,
      ccdAlphaType,
      factors,
      responses,
      replicates,
      centerPoints,
      randomize,
      seed: seed.trim() === '' ? null : Number(seed),
      design,
      activeResponse,
      analysis: currentAnalysis,
      optMode,
      optResult,
      multiOptResult,
      confirmResult,
      confirmResponseName: confirmRespName,
    }

    setIsExporting(true)
    try {
      if (format === 'docx') {
        await exportReportDocx(payload, exportSections)
        showToast('Relatório Word (.docx) exportado!')
      } else if (format === 'pdf') {
        await exportReportPdf(payload, exportSections)
      } else {
        await exportReportLatexZip(payload, exportSections)
        showToast('Pacote LaTeX / Overleaf (.zip) exportado!')
      }
      setExportModalOpen(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao exportar relatório.')
    } finally {
      setIsExporting(false)
    }
  }

  // Manipulação de respostas
  const handleAddResponse = () => {
    const id = `resp_${Date.now()}`
    setResponses((prev) => [
      ...prev,
      { id, name: `Resposta ${prev.length + 1}`, unit: '' },
    ])
  }

  const handleRemoveResponse = (id: string) => {
    if (responses.length <= 1) return
    setResponses((prev) => prev.filter((r) => r.id !== id))
  }

  // Importações e salvar/abrir projeto
  const handleSaveProject = () => {
    setProjectIoError(null)
    exportProjectJson(buildProjectSnapshot())
    showToast('Projeto salvo (.planmat.json).')
  }

  const handleResponsesFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !design) return
    try {
      const res = await importResponsesFile(file, design, responses)
      setDesign({ ...design, runs: res.updatedRuns })
      setDraftInputs({})
      setAnalysesByResponse({})
      setMatrixImportFeedback({
        type: res.warnings.length > 0 ? 'warning' : 'success',
        title: `${res.matchedRows} ensaio(s) importado(s) com sucesso (${res.matchedResponses.length} resposta(s)).`,
        details: res.warnings,
      })
      showToast(`${res.matchedRows} ensaio(s) importado(s).`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao importar arquivo de respostas.'
      setMatrixImportFeedback({
        type: 'error',
        title: 'Falha ao importar respostas',
        details: [msg],
      })
      showToast(msg)
    }
  }

  const handleJsonFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProjectIoError(null)
    try {
      const snap = await importProjectJson(file)
      setProjectName(snap.projectName)
      setDesignType(snap.designType || snap.design?.design_type || 'factorial_2k')
      setCcdAlphaType(snap.ccdAlphaType || snap.design?.alpha_type || 'rotatable')
      setFactors(snap.factors)
      setResponses(snap.responses)
      setReplicates(snap.replicates)
      setCenterPoints(snap.centerPoints)
      setRandomize(snap.randomize)
      setSeed(snap.seed !== null ? String(snap.seed) : '')
      setDesign(snap.design)
      setActiveResponseId(snap.activeResponseId)
      setAlpha(snap.alpha)
      setSelectedTermsByResponse(snap.selectedTermsByResponse)
      setOptMode(snap.optimization?.optMode ?? 'single')
      setOptGoal(snap.optimization?.optGoal ?? 'maximize')
      setOptTargetStr(snap.optimization?.optTargetStr ?? '')
      setMultiSpecs(snap.optimization?.multiSpecs ?? {})
      setAnalysesByResponse({})
      setOptResult(null)
      setMultiOptResult(null)
      setConfirmResult(null)
      setDraftInputs({})
      setMatrixImportFeedback(null)
      setAnalysisError(null)

      const restoredResp =
        snap.responses.find((r) => r.id === snap.activeResponseId) ||
        snap.responses[0]
      const filledCount =
        snap.design && restoredResp
          ? snap.design.runs.filter((r) => {
              const v = r.responses?.[restoredResp.id]
              return v !== null && v !== undefined && !Number.isNaN(v)
            }).length
          : 0

      if (snap.design && restoredResp && filledCount >= 3) {
        const isRsm =
          snap.design.design_type === 'ccd' ||
          snap.design.design_type === 'box_behnken'
        const allTerms = buildAllModelTerms(snap.design.factors, isRsm)
        const savedTerms = snap.selectedTermsByResponse[restoredResp.id]
        const termsForRun =
          savedTerms && savedTerms.length > 0
            ? savedTerms.filter((t) => allTerms.includes(t))
            : allTerms
        const effectiveTerms = termsForRun.length > 0 ? termsForRun : allTerms

        setActiveTab('analise')
        if (engineReady) {
          const runsForEngine: DesignRun[] = snap.design.runs.map((r) => ({
            ...r,
            y: r.responses?.[restoredResp.id] ?? null,
          }))
          setIsAnalyzing(true)
          doeClient
            .analyze({
              factors: snap.design.factors,
              runs: runsForEngine,
              response_name: restoredResp.name,
              included_terms: effectiveTerms,
              alpha: snap.alpha,
              include_curvature: true,
            })
            .then((result) => {
              setAnalysesByResponse({ [restoredResp.id]: result })
            })
            .catch((err) => {
              setAnalysisError(
                err instanceof Error ? err.message : 'Erro ao executar análise.',
              )
            })
            .finally(() => {
              setIsAnalyzing(false)
            })
          showToast('Projeto aberto e análise atualizada.')
        } else {
          pendingProjectAnalysisRef.current = {
            design: snap.design,
            responseId: restoredResp.id,
            responseName: restoredResp.name,
            terms: effectiveTerms,
            alpha: snap.alpha,
          }
          showToast('Projeto aberto. Análise será executada ao carregar o motor.')
        }
      } else if (snap.design) {
        setActiveTab('matriz')
        showToast('Projeto aberto com sucesso.')
      } else {
        setActiveTab('cadastro')
        showToast('Projeto aberto com sucesso.')
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao abrir arquivo de projeto.'
      setProjectIoError(msg)
      showToast(msg)
    }
  }

  const toggleTerm = (term: string) => {
    const next = currentSelectedTerms.includes(term)
      ? currentSelectedTerms.filter((t) => t !== term)
      : [...currentSelectedTerms, term]
    if (next.length === 0) return
    setSelectedTermsByResponse((prev) => ({
      ...prev,
      [activeResponseId]: next,
    }))
  }

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode; disabled?: boolean }> = [
    { id: 'cadastro', label: t.tabs.setup, icon: <FlaskConical className="h-4 w-4" /> },
    {
      id: 'matriz',
      label: t.tabs.matrix,
      icon: <Table2 className="h-4 w-4" />,
      disabled: !design,
    },
    {
      id: 'analise',
      label: t.tabs.analysis,
      icon: <BarChart3 className="h-4 w-4" />,
      disabled: !design,
    },
    {
      id: 'otimizacao',
      label: t.tabs.optimization,
      icon: <Target className="h-4 w-4" />,
      disabled: !design || !currentAnalysis,
    },
  ]

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Cabeçalho */}
      <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                PlanMat{' '}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  | {design ? designTypeLabel(design.design_type, design.alpha_type) : 'DoE & RSM'}
                </span>
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {projectName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status Pyodide */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                engineError
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : engineReady
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {engineReady ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : engineError ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>
                {engineError
                  ? engineError
                  : engineReady
                    ? t.header.engineReady
                    : engineStatus}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSaveProject}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title={t.header.saveProjectTitle}
            >
              <Save className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {t.header.saveProject}
            </button>

            <button
              type="button"
              onClick={() => {
                setProjectIoError(null)
                jsonInputRef.current?.click()
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title={t.header.openProjectTitle}
            >
              <FolderOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {t.header.openProject}
            </button>

            <button
              type="button"
              onClick={openExportModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileDown className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {t.header.exportReport}
            </button>

            <div
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800"
              role="group"
              aria-label="Language"
            >
              {(['pt', 'en', 'es'] as Language[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase transition ${
                    lang === code
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title={darkMode ? t.header.lightMode : t.header.darkMode}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Navegação de Abas */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 pb-2">
          <div className="flex gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={tab.disabled}
                  onClick={() => {
                    setActiveTab(tab.id)
                    if (tab.id === 'analise' && !currentAnalysis && engineReady) {
                      runAnalysis()
                    }
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap transition ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : tab.disabled
                        ? 'cursor-not-allowed text-slate-400 dark:text-slate-600'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setValidationModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <BookOpenCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {t.header.validationMethods}
            </button>
            <button
              type="button"
              onClick={() => setCiteModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Quote className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {t.header.cite}
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toastMsg && (
        <div className="no-print fixed right-4 bottom-4 z-50 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
          {toastMsg}
        </div>
      )}

      {/* Input global para abrir projeto (.planmat.json / .json) */}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,.planmat.json"
        className="hidden"
        onChange={handleJsonFileChange}
      />

      {/* Conteúdo Principal */}
      <main className="no-print mx-auto max-w-7xl px-4 py-6">
        {projectIoError && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Não foi possível abrir o projeto</div>
                <div className="text-xs">{projectIoError}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProjectIoError(null)}
              className="rounded-md p-1 text-red-600 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/40"
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {/* ABA 1: CADASTRO */}
        {activeTab === 'cadastro' && (
          <div className="space-y-6">
            {/* Presets e Projeto */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-3 text-base font-semibold">Dados do Projeto</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Nome do projeto
                    </label>
                    <input
                      type="text"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Tipo de delineamento
                    </label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {[
                        {
                          id: 'factorial_2k' as const,
                          title: 'Fatorial Completo 2ᵏ',
                          sub: '2 a 4 fatores (triagem)',
                        },
                        {
                          id: 'ccd' as const,
                          title: 'Composto Central — CCD',
                          sub: '2 a 4 fatores (RSM)',
                        },
                        {
                          id: 'box_behnken' as const,
                          title: 'Box-Behnken',
                          sub: '3 a 4 fatores (RSM)',
                        },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleDesignTypeChange(opt.id)}
                          className={`rounded-lg border p-2.5 text-left transition ${
                            designType === opt.id
                              ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-200'
                              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {opt.sub}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  {designType === 'ccd' && (
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Posição dos pontos axiais (α) no CCD
                      </label>
                      <select
                        value={ccdAlphaType}
                        onChange={(e) => setCcdAlphaType(e.target.value as CcdAlphaType)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="rotatable">
                          Rotacionável (α = (2ᵏ)^¼ — maior precisão esférica)
                        </option>
                        <option value="face_centered">
                          Centrado nas Faces (α = 1,0 — não ultrapassa mín/máx)
                        </option>
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Réplicas (1 a 10)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      disabled={designType === 'box_behnken'}
                      value={designType === 'box_behnken' ? 1 : replicates}
                      onChange={(e) => setReplicates(Number(e.target.value) || 1)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Pontos centrais (0 a 10)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={centerPoints}
                      onChange={(e) =>
                        setCenterPoints(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="flex items-center gap-3 sm:col-span-2">
                    <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={randomize}
                        onChange={(e) => setRandomize(e.target.checked)}
                        className="h-4 w-4 rounded accent-blue-600"
                      />
                      Aleatorizar ordem de execução
                    </label>
                    {randomize && (
                      <input
                        type="number"
                        placeholder="Seed (opcional)"
                        value={seed}
                        onChange={(e) => setSeed(e.target.value)}
                        className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Presets */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  <h2 className="text-base font-semibold">Exemplos Prontos</h2>
                </div>
                <div className="space-y-2.5">
                  {DOE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={!engineReady || isGenerating}
                      onClick={() => handleLoadPreset(preset)}
                      className="w-full rounded-lg border border-slate-200 p-3 text-left transition hover:border-blue-500 hover:bg-blue-50/50 disabled:opacity-50 dark:border-slate-700 dark:hover:border-blue-500 dark:hover:bg-blue-950/30"
                    >
                      <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {preset.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {preset.description}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setProjectIoError(null)
                      jsonInputRef.current?.click()
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Abrir projeto (.planmat.json)
                  </button>
                </div>
              </div>
            </div>

            {/* Fatores */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold">Fatores (2 a 4)</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Defina os níveis baixo (-1) e alto (+1) em unidades reais
                  </p>
                </div>
                <button
                  type="button"
                  disabled={factors.length >= 4}
                  onClick={handleAddFactor}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar fator
                </button>
              </div>

              <div className="space-y-2.5">
                {factors.map((f, idx) => (
                  <div
                    key={f.code}
                    className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                  >
                    <div className="col-span-2 sm:col-span-1">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-blue-100 text-sm font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        {f.code}
                      </span>
                    </div>
                    <div className="col-span-10 sm:col-span-4">
                      <input
                        type="text"
                        placeholder="Nome do fator"
                        value={f.name}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="text"
                        placeholder="Unidade"
                        value={f.unit}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, unit: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        step="any"
                        placeholder="Mín (-1)"
                        value={f.low}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, low: Number(e.target.value) }
                                : item,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        step="any"
                        placeholder="Máx (+1)"
                        value={f.high}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, high: Number(e.target.value) }
                                : item,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div className="col-span-12 flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        disabled={factors.length <= (designType === 'box_behnken' ? 3 : 2)}
                        onClick={() => handleRemoveFactor(idx)}
                        className="rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/40"
                        title="Remover fator"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Respostas */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold">Variáveis de Resposta</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cadastre uma ou mais respostas a serem medidas nos ensaios
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddResponse}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar resposta
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {responses.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      placeholder="Nome da resposta"
                      value={r.name}
                      onChange={(e) =>
                        setResponses((prev) =>
                          prev.map((item) =>
                            item.id === r.id ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                      className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      placeholder="Unidade"
                      value={r.unit}
                      onChange={(e) =>
                        setResponses((prev) =>
                          prev.map((item) =>
                            item.id === r.id ? { ...item, unit: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      disabled={responses.length <= 1}
                      onClick={() => handleRemoveResponse(r.id)}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!engineReady || isGenerating}
                onClick={handleGenerateDesign}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Gerar matriz experimental (
                {designType === 'ccd'
                  ? Math.pow(2, factors.length) * replicates + 2 * factors.length + centerPoints
                  : designType === 'box_behnken'
                    ? (factors.length === 4 ? 24 : 12) + centerPoints
                    : Math.pow(2, factors.length) * replicates + centerPoints}{' '}
                ensaios)
              </button>
            </div>
          </div>
        )}

        {/* ABA 2: MATRIZ E DADOS */}
        {activeTab === 'matriz' && design && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCodedLevels((v) => !v)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t.matrix.showingLevels} {showCodedLevels ? t.matrix.codedLevels : t.matrix.realLevels}
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t.matrix.pasteHint}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleResponsesFileChange}
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {t.matrix.importResponses}
                </button>
                <button
                  type="button"
                  onClick={() => exportMatrixXlsx(projectName, design, responses)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {t.matrix.exportXlsx}
                </button>
                <button
                  type="button"
                  onClick={() => exportMatrixCsv(projectName, design, responses)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.matrix.exportCsv}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {t.matrix.printSheet}
                </button>
              </div>
            </div>

            {matrixImportFeedback && (
              <div
                className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  matrixImportFeedback.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
                    : matrixImportFeedback.type === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="font-semibold">{matrixImportFeedback.title}</div>
                  {matrixImportFeedback.details.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {matrixImportFeedback.details.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMatrixImportFeedback(null)}
                  className="rounded-md p-1 opacity-70 hover:opacity-100"
                  aria-label="Fechar feedback"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                    <th className="px-3 py-2.5 whitespace-nowrap">Execução</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Padrão</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Tipo</th>
                    {design.factors.map((f) => (
                      <th key={f.code} className="px-3 py-2.5 whitespace-nowrap">
                        {f.code} ({f.name}
                        {!showCodedLevels && f.unit ? `, ${f.unit}` : ''})
                      </th>
                    ))}
                    {responses.map((r) => (
                      <th key={r.id} className="min-w-36 px-3 py-2.5 whitespace-nowrap text-blue-700 dark:text-blue-300">
                        {r.name} {r.unit ? `(${r.unit})` : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {design.runs.map((run, rowIdx) => (
                    <tr
                      key={run.std_order}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3 py-2 font-medium whitespace-nowrap">{run.run_order}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {run.std_order}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            run.point_type === 'center'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                              : run.point_type === 'axial'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : run.point_type === 'edge'
                                  ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {run.point_type === 'center'
                            ? 'Central'
                            : run.point_type === 'axial'
                              ? 'Axial'
                              : run.point_type === 'edge'
                                ? 'Borda'
                                : 'Fatorial'}
                        </span>
                      </td>
                      {design.factors.map((f) => (
                        <td key={f.code} className="px-3 py-2 whitespace-nowrap">
                          {showCodedLevels
                            ? run.coded[f.code]
                            : formatPtBr(run.real[f.code], 2)}
                        </td>
                      ))}
                      {responses.map((r, respIdx) => {
                        const draftKey = `${run.std_order}:${r.id}`
                        const numVal = run.responses?.[r.id]
                        const displayVal =
                          draftKey in draftInputs
                            ? draftInputs[draftKey]
                            : numVal !== null && numVal !== undefined
                              ? String(numVal).replace('.', ',')
                              : ''
                        return (
                          <td key={r.id} className="px-3 py-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={displayVal}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(run.std_order, r.id, e.target.value)
                              }
                              onBlur={() => handleCellBlur(run.std_order, r.id)}
                              onPaste={(e) => handleCellPaste(e, rowIdx, respIdx)}
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('analise')
                  runAnalysis()
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                <BarChart3 className="h-4 w-4" />
                {t.matrix.analyzeResults}
              </button>
            </div>
          </div>
        )}

        {/* ABA 3: ANÁLISE E GRÁFICOS */}
        {activeTab === 'analise' && design && (
          <div className="space-y-5">
            {/* Controles da Análise */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      {t.analysis.activeResponse}
                    </label>
                    <select
                      value={activeResponseId}
                      onChange={(e) => setActiveResponseId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      {responses.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} {r.unit ? `(${r.unit})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      {t.analysis.alphaLevel}
                    </label>
                    <select
                      value={alpha}
                      onChange={(e) => setAlpha(Number(e.target.value))}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value={0.01}>0,01 (99%)</option>
                      <option value={0.05}>0,05 (95%)</option>
                      <option value={0.1}>0,10 (90%)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {currentAnalysis && (
                    <button
                      type="button"
                      onClick={handleCopyMarkdownReport}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {t.analysis.copyMarkdown}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!engineReady || isAnalyzing}
                    onClick={() => runAnalysis()}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    {isAnalyzing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    {t.analysis.updateAnalysis}
                  </button>
                </div>
              </div>

              {/* Seleção inicial de termos quando ainda não há análise exibida */}
              {!currentAnalysis && (
                <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Termos incluídos no modelo:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTermsByResponse((prev) => ({
                          ...prev,
                          [activeResponseId]: allAvailableTerms,
                        }))
                        runAnalysis(allAvailableTerms)
                      }}
                      className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Restaurar todos
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allAvailableTerms.map((term) => {
                      const checked = currentSelectedTerms.includes(term)
                      return (
                        <label
                          key={term}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                            checked
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                              : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTerm(term)}
                            className="h-3.5 w-3.5 accent-blue-600"
                          />
                          {formatTermLabel(term)}
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {analysisError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {analysisError}
              </div>
            )}

            {currentAnalysis && (
              <>
                {/* Alertas */}
                {(currentAnalysis.warnings.length > 0 ||
                  currentAnalysis.saturated ||
                  currentAnalysis.curvature?.significant ||
                  currentAnalysis.residuals.normality?.normal === false) && (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Alertas do Diagnóstico
                    </div>
                    <ul className="list-disc space-y-1 pl-5 text-xs">
                      {currentAnalysis.saturated && (
                        <li>
                          Modelo saturado (GL residual = 0). Método de Lenth aplicado para estimar significância; considere remover termos não significativos acima.
                        </li>
                      )}
                      {currentAnalysis.curvature?.significant && (
                        <li>
                          Curvatura significativa detectada (p ={' '}
                          {formatPValue(currentAnalysis.curvature.p_value)}). O modelo linear pode ser insuficiente — avalie expandir para um planejamento composto central (CCD).
                        </li>
                      )}
                      {currentAnalysis.residuals.normality &&
                        !currentAnalysis.residuals.normality.normal && (
                          <li>
                            Resíduos não seguem distribuição normal segundo{' '}
                            {currentAnalysis.residuals.normality.test} (p ={' '}
                            {formatPValue(currentAnalysis.residuals.normality.p_value)}).
                          </li>
                        )}
                      {currentAnalysis.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Métricas R², R² ajustado, R² pred e s */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.analysis.r2Title}
                    </div>
                    <div className="mt-1 text-2xl font-bold">
                      {formatPtBr(currentAnalysis.model_summary.r2 * 100, 2)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.analysis.r2AdjTitle}
                    </div>
                    <div className="mt-1 text-2xl font-bold">
                      {currentAnalysis.model_summary.r2_adj !== null
                        ? `${formatPtBr(currentAnalysis.model_summary.r2_adj * 100, 2)}%`
                        : '-'}
                    </div>
                  </div>
                  <div
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                    title={
                      currentAnalysis.model_summary.press !== null
                        ? `${t.analysis.r2PredTooltipPrefix} ${formatPtBr(currentAnalysis.model_summary.press, 4)}`
                        : t.analysis.r2PredTooltipNa
                    }
                  >
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.analysis.r2PredTitle}
                    </div>
                    <div
                      className={`mt-1 font-bold ${
                        currentAnalysis.model_summary.r2_pred !== null
                          ? 'text-2xl'
                          : 'text-lg text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {currentAnalysis.model_summary.r2_pred !== null
                        ? `${formatPtBr(currentAnalysis.model_summary.r2_pred * 100, 2)}%`
                        : t.analysis.naSaturated}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {currentAnalysis.model_summary.press !== null
                        ? `PRESS = ${formatPtBr(currentAnalysis.model_summary.press, 4)}`
                        : t.analysis.pressNa}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.analysis.sTitle}
                    </div>
                    <div className="mt-1 text-2xl font-bold">
                      {formatPtBr(currentAnalysis.model_summary.s, 4)}
                    </div>
                  </div>
                </div>

                {/* Equações */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-1 text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
                      {t.analysis.codedEqTitle}
                    </div>
                    <p className="font-mono text-xs leading-relaxed break-words text-slate-800 dark:text-slate-200">
                      {currentAnalysis.equations.coded_str}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-1 text-xs font-semibold text-slate-500 uppercase dark:text-slate-400">
                      {t.analysis.realEqTitle}
                    </div>
                    <p className="font-mono text-xs leading-relaxed break-words text-slate-800 dark:text-slate-200">
                      {currentAnalysis.equations.real_str}
                    </p>
                  </div>
                </div>

                {/* Coeficientes e ANOVA */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">
                          {t.analysis.coefsTitle}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.analysis.coefsSubtitle}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            !engineReady ||
                            isAnalyzing ||
                            currentSelectedTerms.length === 0
                          }
                          onClick={() => runAnalysis(currentSelectedTerms)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                            hasPendingTermChanges
                              ? 'bg-blue-600 text-white hover:bg-blue-700'
                              : 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isAnalyzing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {t.analysis.recalculateModel}
                        </button>
                        <button
                          type="button"
                          disabled={!isReducedModel || isAnalyzing}
                          onClick={() => {
                            setSelectedTermsByResponse((prev) => ({
                              ...prev,
                              [activeResponseId]: allAvailableTerms,
                            }))
                            runAnalysis(allAvailableTerms)
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t.analysis.restoreFullModel}
                        </button>
                      </div>
                    </div>

                    {hierarchyViolations.length > 0 && (
                      <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <div>
                          <span className="font-semibold">{t.analysis.hierarchyPrefix} </span>
                          {hierarchyViolations
                            .map(
                              (v) =>
                                `${formatTermLabel(v.missingParent)} ${t.analysis.hierarchyRemovedKeeping} ${v.dependentTerms.map(formatTermLabel).join(', ')}`,
                            )
                            .join('; ')}
                          . {t.analysis.hierarchySuffix}
                        </div>
                      </div>
                    )}

                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-2 whitespace-nowrap">{t.analysis.colInclude}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colTerm}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colEffect}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colCoef}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colSe}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colT}</th>
                          <th className="py-2 whitespace-nowrap">{t.analysis.colP}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        <tr>
                          <td className="py-2 pr-2 text-slate-400" title={t.analysis.interceptTitle}>
                            —
                          </td>
                          <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                            {t.analysis.interceptLabel}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap text-slate-400">—</td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {formatPtBr(currentAnalysis.equations.coded_coefs.Intercept, 4)}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {formatPtBr(currentAnalysis.intercept?.se_coef, 4)}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {formatPtBr(currentAnalysis.intercept?.t_value, 3)}
                          </td>
                          <td className="py-2 whitespace-nowrap">
                            {formatPValue(currentAnalysis.intercept?.p_value)}
                          </td>
                        </tr>
                        {allAvailableTerms.map((term) => {
                          const c = coefByTerm.get(term)
                          const isChecked = currentSelectedTerms.includes(term)
                          const isLastChecked = isChecked && currentSelectedTerms.length <= 1
                          return (
                            <tr
                              key={term}
                              className={
                                !c
                                  ? 'opacity-55'
                                  : c.significant
                                    ? 'bg-blue-50/50 font-medium dark:bg-blue-950/20'
                                    : ''
                              }
                            >
                              <td className="py-2 pr-2">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={isLastChecked}
                                  onChange={() => toggleTerm(term)}
                                  aria-label={`${t.analysis.colInclude} ${formatTermLabel(term)}`}
                                  className="h-3.5 w-3.5 cursor-pointer accent-blue-600 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                                <span>{formatTermLabel(term)}</span>
                                {!c && (
                                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                    {isChecked ? t.analysis.willBeIncluded : t.analysis.removed}
                                  </span>
                                )}
                                {c && !isChecked && (
                                  <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-normal text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    {t.analysis.pending}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {c ? formatPtBr(c.effect, 4) : '—'}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {c ? formatPtBr(c.coef_coded, 4) : '—'}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {c ? formatPtBr(c.se_coef, 4) : '—'}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {c ? formatPtBr(c.t_value, 3) : '—'}
                              </td>
                              <td className="py-2 whitespace-nowrap">
                                {c ? (
                                  <span
                                    className={
                                      c.significant
                                        ? 'font-semibold text-blue-600 dark:text-blue-400'
                                        : ''
                                    }
                                  >
                                    {formatPValue(c.p_value)}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="mb-3 text-sm font-semibold">{t.analysis.anovaTitle}</h3>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colSource}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colSs}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colDf}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colMs}</th>
                          <th className="py-2 pr-3 whitespace-nowrap">{t.analysis.colF}</th>
                          <th className="py-2 whitespace-nowrap">{t.analysis.colP}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {currentAnalysis.anova.map((row) => (
                          <tr
                            key={row.source}
                            className={
                              row.significant
                                ? 'bg-blue-50/50 font-medium dark:bg-blue-950/20'
                                : ''
                            }
                          >
                            <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                              {formatTermLabel(row.source)}
                            </td>
                            <td className="py-2 pr-3 whitespace-nowrap">{formatPtBr(row.ss, 4)}</td>
                            <td className="py-2 pr-3 whitespace-nowrap">{row.df}</td>
                            <td className="py-2 pr-3 whitespace-nowrap">{formatPtBr(row.ms, 4)}</td>
                            <td className="py-2 pr-3 whitespace-nowrap">{formatPtBr(row.f_value, 3)}</td>
                            <td className="py-2 whitespace-nowrap">
                              <span
                                className={
                                  row.significant
                                    ? 'font-semibold text-blue-600 dark:text-blue-400'
                                    : ''
                                }
                              >
                                {formatPValue(row.p_value)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Gráficos */}
                <PlotsPanel
                  analysis={currentAnalysis}
                  factors={design.factors}
                  darkMode={darkMode}
                  engineReady={engineReady}
                />
              </>
            )}
          </div>
        )}

        {/* ABA 4: OTIMIZAÇÃO */}
        {activeTab === 'otimizacao' && design && currentAnalysis && (
          <div className="space-y-5">
            {/* Seletor de Modo */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="inline-flex rounded-lg border border-slate-200 p-1 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    setOptMode('single')
                    setConfirmResult(null)
                  }}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                    optMode === 'single'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  Resposta única
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOptMode('multi')
                    setConfirmResult(null)
                  }}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                    optMode === 'multi'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  Multi-resposta (Desejabilidade)
                </button>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {optMode === 'single'
                  ? `Otimizando apenas "${currentAnalysis.response_name}"`
                  : 'Otimização simultânea por desejabilidade de Derringer-Suich'}
              </span>
            </div>

            {optMode === 'single' && (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-1 text-base font-semibold">
                    Otimização da Resposta: {currentAnalysis.response_name}
                  </h2>
                  <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                    Busca da melhor combinação dentro da região experimental [-1, +1] usando o modelo ajustado.
                  </p>

                  <div className="flex flex-wrap items-end gap-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Objetivo
                      </label>
                      <select
                        value={optGoal}
                        onChange={(e) =>
                          setOptGoal(e.target.value as 'maximize' | 'minimize' | 'target')
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="maximize">Maximizar resposta</option>
                        <option value="minimize">Minimizar resposta</option>
                        <option value="target">Atingir valor alvo</option>
                      </select>
                    </div>

                    {optGoal === 'target' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Valor alvo
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Ex: 95,0"
                          value={optTargetStr}
                          onChange={(e) => setOptTargetStr(e.target.value)}
                          className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={!engineReady || isOptimizing}
                      onClick={handleOptimize}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isOptimizing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Target className="h-4 w-4" />
                      )}
                      Encontrar ponto ótimo
                    </button>
                  </div>

                  {optError && (
                    <p className="mt-3 text-xs text-red-600 dark:text-red-400">
                      {optError}
                    </p>
                  )}
                </div>

                {optResult && (
                  <div className="space-y-4">
                    {(optResult.on_boundary || optResult.warnings.length > 0) && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
                          <AlertTriangle className="h-4 w-4" />
                          Avisos da Otimização
                        </div>
                        <ul className="list-disc space-y-1 pl-5">
                          {optResult.on_boundary && (
                            <li>
                              A solução ótima encontra-se na fronteira da região experimental. Não extrapole além dos limites testados sem novos ensaios.
                            </li>
                          )}
                          {optResult.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900 dark:bg-emerald-950/30">
                        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                          Valor Previsto ({currentAnalysis.response_name})
                        </div>
                        <div className="mt-1 text-3xl font-bold text-emerald-900 dark:text-emerald-200">
                          {formatPtBr(optResult.predicted_value, 4)}
                          {activeResponse?.unit ? ` ${activeResponse.unit}` : ''}
                        </div>
                        {optResult.target_error !== null && (
                          <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                            Erro em relação ao alvo: {formatPtBr(optResult.target_error, 4)}
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-5 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                        <h3 className="mb-3 text-sm font-semibold">
                          Combinação Ótima dos Fatores
                        </h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {design.factors.map((f) => (
                            <div
                              key={f.code}
                              className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                            >
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {f.code} — {f.name}
                              </div>
                              <div className="mt-0.5 text-lg font-bold">
                                {formatPtBr(optResult.optimal_real[f.code], 3)}{' '}
                                {f.unit}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                Codificado: {formatPtBr(optResult.optimal_coded[f.code], 3)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {optMode === 'multi' && (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-1 text-base font-semibold">
                    Otimização Multi-Resposta (Desejabilidade)
                  </h2>
                  <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                    Defina os objetivos, limites aceitáveis e importância (1 a 5) para cada resposta.
                  </p>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-3 whitespace-nowrap">Incluir</th>
                          <th className="py-2 pr-3 whitespace-nowrap">Resposta</th>
                          <th className="py-2 pr-3 whitespace-nowrap">Objetivo</th>
                          <th className="py-2 pr-3 whitespace-nowrap">Limite Inf.</th>
                          <th className="py-2 pr-3 whitespace-nowrap">Limite Sup.</th>
                          <th className="py-2 pr-3 whitespace-nowrap">Alvo</th>
                          <th className="py-2 whitespace-nowrap">Importância</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {responses.map((r) => {
                          const d = multiSpecs[r.id]
                          if (!d) return null
                          return (
                            <tr key={r.id}>
                              <td className="py-2.5 pr-3">
                                <input
                                  type="checkbox"
                                  checked={d.included}
                                  onChange={(e) =>
                                    setMultiSpecs((prev) => ({
                                      ...prev,
                                      [r.id]: { ...d, included: e.target.checked },
                                    }))
                                  }
                                  className="h-4 w-4 accent-blue-600"
                                />
                              </td>
                              <td className="py-2.5 pr-3 font-medium">
                                {r.name} {r.unit ? `(${r.unit})` : ''}
                              </td>
                              <td className="py-2.5 pr-3">
                                <select
                                  value={d.goal}
                                  disabled={!d.included}
                                  onChange={(e) =>
                                    setMultiSpecs((prev) => ({
                                      ...prev,
                                      [r.id]: {
                                        ...d,
                                        goal: e.target.value as 'maximize' | 'minimize' | 'target',
                                      },
                                    }))
                                  }
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                                >
                                  <option value="maximize">Maximizar</option>
                                  <option value="minimize">Minimizar</option>
                                  <option value="target">Alvo</option>
                                </select>
                              </td>
                              <td className="py-2.5 pr-3">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={!d.included}
                                  value={d.lower}
                                  onChange={(e) =>
                                    setMultiSpecs((prev) => ({
                                      ...prev,
                                      [r.id]: { ...d, lower: e.target.value },
                                    }))
                                  }
                                  className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                                />
                              </td>
                              <td className="py-2.5 pr-3">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={!d.included}
                                  value={d.upper}
                                  onChange={(e) =>
                                    setMultiSpecs((prev) => ({
                                      ...prev,
                                      [r.id]: { ...d, upper: e.target.value },
                                    }))
                                  }
                                  className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                                />
                              </td>
                              <td className="py-2.5 pr-3">
                                {d.goal === 'target' ? (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={!d.included}
                                    value={d.target}
                                    onChange={(e) =>
                                      setMultiSpecs((prev) => ({
                                        ...prev,
                                        [r.id]: { ...d, target: e.target.value },
                                      }))
                                    }
                                    className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                                  />
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5">
                                <select
                                  value={d.importance}
                                  disabled={!d.included}
                                  onChange={(e) =>
                                    setMultiSpecs((prev) => ({
                                      ...prev,
                                      [r.id]: { ...d, importance: Number(e.target.value) },
                                    }))
                                  }
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                                >
                                  {[1, 2, 3, 4, 5].map((n) => (
                                    <option key={n} value={n}>
                                      {n}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={!engineReady || isMultiOptimizing}
                      onClick={handleOptimizeMulti}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isMultiOptimizing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Target className="h-4 w-4" />
                      )}
                      Otimizar em conjunto
                    </button>
                  </div>

                  {multiOptError && (
                    <p className="mt-3 text-xs text-red-600 dark:text-red-400">
                      {multiOptError}
                    </p>
                  )}
                </div>

                {multiOptResult && (
                  <div className="space-y-4">
                    {multiOptResult.warnings.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
                          <AlertTriangle className="h-4 w-4" />
                          Avisos da Otimização Multi-Resposta
                        </div>
                        <ul className="list-disc space-y-1 pl-5">
                          {multiOptResult.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-5 dark:border-blue-900 dark:bg-blue-950/30">
                        <div className="text-xs font-medium text-blue-800 dark:text-blue-300">
                          Desejabilidade Composta (D)
                        </div>
                        <div className="mt-1 text-3xl font-bold text-blue-900 dark:text-blue-200">
                          {formatPtBr(multiOptResult.composite_desirability * 100, 1)}%
                        </div>
                        <div className="mt-1 text-xs text-blue-700 dark:text-blue-400">
                          Índice D = {formatPtBr(multiOptResult.composite_desirability, 4)}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-5 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                        <h3 className="mb-3 text-sm font-semibold">
                          Combinação Ótima dos Fatores
                        </h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {design.factors.map((f) => (
                            <div
                              key={f.code}
                              className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                            >
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {f.code} — {f.name}
                              </div>
                              <div className="mt-0.5 text-lg font-bold">
                                {formatPtBr(multiOptResult.optimal_real[f.code], 3)}{' '}
                                {f.unit}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                Codificado: {formatPtBr(multiOptResult.optimal_coded[f.code], 3)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                      <h3 className="mb-3 text-sm font-semibold">
                        Desempenho Previsto por Resposta
                      </h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <th className="py-2 pr-3 whitespace-nowrap">Resposta</th>
                            <th className="py-2 pr-3 whitespace-nowrap">Objetivo</th>
                            <th className="py-2 pr-3 whitespace-nowrap">Valor Previsto</th>
                            <th className="py-2 whitespace-nowrap">Desejabilidade (dᵢ)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {multiOptResult.responses.map((item) => (
                            <tr key={item.id}>
                              <td className="py-2 pr-3 font-medium whitespace-nowrap">{item.name}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {item.goal === 'maximize'
                                  ? 'Maximizar'
                                  : item.goal === 'minimize'
                                    ? 'Minimizar'
                                    : 'Alvo'}
                              </td>
                              <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                                {formatPtBr(item.predicted, 4)}
                              </td>
                              <td className="py-2 whitespace-nowrap">
                                {formatPtBr(item.desirability, 4)} (
                                {formatPtBr(item.desirability * 100, 1)}%)
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Validação por Ensaio de Confirmação */}
            {((optMode === 'single' && optResult) ||
              (optMode === 'multi' && multiOptResult)) && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-1 text-base font-semibold">
                  Validação por Ensaio de Confirmação
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Compare os valores medidos na bancada no ponto ótimo com o Intervalo de Predição {Math.round((1 - alpha) * 100)}% do modelo.
                </p>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Resposta a validar
                    </label>
                    <select
                      value={confirmResponseId}
                      onChange={(e) => setConfirmResponseId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      {responses.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} {r.unit ? `(${r.unit})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Valores medidos na bancada (1 a 5 valores, separados por &quot;;&quot; ou quebra de linha)
                    </label>
                    <div className="flex flex-wrap items-start gap-3">
                      <textarea
                        rows={2}
                        placeholder="Ex: 96,8; 97,2; 97,0"
                        value={confirmObsText}
                        onChange={(e) => setConfirmObsText(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        disabled={!engineReady || isConfirming}
                        onClick={handleConfirmExperiment}
                        className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                      >
                        {isConfirming ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        Validar no ponto ótimo
                      </button>
                    </div>
                  </div>
                </div>

                {confirmError && (
                  <p className="mt-3 text-xs text-red-600 dark:text-red-400">
                    {confirmError}
                  </p>
                )}

                {confirmResult && (
                  <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                          confirmResult.confirmed
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {confirmResult.confirmed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {confirmResult.confirmed
                          ? 'Modelo confirmado na bancada'
                          : 'Fora do intervalo de predição'}
                      </span>
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        {confirmResult.message}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Previsão do modelo
                        </div>
                        <div className="mt-0.5 text-base font-bold">
                          {formatPtBr(confirmResult.predicted, 4)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          IP {Math.round((1 - confirmResult.alpha) * 100)}%
                        </div>
                        <div className="mt-0.5 text-sm font-bold">
                          [{formatPtBr(confirmResult.pi_low, 3)}; {formatPtBr(confirmResult.pi_high, 3)}]
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Média na bancada (m = {confirmResult.m})
                        </div>
                        <div className="mt-0.5 text-base font-bold">
                          {formatPtBr(confirmResult.observed_mean, 4)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Erro relativo
                        </div>
                        <div className="mt-0.5 text-base font-bold">
                          {formatPtBr(confirmResult.relative_error_pct, 2)}%
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Rodapé discreto */}
      <footer className="no-print border-t border-slate-200 bg-white/60 py-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4">
          <span>{t.footer.tagline}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setValidationModalOpen(true)}
              className="hover:text-blue-600 hover:underline dark:hover:text-blue-400"
            >
              {t.footer.validationMethods}
            </button>
            <button
              type="button"
              onClick={() => setCiteModalOpen(true)}
              className="hover:text-blue-600 hover:underline dark:hover:text-blue-400"
            >
              {t.footer.cite}
            </button>
          </div>
        </div>
      </footer>

      <ValidationMethodsModal
        open={validationModalOpen}
        onClose={() => setValidationModalOpen(false)}
        onLoadBenchmark={handleLoadBenchmark}
        engineReady={engineReady}
      />

      <CiteModal
        open={citeModalOpen}
        onClose={() => setCiteModalOpen(false)}
      />

      {/* Ficha de Bancada para Impressão */}
      {design && (
        <section className="print-sheet hidden">
          <div style={{ marginBottom: '12px', borderBottom: '2px solid #0f172a', paddingBottom: '8px' }}>
            <h2 style={{ fontSize: '16px', fontWeight: 700, margin: 0 }}>
              PlanMat — Ficha de Bancada Experimental
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px' }}>
              <strong>Projeto:</strong> {projectName} &nbsp;|&nbsp;{' '}
              <strong>Delineamento:</strong> {designTypeLabel(design.design_type, design.alpha_type)} &nbsp;|&nbsp;{' '}
              <strong>Ensaios:</strong> {design.total_runs}
            </p>
            <p style={{ margin: '4px 0 0', fontSize: '11px' }}>
              <strong>Operador:</strong> _______________________________ &nbsp;&nbsp;{' '}
              <strong>Data:</strong> ____/____/______
            </p>
          </div>

          <table>
            <thead>
              <tr>
                <th>Exec.</th>
                <th>Padrão</th>
                <th>Tipo</th>
                {design.factors.map((f) => (
                  <th key={f.code}>
                    {f.code} ({f.name}
                    {f.unit ? `, ${f.unit}` : ''})
                  </th>
                ))}
                {responses.map((r) => (
                  <th key={r.id}>
                    {r.name} {r.unit ? `(${r.unit})` : ''}
                  </th>
                ))}
                <th>Observações</th>
              </tr>
            </thead>
            <tbody>
              {design.runs.map((run) => (
                <tr key={run.std_order}>
                  <td>{run.run_order}</td>
                  <td>{run.std_order}</td>
                  <td>
                    {run.point_type === 'center'
                      ? 'Central'
                      : run.point_type === 'axial'
                        ? 'Axial'
                        : run.point_type === 'edge'
                          ? 'Borda'
                          : 'Fatorial'}
                  </td>
                  {design.factors.map((f) => (
                    <td key={f.code}>{formatPtBr(run.real[f.code], 2)}</td>
                  ))}
                  {responses.map((r) => (
                    <td key={r.id} style={{ minWidth: '80px' }}>
                      {run.responses?.[r.id] !== null && run.responses?.[r.id] !== undefined
                        ? formatPtBr(run.responses[r.id], 2)
                        : ''}
                    </td>
                  ))}
                  <td style={{ minWidth: '120px' }} />
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Modal Exportar Relatório */}
      {exportModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Exportar Relatório
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Selecione as fases que deseja incluir no documento
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setExportSections({
                    cadastro: true,
                    matriz: Boolean(design),
                    analise: Boolean(currentAnalysis),
                    otimizacao: Boolean(optResult || multiOptResult),
                  })
                }
                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Marcar todas
              </button>
              <button
                type="button"
                disabled={!currentAnalysis}
                onClick={() =>
                  setExportSections({
                    cadastro: false,
                    matriz: false,
                    analise: Boolean(currentAnalysis),
                    otimizacao: false,
                  })
                }
                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Somente Análise
              </button>
            </div>

            <div className="space-y-2">
              {[
                {
                  key: 'cadastro' as const,
                  label: 'Fase 1: Cadastro do Experimento',
                  available: true,
                  hint: 'Fatores, respostas e delineamento',
                },
                {
                  key: 'matriz' as const,
                  label: 'Fase 2: Matriz e Dados',
                  available: Boolean(design),
                  hint: design
                    ? `${design.total_runs} ensaios`
                    : 'Gere a matriz na Aba 1 primeiro',
                },
                {
                  key: 'analise' as const,
                  label: 'Fase 3: Análise e Gráficos',
                  available: Boolean(currentAnalysis),
                  hint: currentAnalysis
                    ? `ANOVA, equações e gráficos (${currentAnalysis.response_name})`
                    : 'Execute a análise na Aba 3 primeiro',
                },
                {
                  key: 'otimizacao' as const,
                  label: 'Fase 4: Otimização e Confirmação',
                  available: Boolean(optResult || multiOptResult),
                  hint:
                    optResult || multiOptResult
                      ? 'Ponto ótimo e validação na bancada'
                      : 'Execute a otimização na Aba 4 primeiro',
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className={`flex items-start gap-3 rounded-xl border p-3 transition ${
                    item.available
                      ? 'cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                      : 'cursor-not-allowed border-slate-100 bg-slate-50/60 opacity-60 dark:border-slate-800/60 dark:bg-slate-900/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!item.available}
                    checked={exportSections[item.key]}
                    onChange={(e) =>
                      setExportSections((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-blue-600"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {item.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.hint}
                    </div>
                  </div>
                </label>
              ))}
            </div>

            {exportSections.analise && activeTab !== 'analise' && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                Dica: para incluir as imagens PNG dos gráficos no Word/PDF/Overleaf, mantenha a aba &quot;Análise e Gráficos&quot; aberta antes de exportar.
              </p>
            )}

            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={
                  isExporting ||
                  !Object.values(exportSections).some(Boolean)
                }
                onClick={() => handleRunExport('docx')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                Baixar Word (.docx)
              </button>

              <button
                type="button"
                disabled={
                  isExporting ||
                  !Object.values(exportSections).some(Boolean)
                }
                onClick={() => handleRunExport('pdf')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Exportar PDF
              </button>

              <button
                type="button"
                disabled={
                  isExporting ||
                  !Object.values(exportSections).some(Boolean)
                }
                onClick={() => handleRunExport('latexZip')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                LaTeX / Overleaf (.zip)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
