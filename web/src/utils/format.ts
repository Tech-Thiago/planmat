export function formatPtBr(value: number | null | undefined, decimals = 4): string {
  if (value === null || value === undefined || Number.isNaN(value) || !Number.isFinite(value)) {
    return '-'
  }
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatPValue(p: number | null | undefined): string {
  if (p === null || p === undefined || Number.isNaN(p) || !Number.isFinite(p)) {
    return '-'
  }
  if (p < 0.0001) {
    return '< 0,0001'
  }
  return formatPtBr(p, 4)
}

export function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim().replace(/\s+/g, '')
  if (!trimmed) {
    return null
  }

  let normalized = trimmed
  const lastComma = normalized.lastIndexOf(',')
  const lastDot = normalized.lastIndexOf('.')

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      normalized = normalized.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = normalized.replace(/,/g, '')
    }
  } else if (lastComma !== -1) {
    normalized = normalized.replace(',', '.')
  }

  const parsed = Number(normalized)
  if (!Number.isFinite(parsed)) {
    return Number.NaN
  }
  return parsed
}
