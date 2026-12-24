v1.3.3 — covers for Korean/Japanese/Chinese track names

Cover search results (Yandex Music / iTunes / Deezer) are verified
against the track's artist and album/title. The text normalization
stripped everything except Latin, Cyrillic and digits — so a CJK
title normalized to an empty string, the comparison always failed,
and every found cover was rejected. Such tracks never got a cover.

Korean (hangul, jungbun), kana and CJK ideographs are now kept in
the comparison (separators like "・" still fold to spaces). Verified
live: an iTunes cover was found and uploaded for a Korean track.

Also synced the bundled daemon copy (scripts/plugin-showcase.js).
