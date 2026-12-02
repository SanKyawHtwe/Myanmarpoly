# 🛕 Myanmar Monopoly

An online Monopoly game with a Myanmar theme, for 2–6 friends. Each player uses their own phone or computer.
Money is in Kyat, and the board uses Myanmar cities and landmarks, from Lashio up to Shwedagon Pagoda.

- **Hosting:** Netlify (or Firebase Hosting). This is a static site with no build step.
- **Real-time sync:** Firebase Realtime Database plus Anonymous Authentication (free Spark plan is enough).

---

## Try it first (no setup)

Leave `js/firebase-config.js` as it is and open the site. It runs in **local test mode**, where rooms
only work between tabs of the same browser. Open two tabs: create a room in one and join it in the other.

To run it on your computer: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.
(Opening `index.html` by double-clicking will not work, because ES modules need a web server.)

---

## Steps to put it online

### 1. Create a Firebase project
1. Go to https://console.firebase.google.com and click **Create a project** (any name, e.g. `myanmar-monopoly`).
2. You can turn Google Analytics off. Click **Create**.

### 2. Turn on Anonymous sign-in
**Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
Players never see a login screen. This step only lets the database know a real browser is connecting.

### 3. Create the Realtime Database
1. **Build → Realtime Database → Create database.**
2. Location: **Singapore (asia-southeast1)** is closest to Myanmar and Thailand.
3. Choose **Start in locked mode**, then **Enable**.
4. Open the **Rules** tab, replace everything with the contents of `database.rules.json`, and click **Publish**.
5. Copy the database URL shown at the top of the Data tab. It looks like
   `https://xxxx-default-rtdb.asia-southeast1.firebasedatabase.app`.

### 4. Register the web app and paste the config
1. Click ⚙️ **Project settings → General → Your apps → `</>` (Web)**. Give it a nickname. Do not tick Firebase Hosting unless you want it (see 5b).
2. Firebase shows a `firebaseConfig = { ... }` block. Copy its values into **`js/firebase-config.js`**.
3. Make sure `databaseURL` is filled in. If it is missing, paste the URL from step 3.5.

> These Firebase web keys are meant to be public. Your data is protected by the database rules, not by hiding the key.

### 5a. Deploy on Netlify (easiest)
**Option A, drag and drop:** https://app.netlify.com → **Add new site → Deploy manually** → drag this whole folder onto the page. Done.

**Option B, from GitHub:** push this folder to a GitHub repo, then **Add new site → Import an existing project** → pick the repo.
Leave the build command empty and set the publish directory to `.` (`netlify.toml` already sets this).

You can rename the site under **Site configuration → Change site name** (e.g. `myanmar-monopoly.netlify.app`).

### 5b. Or deploy on Firebase Hosting instead
```bash
npm install -g firebase-tools
firebase login
firebase use --add            # pick your project
firebase deploy               # uploads the site and the database rules
```

### 6. Play
Open your site, enter your name, and click **Create a new room**. Send the invite link (or the 5-letter code) to your friends.
When everyone has joined, the host clicks **Start game**.

---

## Rules included
- Start with 1,500,000 Ks. Collect 200,000 Ks when you pass GO.
- Buy unowned properties, stations and utilities you land on.
- Rent doubles on unbuilt properties when you own the whole colour set.
- Build houses and hotels evenly (whole colour set needed, only on your turn). Sell them back at half price at any time.
- Station rent is 25K, 50K, 100K or 200K Ks. Utility rent is 4× the dice roll, or 10× if you own both.
- Doubles let you roll again. Three doubles in a row sends you to jail.
- Jail: roll doubles, pay 50,000 Ks, or use a Get Out of Jail Free card. On the 3rd failed try you must pay the fine.
- Chance and Community Chest cards with Myanmar flavour.
- If you can't pay, you must sell houses or declare bankruptcy. Your properties go to the player you owed (or back to the bank).
- The last player left wins.

**Not included:** auctions, mortgages and trading between players.

## Good to know
- **Refreshing is safe.** The tab remembers your seat. If you close the tab or switch phones, join again with the
  room code and **exactly the same name** to get your seat back.
- If a friend disappears mid-game, the host can remove them with the ✕ next to their name.
- Use different names for each player.
- `tests/bots.test.mjs` plays 300 random bot games to check the rules (`node tests/bots.test.mjs`, needs Node 18+).

## Files
| File | What it is |
|---|---|
| `index.html`, `style.css` | Page and styling |
| `js/board.js` | Board spaces, prices, rents, Chance and Community Chest cards (edit names and prices here) |
| `js/game.js` | All game rules |
| `js/store.js` | Firebase sync, or local test mode |
| `js/app.js` | Screens and buttons |
| `js/firebase-config.js` | **Your Firebase keys go here** |
| `database.rules.json` | Database security rules |
| `netlify.toml`, `firebase.json` | Deploy settings |
