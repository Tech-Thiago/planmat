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
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
            <th className="px-3 py-2 font-semibold">Métrica</th>
            <th className="px-3 py-2 font-semibold">Referência (Literatura)</th>
            <th className="px-3 py-2 font-semibold">PlanMat (Motor Python)</th>
            <th className="px-3 py-2 font-semibold">|Δ|</th>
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
                Validação &amp; Métodos Estatísticos
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auditoria numérica contra a literatura clássica e transparência algorítmica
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
            Validação &amp; Benchmarks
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
            Métodos Estatísticos
          </button>
        </div>

        {/* Corpo com scroll */}
        <div className="overflow-y-auto p-6">
          {activeTab === 'benchmarks' ? (
            <div className="space-y-6">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                O motor estatístico <code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">planmat_engine</code> é verificado continuamente por suíte automatizada (<code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">pytest</code>) contra casos de referência analítica de <em>Design and Analysis of Experiments</em> (Douglas C. Montgomery). Clique em qualquer botão abaixo para reproduzir os cálculos ao vivo no navegador.
              </p>

              {/* Benchmark 1 */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Benchmark 1 — Fatorial 2² com Réplicas (Montgomery, Exemplo 6.1)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Concentração (15–25%) e Catalisador (1–2 lb), r = 3 réplicas (12 ensaios), resposta: Rendimento (%).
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
                      Carregar exemplo de benchmark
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
                      Benchmark 2 — Superfície de Resposta CCD Rotacionável (Montgomery, Tabela 11.6)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Tempo de reação (80–90 min) e Temperatura (170–180 °C), α = √2, 5 pontos centrais (13 ensaios), resposta: Rendimento (%).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!engineReady}
                    onClick={() => onLoadBenchmark(MONTGOMERY_CCD_BENCHMARK)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Carregar exemplo de benchmark
                  </button>
                </div>
                <BenchmarkTable rows={BENCHMARK_2_ROWS} />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  1. Regressão, ANOVA e Falta de Ajuste
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  O ajuste do modelo é realizado por <strong>Mínimos Quadrados Ordinários (OLS)</strong> via decomposição numérica (<code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">numpy.linalg.lstsq</code> e pseudoinversa de Moore-Penrose) sobre variáveis codificadas no intervalo [-1, +1] (ou [-α, +α] no CCD rotacionável). A tabela ANOVA utiliza Somas de Quadrados Tipo III; quando há réplicas exatas ou pontos centrais repetidos, o Erro Residual é particionado em <strong>Erro Puro</strong> e <strong>Falta de Ajuste (Lack of Fit)</strong>. Em fatoriais saturados (GL residual = 0), aplica-se o <strong>método de Lenth</strong> (PSE, ME e SME).
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  2. Qualidade de Ajuste e Capacidade Preditiva (PRESS e R² pred)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Além de <strong>R²</strong>, <strong>R² ajustado</strong> e do desvio padrão residual (<strong>s</strong>), o PlanMat calcula a estatística <strong>PRESS</strong> (<em>Prediction Error Sum of Squares</em>) de validação cruzada <em>Leave-One-Out</em> pela diagonal da matriz chapéu H = X(X&apos;X)⁻¹X&apos;: e<sub>i,pred</sub> = e<sub>i</sub> / (1 - h<sub>ii</sub>) e PRESS = ∑ e<sub>i,pred</sub>², obtendo <strong>R²<sub>pred</sub> = 1 - PRESS / SQ<sub>total</sub></strong>. Em modelos saturados ou com alavancagem unitária (1 - h<sub>ii</sub> ≤ 10⁻¹²), retorna-se N/A com segurança.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  3. Diagnóstico de Resíduos
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  A normalidade dos resíduos é verificada pelo teste de <strong>Shapiro-Wilk</strong> (<code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">scipy.stats.shapiro</code>), acompanhado dos gráficos diagnósticos de <strong>Resíduos vs. Valores Ajustados</strong> (homocedasticidade) e <strong>QQ-Plot / Histograma</strong>, além de alertas automáticos quando p &lt; 0,05 na normalidade ou na Falta de Ajuste.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  4. Otimização e Validação na Bancada
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  A busca do ponto ótimo ocorre estritamente dentro da região experimental [-1, +1]ᵏ usando <strong>L-BFGS-B com multi-start</strong> (centro + vértices do fatorial). Para múltiplas respostas simultâneas, emprega-se a <strong>função de Desejabilidade Composta de Derringer &amp; Suich (1980)</strong>. Na validação experimental, o Intervalo de Predição (1 - α) considera a variância do modelo ajustado e o tamanho da amostra de bancada (m).
                </p>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                    Execução 100% Local e Privacidade de Dados
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-emerald-900 dark:text-emerald-300">
                    Todo o cálculo numérico (NumPy e SciPy) executa localmente no seu navegador via <strong>Pyodide (WebAssembly)</strong>. Seus dados experimentais, formulações e resultados nunca são enviados a servidores externos.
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
            PlanMat DoE &amp; RSM — Motor Python v0.1
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Fechar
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
                Como citar o PlanMat
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Referências formatadas para artigos, dissertações e relatórios técnicos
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
                        Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copiar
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
