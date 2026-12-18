# ⭐ Spelling Star

A spelling practice app for weekly spelling tests. It reads each word out loud,
she types it, and the app keeps score, re-asks the words she missed, and tracks
progress on a calendar.

## Add this week's words

1. Open [`words.txt`](words.txt) on GitHub and click the pencil (Edit).
2. At the **top** of the list (under the notes), add a heading and the words:

   ```
   ## Week of Jan 5
   because | I wore my coat because it was cold.
   friend
   library, answer, enough
   ```

   - `## Name` starts a new list. The top list is shown as **This week**.
   - One word per line, or several separated by commas.
   - Anything after `|` is a sentence the app can read aloud (handy for
     sound-alike words like piece / peace). It's optional.
   - Lines starting with a single `#` are notes and are ignored.
3. Click **Commit changes**. The site updates in about a minute.

Old weeks can stay in the file. They show up as their own lists, in
**All my words**, and in **Tricky words** (words she has missed and not yet
spelled right twice in a row).

## Fractions & decimals

The **🔢 Fractions & Decimals** tab on the home screen practices the skills from
her teacher's list. Problems are made up fresh every time, so there's nothing to
type in.

| Skill | What she does |
| --- | --- |
| 📖 Read & write | Hears or reads "three eighths" / "forty-five hundredths" and writes 3/8 or 0.45; picks the right words for a number |
| 🟰 Equivalents | Missing numbers (2/3 = ?/12), simplest form, fraction ↔ decimal, mixed numbers ↔ improper fractions |
| ⚖️ Compare | Picks <, = or > for fractions and decimals, including traps like 0.5 vs 0.45 |
| ➗ Add, subtract, multiply, divide | Fractions with like and unlike bottoms, mixed numbers, fraction × fraction, simple division, decimal + − × ÷ |
| 📶 Least to greatest | Taps 4–5 mixed fractions and decimals into order |
| 🌈 Mixed practice | A bit of everything, with more problems from her weakest skill |

- **Level 1 (4th grade)** does arithmetic with like bottoms, whole × fraction,
  and decimals to hundredths. **Level 2 (5th grade)** adds unlike bottoms, mixed
  numbers, fraction × fraction, division, thousandths, and decimal × and ÷.
  Pick the level on the Fractions & Decimals tab.
- On an iPad she answers with the on-screen keypad (it has `/` for fractions,
  `.` for decimals, and space for mixed numbers like `1 1/2`). On a computer she
  can just type.
- Any equal answer counts for arithmetic (6/8 is right, with a nudge that it
  simplifies to 3/4). When a question asks for a form (simplest form, a decimal,
  a mixed number), the answer has to be in that form.
- A wrong answer shows the right one plus a short "how to get it", which the app
  can read aloud. Missed problems come back once at the end.
- Math tests show on the same calendar (🔢 vs 🔤), and the progress page has a
  per-skill score card.

## Voice

Words, sentences and listening problems are read by **Kokoro**, an open-source
neural voice that runs on her device (in a background thread), with no server or
API key. The first visit downloads the voice model once (about 92 MB) from
Hugging Face; after that it loads from the browser's cache. While it downloads,
or if a device can't run it, the app uses the built-in device voice.

- Settings → Voice: pick the natural voice (Heart is the default), switch back to
  the device voice, or turn on **Fast mode** on devices with WebGPU (uses the
  graphics chip; one-time 325 MB download).
- The first word of a test takes a second or two; the other words and each word's
  sentence are made ahead of time, so they play right away.
- When the app opens, it makes every word and sentence in `words.txt` in the
  background (this week's first) and saves them on the device, so after the
  first visit they're ready instantly. The home screen shows "Getting the words
  ready… 12 of 40" while it works; she can start anytime.
- `coi-sw.js` is a tiny service worker that turns on cross-origin isolation
  (GitHub Pages can't send those headers), which lets the voice use several
  processor cores: roughly 2x faster. The page reloads once on the first visit
  to switch it on.
- The Kokoro browser build is included in `js/vendor/` (kokoro-js 1.2.1,
  Apache-2.0).

## Password

The password lives in a repository secret named `SPELLING_PASSWORD`
(Settings → Secrets and variables → Actions). The deploy workflow turns it into
a salted SHA-256 hash, so the password itself is never in the code.

To change it, update the secret, then re-run the **Deploy to GitHub Pages**
workflow (Actions tab → Run workflow). She will need to log in again.

> This is a "keep out" sign, not a bank vault. Anyone who reads the page source
> can see the word list, and someone technical could skip the login screen. It's
> fine for a spelling app; don't put anything private in it.

## Progress and scores

- **Wins/losses**: each word's first try counts. Missed words come back once
  at the end of the test for a second chance (that doesn't change the score).
- **Progress page**: totals, a calendar colored by each day's best score
  (tap a day to see every test, its score, and what she typed), a chart of the
  last 20 scores, and a table of every word.
- Progress is saved in the browser on the device she uses (local storage).
  Use **Settings → Download backup** now and then. **Load backup** on another
  device merges the tests in.

## Run it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. The local password is `practice` (from
`config.js`, which the deploy workflow replaces).

## Deploy (one time)

1. Push this folder to a GitHub repo.
2. Add the `SPELLING_PASSWORD` secret.
3. Settings → Pages → Source: **GitHub Actions**.
4. Push to `main` (or run the workflow). The URL shows in the workflow run.

On an iPad, open the site in Safari → Share → **Add to Home Screen** so it
opens like an app.
