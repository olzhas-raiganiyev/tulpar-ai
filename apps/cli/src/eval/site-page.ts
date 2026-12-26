import type { SiteReply } from "./web.js";

/** Общий вид страниц тестовых сайтов. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const CSS = `body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1d2230}
header,footer{padding:14px 24px;background:#eef0f6}nav a{margin-right:16px}main{max-width:860px;margin:0 auto;padding:24px}
table{border-collapse:collapse}td,th{padding:6px 12px;border-bottom:1px solid #dfe2ea;text-align:left}
label{display:block;margin:12px 0}.err{color:#b3261e}.btn{display:inline-block;padding:8px 14px;border-radius:8px;background:#2f5bd7;color:#fff;cursor:pointer}
.off{background:#c9cedb;cursor:default}`;

export interface PageOptions {
  nav?: [string, string][];
  script?: string;
  after?: string;
}

export function page(brand: string, title: string, body: string, o: PageOptions = {}): SiteReply {
  const nav = (o.nav ?? []).map(([href, t]) => `<a href="${href}">${t}</a>`).join("");
  return {
    body: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${title} — ${brand}</title><style>${CSS}</style></head>
<body><header><strong>${brand}</strong><nav>${nav}</nav></header><main><h1>${title}</h1>${body}</main>
<footer>© 2026 ${brand}. Учебный сайт.</footer>${o.after ?? ""}${o.script ? `<script>${o.script}</script>` : ""}</body></html>`,
  };
}

export const table = (head: string[], rows: (string | number)[][]) =>
  `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
