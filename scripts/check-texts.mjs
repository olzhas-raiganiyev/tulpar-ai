#!/usr/bin/env node
// Надписи окна живут в словарях ru и en (P7-03), а не в коде. Скрипт разбирает исходники и находит:
//   1) русский текст в строках, регулярках и разметке мимо словаря;
//   2) любые слова прямо в разметке и в подписях (title, aria-label, placeholder, alt);
//   3) словарь, прочитанный при загрузке модуля: такая надпись не сменится вместе с языком.
// Исключение — комментарий «не надпись: почему» в той же строке, строкой выше или в начале файла.
// Что ключи обоих языков совпадают, проверяют типы (en: Texts) и тест словарей.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const { parseSync } = await import(
  pathToFileURL(createRequire(join(root, "apps/desktop/package.json")).resolve("vite")).href
);

/** Где искать: папка целиком или отдельный файл. */
const PLACES = ["apps/desktop/src", "packages/protocol/src"];
const LABELS = new Set(["title", "aria-label", "placeholder", "alt", "label"]);
/** Названия клавиш и код одинаковы на всех языках. */
const SAME = new Set(["kbd", "code"]);
const EXEMPT = /не надпись:/;
const cyrillic = /[А-Яа-яЁё]/;
const words = /\p{L}{2,}/u;

const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((n) => walk(join(p, n))) : [p]);

const files = PLACES.flatMap((p) => walk(join(root, p))).filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !/\/texts\//.test(f),
);

const found = [];
for (const file of files) {
  const code = readFileSync(file, "utf8");
  const { program, errors, comments } = parseSync(file, code);
  if (errors.length) {
    console.error(`check-texts: не разобрать ${relative(root, file)}: ${errors[0].message}`);
    process.exit(1);
  }
  const lineOf = (pos) => code.slice(0, pos).split("\n").length;
  const exempt = new Set();
  let wholeFile = false;
  for (const c of comments) {
    if (!EXEMPT.test(c.value)) continue;
    const end = lineOf(c.end);
    // первая строка файла — про весь файл
    if (lineOf(c.start) === 1) wholeFile = true;
    exempt.add(end).add(end + 1);
  }
  if (wholeFile) continue;

  const add = (node, text, why) => {
    const line = lineOf(node.start);
    if (!exempt.has(line)) found.push({ file: relative(root, file), line, why, text: text.trim() });
  };
  const visit = (node, inFunction, parent) => {
    if (!node || typeof node.type !== "string") return;
    if (/^TS(Type|Literal|Interface|Union)/.test(node.type) && node.type !== "TSTypeAssertion") return;
    const inside = inFunction || /Function|MethodDefinition/.test(node.type);
    if (node.type === "Literal" && node.regex) {
      if (cyrillic.test(node.regex.pattern)) add(node, node.regex.pattern, "русские слова в регулярке");
    } else if (node.type === "Literal" && typeof node.value === "string") {
      if (cyrillic.test(node.value)) add(node, node.value, "русский текст в коде");
      else if (parent?.type === "JSXAttribute" && LABELS.has(parent.name.name) && words.test(node.value))
        add(node, node.value, "подпись в разметке");
    } else if (node.type === "TemplateElement") {
      if (cyrillic.test(node.value.cooked ?? "")) add(node, node.value.cooked, "русский текст в коде");
    } else if (
      node.type === "JSXText" &&
      words.test(node.value) &&
      !SAME.has(parent?.openingElement?.name.name)
    ) {
      add(node, node.value, "текст в разметке");
    } else if (node.type === "MemberExpression" && !inFunction) {
      if (node.object.type === "Identifier" && node.object.name === "tr")
        add(node, code.slice(node.start, node.end), "словарь прочитан при загрузке модуля");
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      if (Array.isArray(value)) for (const v of value) visit(v, inside, node);
      else if (value && typeof value === "object") visit(value, inside, node);
    }
  };
  visit(program, false);
}

if (process.argv.includes("--list")) {
  for (const f of found) console.log(`${f.file}:${f.line}\t${f.text.replace(/\s+/g, " ")}`);
} else if (found.length) {
  const lines = found.map(
    (f) => `${f.file}:${f.line} — ${f.why}: «${f.text.replace(/\s+/g, " ").slice(0, 80)}»`,
  );
  console.error(`check-texts: ${found.length} мимо словаря\n  ${lines.join("\n  ")}`);
  process.exitCode = 1;
} else console.log("check-texts: ok");
