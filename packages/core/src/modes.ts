import type { ToolSchema } from "@harness/model";
import type { AgentMode } from "@harness/protocol";
import { both, say } from "@harness/protocol";

/**
 * Режимы агента (P2-07, D-054). build — обычная работа; plan — только изучить и спланировать:
 * инструментов записи нет в списке модели, bash — только с одобрением, итог — план в todo.
 * Режим — свойство треда, применяется со следующего хода; модель узнаёт о смене служебным
 * сообщением в истории (системный промпт не меняется).
 */

/** Инструменты, которых нет у модели в режиме plan. Порядок остальных не меняется. */
export const PLAN_HIDDEN_TOOLS = new Set(["write_file", "edit_file", "browser"]);

export const MODE_TEXT: Record<AgentMode, string> = {
  plan: both(
    "[Служебно: режим «план». Только изучай и планируй: инструменты записи (write_file, edit_file) недоступны, bash — только для чтения и проверок и только с одобрением пользователя. Итог — пошаговый план в todo и краткий ответ: что сделать, в каких файлах, какие риски и как проверить. К реализации не переходи.]",
    "[System note: “plan” mode. Only study and plan: the writing tools (write_file, edit_file) are unavailable, bash is only for reading and checks and only with the user's approval. The result is a step-by-step plan in todo and a short reply: what to do, in which files, what the risks are and how to check. Do not move on to the implementation.]",
  ),
  build: both(
    "[Служебно: режим «сборка». Можно менять файлы и запускать команды. Если в todo есть план — выполняй его по шагам и отмечай выполненное.]",
    "[System note: “build” mode. You can change files and run commands. If todo has a plan, follow it step by step and mark what is done.]",
  ),
};

export const MSG_PLAN_BLOCKED = both(
  "Не выполнено: режим «план» — файлы не меняются. Запиши это действие шагом плана в todo; пользователь переключит режим на «сборку».",
  "Not done: “plan” mode, files are not changed. Write this action down as a plan step in todo; the user will switch the mode to “build”.",
);

export const MSG_PLAN_BROWSER = both(
  "Не выполнено: режим «план» — на сайтах ничего не нажимается и не отправляется. Читать их можно через web_fetch. Запиши это действие шагом плана в todo.",
  "Not done: “plan” mode, nothing is clicked or submitted on websites. You can read them with web_fetch. Write this action down as a plan step in todo.",
);

/** Встроенный инструмент вопроса пользователю: выполняется runner, ответ приходит из UI. */
export const ASK_USER = "ask_user";

export const askUserSchema: ToolSchema = {
  name: ASK_USER,
  description: both(
    "Спросить пользователя, когда без его решения дальше нельзя: выбор между вариантами, недостающие данные, подтверждение рискованного шага. Не спрашивай то, что можно выяснить инструментами. Ход ждёт ответа. " +
      'Пример: {"question": "Какую базу использовать?", "options": ["SQLite", "PostgreSQL"]}',
    'Ask the user when you cannot go on without their decision: a choice between options, missing data, confirming a risky step. Do not ask what you can find out with tools. The turn waits for the answer. Example: {"question": "Which database should I use?", "options": ["SQLite", "PostgreSQL"]}',
  ),
  parameters: {
    type: "object",
    properties: {
      question: {
        type: "string",
        description: both(
          "Вопрос одной-двумя фразами",
          "The question in one or two sentences, in the user's language",
        ),
      },
      options: {
        type: "array",
        items: { type: "string" },
        maxItems: 6,
        description: both(
          "Варианты ответа (необязательно); свой ответ пользователь может дать всегда",
          "Answer options (optional); the user can always give their own answer",
        ),
      },
    },
    required: ["question"],
    additionalProperties: false,
  },
};

export interface QuestionRequest {
  threadId: string;
  turnId: string;
  itemId: string;
  requestId: string;
  question: string;
  options?: string[];
}

export interface QuestionAnswer {
  answer?: string;
  skipped?: boolean;
}

/** Мост к клиенту (question/ask). Ход ждёт ответа; signal — прерывание хода. */
export type QuestionHandler = (req: QuestionRequest, signal: AbortSignal) => Promise<QuestionAnswer>;

export const MSG_NO_USER = both(
  "Спросить пользователя сейчас нельзя: реши сам и явно назови допущение в ответе.",
  "You cannot ask the user now: decide yourself and state the assumption clearly in your reply.",
);

export function answerText(a: QuestionAnswer): string {
  const text = a.answer?.trim();
  return a.skipped || !text
    ? say(
        "Пользователь не стал отвечать. Реши сам и явно назови допущение в ответе.",
        "The user chose not to answer. Decide yourself and state the assumption clearly in your reply.",
      )
    : say(`Ответ пользователя: ${text}`, `The user's answer: ${text}`);
}
