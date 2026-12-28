import { type LogGroup, noticeText } from "@harness/protocol";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BrowserPanel } from "./BrowserPanel.js";
import { browserBridge, onPanelEvent, usePanel } from "./browser.js";
import { Chat } from "./Chat.js";
import type { HarnessStore } from "./connection.js";
import { DocPanel } from "./DocPanel.js";
import { changeDocs, closeDoc, openDoc, useDocs } from "./documents.js";
import { fileIconName, OpenFile, openPreview } from "./Files.js";
import { folderOf, shortFolder, threadTitle } from "./format.js";
import { Icon } from "./icons.js";
import type { LogStart } from "./LogView.js";
import { useLang } from "./lang.js";
import { OpenLog } from "./log.js";
import { MemoryPage } from "./MemoryPanel.js";
import { ReviewPanel } from "./ReviewPanel.js";
import { SchedulePage } from "./SchedulePage.js";
import { Settings, type SettingsTab } from "./Settings.js";
import { ChatNews, NARROW, type SideTab, SideTabs } from "./Side.js";
import { Search, Sidebar } from "./Sidebar.js";
import { SkillsPage } from "./SkillsPage.js";
import { Start } from "./Start.js";
import { activeTurn, type ThreadView } from "./state.js";
import { tr } from "./texts/index.js";
import { buildTimeline, changedTurn } from "./timeline.js";
import { confirmAction, Menu, Overlays, showError, showInfo, showNews } from "./ui.js";

// xterm.js — сотни КБ: панель грузится отдельным чанком при первом открытии терминала
const TerminalPanel = lazy(() => import("./TerminalPanel.js").then((m) => ({ default: m.TerminalPanel })));

const TERMINAL_KEY = "harness.terminal.open";
const SIDEBAR_KEY = "harness.sidebar.hidden";

/** Браузер на месте переписки: она сначала гаснет, потом уступает место; обратно — проявляется. */
type Full = "" | "going" | "on" | "back";

export type Page = "new" | "chat" | "schedule" | "skills" | "memory" | "settings";

/** Переключатель, который помнит себя между запусками. */
function useStoredFlag(key: string): [boolean, (next?: boolean) => void] {
  const [on, setOn] = useState(() => localStorage.getItem(key) === "1");
  const set = useCallback(
    (next?: boolean) =>
      setOn((was) => {
        const now = next ?? !was;
        localStorage.setItem(key, now ? "1" : "0");
        return now;
      }),
    [key],
  );
  return [on, set];
}

export function App({ store }: { store: HarnessStore }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useLang();
  const [page, setPage] = useState<Page>("new");
  const [search, setSearch] = useState(false);
  const [settings, setSettings] = useState<{ tab: SettingsTab; log: LogStart }>({ tab: "general", log: {} });
  // ⌘, второй раз возвращает туда, откуда пришли
  const before = useRef<Page>("new");
  /** Из окна настройки открываются на прежнем разделе, но журнал — весь: отбор по чату был для другого раза. */
  const openPage = useCallback((to: Page) => {
    if (to === "settings") setSettings((s) => ({ ...s, log: {} }));
    setPage(to);
  }, []);
  const pageNow = useRef(page);
  useLayoutEffect(() => {
    pageNow.current = page;
    if (page !== "settings") before.current = page;
  }, [page]);
  // терминал (P2-10): открыт/скрыт — общее для всех тредов, shell у каждого треда свой
  const [terminal, toggleTerminal] = useStoredFlag(TERMINAL_KEY);
  const [hidden, toggleSidebar] = useStoredFlag(SIDEBAR_KEY);
  const [reviewTurn, setReviewTurn] = useState<string | null>(null);
  // какой ход смотрели: вкладка «Изменения» вернёт к нему, пока агент не сделал новых правок
  const [reviewed, setReviewed] = useState<{ turn: string; latest: string | undefined }>();
  // панель «Браузер» (P5-06): место то же, что у «Изменений», поэтому открыто что-то одно
  const [browser, setBrowser] = useState(false);
  const [full, setFull] = useState<Full>("");
  useEffect(() => {
    if (full !== "going" && full !== "back") return;
    const t = setTimeout(() => setFull(full === "going" ? "on" : ""), 160);
    return () => clearTimeout(t);
  }, [full]);
  const panel = usePanel();
  const docs = useDocs();
  useEffect(() => onPanelEvent((e) => e.type === "note" && showInfo(e.text)), []);
  useEffect(() => {
    // модель могли сменить в LM Studio, пока окно было не на виду
    const look = () => void store.refreshModels();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [store]);
  const view = snap.currentId ? snap.views[snap.currentId] : undefined;
  const blocks = useMemo(() => (view ? buildTimeline(view) : []), [view]);
  const changed = changedTurn(blocks);

  const openThread = useCallback(
    (id: string) => {
      setPage("chat");
      setReviewTurn(null);
      setSearch(false);
      store.open(id).catch(showError);
    },
    [store],
  );
  useEffect(() => {
    // capture: xterm сам гасит клавиши, а сочетания окна должны работать и из терминала
    const onKey = (e: KeyboardEvent) => {
      const hit = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === "Backquote") {
        hit();
        toggleTerminal();
      }
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.code === "KeyN") {
        hit();
        setPage("new");
      } else if (e.code === "KeyK") {
        hit();
        setSearch((s) => !s);
      } else if (e.code === "KeyB") {
        hit();
        toggleSidebar();
      } else if (e.key === ",") {
        hit();
        openPage(pageNow.current === "settings" ? before.current : "settings");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [toggleTerminal, toggleSidebar, openPage]);

  const chat = page === "chat" && view;
  const chatId = chat ? chat.thread.id : undefined;
  // запуск по расписанию прочитан, когда его чат перед глазами
  const unseen = chatId !== undefined && Boolean(snap.info[chatId]?.unseen);
  useEffect(() => {
    if (!unseen || !chatId) return;
    const look = () => document.hasFocus() && void store.seen(chatId).catch(() => {});
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [unseen, chatId, store]);
  // новость расписания: окно не на виду — её покажет система, а открытый чат расскажет сам
  useEffect(
    () =>
      store.onNotice((n) => {
        if (!document.hasFocus() || (n.threadId && n.threadId === chatId)) return;
        const id = n.threadId;
        showNews(`${n.title}: ${noticeText(n)}`, {
          label: tr.common.open,
          run: () => (id ? openThread(id) : setPage("schedule")),
        });
      }),
    [store, chatId, openThread],
  );
  const online = snap.status === "online";
  useEffect(() => {
    const bridge = window.harness?.notices;
    if (!bridge || !online) return;
    const take = () =>
      void bridge.take().then((id) => {
        if (id === "schedule") setPage("schedule");
        else if (id) openThread(id);
      }, showError);
    take();
    return bridge.onOpen(take);
  }, [online, openThread]);
  const openLog = useCallback(
    (group?: LogGroup) => {
      setSettings({ tab: "log", log: { threadId: chatId, group } });
      setPage("settings");
    },
    [chatId],
  );
  const site = chat ? panel.pages.find((p) => p.chat === chat.thread.id) : undefined;
  const canBrowse = Boolean(chat && browserBridge() && (chat.thread.web || site));
  // справа что-то одно: изменения хода, документ или браузер
  const mine = chat ? docs.docs.filter((d) => d.chat === chat.thread.id) : [];
  const doc = chat ? mine.find((d) => d.id === docs.active[chat.thread.id]) : undefined;
  const side = !chat ? null : reviewTurn ? "review" : doc ? "doc" : browser && canBrowse ? "browser" : null;
  const selectDoc = (id: string | null) => chat && changeDocs({ type: "selected", chat: chat.thread.id, id });
  const leaveBrowser = () => {
    // без панели управлять нечем: иначе агент ждал бы вечно
    if (site?.human) {
      browserBridge()?.control(site.chat, false);
      showInfo(tr.app.pageBack);
    }
    setBrowser(false);
  };
  const showBrowser = () => {
    setReviewTurn(null);
    selectDoc(null);
    setBrowser(true);
  };
  const lastDoc = chat ? (mine.find((d) => d.id === docs.last[chat.thread.id]) ?? mine.at(-1)) : undefined;
  const showDoc = (id: string) => {
    leaveBrowser();
    setReviewTurn(null);
    selectDoc(id);
  };
  const hideSide = () => {
    leaveBrowser();
    setReviewTurn(null);
    selectDoc(null);
    setFull((f) => (f ? "back" : f));
  };
  const openFile = async (path: string) => {
    if (!chat || !(await openDoc(chat.thread.id, path))) return await openPreview(path);
    leaveBrowser();
    setReviewTurn(null);
  };
  // карточкам нужна одна и та же функция: иначе вся лента рисовалась бы заново на каждое слово ответа
  const opener = useRef(openFile);
  useLayoutEffect(() => {
    opener.current = openFile;
  });
  const openStable = useCallback((path: string) => opener.current(path), []);
  const wide = full === "going" || full === "on";
  const showChat = () => {
    setFull("back");
    // в узком окне панель лежит поверх переписки
    if (window.matchMedia(NARROW).matches) hideSide();
  };
  const showReview = (turnId: string | null) => {
    if (turnId) {
      hideSide();
      setReviewed({ turn: turnId, latest: changed });
    }
    setReviewTurn(turnId);
  };
  const tabs: SideTab[] = [];
  const turn = reviewTurn ?? (changed && reviewed?.latest === changed ? reviewed.turn : changed);
  if (mine.length && turn)
    tabs.push({
      key: "review",
      icon: "diff",
      name: tr.app.changes,
      title: tr.app.turnChanges,
      on: side === "review",
      onSelect: () => showReview(turn),
    });
  if (mine.length && canBrowse)
    tabs.push({
      key: "browser",
      icon: "globe",
      name: tr.app.browser,
      title: site ? site.title || site.url : tr.app.agentPage,
      on: side === "browser",
      onSelect: showBrowser,
    });
  for (const d of mine)
    tabs.push({
      key: d.id,
      icon: fileIconName(d.path),
      name: d.name,
      title: d.path,
      on: side === "doc" && d === doc,
      onSelect: () => showDoc(d.id),
      onClose: () => {
        closeDoc(d.id);
        if (d === doc && mine.length === 1) hideSide();
      },
    });
  const tabRow = tabs.length ? <SideTabs tabs={tabs} /> : null;
  return (
    <div className={`app${hidden ? " no-sidebar" : ""}`}>
      {hidden ? null : (
        <Sidebar
          snap={snap}
          store={store}
          page={page}
          onPage={openPage}
          onSearch={() => setSearch(true)}
          onOpen={openThread}
          onHide={() => toggleSidebar(true)}
        />
      )}
      <main className="main">
        <header className="header">
          {hidden ? (
            <button
              type="button"
              className="icon-btn"
              title={tr.app.showThreadsHint}
              aria-label={tr.app.showThreads}
              onClick={() => toggleSidebar(false)}
            >
              <Icon name="panel" />
            </button>
          ) : null}
          {chat ? (
            <>
              <h1>{threadTitle(chat.thread, snap.info[chat.thread.id])}</h1>
              <span className="header-folder" title={chat.thread.cwd}>
                {shortFolder(folderOf(chat.thread))}
              </span>
              <span className="spacer" />
              <WorktreeMenu view={chat} store={store} />
              <button
                type="button"
                className="tab-btn"
                aria-label={tr.app.changes}
                aria-pressed={Boolean(reviewTurn)}
                disabled={!changed && !reviewTurn}
                title={changed ? tr.app.lastChanges : tr.app.noChanges}
                onClick={() => showReview(reviewTurn ? null : (changed ?? null))}
              >
                <Icon name="diff" /> <span className="tab-text">{tr.app.changes}</span>
              </button>
              {canBrowse ? (
                <button
                  type="button"
                  className={`tab-btn${site ? " has-page" : ""}`}
                  aria-label={tr.app.browser}
                  aria-pressed={side === "browser"}
                  title={site ? tr.app.pageOpen(site.title || site.url) : tr.app.agentPage}
                  onClick={side === "browser" ? hideSide : showBrowser}
                >
                  <Icon name="globe" /> <span className="tab-text">{tr.app.browser}</span>
                </button>
              ) : null}
              {lastDoc ? (
                <button
                  type="button"
                  className="tab-btn"
                  aria-label={tr.app.documents}
                  aria-pressed={side === "doc"}
                  title={mine.map((d) => d.name).join("\n")}
                  onClick={() => (side === "doc" ? hideSide() : showDoc(lastDoc.id))}
                >
                  <Icon name="doc" /> <span className="tab-text">{tr.app.documents}</span>
                </button>
              ) : null}
              <button
                type="button"
                className="tab-btn"
                aria-label={tr.app.terminal}
                aria-pressed={terminal}
                title={tr.app.terminalHint}
                onClick={() => toggleTerminal()}
              >
                <Icon name="term" /> <span className="tab-text">{tr.app.terminal}</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                title={tr.app.chatLog}
                aria-label={tr.app.chatLog}
                onClick={() => openLog()}
              >
                <Icon name="list" />
              </button>
            </>
          ) : null}
        </header>
        {snap.status !== "online" && snap.error ? (
          <div className="offline" role="status">
            {snap.error}
          </div>
        ) : snap.models?.problem ? (
          <div className="offline" role="status">
            {snap.models.problem}
          </div>
        ) : null}
        {page === "schedule" ? <SchedulePage snap={snap} store={store} onOpen={openThread} /> : null}
        {page === "skills" ? <SkillsPage store={store} /> : null}
        {page === "memory" ? <MemoryPage store={store} onOpen={openThread} /> : null}
        {page === "settings" ? (
          <Settings
            snap={snap}
            store={store}
            tab={settings.tab}
            log={settings.log}
            onTab={(tab) => setSettings((s) => ({ ...s, tab }))}
            onOpen={openThread}
          />
        ) : null}
        {page === "new" || (page === "chat" && !view) ? (
          <Start snap={snap} store={store} onOpen={openThread} onStarted={() => setPage("chat")} />
        ) : null}
        {chat ? (
          <OpenFile value={openStable}>
            <div
              className={`workspace${full && (side === "browser" || side === "doc") ? ` full-${full}` : ""}`}
            >
              <OpenLog value={openLog}>
                <Chat
                  key={chat.thread.id}
                  view={chat}
                  blocks={blocks}
                  info={snap.info[chat.thread.id]}
                  model={snap.model}
                  store={store}
                  council={snap.council}
                  onReview={showReview}
                  page={site}
                  onShowPage={side === "browser" ? undefined : showBrowser}
                />
              </OpenLog>
              {reviewTurn ? (
                <ReviewPanel
                  key={reviewTurn}
                  turnId={reviewTurn}
                  cwd={chat.thread.cwd}
                  busy={Boolean(activeTurn(chat))}
                  store={store}
                  tabs={tabRow}
                  onClose={() => setReviewTurn(null)}
                />
              ) : doc ? (
                <DocPanel
                  key={doc.id}
                  doc={doc}
                  full={wide}
                  tabs={tabRow}
                  news={
                    <ChatNews
                      asking={asking(chat)}
                      busy={Boolean(activeTurn(chat))}
                      full={wide}
                      onChat={showChat}
                    />
                  }
                  onFull={() => setFull(wide ? "back" : "going")}
                  onClose={hideSide}
                />
              ) : side === "browser" ? (
                <BrowserPanel
                  key={chat.thread.id}
                  chat={chat.thread.id}
                  page={site}
                  last={panel.last[chat.thread.id]}
                  asking={asking(chat)}
                  busy={Boolean(activeTurn(chat))}
                  full={wide}
                  tabs={tabRow}
                  onFull={() => setFull(wide ? "back" : "going")}
                  onChat={showChat}
                  onClose={hideSide}
                />
              ) : null}
            </div>
          </OpenFile>
        ) : null}
        {chat && terminal ? (
          <Suspense fallback={<div className="terminal terminal-off">{tr.app.terminalLoading}</div>}>
            <TerminalPanel thread={chat.thread} onHide={() => toggleTerminal(false)} />
          </Suspense>
        ) : null}
      </main>
      {search ? <Search snap={snap} onOpen={openThread} onClose={() => setSearch(false)} /> : null}
      <Overlays />
    </div>
  );
}

/** Агент ждёт ответа в чате. */
const asking = (v: ThreadView) => Object.keys(v.approvals).length + Object.keys(v.questions).length > 0;

/** Отдельная ветка треда (P2-09): состояние, «Слить», «Оставить», «Удалить». */
function WorktreeMenu({ view, store }: { view: ThreadView; store: HarnessStore }) {
  const wt = view.thread.worktree;
  const [busy, setBusy] = useState(false);
  if (!wt) return null;
  if (wt.state !== "active") {
    return (
      <span className="pill" title={wt.branch}>
        <Icon name="branch" size={14} /> {tr.worktree[wt.state]}
      </span>
    );
  }
  const act = async (action: "status" | "merge" | "remove" | "keep") => {
    const ask = {
      status: null,
      merge: { ...tr.worktree.merge, text: tr.worktree.merge.text(wt.branch) },
      remove: { ...tr.worktree.remove, text: tr.worktree.remove.text(wt.branch), danger: true },
      keep: { ...tr.worktree.keep, text: tr.worktree.keep.text(wt.branch, wt.path) },
    }[action];
    if (ask && !(await confirmAction(ask))) return;
    setBusy(true);
    try {
      showInfo((await store.worktree(action)).message);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  const locked = Boolean(activeTurn(view));
  return (
    <Menu
      className="pill"
      align="right"
      disabled={busy}
      title={tr.worktree.from(wt.branch, wt.baseBranch ?? wt.baseCommit.slice(0, 7))}
      items={[
        { key: "status", label: tr.worktree.status, onSelect: () => void act("status") },
        {
          key: "merge",
          label: tr.worktree.mergeItem,
          hint: locked ? tr.worktree.whenDone : wt.branch,
          disabled: locked,
          onSelect: () => void act("merge"),
        },
        { key: "keep", label: tr.worktree.keepItem, disabled: locked, onSelect: () => void act("keep") },
        {
          key: "remove",
          label: tr.worktree.removeItem,
          danger: true,
          disabled: locked,
          onSelect: () => void act("remove"),
        },
      ]}
    >
      <Icon name="branch" size={14} /> <span className="tab-text">{tr.worktree.chip}</span>{" "}
      <Icon name="down" size={12} />
    </Menu>
  );
}
