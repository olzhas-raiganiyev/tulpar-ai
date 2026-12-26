"""Скидки постоянным гостям. Правила — в SPEC.md."""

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
