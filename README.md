# Watch fund

A small website that tracks spending and savings for watches.

- **£50 goes in every Tuesday by itself**, starting Tuesday 29 December 2026. It is worked
  out from the calendar, so it is right even if the page has been shut for weeks.
- **Type what you spend** and it comes off. You see what will be left before you press the button.
- **Extra savings**, such as birthday money, go in with "I saved".
- The pointer on the dial is today, and the blue arc is the wait until the next £50.
- **History** shows every line. Tap one to change or delete it. A Tuesday when less came in,
  or nothing, can be changed the same way.
- **Week by week** shows what you spent and what you kept.
- **Saving for** takes the price of one watch and tells you which Tuesday you can buy it.

The weekly amount, the day, your starting amount and the target are all in **Settings**.

## Opening it

There is nothing to install or build. Open `index.html` in a browser.

To put it online with GitHub Pages: **Settings → Pages → Deploy from a branch → main → / (root)**.
On a free GitHub account this only works while the repository is public. That shows people the
code, never your figures.

## Where the figures are kept

Never in this repository.

| Where the page is opened | Where the figures are saved |
|---|---|
| GitHub Pages, or the file on your computer | In that one browser. Another device will not show them, clearing the browser's data clears them, and Safari can clear them after seven days without a visit. |
| As a page on claude.ai | In your Claude account, so your phone and computer show the same figures. Only you can see them. |

**Copy for a spreadsheet** copies the whole history, ready to paste into Excel or Google Sheets.

## The files

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page and how it looks |
| `js/fund.js` | The sums: Tuesdays, money, weeks |
| `js/store.js` | Saving and loading |
| `js/app.js` | Typing, changing, undoing and drawing the dial |
| `test/fund.test.js` | Checks on the sums. Run them with `node --test` |

The starting £50 and Tuesday are set at the top of `js/fund.js`, under `DEFAULTS`.
