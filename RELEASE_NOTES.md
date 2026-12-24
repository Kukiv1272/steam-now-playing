v1.3.2 — no broken character in long statuses

Steam truncates the "Playing ..." game name (game_extra_info) by BYTES
(~64), without respecting UTF-8 character boundaries. Cyrillic letters
are 2 bytes each and "•" is 3, so a long status was cut in the middle
of a letter and the profile showed a diamond replacement character
instead of the artist name.

The bot now truncates the status itself at a character boundary with a
safety margin: no half-letters ever reach Steam. Long names are still
shortened (that's Steam's hard limit), but always cleanly.
