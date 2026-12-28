"""Язык ответов (P7-05): приложение называет его в HARNESS_LANG, без неё — русский."""
import os

ENGLISH = os.environ.get("HARNESS_LANG", "ru") != "ru"


def say(ru, en):
    return en if ENGLISH else ru
