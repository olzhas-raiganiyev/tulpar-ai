"""Скидки постоянным гостям. Правила — в SPEC.md."""


def discount(total, visits):
    if visits >= 10:
        return round(total * 0.9)
    return total


def page(items, number, size=20):
    """Страница списка гостей, номера с единицы."""
    start = (number - 1) * size
    return items[start : start + size]
