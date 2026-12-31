/**
 * The colors of every email template. Use opaque hex values: email clients do not reliably
 * support alpha or modern color functions.
 */
export const emailTheme = {
  background: "#f4f4f5",
  foreground: "#18181b",
  card: "#ffffff",
  cardForeground: "#18181b",
  border: "#e4e4e7",
  muted: "#f4f4f5",
  mutedForeground: "#71717a",
  primary: "#18181b",
  primaryForeground: "#fafafa",
  destructive: "#dc2626",
} as const;

/**
 * The font stack of every template. Email loads no webfont, so list only installed fonts.
 */
export const emailFontFamily = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
