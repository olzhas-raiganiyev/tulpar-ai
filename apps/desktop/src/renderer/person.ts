import type { Person } from "@harness/protocol";

export const FORMS: { form: Person["form"]; label: string }[] = [
  { form: undefined, label: "Как получится" },
  { form: "informal", label: "На «ты»" },
  { form: "formal", label: "На «вы»" },
];

/** Как это прозвучит в чате: видно до первого сообщения. */
export function personExample({ name, form }: Person): string {
  const text =
    form === "formal"
      ? "посмотрите, что получилось."
      : form === "informal"
        ? "посмотри, что получилось."
        : "вот что получилось.";
  const n = name?.trim();
  return n ? `${n}, ${text}` : `${text[0]?.toUpperCase()}${text.slice(1)}`;
}
