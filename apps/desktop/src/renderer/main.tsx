import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { HarnessStore } from "./connection.js";
import { applyLang, onLang, savedLang } from "./lang.js";
import { applyTheme, savedTheme } from "./theme.js";
import "@fontsource-variable/onest";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";

applyTheme(savedTheme());
// до связи с агентом: приложение может сразу показать своё окно на этом языке
applyLang(savedLang());

const store = new HarnessStore();
window.addEventListener("error", (e) => store.report(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => store.report(e.reason));
window.addEventListener("harness:error", (e) => store.report((e as CustomEvent).detail));
onLang(store.tellLang);
void store.start();
const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App store={store} />
    </StrictMode>,
  );
}
