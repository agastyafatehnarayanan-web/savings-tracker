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
- **A code** keeps your fund the same on your phone, your computer and anything else you type it on.

The weekly amount, the day, your starting amount and the target are all in **Settings**.

## Opening it

Its web address is **https://agastyafatehnarayanan-web.github.io/savings-tracker/**. GitHub Pages
puts it there, and anything pushed to `main` shows up a minute or two later. On a free GitHub
account the repository has to stay public for that. It shows people the code, never your figures.

There is nothing to install or build, so `index.html` also opens straight from a folder.

### On your phone's home screen

- **iPhone:** open the address in Safari, then Share → Add to Home Screen. Log in from the new
  icon, because on an iPhone it keeps its own figures, apart from Safari's. A code joins the two.
- **Android:** open it in Chrome, then ⋮ → Add to home screen. It shows the same figures as Chrome.

It opens with no internet once it has been opened from there before.

## Logging in

Type your initials, 1 to 4 letters. The page remembers them, so you stay logged in until you
choose **Log out**. They keep people's money apart on a shared phone, but they are **not a
password**: anyone holding the phone can log in with them.

## The same figures on every device

Anyone could guess initials, so another device needs a code as well, once:

1. Log in on the device that has your figures. In **Memory**, choose **Make a code**.
2. On the other phone or computer, choose **I have a code** and type it in.

From then on they keep each other up to date. With no internet both still work, and they catch up
afterwards. If the same line was changed on both, the later change counts. Keep a note of the code
somewhere safe: it brings your figures back if you lose your phone, and anyone who has it can see
and change them. **Turn off** in Memory ends it, and the figures stay on each device.

This needs an online memory, which is a free Google database that belongs to whoever runs the
site. Until it is set up the page does not offer codes. To set it up, once:

1. At [console.firebase.google.com](https://console.firebase.google.com), signed in with a Google
   account, create a project. It needs no Google Analytics and no bank card. Leave it on the free
   plan, which cannot run up a bill. If a day's free amount is ever used up, every device keeps
   saving by itself and they catch up the next day.
2. In that project, open **Firestore** and create a database: Standard edition, the ID it
   suggests, a place near you, production mode.
3. On its **Rules** tab, replace everything with what is in [`firestore.rules`](firestore.rules),
   and publish.
4. Put the project's ID between the quotes after `PROJECT` at the top of `js/sync.js`.

## Where the figures are kept

Never in this repository.

| Where the page is opened | Where the figures are saved |
|---|---|
| Your phone's home screen | On that phone. They stay when you close it. Deleting the icon can delete them. |
| A browser, or the file on your computer | In that one browser. Clearing its data clears them, and Safari can clear them after a week without a visit. |
| Anywhere, once your fund has a code | On each of your devices, and in the online memory. They are scrambled before they leave the device, and only your code unscrambles them. |
| As a page on claude.ai | In your Claude account, so your phone and computer show the same figures. Only you can see them. This page cannot use a code. |

To move figures by hand, or keep a backup, use **Memory → Copy my figures**, send yourself the
text, and choose **Paste figures** on the other one.

**Copy for a spreadsheet** copies the whole history, ready to paste into Excel or Google Sheets.

## The files

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page and how it looks |
| `js/fund.js` | The sums: Tuesdays, money, weeks |
| `js/store.js` | Logging in, saving and loading |
| `js/sync.js` | Codes, scrambling, and keeping devices the same |
| `firestore.rules` | What the online memory allows: reading or saving one box by its exact name, and nothing else |
| `js/app.js` | Typing, changing, undoing and drawing the dial |
| `manifest.json`, `icons/` | The name and icon on a phone's home screen |
| `sw.js` | Opens the page with no internet. A new file the page needs must be added to its list |
| `test/` | Checks on the sums, copies and codes, and that the page and scripts fit together. Run them with `node --test` |

The starting £50 and Tuesday are set at the top of `js/fund.js`, under `DEFAULTS`.
