v1.3.5 — cover search understands every script

Title/artist comparison for cover lookup kept only Latin, Cyrillic,
digits and a hand-picked list of Asian ranges (hangul, kana, CJK).
Greek, Arabic, Hebrew, Thai, Hindi, Vietnamese, Polish, Turkish,
Czech and others normalized to mush or empty strings, so covers for
such tracks were never found (diacritics were also cut mid-word:
"małżeństwo" -> "ma e stwo").

The comparison now keeps letters, digits and combining marks of ALL
scripts (Unicode property classes). Plain Latin/Cyrillic behavior is
unchanged. Also synced the bundled daemon copy.
