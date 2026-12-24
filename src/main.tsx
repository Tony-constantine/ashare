import React from "react";
import ReactDOM from "react-dom/client";
import type { ReactNode } from "react";
import App from "./app/App";
import { GlobalProvider } from "./app/GlobalContext";
import { registerAllModules } from "./app/modules";
import { getModules } from "./app/registry";
import "./styles.css";

registerAllModules();

// Nests every module's data provider. All providers stay mounted so the orb can
// show live metrics even while the card is collapsed.
function ComposeProviders({ children }: { children: ReactNode }) {
  return getModules().reduceRight<ReactNode>(
    (nested, module) => <module.Provider>{nested}</module.Provider>,
    children,
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <GlobalProvider>
      <ComposeProviders>
        <App />
      </ComposeProviders>
    </GlobalProvider>
  </React.StrictMode>,
);
