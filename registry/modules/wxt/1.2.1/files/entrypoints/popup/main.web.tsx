import { type ReactNode, StrictMode, createElement } from "react";
import { createRoot } from "react-dom/client";

// oxlint-disable-next-line import/no-unassigned-import -- loads the registered stylesheets
import "../../src/styles";
import { App } from "./App";
import { providers } from "./providers";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Missing #root element in popup index.html");
}

const app = providers.reduceRight<ReactNode>(
  (children, Provider) => createElement(Provider, null, children),
  createElement(App, null),
);

createRoot(root).render(createElement(StrictMode, null, app));
