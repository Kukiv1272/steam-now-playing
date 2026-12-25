v1.3.6 — vertical showcase no longer collapses

With SHOWCASE_STRETCH=vertical the card was uploaded with fake dimensions
(1x999999) so Steam would "stretch it to full height". In practice Steam
fits the image to the slot height and derives the width from the declared
aspect ratio: 506px * 1/999999 ~= 0px, so the showcase slot rendered empty
(the profile HTML literally said max-width: 0px).

The vertical card (630x1200) is now uploaded with its real dimensions and
shows in full. Verified live against a profile: the slot now serves the
complete card (cover on top, title/artist/album below).

Also synced the bundled daemon copy (scripts/plugin-showcase.js).
