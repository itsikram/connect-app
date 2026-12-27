# Connect BD Online logo

A "C" for Connect, with an online-status dot sitting in its opening. See `overview.png`.

| Use | File (in `svg/`, same names in `png/`) |
| --- | --- |
| Website header, documents, light backgrounds | `logo-horizontal-color` |
| Dark backgrounds | `logo-horizontal-on-dark` |
| Narrow or square spaces, splash screens | `logo-stacked-color`, `logo-stacked-on-dark` |
| Profile picture, small spaces | `symbol-color`, `symbol-on-dark` |
| One-colour print, stamps, watermarks | `*-black`, `*-white` |
| App stores (they round the corners) | `app-icon-square` |
| Favicon, web | `app-icon-rounded` |

Colours, all from `src/theme/colors.ts`: symbol `#075F78`, dot `#12C8EA`, name `#062D3B`,
"BD ONLINE" `#057A97`. Icon background: `#0790B0` to `#062D3B`, dot `#58D8F0`.

- Keep empty space around the logo at least as wide as half the dot.
- Below about 120 px wide, use the symbol alone.
- The lettering is Figtree Bold (SIL Open Font License), already converted to outlines, so no font is needed.

The app still uses the earlier logo (`assets/`, `src/components/AnimatedLogo.tsx`).
