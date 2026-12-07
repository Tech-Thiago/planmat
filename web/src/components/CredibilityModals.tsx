import { useEffect, useState } from 'react'
import {
  BookOpenCheck,
  Check,
  Copy,
  FlaskConical,
  Play,
  Quote,
  ShieldCheck,
  X,
} from 'lucide-react'
import {
  DOE_PRESETS,
  MONTGOMERY_CCD_BENCHMARK,
  type DoePreset,
} from '../data/presets'
import { useI18n } from '../i18n/I18nContext'

interface ValidationMethodsModalProps {
  open: boolean
  initialTab?: 'benchmarks' | 'methods'
  onClose: () => void
  onLoadBenchmark: (preset: DoePreset) => void
  engineReady: boolean
}

interface BenchmarkRow {
  metric: string
  reference: string
  planmat: string
  diff: string
}

const BENCHMARK_1_ROWS: BenchmarkRow[] = [
  { metric: 'Efeito A (Concentração)', reference: '8,333333', planmat: '8,333333', diff: '< 10⁻¹²' },
  { metric: 'Efeito B (Catalisador)', reference: '-5,000000', planmat: '-5,000000', diff: '< 10⁻¹²' },
  { metric: 'Interação A:B', reference: '1,666667', planmat: '1,666667', diff: '< 10⁻¹²' },
  { metric: 'Estatística F (A)', reference: '53,191489', planmat: '53,191489', diff: '< 10⁻¹²' },
  { metric: 'Estatística F (B)', reference: '19,148936', planmat: '19,148936', diff: '< 10⁻¹²' },
  { metric: 'Estatística F (A:B)', reference: '2,127660', planmat: '2,127660', diff: '< 10⁻¹²' },
  { metric: 'R²', reference: '90,2993%', planmat: '90,2993%', diff: '< 10⁻¹²' },
  { metric: 'R² ajustado', reference: '86,6615%', planmat: '86,6615%', diff: '< 10⁻¹²' },
  { metric: 'R² predição (PRESS = 70,5000)', reference: '78,1734%', planmat: '78,1734%', diff: '< 10⁻¹²' },
]

const BENCHMARK_2_ROWS: BenchmarkRow[] = [
  { metric: 'Intercepto (β₀)', reference: '79,940000', planmat: '79,940000', diff: '< 10⁻¹²' },
  { metric: 'Coeficiente A (β₁)', reference: '0,994975', planmat: '0,994975', diff: '< 10⁻¹²' },
  { metric: 'Coeficiente B (β₂)', reference: '0,515165', planmat: '0,515165', diff: '< 10⁻¹²' },
  { metric: 'Coeficiente A:B (β₁₂)', reference: '0,250000', planmat: '0,250000', diff: '< 10⁻¹²' },
  { metric: 'Coeficiente A² (β₁₁)', reference: '-1,376250', planmat: '-1,376250', diff: '< 10⁻¹²' },
  { metric: 'Coeficiente B² (β₂₂)', reference: '-1,001250', planmat: '-1,001250', diff: '< 10⁻¹²' },
  { metric: 'Falta de Ajuste (F, GL 3 e 4)', reference: '1,781710 (p = 0,2897)', planmat: '1,781710 (p = 0,2897)', diff: '< 10⁻¹²' },
  { metric: 'R² / R² aj / R² pred', reference: '98,28% / 97,05% / 91,84%', planmat: '98,28% / 97,05% / 91,84%', diff: '< 10⁻¹²' },
  { metric: 'Ponto ótimo (A*, B* → ŷ*)', reference: '86,9463 min; 176,5293 °C (80,2124%)', planmat: '86,9463 min; 176,5293 °C (80,2124%)', diff: '< 10⁻⁶' },
]

function BenchmarkTable({ rows }: { rows: BenchmarkRow[] }) {
  const { t } = useI18n()
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
            <th className="px-3 py-2 font-semibold">{t.credibility.colMetric}</th>
            <th className="px-3 py-2 font-semibold">{t.credibility.colRef}</th>
            <th className="px-3 py-2 font-semibold">{t.credibility.colPlanmat}</th>
            <th className="px-3 py-2 font-semibold">{t.credibility.colDiff}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((row) => (
            <tr key={row.metric} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
              <td className="px-3 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                {row.metric}
              </td>
              <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                {row.reference}
              </td>
              <td className="px-3 py-1.5 font-mono font-semibold text-blue-700 dark:text-blue-300">
                {row.planmat}
              </td>
              <td className="px-3 py-1.5 font-mono text-emerald-700 dark:text-emerald-400">
                {row.diff}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ValidationMethodsModal({
  open,
  initialTab = 'benchmarks',
  onClose,
  onLoadBenchmark,
  engineReady,
}: ValidationMethodsModalProps) {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<'benchmarks' | 'methods'>(initialTab)

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const benchmark1Preset = DOE_PRESETS.find((p) => p.id === 'montgomery-ex-6-1')

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="validation-modal-title"
      >
        {/* Cabeçalho do Modal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="validation-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                {t.credibility.modalTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.credibility.modalSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Abas do Modal */}
        <div className="flex gap-2 border-b border-slate-200 px-6 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('benchmarks')}
            className={`border-b-2 px-3 pb-2.5 text-xs font-semibold transition ${
              activeTab === 'benchmarks'
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.credibility.tabBenchmarks}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('methods')}
            className={`border-b-2 px-3 pb-2.5 text-xs font-semibold transition ${
              activeTab === 'methods'
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.credibility.tabMethods}
          </button>
        </div>

        {/* Corpo com scroll */}
        <div className="overflow-y-auto p-6">
          {activeTab === 'benchmarks' ? (
            <div className="space-y-6">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {t.credibility.benchmarksIntro}
              </p>

              {/* Benchmark 1 */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.credibility.bench1Title}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {t.credibility.bench1Subtitle}
                    </p>
                  </div>
                  {benchmark1Preset && (
                    <button
                      type="button"
                      disabled={!engineReady}
                      onClick={() => onLoadBenchmark(benchmark1Preset)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t.credibility.loadBenchmarkBtn}
                    </button>
                  )}
                </div>
                <BenchmarkTable rows={BENCHMARK_1_ROWS} />
              </div>

              {/* Benchmark 2 */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.credibility.bench2Title}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {t.credibility.bench2Subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!engineReady}
                    onClick={() => onLoadBenchmark(MONTGOMERY_CCD_BENCHMARK)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t.credibility.loadBenchmarkBtn}
                  </button>
                </div>
                <BenchmarkTable rows={BENCHMARK_2_ROWS} />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.credibility.method1Title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {t.credibility.method1Body}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.credibility.method2Title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {t.credibility.method2Body}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.credibility.method3Title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {t.credibility.method3Body}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.credibility.method4Title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {t.credibility.method4Body}
                </p>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                    {t.credibility.privacyTitle}
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-emerald-900 dark:text-emerald-300">
                    {t.credibility.privacyBody}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé do Modal */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <FlaskConical className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            {t.credibility.footerVersion}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {t.credibility.closeBtn}
          </button>
        </div>
      </div>
    </div>
  )
}

function formatAbntAccessDate(date = new Date()): string {
  const months = [
    'jan.',
    'fev.',
    'mar.',
    'abr.',
    'maio',
    'jun.',
    'jul.',
    'ago.',
    'set.',
    'out.',
    'nov.',
    'dez.',
  ]
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`
}

interface CiteModalProps {
  open: boolean
  onClose: () => void
}

export function CiteModal({ open, onClose }: CiteModalProps) {
  const { t } = useI18n()
  const [copiedKey, setCopiedKey] = useState<'abnt' | 'apa' | 'bibtex' | null>(null)

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const accessDate = formatAbntAccessDate()
  const abntText = `SOUZA, Thiago Silva de. PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística. Versão 1.0. Aparecida de Goiânia: Universidade Federal de Goiás (UFG), 2026. Disponível em: https://planmat-lab.web.app. Acesso em: ${accessDate}.`
  const apaText =
    'Souza, T. S. de. (2026). PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística (Versão 1.0) [Software]. Universidade Federal de Goiás (UFG). https://planmat-lab.web.app'
  const bibtexText = `@software{souza2026planmat,
  author       = {Souza, Thiago Silva de},
  title        = {PlanMat: Plataforma Web para Planejamento de Experimentos (DoE) e Otimização Estatística},
  year         = {2026},
  version      = {1.0},
  institution  = {Universidade Federal de Goiás (UFG)},
  url          = {https://planmat-lab.web.app}
}`

  const handleCopy = async (key: 'abnt' | 'apa' | 'bibtex', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr))
      }, 2000)
    } catch {
      // ignora falha de clipboard
    }
  }

  const blocks: Array<{
    key: 'abnt' | 'apa' | 'bibtex'
    label: string
    text: string
    mono?: boolean
  }> = [
    { key: 'abnt', label: 'ABNT', text: abntText },
    { key: 'apa', label: 'APA (7ª ed.)', text: apaText },
    { key: 'bibtex', label: 'BibTeX', text: bibtexText, mono: true },
  ]

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cite-modal-title"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              <Quote className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="cite-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                {t.credibility.citeTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.credibility.citeSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {blocks.map((block) => {
            const isCopied = copiedKey === block.key
            return (
              <div
                key={block.key}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-200">
                    {block.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(block.key, block.text)}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      isCopied
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        {t.credibility.copiedBtn}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        {t.credibility.copyBtn}
                      </>
                    )}
                  </button>
                </div>
                {block.mono ? (
                  <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    {block.text}
                  </pre>
                ) : (
                  <p className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    {block.text}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
