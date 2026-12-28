# Class questions

Live polls and games for any course. Students answer on their phones, results appear on your screen, and every answer can be downloaded as a CSV.

| Page | Address |
|---|---|
| You | `https://USERNAME.github.io/classroom/live/host.html` |
| Students in EC4501 | `https://USERNAME.github.io/classroom/live/?r=EC4501` |

Each course has its own link, which never changes, so you can print it on your slides.

## Set up

### 1. Publish the site (GitHub Desktop)

1. Open GitHub Desktop. If `teaching` is not in the repository list, choose File, Add Local Repository, pick the `teaching` folder, and click "create a repository" when it offers to.
2. In the Changes tab, type a summary such as "Add class questions" and click Commit to main.
3. Click Publish repository (or Push origin if it is already on GitHub). Set Name to `classroom`. This becomes part of the web address, and it can differ from the folder name on your computer. Untick "Keep this code private": free GitHub accounts can only publish sites from public repositories.
4. On github.com, open the repository, then Settings, Pages. Set Source to "Deploy from a branch", Branch to `main` and `/ (root)`, and click Save.
5. After a few minutes open `https://USERNAME.github.io/classroom/live/host.html`. It runs in demo mode until step 3 below.

### 2. Create the database (Firebase)

1. Go to https://console.firebase.google.com and create a project. You can leave Analytics off. Stay on the free Spark plan.
2. On the project overview page click the Web icon (`</>`), give the app any name, and register it. Leave Firebase Hosting unticked. Keep the `firebaseConfig` values it shows.
3. Open Databases & Storage, Firestore, and click Create database. Choose Standard edition if asked, location `asia-southeast1` (Singapore), and production mode. The location cannot be changed later.
4. In Firestore open the Rules tab. Delete what is there, paste in all of `firestore.rules`, replace `you@gmail.com` with your own Google email, and click Publish.
5. Open Security, Authentication, and click Get started. Under Sign-in method enable Google and save.
6. In Authentication, Settings, Authorized domains, add `USERNAME.github.io`.

### 3. Connect the two

1. Open `config.js` in a text editor and fill in the values from step 2.2.
2. In GitHub Desktop commit and push. Wait a few minutes for the site to update.
3. Open `host.html`, sign in with Google, and click "Check the setup". Every line should say Passed.

GitHub or Google may warn you that an API key is public. For a Firebase web app that is expected: the key only names your project, and the rules from step 2.4 protect the data.

## Running a class

- Open `host.html`, pick the course, and press Start next to a question. Press "Close and show results" when you are ready.
- Keep that page open during a game. It is what scores the rounds.
- "Ask again" runs another round of the same question and compares it with the last one.
- An odd student out in a two-player game plays against a copy of another student's move.

## Question types

| Type | Use it for |
|---|---|
| Poll | One or several choices, with an optional correct answer |
| Number | Guesses, bids, estimates. The winner can be closest to a fraction of the average or to a correct number |
| Short answer | Up to 300 characters. You can hide answers on the screen |
| Two-player game | Any payoff table up to 4 actions each, repeated or one-shot, same or new opponents |

## What is stored

No names, emails or student numbers. Each phone gets a random id and a made-up name such as "Brave Koala 81", and keeps them between classes until the browser's data is cleared. One phone counts as one student, but someone who clears their browser can answer twice.

Answers to the "Short answer" type are free text, so ask students not to write their names.

## Changing things

- Starter questions for a course: add a file to `packs/` and list it in `packs/index.json`. These files are public, so leave out correct answers and add them on the Questions page.
- A second instructor: add their email to the list in the Firebase rules, for example `['a@gmail.com', 'b@gmail.com']`.
- `js/engine.js` holds the scoring, `js/store.js` the database, `js/charts.js` the charts.

Uses the Atkinson Hyperlegible Next font (SIL Open Font License) and qrcode-generator by Kazuhiko Arase (MIT License).
