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
- **Memory** is where you log in and out. Your initials are your login, and everyone who logs in
  has a fund of their own.

The weekly amount, the day, your starting amount and the target are all in **Settings**.

## Opening it

Its web address is **https://agastyafatehnarayanan-web.github.io/savings-tracker/**. It works once
GitHub Pages is turned on: **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
On a free GitHub account the repository has to be public first. That shows people the code, never
your figures. From then on, anything pushed to `main` shows up there a minute or two later.

There is nothing to install or build, so `index.html` also opens straight from a folder.

### On your phone's home screen

- **iPhone:** open the address in Safari, then Share → Add to Home Screen. Log in from the new
  icon, because on an iPhone it keeps its own figures, apart from Safari's.
- **Android:** open it in Chrome, then ⋮ → Add to home screen. It shows the same figures as Chrome.

It opens with no internet once it has been opened from there before.

## Logging in

Type your initials, 1 to 4 letters. The page remembers them, so you stay logged in until you
choose **Log out**. They keep people's money apart on a shared phone, but they are **not a
password**: anyone holding the phone can log in with them.

## Where the figures are kept

Never in this repository, and never on a server that other people can reach.

| Where the page is opened | Where the figures are saved |
|---|---|
| Your phone's home screen | On that phone. They stay when you close it. Deleting the icon can delete them. |
| A browser, or the file on your computer | In that one browser. Clearing its data clears them, and Safari can clear them after a week without a visit. |
| As a page on claude.ai | In your Claude account, so your phone and computer show the same figures. Only you can see them. |

Logging in with the same initials on another phone does not bring your figures with you. To move
them, use **Memory → Copy my figures**, send yourself the text, and choose **Paste figures** on
the other one. The same copy works as a backup.

**Copy for a spreadsheet** copies the whole history, ready to paste into Excel or Google Sheets.

## The files

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page and how it looks |
| `js/fund.js` | The sums: Tuesdays, money, weeks |
| `js/store.js` | Logging in, saving and loading |
| `js/app.js` | Typing, changing, undoing and drawing the dial |
| `manifest.json`, `icons/` | The name and icon on a phone's home screen |
| `sw.js` | Opens the page with no internet. A new file the page needs must be added to its list |
| `test/fund.test.js` | Checks on the sums and copies. Run them with `node --test` |

The starting £50 and Tuesday are set at the top of `js/fund.js`, under `DEFAULTS`.
