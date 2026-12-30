import type { PropsWithChildren } from "react";
import { pixelBasedPreset, Tailwind } from "react-email";

import { emailFontFamily, emailTheme } from "./email-theme";

/**
 * Tailwind for email templates, with the shared theme as named colors.
 */
export function EmailTailwind({ children }: PropsWithChildren) {
  return (
    <Tailwind
      config={{
        presets: [pixelBasedPreset],
        theme: {
          extend: {
            fontFamily: { sans: [emailFontFamily] },
            colors: {
              background: emailTheme.background,
              foreground: emailTheme.foreground,
              card: emailTheme.card,
              "card-foreground": emailTheme.cardForeground,
              border: emailTheme.border,
              muted: emailTheme.muted,
              "muted-foreground": emailTheme.mutedForeground,
              primary: emailTheme.primary,
              "primary-foreground": emailTheme.primaryForeground,
              destructive: emailTheme.destructive,
            },
          },
        },
      }}
    >
      {children}
    </Tailwind>
  );
}
