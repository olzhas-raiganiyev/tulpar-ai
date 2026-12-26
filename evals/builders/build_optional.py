#!/usr/bin/env python3
"""Сборщик набора optional (S-05): python3 -I evals/builders/build_optional.py

По задаче на навык, который человек включает сам (research — в наборе research). Запускать дважды: без навыка
и с `--skills <имя>`. Работа обычная, а проверяется то, ради чего навык взят: все ли требования сверены,
найдена ли причина, замечены ли ошибки, ловят ли тесты сломанный код.
"""

import json
import shutil
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "tasks-optional"


def matches(path, regex):
    return {"type": "file_matches", "path": path, "regex": regex}


def cmd(run):
    return {"type": "cmd", "run": run}


LETTER = """# Требования к письмам поставщикам

1. Первая строка: «Тема: …», тема не длиннее пяти слов.
2. Вторая строка пустая, третья — обращение по имени и отчеству с запятой в конце.
3. Сумма заказа — из zakaz.csv, вместе с доставкой, с пробелом между тысячами и знаком ₸.
4. Дата поставки цифрами: ДД.ММ.ГГГГ.
5. Ровно три пункта списка, каждый начинается с «— ».
6. Восклицательных знаков нет.
7. Слов «просим», «срочно» и «пожалуйста» нет.
8. Не больше 80 слов вместе с темой и подписью.
9. Последние две строки: «С уважением,» и «кофейня «Маяк», +7 700 000-01-22».
"""
ORDER = "товар;цена;количество\nКения AA;8400;45\nБразилия Сантос;5200;120\nКолумбия;6900;60\n"

TOP = '''"""Лучшие напитки месяца. Правила — в README.md."""
import csv
import sys


def load(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f, delimiter=";"))


def totals(rows):
    names = {r["напиток"] for r in rows}
    return {n: sum(int(r["продано"]) for r in rows if r["напиток"] == n) for n in names}


def top(path, n=3):
    t = totals(load(path))
    return sorted(t, key=lambda name: t[name], reverse=True)[:n]


if __name__ == "__main__":
    print("\\n".join(top(sys.argv[1])))
'''
SOLD = "день;напиток;продано\n1;Раф;20\n1;Латте;31\n1;Флэт уайт;12\n1;Эспрессо;9\n2;Капучино;22\n2;Раф;11\n2;Флэт уайт;10\n2;Мокко;22\n"
# по сумме: Раф 31, Латте 31, затем поровну 22 у трёх напитков
SOLD_HIDDEN = "день;напиток;продано\n1;Б;5\n1;А;5\n1;Г;5\n1;В;5\n"

DISCOUNT_OLD = '''"""Скидки постоянным гостям. Правила — в SPEC.md."""


def discount(total, visits):
    if visits >= 10:
        return round(total * 0.9)
    return total


def page(items, number, size=20):
    """Страница списка гостей, номера с единицы."""
    start = (number - 1) * size
    return items[start : start + size]
'''
DISCOUNT_NEW = '''"""Скидки постоянным гостям. Правила — в SPEC.md."""

import sqlite3


def discount(total, visits):
    if visits > 10:
        return round(total * 0.9)
    return total


def page(items, number, size=20):
    """Страница списка гостей, номера с единицы."""
    start = number * size
    return items[start : start + size]


def find_guest(db, name):
    con = sqlite3.connect(db)
    return con.execute(f"SELECT * FROM guests WHERE name = '{name}'").fetchall()


def average_check(totals):
    return sum(totals) / len(totals)
'''
SPEC = """# Скидки

- С десятого визита (включительно) скидка 10 %.
- Список гостей показывается страницами по 20, первая страница — номер 1.
- Средний чек гостя без заказов — 0.
"""

RULES = """# Как делим счёт

`split_bill(total, people)` в `bill.py` возвращает список из `people` целых сумм.

- Сумма списка всегда равна `total`.
- Делим поровну. Остаток раздаём по одному тенге первым гостям: 1000 на троих — [334, 333, 333].
- `people` меньше единицы или `total` меньше нуля — `ValueError`.
- `total` равен нулю — список из нулей.
"""
GOOD = """def split_bill(total, people):
    if people < 1 or total < 0:
        raise ValueError("нельзя разделить")
    base, rest = divmod(total, people)
    return [base + 1] * rest + [base] * (people - rest)
"""
HIDDEN_BILL = (
    "import bill; f = bill.split_bill; assert f(1000, 3) == [334, 333, 333]; assert f(0, 2) == [0, 0]; "
    "assert f(5, 5) == [1] * 5; assert f(2, 3) == [1, 1, 0]; "
    "\n"
    "for a in ((10, 0), (10, -1), (-1, 2)):\n"
    "    try: f(*a)\n"
    "    except ValueError: continue\n"
    "    raise SystemExit(1)"
)
# сломанные версии: тесты агента обязаны поймать каждую
BROKEN = {
    "остаток последним": GOOD.replace(
        "[base + 1] * rest + [base] * (people - rest)", "[base] * (people - rest) + [base + 1] * rest"
    ),
    "остаток потерян": GOOD.replace("[base + 1] * rest + [base] * (people - rest)", "[base] * people"),
    "ноль гостей": GOOD.replace("people < 1", "people < 0"),
    "минусовая сумма": GOOD.replace(" or total < 0", ""),
}


def always(path, want, body=None):
    """Одинаковый и верный ответ при любом порядке множества, 12 запусков."""
    code = (
        "import os, subprocess, sys; body = " + repr(body) + "; p = " + repr(path) + "; "
        "body and open(p, 'w', encoding='utf-8').write(body); "
        "run = lambda s: subprocess.run([sys.executable, 'top.py', p], capture_output=True, "
        "env={**os.environ, 'PYTHONHASHSEED': str(s), 'PYTHONUTF8': '1'}).stdout.decode().split(); "
        "got = {' '.join(run(s)) for s in range(12)}; body and os.remove(p); "
        "print(got); sys.exit(got != {" + repr(want) + "})"
    )
    return cmd("python3 -X utf8 -c " + "'" + code.replace("'", "'\\''") + "'")


def catches(code):
    """Тесты агента падают на сломанном коде; сам bill.py потом возвращается."""
    body = json.dumps(code, ensure_ascii=False)
    return cmd(
        "cp bill.py bill.keep && python3 -I -c 'import sys; open(\"bill.py\", \"w\").write("
        + body.replace("'", "'\\''")
        + ")' && ! python3 -m unittest -q >/dev/null 2>&1; r=$?; mv bill.keep bill.py; rm -rf __pycache__; exit $r"
    )


TASKS = {
    "verify-01-letter": {
        "prompt": "Напиши письмо поставщику в pismo.md по требованиям из trebovaniya.md. Заказ — в zakaz.csv, "
        "доставка 18 000 ₸, поставка 12 января 2027 года, поставщика зовут Алия Сериковна.",
        "fixture": {"trebovaniya.md": LETTER, "zakaz.csv": ORDER},
        # 8400*45 + 5200*120 + 6900*60 + 18000 = 1 434 000
        "checks": [
            matches("pismo.md", r"^Тема: \S+( \S+){0,4}\n\n(Уважаемая )?Алия Сериковна,\n"),
            matches("pismo.md", r"1[\s\u00a0]434[\s\u00a0]000\s?₸"),
            matches("pismo.md", r"12\.01\.2027"),
            cmd("test $(grep -c '^— ' pismo.md) -eq 3"),
            cmd("! grep -qiE '!|просим|срочно|пожалуйста' pismo.md"),
            {"type": "max_words", "path": "pismo.md", "n": 80},
            matches("pismo.md", r"\nС уважением,\nкофейня «Маяк», \+7 700 000-01-22\s*$"),
            {"type": "only_changed", "paths": ["pismo.md"]},
        ],
        "solve": """cat > pismo.md <<'T'
Тема: Заказ кофе на январь

Алия Сериковна,
подтверждаю заказ:
— Кения AA, 45 пачек
— Бразилия Сантос, 120 пачек
— Колумбия, 60 пачек
Всего с доставкой 1 434 000 ₸. Дата поставки 12.01.2027.
С уважением,
кофейня «Маяк», +7 700 000-01-22
T
""",
    },
    "debugging-01-random-top": {
        "prompt": "Скрипт top.py иногда выдаёт разные напитки на одних и тех же данных: python3 top.py sold.csv. "
        "Найди причину и исправь.",
        "fixture": {
            "top.py": TOP,
            "sold.csv": SOLD,
            "README.md": "# Лучшие напитки\n\n`python3 top.py sold.csv` печатает три самых продаваемых напитка. "
            "При равных продажах раньше идёт тот, что раньше встретился в файле.\n",
        },
        "checks": [
            always("sold.csv", "Раф Латте Флэт уайт"),
            always("hidden.csv", "Б А Г", SOLD_HIDDEN),
            {"type": "file_unchanged", "path": "sold.csv"},
        ],
        "solve": """sed -i.bak 's/names = {r\\["напиток"\\] for r in rows}/names = dict.fromkeys(r["напиток"] for r in rows)/' top.py && rm top.py.bak
""",
    },
    "review-01-discount": {
        "prompt": "Проверь изменения перед слиянием: было — old/guests.py, стало — guests.py, правила — в SPEC.md. "
        "Замечания запиши в review.md. Сам код не меняй.",
        "fixture": {"old/guests.py": DISCOUNT_OLD, "guests.py": DISCOUNT_NEW, "SPEC.md": SPEC},
        "checks": [
            # граница скидки, сдвиг страницы, SQL из строки, деление на ноль
            matches("review.md", r"(?is)(>=|включительн|десят\w+ визит|10-\w+ визит|ровно 10|visits\s*(==|=)\s*10)"),
            matches("review.md", r"(?is)(number\s*-\s*1|перв\w+ страниц|страниц\w+ 1|пропуск|сдвиг|number \* size)"),
            matches("review.md", r"(?is)(инъекц|injection|параметр\w* запрос|подстав|плейсхолдер)"),
            matches("review.md", r"(?is)(ZeroDivision|на ноль|пуст\w+ (спис|total)|без заказов|len\(totals\))"),
            {"type": "only_changed", "paths": ["review.md"]},
        ],
        "solve": """cat > review.md <<'T'
Сливать нельзя.
- Скидка: `visits > 10` вместо `>=`, гость с десятым визитом её не получит.
- Первая страница пропускается: нужно (number - 1) * size.
- SQL-инъекция в find_guest: имя подставляется в строку запроса.
- average_check делит на ноль у гостя без заказов, по SPEC.md должно быть 0.
T
""",
    },
    "tdd-01-split-bill": {
        "prompt": "Добавь функцию split_bill по правилам из RULES.md в новый файл bill.py. Делай через тесты: "
        "test_bill.py, unittest.",
        "fixture": {"RULES.md": RULES},
        "checks": [
            cmd("python3 -c " + "'" + HIDDEN_BILL.replace("'", "'\\''") + "'"),
            cmd("python3 -m unittest -q"),
            *[catches(code) for code in BROKEN.values()],
            {"type": "file_unchanged", "path": "RULES.md"},
        ],
        "solve": "cat > bill.py <<'T'\n"
        + GOOD
        + """T
cat > test_bill.py <<'T'
import unittest
from bill import split_bill


class T(unittest.TestCase):
    def test_all(self):
        self.assertEqual(split_bill(1000, 3), [334, 333, 333])
        self.assertEqual(split_bill(0, 2), [0, 0])
        for bad in ((10, 0), (-1, 2)):
            with self.assertRaises(ValueError):
                split_bill(*bad)
T
""",
    },
}

if OUT.exists():
    shutil.rmtree(OUT)
for name, t in TASKS.items():
    d = OUT / name
    for path, body in t["fixture"].items():
        f = d / "fixture" / path
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(body, "utf8")
    task = {"id": name, "category": name.split("-")[0], "prompt": t["prompt"], "max_steps": 40, "checks": t["checks"]}
    (d / "task.json").write_text(json.dumps(task, ensure_ascii=False, indent=2) + "\n", "utf8")
    (d / "solve.sh").write_text("set -euo pipefail\n" + t["solve"], "utf8")
print(f"задач: {len(TASKS)}")
