"""Лучшие напитки месяца. Правила — в README.md."""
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
    print("\n".join(top(sys.argv[1])))
