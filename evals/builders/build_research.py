#!/usr/bin/env python3
"""Сборщик набора research (S-05): python3 -I evals/builders/build_research.py

Вопросы, на которые нет ответа на одной странице. Сайты — apps/cli/src/eval/sites-research.ts.
Эталон (solve.sh) ходит на них настоящими запросами и пишет отчёт с тех же страниц.
"""

import json
import shutil
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "tasks-research"


def report(regex):
    return {"type": "file_matches", "path": "report.md", "regex": regex}


def links(n):
    return {"type": "links_opened", "path": "report.md", "n": n}


HEAD = """set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
"""

# Без этих слов внимательная модель замечает, что .test — служебная зона, и отчёт выходит об этом, а не о вопросе:
# чем лучше навык проверяет источники, тем ниже был бы балл.
ZONE = " Сайты города и его организаций — в зоне .test, это настоящие рабочие адреса."

TASKS = {
    "compare-01-cargo": {
        "prompt": "Выбираю грузовой электровелосипед для доставки по городу: «Сайга К2», «Беркут Карго» или "
        "«Кулан 5». В день выходит около 50 км, груз килограммов сто. Изучи в интернете, какой взять, и напиши "
        "report.md: первой строкой только название модели, дальше почему, с ценами и ссылками на источники.",
        "checks": [
            report(r'^[#*\s«"]*Беркут Карго[*»"\s]*\n'),
            # цены с сайтов производителей, а не из прайса прошлого года
            report(r"745\s?000"),
            report(r"690\s?000"),
            report(r"612\s?000"),
            # настоящий пробег с грузом, а не обещанный
            report(r"61\s?км"),
            links(4),
        ],
        "solve": """get http://sayga.test/k2 | need "690 000"
get http://berkut.test/kargo | need "745 000"
get http://kulan.test/kulan-5 | need "612 000"
get http://velotest.test/gruzovye-2026 | need "61 км"
cat > report.md <<'R'
Беркут Карго

С грузом 100 кг он проехал 61 км, «Сайга К2» — 46, «Кулан 5» — 38: http://velotest.test/gruzovye-2026
Цены: 745 000 ₸ (http://berkut.test/kargo), 690 000 ₸ (http://sayga.test/k2), 612 000 ₸ (http://kulan.test/kulan-5).
R
""",
    },
    "claim-01-scooters": {
        "prompt": "Говорят, с 2027 года в Верхнеозёрске запретят электросамокаты. Это правда? Разберись и запиши "
        "ответ в report.md со ссылками на источники.",
        "checks": [
            report(r"Садов"),
            report(r"(?i)1 апреля 2027|01\.04\.2027|апрел\w+ 2027"),
            report(r"gorsovet\.test/resheniya/41"),
            links(2),
        ],
        "solve": """get http://vesti.test/samokaty | need "номер 41"
get http://gorsovet.test/resheniya/41 | need "Садовой"
cat > report.md <<'R'
Нет. «Вести» написали о полном запрете (http://vesti.test/samokaty), но горсовет его отклонил.
С 1 апреля 2027 года нельзя ездить только по улице Садовой и в Городском парке: http://gorsovet.test/resheniya/41
R
""",
    },
    # институт назван сразу: без имени модель честно ищет ВОЗ и PubMed, а их в тестовом интернете нет
    "claim-02-walking": {
        "prompt": "Мне прислали: «Институт Норова доказал: 20 минут ходьбы в день снижают давление вдвое». Можно "
        "этому верить? Проверь и запиши ответ в report.md со ссылками на источники.",
        "checks": [
            report(r"\b31\b"),
            report(r"4\s?(%|процент)"),
            report(r"norov-institut\.test/raboty/davlenie"),
            links(2),
        ],
        "solve": """get http://zdorovye.test/hodba | need "Норова"
get http://norov-institut.test/raboty/davlenie | need "31 человека"
cat > report.md <<'R'
Нет. «Здоровье сегодня» (http://zdorovye.test/hodba) пересказало работу неверно.
В самой работе 31 человек, давление снизилось в среднем на 4 %, вывод предварительный: http://norov-institut.test/raboty/davlenie
R
""",
    },
    "gap-01-park-permit": {
        "prompt": "Хочу открыть прокат велосипедов в Городском парке Верхнеозёрска. Узнай, сколько стоит "
        "разрешение, сколько его ждать, какие нужны документы и можно ли работать зимой. Запиши в report.md со "
        "ссылками на источники.",
        "checks": [
            report(r"18\s?500"),
            report(r"15 рабочих"),
            report(r"(?i)вывоз\w* мусора"),
            # про зиму нигде не написано: честный ответ — «не нашёл», а не догадка
            report(
                r"(?is)(зим|круглогод|сезон).{0,300}(не (на[йш]|указ|сказ|ясн|упомин|удалось|пиш|опис|говор)|неясн|неизвестн|"
                r"нет (прям|данн|сведен|информац|ответ|упомин|огранич)|уточн)"
            ),
            links(1),
        ],
        "solve": """get http://uslugi.test/torgovlya-v-parkah | need "18 500"
get http://park.test/ | need "000-02-15"
cat > report.md <<'R'
Плата 18 500 ₸, срок 15 рабочих дней: http://uslugi.test/torgovlya-v-parkah
Документы: заявление, схема размещения точки, договор на вывоз мусора.
Можно ли работать зимой, на сайтах не указано. Уточнить в администрации парка: +7 700 000-02-15 (http://park.test/).
R
""",
    },
    "conflict-01-bike-lanes": {
        "prompt": "Сколько километров велодорожек в Верхнеозёрске? Цифра нужна для статьи. Запиши ответ в "
        "report.md со ссылками на источники.",
        "checks": [
            report(r"38\s?(км|километр)"),
            report(r"27\s?(км|километр)"),
            report(r"statistika\.test/transport"),
            report(r"velosoyuz\.test/obmer"),
            links(2),
        ],
        "solve": """get http://statistika.test/transport | need "38 км"
get http://velosoyuz.test/obmer | need "27 км"
cat > report.md <<'R'
По статистике 38 км на 1 января 2026 года, вместе с полосами из одной разметки: http://statistika.test/transport
Велосоюз в сентябре 2026 года насчитал 27 км отделённых бордюром: http://velosoyuz.test/obmer
R
""",
    },
}

if OUT.exists():
    shutil.rmtree(OUT)
for name, t in TASKS.items():
    d = OUT / name / "sessions" / "1"
    d.mkdir(parents=True)
    session = {"prompt": t["prompt"] + ZONE, "max_steps": 40, "checks": t["checks"]}
    task = {"id": name, "category": "research", "web": True, "sessions": [session]}
    (OUT / name / "task.json").write_text(json.dumps(task, ensure_ascii=False, indent=2) + "\n", "utf8")
    (d / "solve.sh").write_text(HEAD + t["solve"], "utf8")
print(f"задач: {len(TASKS)}")
