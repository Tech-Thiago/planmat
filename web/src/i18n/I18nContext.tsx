import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { TRANSLATIONS } from './translations'
import type { Language, Translations } from './types'

const LANG_STORAGE_KEY = 'planmat-lang'

const HTML_LANG_MAP: Record<Language, string> = {
  pt: 'pt-BR',
  en: 'en',
  es: 'es',
}

interface I18nContextValue {
  lang: Language
  setLang: (lang: Language) => void
  t: Translations
}

const I18nContext = createContext<I18nContextValue | null>(null)

function getInitialLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY)
    if (stored === 'pt' || stored === 'en' || stored === 'es') {
      return stored
    }
  } catch {
    // ignora erro de acesso ao localStorage
  }
  return 'pt'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(getInitialLanguage)

  useEffect(() => {
    document.documentElement.lang = HTML_LANG_MAP[lang]
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang)
    } catch {
      // ignora erro de acesso ao localStorage
    }
  }, [lang])

  const setLang = (next: Language) => {
    setLangState(next)
  }

  return (
    <I18nContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider')
  }
  return ctx
}
