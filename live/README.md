# Class questions

Live polls and games for any course. Students answer on their phones, results appear on your screen, and every answer can be downloaded as a CSV.

| Page | Address |
|---|---|
| You | `https://USERNAME.github.io/classroom/live/host.html` |
| Students in EC4501 | `https://USERNAME.github.io/classroom/live/?r=EC4501` |
| Students in ECA5310 | `https://USERNAME.github.io/classroom/live/?r=ECA5310` |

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

### Question sets

On the Questions page click New question set, then write questions or add copies of saved ones. When you start it, each student works through it alone and you see how many have answered each question. Answers are saved at every step. After you close the set, students see their own score and you go through the results question by question.

A set can stay open after class, for example as homework: leave it running and close it later. While it is open you cannot start anything else in that course.

### Bandit games

Each student plays alone and sees only the points of the machines they try. The 4th try of a machine pays every student the same, so luck is equal, and each phone shuffles the letters, so neighbours cannot copy. When you close the game you see everyone's scores next to UCB, Thompson sampling and always playing the best so far. "Reveal the machines" then shows, on your screen and on phones, what each machine pays.

On the Questions page you can change the machines and the number of tries, or draw another sequence. With "Independent draws" you can set each machine's first tries by hand. The rest are independent draws, except that the last two tries bring the average back to its true value. The payoffs have to be on the phones, scrambled, so a determined student could find them. Do not use the game for marks.

## Question types

| Type | Use it for |
|---|---|
| Poll | One or several choices, with an optional correct answer |
| Number | Guesses, bids, estimates. The winner can be closest to a fraction of the average or to a correct number |
| Short answer | Up to 300 characters. You can hide answers on the screen |
| Question set | Up to 12 polls, numbers and short answers that students complete one by one at their own pace |
| Bandit game | Students play 2 to 6 machines with hidden payouts. Everyone gets the same fixed sequence |
| Two-player game | Any payoff table up to 4 actions each, repeated or one-shot, same or new opponents |

## What is stored

No names, emails or student numbers. Each phone gets a random id and a made-up name such as "Mango 527" or "Red Panda 162", and keeps them between classes until the browser's data is cleared. One phone counts as one student, but someone who clears their browser can answer twice.

Answers to the "Short answer" type are free text, so ask students not to write their names.

## Changing things

- After changing any file, put a new version in both `version.json` and `js/fresh.js`. Phones and browsers then fetch the new files by themselves.
- Starter questions for a course: add a file to `packs/` and list it in `packs/index.json`. These files are public, so leave out correct answers and add them on the Questions page.
- A second instructor: add their email to the list in the Firebase rules, for example `['a@gmail.com', 'b@gmail.com']`.
- `js/engine.js` holds the scoring, `js/store.js` the database, `js/charts.js` the charts.

Uses the Atkinson Hyperlegible Next font (SIL Open Font License) and qrcode-generator by Kazuhiko Arase (MIT License).
