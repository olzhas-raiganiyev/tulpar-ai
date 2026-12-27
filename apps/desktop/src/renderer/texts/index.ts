import { dictionary } from "@harness/protocol";
import { en } from "./en.js";
import { ru } from "./ru.js";

/** Все надписи окна (P7-03). Читать в момент показа: `tr.chat.send`, а не при загрузке модуля. */
export const tr = dictionary(ru, en);
