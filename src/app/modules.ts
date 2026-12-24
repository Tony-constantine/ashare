import { registerModule } from "./registry";
import { codexModule } from "../modules/codex/module";
import { stocksModule } from "../modules/stocks/module";

// Single registration entry point. To extend the app, create a new module and
// register it here; the shell picks it up automatically.
export function registerAllModules(): void {
  registerModule(codexModule);
  registerModule(stocksModule);
}
