import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  changeDocs,
  type Doc,
  type DocProblem,
  type DocText,
  docsBridge,
  matches,
  onDocEvent,
} from "./documents.js";
import { fileIconName, openPreview } from "./Files.js";
import { Icon, Spinner } from "./icons.js";
import { Markdown } from "./Markdown.js";
import { type Finder, SheetView } from "./SheetView.js";
import { LivePlace, SideButtons, SideFrame } from "./Side.js";
import { fromCsv, fromWorkbook, type Sheet } from "./sheet.js";
import { tr } from "./texts/index.js";
import { confirmAction, copyText, Menu, showError } from "./ui.js";

/** Где стояла прокрутка текста: вкладку переключили и вернулись. */
const scrolls = new Map<string, number>();

/** Документ рядом с чатом (U-04). Только просмотр: меняет файл агент или своя программа. */
export function DocPanel({
  doc,
  full,
  tabs,
  news,
  onFull,
  onClose,
}: {
  doc: Doc;
  full: boolean;
  tabs: ReactNode;
  news: ReactNode;
  onFull: () => void;
  onClose: () => void;
}) {
  const bridge = docsBridge();
  const [finding, setFinding] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const svg = /\.svg$/i.test(doc.path);
  const csv = /\.(csv|tsv)$/i.test(doc.path);
  const excel = doc.kind === "table" && !csv;
  const hasCode = doc.kind === "html" || doc.kind === "markdown" || svg || csv;
  const asTable = doc.kind === "table" && !doc.code;
  const paged = doc.kind === "office" || (excel && doc.code);
  const pages = usePages(doc, paged);
  const live = doc.kind === "pdf" || (doc.kind === "html" && !doc.code) || (paged && pages === null);
  const asText = doc.kind === "text" || doc.kind === "markdown" || (hasCode && doc.code);
  const canFind = live || asText || asTable;
  const finder = useRef<Finder | null>(null);
  // текст или таблица появились или прочитаны заново: ищем ещё раз
  const [ready, setReady] = useState(0);
  const onReady = useCallback(() => setReady((n) => n + 1), []);
  const toggle = excel
    ? [tr.doc.pages, tr.doc.table]
    : csv
      ? [tr.doc.text, tr.doc.table]
      : hasCode
        ? [tr.doc.code, tr.doc.view]
        : null;
  const stopFinding = useCallback(() => setFinding(false), []);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!canFind || !e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.code !== "KeyF") return;
      e.preventDefault();
      setFinding(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canFind]);
  useEffect(
    () =>
      onDocEvent((e) => {
        if (e.id !== doc.id) return;
        if (e.type === "find") setFinding(true);
        // страница может попросить открыть ссылку и сама: в адресе уехало бы то, что она прочитала
        if (e.type === "link" && !document.querySelector("dialog[open]"))
          void confirmAction({
            title: tr.doc.linkTitle,
            text: e.url.length > 400 ? `${e.url.slice(0, 400)}…` : e.url,
            ok: tr.common.open,
          }).then((ok) => ok && window.open(e.url));
      }),
    [doc.id],
  );
  const items = [
    ...(doc.outside
      ? [
          {
            key: "outside",
            label: tr.doc.outside,
            onSelect: () => void bridge?.outside(doc.id).then((e) => e && showError(e), showError),
          },
        ]
      : []),
    { key: "reveal", label: tr.doc.reveal, onSelect: () => bridge?.reveal(doc.id) },
    { key: "path", label: tr.doc.path, onSelect: () => copyText(doc.path) },
    ...(live ? [{ key: "reload", label: tr.doc.reload, onSelect: () => bridge?.reload(doc.id) }] : []),
  ];
  return (
    <SideFrame label={tr.doc.label(doc.name)} full={full} tabs={tabs}>
      <header className="browser-head">
        <div className="browser-url" title={doc.path}>
          <Icon name={fileIconName(doc.path)} size={14} />
          <span>
            {doc.path.split("/").at(-2)}/<strong>{doc.name}</strong>
          </span>
        </div>
        {toggle ? (
          <button
            type="button"
            className="text-btn"
            title={
              excel ? (doc.code ? tr.doc.toTable : tr.doc.toPages) : doc.code ? tr.doc.toView : tr.doc.toText
            }
            onClick={() => changeDocs({ type: "code", id: doc.id, on: !doc.code })}
          >
            {toggle[doc.code ? 1 : 0]}
          </button>
        ) : null}
        {canFind ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={tr.doc.find}
            title={tr.doc.findHint}
            aria-pressed={finding}
            onClick={() => setFinding(!finding)}
          >
            <Icon name="search" />
          </button>
        ) : null}
        <Menu className="icon-btn" label={tr.doc.actions} title={tr.doc.more} align="right" items={items}>
          <Icon name="more" />
        </Menu>
        <SideButtons what="document" full={full} onFull={onFull} onClose={onClose} />
      </header>
      {finding ? (
        <FindBar
          key={live ? "live" : asTable ? "table" : "text"}
          doc={doc}
          live={live}
          finder={finder}
          ready={ready}
          onClose={stopFinding}
        />
      ) : null}
      {news}
      {doc.gone ? (
        <p className="doc-bar">{tr.doc.gone}</p>
      ) : doc.kind === "html" && !doc.code ? (
        <NetBar doc={doc} />
      ) : null}
      {live ? (
        <LivePlace id={doc.id} bridge={bridge} />
      ) : paged ? (
        <div className="doc-body">{pages ? <Problem doc={doc} {...pages} /> : <Waiting />}</div>
      ) : asTable ? (
        <TableView doc={doc} csv={csv} finder={finder} onReady={onReady} />
      ) : (
        <div className={`doc-body doc-${asText ? "text" : doc.kind}`} ref={body}>
          {asText ? (
            <TextView doc={doc} body={body} finder={finder} onReady={onReady} />
          ) : (
            <Media doc={doc} />
          )}
        </div>
      )}
    </SideFrame>
  );
}

/** Интернет для HTML из файла закрыт, пока человек его не откроет. */
function NetBar({ doc }: { doc: Doc }) {
  const set = (on: boolean) => {
    changeDocs({ type: "online", id: doc.id, on });
    docsBridge()?.online(doc.id, on).catch(showError);
  };
  if (doc.online)
    return (
      <p className="doc-bar">
        {tr.doc.online}
        <button type="button" className="text-btn strong" onClick={() => set(false)}>
          {tr.common.close}
        </button>
      </p>
    );
  const [first, ...rest] = doc.asked;
  if (!first) return null;
  return (
    <p className="doc-bar">
      <span title={doc.asked.join("\n")}>{tr.doc.offline(first, rest.length)}</span>
      <button type="button" className="text-btn strong" onClick={() => set(true)}>
        {tr.doc.allow}
      </button>
    </p>
  );
}

/** Страницы документа Office: undefined — готовятся, null — готовы. Файл изменился — готовим заново. */
function usePages(doc: Doc, on: boolean): DocProblem | null | undefined {
  const [got, setGot] = useState<DocProblem | null>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — файл изменился, переводим снова
  useEffect(() => {
    if (!on) return;
    let live = true;
    docsBridge()
      ?.prepare(doc.id)
      .then(
        (p) => live && setGot(p),
        (e: Error) => live && setGot({ problem: e.message }),
      );
    return () => {
      live = false;
    };
  }, [on, doc.id, doc.version]);
  return got;
}

function Waiting() {
  return (
    <p className="doc-note doc-waiting" role="status">
      <Spinner /> {tr.doc.preparing}
    </p>
  );
}

const NEED = {
  libreoffice: { text: () => tr.doc.needOffice, command: "brew install --cask libreoffice" },
  docs: { text: () => tr.doc.needDocs, command: "harness docs install" },
};

/** Показать здесь не получилось: чего не хватает и чем открыть. */
function Problem({ doc, problem, need }: { doc: Doc } & DocProblem) {
  const how = need && NEED[need];
  return (
    <div className="doc-problem">
      <p>{problem}</p>
      {how ? (
        <>
          <p className="muted">{how.text()}</p>
          <button
            type="button"
            className="doc-command"
            title={tr.common.copy}
            onClick={() => copyText(how.command)}
          >
            <code>{how.command}</code>
            <Icon name="copy" size={14} />
          </button>
          <p className="muted">{tr.doc.thenReopen}</p>
        </>
      ) : null}
      <button type="button" className="text-btn strong" onClick={() => void openPreview(doc.path)}>
        {tr.doc.openPreview}
      </button>
    </div>
  );
}

type Book = { sheets: Sheet[]; active: number; charts: number; stale: boolean; cut: boolean };

function TableView({
  doc,
  csv,
  finder,
  onReady,
}: {
  doc: Doc;
  csv: boolean;
  finder: RefObject<Finder | null>;
  onReady: () => void;
}) {
  const [got, setGot] = useState<Book | DocProblem>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — файл изменился, читаем снова
  useEffect(() => {
    let live = true;
    const read = async (): Promise<Book | DocProblem> => {
      const bridge = docsBridge();
      if (csv) {
        const t = await bridge?.text(doc.id);
        if (!t) return { problem: tr.doc.notTable };
        const sheet = fromCsv(t.text, doc.name, /\.tsv$/i.test(doc.path));
        return { sheets: [sheet], active: 0, charts: 0, stale: false, cut: t.cut || sheet.cut };
      }
      const book = await bridge?.table(doc.id);
      if (!book || "problem" in book) return book ?? { problem: tr.doc.noApp };
      const sheets = fromWorkbook(book);
      if (!sheets.length) return { problem: tr.doc.noSheets };
      return { ...book, sheets, cut: sheets.some((s) => s.cut) };
    };
    read().then(
      (b) => {
        if (!live) return;
        setGot(b);
        onReady();
      },
      (e: Error) => live && setGot({ problem: e.message }),
    );
    return () => {
      live = false;
    };
  }, [doc.id, doc.version, csv]);
  if (!got || "problem" in got)
    return <div className="doc-body">{got ? <Problem doc={doc} {...got} /> : <Waiting />}</div>;
  const notes = (
    <>
      {got.charts ? (
        <p className="doc-bar">
          {tr.doc.charts}
          <button
            type="button"
            className="text-btn strong"
            onClick={() => changeDocs({ type: "code", id: doc.id, on: true })}
          >
            {tr.doc.showPages}
          </button>
        </p>
      ) : null}
      {got.stale ? <p className="doc-bar">{tr.doc.stale}</p> : null}
      {got.cut ? <p className="doc-bar">{tr.doc.tableCut}</p> : null}
    </>
  );
  return <SheetView id={doc.id} sheets={got.sheets} first={got.active} notes={notes} finder={finder} />;
}

function TextView({
  doc,
  body,
  finder,
  onReady,
}: {
  doc: Doc;
  body: RefObject<HTMLDivElement | null>;
  finder: RefObject<Finder | null>;
  onReady: () => void;
}) {
  const [got, setGot] = useState<DocText | null | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — файл изменился, читаем снова
  useEffect(() => {
    let live = true;
    docsBridge()
      ?.text(doc.id)
      .then(
        (t) => live && setGot(t),
        () => live && setGot(null),
      );
    return () => {
      live = false;
    };
  }, [doc.id, doc.version]);
  const ready = got !== undefined;
  useEffect(() => {
    if (got) onReady();
  }, [got, onReady]);
  useImperativeHandle(finder, () => textFinder(body), [body]);
  useLayoutEffect(() => {
    const el = body.current;
    if (!ready || !el) return;
    // у кода и у вида высота разная: место у каждого своё
    const key = `${doc.id}:${doc.code}`;
    el.scrollTop = scrolls.get(key) ?? 0;
    return () => void scrolls.set(key, el.scrollTop);
  }, [ready, doc.id, doc.code, body]);
  if (got === undefined) return null;
  if (got === null) return <p className="doc-note">{tr.doc.notText}</p>;
  const cut =
    got.cut || (doc.kind === "table" && got.text.length > 1024 ** 2) ? (
      <p className="doc-note">{tr.doc.cut}</p>
    ) : null;
  if (doc.kind === "markdown" && !doc.code)
    return (
      <div className="doc-page">
        <Markdown text={got.text} />
        {cut}
      </div>
    );
  // записки читают целиком, а код — по строкам
  if (/\.(txt|log)$/i.test(doc.path))
    return (
      <div className="doc-page">
        <pre className="doc-plain">{got.text}</pre>
        {cut}
      </div>
    );
  // csv бывает большим: для вида текстом хватит начала
  const text = got.text.slice(0, 1024 ** 2);
  const lines = text.replace(/\n$/, "").split("\n").length;
  return (
    <>
      <div className="doc-code">
        <pre aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
        <pre>{text}</pre>
      </div>
      {cut}
    </>
  );
}

function Media({ doc }: { doc: Doc }) {
  const [bad, setBad] = useState(false);
  const [real, setReal] = useState(false);
  const src = `${doc.url}?v=${encodeURIComponent(doc.version)}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: файл поправили — пробуем снова
  useEffect(() => setBad(false), [src]);
  const fail = () => setBad(true);
  if (bad) return <p className="doc-note">{tr.doc.broken}</p>;
  if (doc.kind === "image")
    return (
      <button
        type="button"
        className={real ? "doc-picture real" : "doc-picture"}
        title={real ? tr.doc.fit : tr.doc.realSize}
        onClick={() => setReal(!real)}
      >
        <img src={src} alt={doc.name} onError={fail} />
      </button>
    );
  return doc.kind === "audio" ? (
    // biome-ignore lint/a11y/useMediaCaption: у файла человека субтитров нет
    <audio controls src={src} onError={fail} />
  ) : (
    // biome-ignore lint/a11y/useMediaCaption: у файла человека субтитров нет
    <video controls src={src} onError={fail} />
  );
}

/** Поиск по тексту на странице: подсветка без правки разметки. */
function textFinder(body: RefObject<HTMLDivElement | null>): Finder {
  let ranges: Range[] = [];
  return {
    find(text) {
      ranges = body.current && text ? findRanges(body.current, text) : [];
      if (ranges.length) CSS.highlights.set("doc-found", new Highlight(...ranges));
      else for (const name of ["doc-found", "doc-now"]) CSS.highlights.delete(name);
      return ranges.length;
    },
    show(n) {
      const range = ranges[n - 1];
      const el = body.current;
      if (!range || !el) return;
      CSS.highlights.set("doc-now", new Highlight(range));
      const [r, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
      if (r.top < box.top || r.bottom > box.bottom) el.scrollTop += r.top - box.top - box.height / 3;
      if (r.left < box.left || r.right > box.right) el.scrollLeft += r.left - box.left - box.width / 3;
    },
  };
}

/** Поиск: в PDF и HTML ищет Chromium, в тексте и таблице — сами. */
function FindBar({
  doc: { id },
  live,
  finder,
  ready,
  onClose,
}: {
  doc: Doc;
  live: boolean;
  finder: RefObject<Finder | null>;
  /** Меняется, когда содержимое прочитано заново. */
  ready: number;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [at, setAt] = useState({ count: 0, now: 0 });
  /** Что искали в тексте или таблице последним: пока ищем новое, «Не нашлось» не пишем. */
  const [done, setDone] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(
    () =>
      onDocEvent((e) => {
        if (e.id !== id) return;
        if (e.type === "found") setAt({ count: e.count, now: e.now });
        if (e.type === "find") input.current?.focus();
      }),
    [id],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: ready — содержимое новое, ищем заново
  useEffect(() => {
    if (live) {
      docsBridge()?.find(id, text);
      if (!text) setAt({ count: 0, now: 0 });
      return () => docsBridge()?.find(id, "");
    }
    // не на каждую букву: в большой таблице сотни тысяч ячеек
    const t = setTimeout(() => {
      const count = finder.current?.find(text) ?? 0;
      // файл обновился, а ищем то же самое — остаёмся на том же совпадении
      setAt((was) => ({ count, now: Math.min(count, text === done ? Math.max(1, was.now) : 1) }));
      setDone(text);
    }, 80);
    return () => clearTimeout(t);
  }, [id, live, text, ready, finder]);
  // найденное показываем после перерисовки: таблица к этому времени его уже знает
  useEffect(() => {
    if (!live && at.now) finder.current?.show(at.now);
  }, [live, at, finder]);
  useEffect(() => {
    const f = finder;
    return () => void f.current?.find("");
  }, [finder]);
  const go = (step: 1 | -1) => {
    if (!text) return;
    if (live) return docsBridge()?.find(id, text, { next: true, back: step < 0 });
    if (!at.count) return;
    setAt({ ...at, now: ((at.now - 1 + step + at.count) % at.count) + 1 });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") onClose();
    else if (e.key === "Enter") go(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
  };
  return (
    <search className="doc-find">
      <input
        ref={input}
        value={text}
        placeholder={tr.doc.find}
        aria-label={tr.doc.find}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <span className="muted" role="status">
        {!text || (!live && text !== done)
          ? ""
          : at.count
            ? tr.doc.foundAt(at.now, at.count)
            : tr.doc.notFound}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label={tr.doc.previous}
        disabled={!at.count}
        onClick={() => go(-1)}
      >
        <Icon name="up" size={14} />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={tr.doc.next}
        disabled={!at.count}
        onClick={() => go(1)}
      >
        <Icon name="down" size={14} />
      </button>
      <button type="button" className="icon-btn" aria-label={tr.doc.stopFind} onClick={onClose}>
        <Icon name="x" size={14} />
      </button>
    </search>
  );
}

function findRanges(root: Node, query: string): Range[] {
  const found: Range[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) =>
    n.parentElement?.closest("[aria-hidden]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  for (let n = walk.nextNode(); n; n = walk.nextNode())
    for (const at of matches(n.nodeValue ?? "", query)) {
      const r = document.createRange();
      r.setStart(n, at);
      r.setEnd(n, at + query.length);
      found.push(r);
    }
  return found;
}
