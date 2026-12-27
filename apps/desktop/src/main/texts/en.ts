import { APP_NAME } from "@harness/protocol";
import type { Texts } from "./ru.js";

export const en: Texts = {
  pages: {
    exists: (tab) => `Tab ${tab} already exists`,
    tooMany: (max) => `Too many tabs are open (${max})`,
    crashed: (why) => `the page crashed (${why})`,
    closed: "the page was closed",
    noTab: (tab) => `No tab ${tab}`,
    badWorld: "This context was not created by us or is already closed",
    downloading: "This tab is already downloading a file",
    noFile: "The site did not provide the file",
    pageClosed: "The page was closed",
    tooBig: (mb) => `The file is larger than ${mb} MB`,
    cut: "The download was interrupted",
    cleared: "the user cleared the browser data",
    notSaved: (name) =>
      `The file “${name}” was not saved. Give control back and ask the agent to download it.`,
    noDownload: "Downloads are not available here",
    humanHolds: "The user is controlling the page now",
  },
  offline: {
    voice: "The agent is offline: there is nothing to recognize speech with.",
    log: "The agent is offline, and it is the one that keeps the log.",
    preview: "The agent is offline: there is nothing to convert the document with.",
  },
  daemon: {
    notStopped: (pid) => `The previous background process (pid ${pid}) did not stop`,
    noCli: (path) => `Harness CLI not found: ${path}. Build the project: pnpm build`,
    notStarted: (code, tail) =>
      `The background process did not start${code !== null ? ` (code ${code})` : ""}. ${tail}`,
  },
  docs: {
    noConverter: "There is nothing to convert documents with here",
    cannotOpen: "This file cannot be opened here",
    notHere: "This file cannot be shown this way here",
    noFile: "No such file",
  },
  files: {
    cannotPaste: "This content cannot be pasted. Save it as a file and drag it into the chat.",
    pasteTooBig: "The pasted content is larger than 100 MB. Drag it in as a file.",
    pasteName: (n, ext) => `Pasted ${n}.${ext}`,
    badRecord: "The recording is damaged.",
    longRecord: "The recording is longer than an hour.",
    recordName: (at) => `Recording ${at}.wav`,
  },
  log: {
    browser: (why) => `Agent browser: ${why}`,
    noNotice: (why) => `Notification not shown: ${why}`,
    pageCrashed: (why) => `The page crashed: ${why}`,
    processCrashed: (type, why) => `Process ${type} crashed: ${why}`,
    settingsLost: "window settings were not carried over:",
  },
  dialogs: {
    saveLog: "Save the log",
    logFile: (day) => `${APP_NAME} log ${day}.txt`,
    stale: `A background process from another version of ${APP_NAME} is running`,
    staleText:
      "New features will appear after it restarts. If the agent is working on a task now, the task will be interrupted. Conversations will be kept.",
    restart: "Restart",
    notNow: "Not now",
    folder: "Agent’s working folder",
    files: "Files for the agent",
    noMic: `macOS does not allow access to the microphone. Turn on ${APP_NAME} in settings: Privacy → Microphone.`,
  },
  terminal: {
    needPath: "An absolute folder path is needed",
    noFolder: (path) => `No such folder: ${path}`,
    tooMany: (max) => `No more than ${max} terminals per window`,
  },
};
