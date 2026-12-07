export interface FactorInput {
  code: string
  name: string
  unit: string
  low: number
  high: number
}

export interface FactorNormalized extends FactorInput {
  center: number
  half_range: number
}

export interface ResponseDefinition {
  id: string
  name: string
  unit: string
}

export type DesignType = 'factorial_2k' | 'ccd' | 'box_behnken'
export type CcdAlphaType = 'rotatable' | 'face_centered'

export interface DesignRun {
  std_order: number
  run_order: number
  point_type: 'factorial' | 'center' | 'axial' | 'edge'
  replicate: number
  coded: Record<string, number>
  real: Record<string, number>
  /** Mapa responseId -> valor medido (ou null se ainda não preenchido) */
  responses?: Record<string, number | null>
  /** Campo usado ao enviar uma resposta específica para o motor Python */
  y?: number | null
}

export interface FactorialDesign {
  design_type: DesignType
  alpha_type?: CcdAlphaType
  alpha_axial?: number | null
  k: number
  replicates: number
  center_points: number
  total_runs: number
  randomized: boolean
  seed: number | null
  factors: FactorNormalized[]
  runs: DesignRun[]
}

export interface CoefficientRow {
  term: string
  effect: number
  coef_coded: number
  se_coef: number | null
  t_value: number | null
  p_value: number | null
  significant: boolean
}

export interface AnovaRow {
  source: string
  ss: number
  df: number
  ms: number | null
  f_value: number | null
  p_value: number | null
  significant: boolean | null
}

export interface ParetoItem {
  term: string
  value: number
  effect: number
  significant: boolean
}

export interface AnalysisResult {
  response_name: string
  alpha: number
  n_obs: number
  n_factorial: number
  n_center: number
  saturated: boolean
  df_resid: number
  active_terms: string[]
  model_summary: {
    r2: number
    r2_adj: number | null
    r2_pred: number | null
    press: number | null
    s: number | null
  }
  intercept?: {
    coef_coded: number
    se_coef: number | null
    t_value: number | null
    p_value: number | null
  }
  equations: {
    coded_coefs: Record<string, number>
    real_coefs: Record<string, number>
    coded_str: string
    real_str: string
  }
  coefficients: CoefficientRow[]
  anova: AnovaRow[]
  curvature: {
    tested: boolean
    mean_factorial: number
    mean_center: number
    ss: number
    f_value: number
    p_value: number
    significant: boolean
  } | null
  lack_of_fit: {
    ss_lof: number
    df_lof: number
    ms_lof: number
    ss_pure_error: number
    df_pure_error: number
    ms_pure_error: number
    f_value: number | null
    p_value: number | null
    significant: boolean | null
  } | null
  lenth: {
    s0?: number
    pse: number | null
    df: number
    me: number | null
    sme: number | null
    t_me?: number
    t_sme?: number
  }
  pareto: {
    metric: 't_standardized' | 'lenth_ratio'
    threshold: number | null
    items: ParetoItem[]
  }
  residuals: {
    fitted: number[]
    raw: number[]
    standardized: number[]
    run_orders: number[]
    normality: {
      test: string
      statistic: number
      p_value: number
      normal: boolean
    } | null
  }
  plots_data: {
    main_effects: Record<string, { low_mean: number | null; high_mean: number | null }>
    interactions: Record<string, Record<string, number | null>>
  }
  warnings: string[]
}

export interface OptimizationResult {
  goal: 'maximize' | 'minimize' | 'target'
  target: number | null
  optimal_coded: Record<string, number>
  optimal_real: Record<string, number>
  predicted_value: number
  target_error: number | null
  on_boundary: boolean
  warnings: string[]
}

export interface SurfaceGridResult {
  x_factor: FactorNormalized
  y_factor: FactorNormalized
  x_coded: number[]
  y_coded: number[]
  x_real: number[]
  y_real: number[]
  z: number[][]
  fixed_factors: Record<string, { coded: number; real: number }>
}

export interface MultiResponseSpec {
  id: string
  name: string
  coded_coefs: Record<string, number>
  goal: 'maximize' | 'minimize' | 'target'
  lower: number
  upper: number
  target?: number | null
  weight?: number
  importance?: number
}

export interface MultiResponseResultItem {
  id: string
  name: string
  predicted: number
  desirability: number
  goal: 'maximize' | 'minimize' | 'target'
}

export interface MultiOptimizationResult {
  optimal_coded: Record<string, number>
  optimal_real: Record<string, number>
  composite_desirability: number
  responses: MultiResponseResultItem[]
  on_boundary: boolean
  warnings: string[]
}

export interface ConfirmExperimentResult {
  predicted: number
  observed_mean: number
  observed_std: number
  m: number
  alpha: number
  pi_low: number
  pi_high: number
  confirmed: boolean
  relative_error_pct: number
  message: string
}