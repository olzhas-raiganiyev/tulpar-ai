import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { ToolError } from "../types.js";

const MARK = { pending: "[ ]", in_progress: "[~]", completed: "[x]" } as const;

export const todo = defineTool({
  name: "todo",
  description: both(
    "План задачи из нескольких шагов: передай ВЕСЬ список заново при каждом изменении. Ровно один шаг in_progress. " +
      'Пример: {"todos": [{"content": "Прочитать тесты", "status": "completed"}, {"content": "Исправить функцию", "status": "in_progress"}, {"content": "Запустить тесты", "status": "pending"}]}',
    'The plan of a task of several steps: pass the WHOLE list again with every change. Exactly one step is in_progress. Example: {"todos": [{"content": "Read the tests", "status": "completed"}, {"content": "Fix the function", "status": "in_progress"}, {"content": "Run the tests", "status": "pending"}]}',
  ),
  params: z
    .object({
      todos: z
        .array(
          z
            .object({
              content: z.string().min(1).describe(both("Шаг", "Step, in the user's language")),
              status: z.enum(["pending", "in_progress", "completed"]),
            })
            .strict(),
        )
        .max(30)
        .describe(both("Весь список шагов", "The whole list of steps")),
    })
    .strict(),
  example: { todos: [{ content: both("Прочитать тесты", "Read the tests"), status: "in_progress" }] },
  async run(args) {
    const active = args.todos.filter((t) => t.status === "in_progress").length;
    if (active > 1)
      throw new ToolError(
        say(
          `В работе ${active} шага, должен быть один. Остальные — pending.`,
          `${active} steps are in progress, there must be one. The rest are pending.`,
        ),
      );
    const done = args.todos.filter((t) => t.status === "completed").length;
    const list = args.todos.map((t) => `${MARK[t.status]} ${t.content}`).join("\n");
    return {
      content: args.todos.length
        ? say(
            `План (${done}/${args.todos.length}):\n${list}`,
            `Plan (${done}/${args.todos.length}):\n${list}`,
          )
        : say("План очищен.", "The plan is cleared."),
      metadata: { todos: args.todos },
    };
  },
});
