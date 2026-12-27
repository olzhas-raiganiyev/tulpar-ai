import { expect, it } from "vitest";
import { personExample } from "./person.js";

it("пример обращения собирается из имени и «ты» или «вы»", () => {
  expect(personExample({ name: " Капитан ", form: "formal" })).toBe("Капитан, посмотрите, что получилось.");
  expect(personExample({ form: "informal" })).toBe("Посмотри, что получилось.");
  expect(personExample({ name: "Оля" })).toBe("Оля, вот что получилось.");
  expect(personExample({ name: " " })).toBe("Вот что получилось.");
});
