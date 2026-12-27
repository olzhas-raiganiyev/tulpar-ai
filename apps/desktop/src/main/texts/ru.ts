import { APP_NAME } from "@harness/protocol";

export const ru = {
  /** Почти всё здесь уходит агенту ответом на его действие; человек видит это в шагах. */
  pages: {
    exists: (tab: string) => `Вкладка ${tab} уже есть`,
    tooMany: (max: number) => `Открыто слишком много вкладок (${max})`,
    crashed: (why: string) => `страница упала (${why})`,
    closed: "страница закрыта",
    noTab: (tab: string) => `Нет вкладки ${tab}`,
    badWorld: "Эта среда создана не нами или уже закрыта (context)",
    downloading: "Эта вкладка уже скачивает файл",
    noFile: "Сайт не отдал файл",
    pageClosed: "Страница закрыта",
    tooBig: (mb: number) => `Файл больше ${mb} МБ`,
    cut: "Скачивание оборвалось",
    cleared: "пользователь очистил данные браузера",
    notSaved: (name: string) => `Файл «${name}» не сохранён. Верни управление и попроси агента его скачать.`,
    noDownload: "Скачивания здесь нет",
    humanHolds: "Страницей сейчас управляет пользователь",
  },
  offline: {
    voice: "Агент сейчас не на связи: распознать речь некому.",
    log: "Агент сейчас не на связи: журнал хранится у него.",
    preview: "Агент сейчас не на связи: перевести документ некому.",
  },
  daemon: {
    notStopped: (pid: number) => `Прежний фоновый процесс (pid ${pid}) не остановился`,
    noCli: (path: string) => `Не найден CLI харнесса: ${path}. Собери проект: pnpm build`,
    notStarted: (code: number | null, tail: string) =>
      `Демон не запустился${code !== null ? ` (код ${code})` : ""}. ${tail}`,
  },
  docs: {
    noConverter: "Переводить документы здесь некому",
    cannotOpen: "Этот файл здесь открыть нельзя",
    notHere: "Этот файл здесь так не показать",
    noFile: "Нет такого файла",
  },
  files: {
    cannotPaste: "Такое содержимое вставить нельзя. Сохрани его файлом и перетащи в чат.",
    pasteTooBig: "Вставка больше 100 МБ. Перетащи её файлом.",
    pasteName: (n: number, ext: string) => `Вставка ${n}.${ext}`,
    badRecord: "Запись повреждена.",
    longRecord: "Запись длиннее часа.",
    recordName: (at: string) => `Запись ${at}.wav`,
  },
  log: {
    browser: (why: string) => `Браузер агента: ${why}`,
    noNotice: (why: string) => `Уведомление не показано: ${why}`,
    pageCrashed: (why: string) => `Страница упала: ${why}`,
    processCrashed: (type: string, why: string) => `Процесс ${type} упал: ${why}`,
    settingsLost: "настройки окна не перенесены:",
  },
  dialogs: {
    saveLog: "Сохранить журнал",
    logFile: (day: string) => `Журнал ${APP_NAME} ${day}.txt`,
    stale: `Работает фоновый процесс от другой версии ${APP_NAME}`,
    staleText:
      "Новые возможности появятся после его перезапуска. Если агент сейчас выполняет задачу, она прервётся. Переписка сохранится.",
    restart: "Перезапустить",
    notNow: "Не сейчас",
    folder: "Рабочая папка агента",
    files: "Файлы для агента",
    noMic: `macOS не даёт доступ к микрофону. Включи ${APP_NAME} в настройках: Конфиденциальность → Микрофон.`,
  },
  terminal: {
    needPath: "Нужен абсолютный путь папки",
    noFolder: (path: string) => `Папки нет: ${path}`,
    tooMany: (max: number) => `Не больше ${max} терминалов на окно`,
  },
};

export type Texts = typeof ru;
