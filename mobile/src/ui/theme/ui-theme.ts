import { createContext, useContext } from 'react'
import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native'
import { getMobileColorScheme, type MobileColorScheme } from '../../theme/mobile-theme'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { borderWidth, darkColors, lightColors, type UiColors } from './tokens'

// Elevation: Geist layered shadows, each surface ringed with a 1 pt separator.
export const MENU_SHADOW =
  '0px 1px 1px #00000005, 0px 4px 8px -4px #0000000A, 0px 16px 24px -8px #0000000F'
const MODAL_SHADOW =
  '0px 1px 1px #00000005, 0px 8px 16px -4px #0000000A, 0px 24px 32px -8px #0000000F'

export type UiElevation = {
  // Cards, list sections, fields: separation comes from the grouped background.
  readonly flat: ViewStyle
  // Menus, toasts, popovers.
  readonly menu: ViewStyle
  // Custom sheets and dialogs, over the overlay scrim.
  readonly modal: ViewStyle
}

export type UiTheme = {
  readonly scheme: MobileColorScheme
  readonly colors: UiColors
  readonly elevation: UiElevation
}

function createTheme(scheme: MobileColorScheme): UiTheme {
  const colors = scheme === 'dark' ? darkColors : lightColors
  const ring: ViewStyle = { borderWidth: borderWidth.input, borderColor: colors.separator }
  // Dark mode drops shadows and keeps the ring.
  const shadow = (boxShadow: string): ViewStyle =>
    scheme === 'dark' ? ring : { ...ring, boxShadow }
  return Object.freeze({
    scheme,
    colors: Object.freeze({ ...colors }),
    elevation: Object.freeze({
      flat: {},
      menu: shadow(MENU_SHADOW),
      modal: shadow(MODAL_SHADOW)
    })
  })
}

const themes: Readonly<Record<MobileColorScheme, UiTheme>> = {
  light: createTheme('light'),
  dark: createTheme('dark')
}

// The app's appearance store owns the scheme; the theme follows it.
export function uiThemeForScheme(scheme: MobileColorScheme): UiTheme {
  return themes[scheme]
}

export const UiThemeContext = createContext<UiTheme | null>(null)

export function useUiTheme(): UiTheme {
  const scheme = useMobileColorScheme()
  return useContext(UiThemeContext) ?? themes[scheme]
}

// For props that take a colour value: icon colours, placeholders, spinners.
export function useUiColors(): UiColors {
  return useUiTheme().colors
}

// For event handlers and effects; render code reads the hooks so React Compiler sees the scheme.
export function getUiTheme(): UiTheme {
  return themes[getMobileColorScheme()]
}

// RN 0.88's generated types dropped StyleSheet.NamedStyles; this mapped constraint keeps literal inference.
type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle }

export type UiStyleSheet<T> = { readonly resolve: (source: MobileColorScheme | UiTheme) => T }

// A module-scope StyleSheet built once per theme from the theme. Corners stay circular, as Paper draws them.
export function uiStyleSheet<T extends NamedStyles<T>>(
  create: (theme: UiTheme) => T
): UiStyleSheet<T> {
  const built = new WeakMap<UiTheme, T>()
  return {
    resolve: (source) => {
      const theme = typeof source === 'string' ? themes[source] : source
      let styles = built.get(theme)
      if (styles === undefined) {
        styles = StyleSheet.create(create(theme))
        built.set(theme, styles)
      }
      return styles
    }
  }
}

export function useUiStyles<T>(sheet: UiStyleSheet<T>): T {
  return sheet.resolve(useUiTheme())
}
