import { uiThemeForScheme, type UiTheme } from '../ui/theme/ui-theme'

function createWorkTheme(scheme: UiTheme['scheme']): UiTheme {
  const base = uiThemeForScheme(scheme)
  const dark = scheme === 'dark'
  const accent = dark ? '#0A84FF' : '#007AFF'
  const accentText = dark ? '#82C2FF' : '#005ABA'
  const tint = dark ? '#18314C' : '#DEEBFC'
  return {
    ...base,
    colors: {
      ...base.colors,
      background: dark ? '#141519' : base.colors.background,
      backgroundGrouped: dark ? '#1C1E23' : '#F2F3F6',
      card: dark ? '#24262C' : base.colors.card,
      foreground: dark ? '#F2F3F5' : '#1D1D1F',
      mutedForeground: dark ? '#A1A6B0' : '#5C5F66',
      primary: accent,
      primaryForeground: base.colors.brandForeground,
      brand: accent,
      brandPressed: dark ? '#0068DA' : '#005ABA',
      brandText: accentText,
      brandSubtle: tint,
      brandSubtlePressed: dark ? '#1C4169' : '#C9E2FC',
      brandBorder: dark ? '#285A8C' : '#A7CFFA',
      brandRing: dark ? '#428FDC' : '#5DA8FB',
      info: accent,
      infoText: accentText,
      infoSubtle: tint
    }
  }
}

export const workThemes = { light: createWorkTheme('light'), dark: createWorkTheme('dark') }
export const workRunning = { light: '#FF9500', dark: '#FF9F0A' }
