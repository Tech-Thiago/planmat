import type { CcdAlphaType, DesignType, FactorInput, ResponseDefinition } from '../types/doe'

export interface DoePreset {
  id: string
  name: string
  description: string
  design_type?: DesignType
  alpha_type?: CcdAlphaType
  factors: FactorInput[]
  replicates: number
  center_points: number
  randomize: boolean
  seed: number | null
  responses: ResponseDefinition[]
  /** Mapa responseId -> (std_order -> valor) */
  valuesByStdOrder: Record<string, Record<number, number>>
}

export const DOE_PRESETS: DoePreset[] = [
  {
    id: 'ceramica-2k3-centrais',
    name: 'Sinterização de Cerâmica (2³ + 3 centrais)',
    description: 'Estudo de densificação de alumina com temperatura, tempo de patamar e pressão.',
    factors: [
      { code: 'A', name: 'Temperatura', unit: '°C', low: 1450, high: 1600 },
      { code: 'B', name: 'Tempo de patamar', unit: 'min', low: 60, high: 120 },
      { code: 'C', name: 'Pressão de compactação', unit: 'MPa', low: 80, high: 160 },
    ],
    replicates: 1,
    center_points: 3,
    randomize: false,
    seed: 42,
    responses: [
      { id: 'resp_densidade', name: 'Densidade relativa', unit: '%' },
      { id: 'resp_porosidade', name: 'Porosidade aparente', unit: '%' },
    ],
    valuesByStdOrder: {
      resp_densidade: {
        1: 88.4,
        2: 93.8,
        3: 90.1,
        4: 95.6,
        5: 90.5,
        6: 95.9,
        7: 92.2,
        8: 97.4,
        9: 94.1,
        10: 94.5,
        11: 93.9,
      },
      resp_porosidade: {
        1: 11.2,
        2: 5.8,
        3: 9.4,
        4: 4.1,
        5: 9.1,
        6: 3.9,
        7: 7.5,
        8: 2.3,
        9: 5.4,
        10: 5.1,
        11: 5.6,
      },
    },
  },
  {
    id: 'montgomery-ex-6-1',
    name: 'Montgomery Ex. 6.1 (2², 3 réplicas)',
    description: 'Exemplo clássico de processo químico com concentração e catalisador.',
    factors: [
      { code: 'A', name: 'Concentração', unit: '%', low: 15, high: 25 },
      { code: 'B', name: 'Catalisador', unit: 'lb', low: 1, high: 2 },
    ],
    replicates: 3,
    center_points: 0,
    randomize: false,
    seed: null,
    responses: [{ id: 'resp_rendimento', name: 'Rendimento', unit: '%' }],
    valuesByStdOrder: {
      resp_rendimento: {
        1: 28,
        2: 36,
        3: 18,
        4: 31,
        5: 25,
        6: 32,
        7: 19,
        8: 30,
        9: 27,
        10: 32,
        11: 23,
        12: 29,
      },
    },
  },
  {
    id: 'composito-epoxi-bb3',
    name: 'Otimização de Cura de Compósito Epóxi (Box-Behnken, 3 fatores)',
    description:
      'Superfície de resposta (RSM) com pico interno claro para resistência à tração de compósito.',
    design_type: 'box_behnken',
    factors: [
      { code: 'A', name: 'Temperatura de cura', unit: '°C', low: 120, high: 180 },
      { code: 'B', name: 'Tempo de cura', unit: 'min', low: 30, high: 90 },
      { code: 'C', name: 'Teor de fibra', unit: '%', low: 20, high: 40 },
    ],
    replicates: 1,
    center_points: 3,
    randomize: false,
    seed: null,
    responses: [{ id: 'resp_tracao', name: 'Resistência à tração', unit: 'MPa' }],
    valuesByStdOrder: {
      resp_tracao: {
        1: 66.2,
        2: 68.8,
        3: 65.9,
        4: 77.2,
        5: 59.4,
        6: 69.7,
        7: 71.3,
        8: 75.4,
        9: 65.1,
        10: 66.8,
        11: 72.2,
        12: 77.9,
        13: 82.1,
        14: 81.8,
        15: 82.3,
      },
    },
  },
]

export const MONTGOMERY_CCD_BENCHMARK: DoePreset = {
  id: 'montgomery-tab-11-6-ccd',
  name: 'Montgomery Tab. 11.6 (CCD Rotacionável, k=2)',
  description:
    'Benchmark clássico de Superfície de Resposta (RSM) com 5 pontos centrais e ótimo interno.',
  design_type: 'ccd',
  alpha_type: 'rotatable',
  factors: [
    { code: 'A', name: 'Tempo de reação', unit: 'min', low: 80, high: 90 },
    { code: 'B', name: 'Temperatura', unit: '°C', low: 170, high: 180 },
  ],
  replicates: 1,
  center_points: 5,
  randomize: false,
  seed: null,
  responses: [{ id: 'resp_rendimento_ccd', name: 'Rendimento', unit: '%' }],
  valuesByStdOrder: {
    resp_rendimento_ccd: {
      1: 76.5,
      2: 78.0,
      3: 77.0,
      4: 79.5,
      5: 75.6,
      6: 78.4,
      7: 77.0,
      8: 78.5,
      9: 79.9,
      10: 80.3,
      11: 80.0,
      12: 79.7,
      13: 79.8,
    },
  },
}
