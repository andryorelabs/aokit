declare module "react" {
  export type ReactElement = object;
}

declare module "react-email" {
  import type { ReactElement } from "react";

  interface EmailProps {
    children?: unknown;
    className?: string;
    href?: string;
    style?: object;
  }
  export function Html(props: EmailProps): ReactElement;
  export function Head(props: EmailProps): ReactElement;
  export function Body(props: EmailProps): ReactElement;
  export function Container(props: EmailProps): ReactElement;
  export function Heading(props: EmailProps): ReactElement;
  export function Text(props: EmailProps): ReactElement;
  export function Button(props: EmailProps): ReactElement;
  export function Preview(props: EmailProps): ReactElement;
  export function Tailwind(props: { children?: unknown; config?: object }): ReactElement;
  export const pixelBasedPreset: object;
  export function render(element: ReactElement): Promise<string>;
  export function toPlainText(html: string): string;
}
