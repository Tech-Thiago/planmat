import type {
  AnalysisResult,
  CcdAlphaType,
  ConfirmExperimentResult,
  DesignRun,
  FactorInput,
  FactorNormalized,
  FactorialDesign,
  MultiOptimizationResult,
  MultiResponseSpec,
  OptimizationResult,
  SurfaceGridResult,
} from '../types/doe'

type StatusListener = (message: string) => void

class DoeEngineClient {
  private worker: Worker
  private nextId = 1
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }
  >()
  private statusListeners = new Set<StatusListener>()

  constructor() {
    this.worker = new Worker(new URL('./pyodideWorker.ts', import.meta.url), {
      type: 'module',
    })
    this.worker.onmessage = (event: MessageEvent) => {
      const data = event.data
      if (data.type === 'status') {
        for (const fn of this.statusListeners) fn(data.message)
        return
      }
      const entry = this.pending.get(data.id)
      if (!entry) return
      this.pending.delete(data.id)
      if (data.ok) entry.resolve(data.result)
      else entry.reject(new Error(data.error || 'Erro desconhecido no motor Python.'))
    }
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  private call<T>(action: string, payload?: unknown): Promise<T> {
    const id = this.nextId++
    const baseUrl = `${window.location.origin}${import.meta.env.BASE_URL}`
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      })
      this.worker.postMessage({ id, action, payload, baseUrl })
    })
  }

  init() {
    return this.call<{ ready: boolean }>('init')
  }

  generateDesign(params: {
    factors: FactorInput[]
    replicates: number
    center_points: number
    randomize: boolean
    seed?: number | null
  }) {
    return this.call<FactorialDesign>('generate_design', params)
  }

  generateCcd(params: {
    factors: FactorInput[]
    alpha_type?: CcdAlphaType
    replicates?: number
    center_points?: number
    randomize?: boolean
    seed?: number | null
  }) {
    return this.call<FactorialDesign>('generate_ccd', params)
  }

  generateBoxBehnken(params: {
    factors: FactorInput[]
    center_points?: number
    randomize?: boolean
    seed?: number | null
  }) {
    return this.call<FactorialDesign>('generate_box_behnken', params)
  }

  analyze(params: {
    factors: FactorNormalized[]
    runs: DesignRun[]
    response_name: string
    terms?: string[]
    included_terms?: string[]
    alpha?: number
    include_curvature?: boolean
  }) {
    return this.call<AnalysisResult>('analyze', params)
  }

  optimize(params: {
    factors: FactorNormalized[]
    coded_coefs: Record<string, number>
    goal: 'maximize' | 'minimize' | 'target'
    target?: number | null
    curvature_significant?: boolean
    bounds_range?: number
  }) {
    return this.call<OptimizationResult>('optimize', params)
  }

  optimizeMulti(params: {
    factors: FactorNormalized[]
    response_specs: MultiResponseSpec[]
    curvature_any?: boolean
    bounds_range?: number
  }) {
    return this.call<MultiOptimizationResult>('optimize_multi', params)
  }

  confirmExperiment(params: {
    factors: FactorNormalized[]
    runs: DesignRun[]
    point_coded: Record<string, number>
    observed_values: number[]
    terms?: string[]
    alpha?: number
    include_curvature?: boolean
  }) {
    return this.call<ConfirmExperimentResult>('confirm_experiment', params)
  }

  surfaceGrid(params: {
    factors: FactorNormalized[]
    coded_coefs: Record<string, number>
    x_factor: string
    y_factor: string
    fixed_coded?: Record<string, number>
    grid_size?: number
    bounds_range?: number
  }) {
    return this.call<SurfaceGridResult>('surface_grid', params)
  }
}

export const doeClient = new DoeEngineClient()