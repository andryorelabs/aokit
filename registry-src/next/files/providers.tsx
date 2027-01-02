"use client";

import type { ComponentType, PropsWithChildren, ReactNode } from "react";

export const providers: ComponentType<PropsWithChildren>[] = [];

export function Providers({ children }: PropsWithChildren) {
  let tree: ReactNode = children;
  for (const Provider of providers.toReversed()) {
    tree = <Provider>{tree}</Provider>;
  }
  return tree;
}
