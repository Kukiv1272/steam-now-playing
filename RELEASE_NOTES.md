v1.3.4 — covers for messy YouTube Music titles

YouTube Music often names tracks awkwardly: "Artist - Track (album 2026)",
"Original / Cover - (cover)". The cover search used the raw title, so
nothing matched and the showcase kept showing the PREVIOUS track's card.

Cover lookup now runs on cleaned title variants: bracket annotations
((cover), (feat...)) are stripped, a duplicated artist prefix is removed,
and "X / Y" is tried as two separate names. Plain titles are unchanged.
Verified live: "MellSher - Татухи (БАР-2, альбом 2026)" now finds its
Yandex Music cover.

Also synced the bundled daemon copy (scripts/plugin-showcase.js).
