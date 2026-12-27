import type { Person } from "@harness/protocol";
import { tr } from "./texts/index.js";

export const personForms = (): { form: Person["form"]; label: string }[] => [
  { form: undefined, label: tr.settings.formAny },
  { form: "informal", label: tr.settings.formInformal },
  { form: "formal", label: tr.settings.formFormal },
];

/** Как это прозвучит в чате: видно до первого сообщения. */
export function personExample({ name, form }: Person): string {
  const text =
    form === "formal"
      ? tr.settings.exampleFormal
      : form === "informal"
        ? tr.settings.exampleInformal
        : tr.settings.exampleAny;
  const n = name?.trim();
  return n ? `${n}, ${text}` : `${text[0]?.toUpperCase()}${text.slice(1)}`;
}
