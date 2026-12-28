import { both, inLang, isLocalHost, say } from "@harness/protocol";

/** Ошибка, которую можно показать модели и человеку как есть. */
export class BrowserError extends Error {
  override readonly name = "BrowserError";
}

const NET: [RegExp, string][] = [
  [
    /NAME_NOT_RESOLVED|NAME_RESOLUTION/,
    both("такого сайта нет: адрес не найден", "no such website: the address was not found"),
  ],
  [/INTERNET_DISCONNECTED|NETWORK_CHANGED/, both("нет подключения к интернету", "no internet connection")],
  [
    /CERT_|SSL_/,
    both(
      "у сайта неверный сертификат, открывать его небезопасно",
      "the website has an invalid certificate, opening it is not safe",
    ),
  ],
  [
    /TOO_MANY_REDIRECTS/,
    both("сайт бесконечно перенаправляет сам на себя", "the website keeps redirecting to itself"),
  ],
  [/BLOCKED_BY/, both("адрес закрыт правилами", "the address is blocked by the rules")],
  [/TIMED_OUT/, both("сайт не ответил", "the website did not respond")],
  [
    /CONNECTION|TUNNEL|EMPTY_RESPONSE|ADDRESS/,
    both("не удалось соединиться с сайтом", "could not connect to the website"),
  ],
];

/** `net::ERR_…` → по-русски; код остаётся в скобках. */
export function netError(code: string): string {
  const text = NET.find(([re]) => re.test(code))?.[1];
  return text
    ? `${inLang(text)} (${code})`
    : say(`страница не открылась (${code})`, `the page did not open (${code})`);
}

/** Адрес для чтения: буквы вместо `%D0%BA`. Пробел и скобки остаются кодом, чтобы не рвать ссылку. */
export function readableUrl(url: string): string {
  try {
    return decodeURI(url).replace(
      /[\s()<>"]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
    );
  } catch {
    return url;
  }
}

/** Локальный узел адреса — его нужно открыть вкладке явно; у обычного сайта пусто (P5-04). */
export function localPart(url: string): string[] {
  const u = new URL(url);
  return isLocalHost(u.hostname) ? [u.host] : [];
}

/** Адрес, который можно открыть: без схемы — https, логин и пароль в адресе запрещены. */
export function pageUrl(input: string): string {
  const raw = input.trim();
  const url = URL.parse(
    /^[a-z][a-z\d+.-]*:/i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`,
  );
  if (!url || !raw)
    throw new BrowserError(
      say(
        `Это не адрес страницы: ${raw.slice(0, 200) || "(пусто)"}`,
        `This is not a page address: ${raw.slice(0, 200) || "(empty)"}`,
      ),
    );
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new BrowserError(
      say(
        `Открываются только адреса http и https, а это ${url.protocol}`,
        `Only http and https addresses can be opened, and this one is ${url.protocol}`,
      ),
    );
  if (url.username || url.password)
    throw new BrowserError(
      say(
        "Адрес с логином или паролем внутри не открываю",
        "I do not open addresses with a login or a password inside",
      ),
    );
  return url.href;
}
