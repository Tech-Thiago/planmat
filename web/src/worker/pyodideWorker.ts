/// <reference lib="webworker" />

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/'
const ENGINE_FILES = ['__init__.py', 'design.py', 'analysis.py', 'optimize.py']

interface WorkerRequest {
  id: number
  action:
    | 'init'
    | 'generate_design'
    | 'generate_ccd'
    | 'generate_box_behnken'
    | 'analyze'
    | 'optimize'
    | 'optimize_multi'
    | 'confirm_experiment'
    | 'surface_grid'
  payload?: unknown
  baseUrl?: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pyodide: any = null
let initPromise: Promise<void> | null = null

const BRIDGE_PYTHON = `
import json
import math
from planmat_engine import (
    generate_factorial_2k,
    generate_ccd,
    generate_box_behnken,
    analyze_factorial_2k,
    optimize_response,
    optimize_multi_response,
    confirm_experiment,
    generate_surface_grid,
)

def _sanitize(obj):
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, dict):
        return {k: _sanitize(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_sanitize(v) for v in obj]
    return obj

def _dispatch(action: str, payload_json: str) -> str:
    payload = json.loads(payload_json) if payload_json else {}
    if action == "generate_design":
        res = generate_factorial_2k(**payload)
    elif action == "generate_ccd":
        res = generate_ccd(**payload)
    elif action == "generate_box_behnken":
        res = generate_box_behnken(**payload)
    elif action == "analyze":
        res = analyze_factorial_2k(**payload)
    elif action == "optimize":
        res = optimize_response(**payload)
    elif action == "optimize_multi":
        res = optimize_multi_response(**payload)
    elif action == "confirm_experiment":
        res = confirm_experiment(**payload)
    elif action == "surface_grid":
        res = generate_surface_grid(**payload)
    else:
        raise ValueError(f"Ação desconhecida: {action}")
    return json.dumps(_sanitize(res), allow_nan=False)
`

async function ensurePyodide(baseUrl: string) {
  if (pyodide) return
  if (initPromise) return initPromise

  initPromise = (async () => {
    self.postMessage({ type: 'status', message: 'Baixando ambiente Python (WebAssembly)...' })
    const pyodideModule = await import(/* @vite-ignore */ `${PYODIDE_INDEX_URL}pyodide.mjs`)
    pyodide = await pyodideModule.loadPyodide({ indexURL: PYODIDE_INDEX_URL })

    self.postMessage({
      type: 'status',
      message: 'Carregando NumPy e SciPy...',
    })
    await pyodide.loadPackage(['numpy', 'scipy'])

    self.postMessage({ type: 'status', message: 'Inicializando motor estatístico PlanMat...' })
    pyodide.FS.mkdirTree('/home/pyodide/planmat_engine')

    const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    const downloaded = await Promise.all(
      ENGINE_FILES.map(async (file) => {
        const resp = await fetch(`${cleanBase}planmat_engine/${file}`)
        if (!resp.ok) {
          throw new Error(`Falha ao carregar ${file} (${resp.status})`)
        }
        return { file, code: await resp.text() }
      }),
    )
    for (const { file, code } of downloaded) {
      pyodide.FS.writeFile(`/home/pyodide/planmat_engine/${file}`, code)
    }

    await pyodide.runPythonAsync(BRIDGE_PYTHON)
    self.postMessage({ type: 'status', message: 'Motor pronto.' })
  })()

  return initPromise
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, action, payload, baseUrl } = event.data
  try {
    await ensurePyodide(baseUrl ?? self.location.origin)

    if (action === 'init') {
      self.postMessage({ id, ok: true, result: { ready: true } })
      return
    }

    const dispatch = pyodide.globals.get('_dispatch')
    const rawJson: string = dispatch(action, JSON.stringify(payload ?? {}))
    dispatch.destroy?.()

    self.postMessage({ id, ok: true, result: JSON.parse(rawJson) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    self.postMessage({ id, ok: false, error: message })
  }
}