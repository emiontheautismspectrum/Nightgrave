# Release 0.11.0: the cut-over, step by step

Everything that was built dark goes live in one release: two heroes, two bosses, new moves and patterns, the effects, the light.
It changes the rules, so it needs a cut-over. The author merges and deploys; this file is the order to do it in, what to check, and
the way back.

**Merging to `main` publishes the new page at once** (Cloudflare Pages builds every push to `main`, about a minute). **The Worker only
changes when you run `npx wrangler deploy`.** So submissions are paused BEFORE the merge, and the gap between the two is safe however
long it lasts.

| | before | after |
|---|---|---|
| `CLIENT_VERSION` | 0.10.0 | 0.11.0 |
| tuning fingerprint | `f0214eba` | `c436b153` |
| `main` | `9fc51c9` | the merge commit of this pull request |
| D1 migration | - | none |

On: `patternPack`, `bosses.thorn`, `bosses.toller`, `bossOrder`, `bossMotion`, `bossMoves`, `newHeroes` (`src/data/features.ts`), `FX_V2`
(`src/render/fxV2.ts`), `LIGHT_V2` (`src/render/lightV2.ts`). Still dark: `knot`, `briar`.

## What players will see

- **Two new heroes.** The **Mage** blinks instead of dashing, and every parry leaves a ward that catches one more shot. The **Monk**
  strikes with a long, narrow palm that takes everything in front of him. All four heroes share the one daily board.
- **Two new bosses.** The **Thorn Mother** (root walls with one gap, blooms, a lash; she sinks and rises elsewhere) and the
  **Toller**, who tolls on a beat. Which boss comes is drawn from the seed: the same for everyone on the daily run, never the same boss
  twice in a row.
- **New moves.** The Lich King: a spiral of soulfire, and bone hands that burst into red rings. The Toller: full red rings that a parry
  cuts open, and chains to break. The Eye and the Lich no longer stand still.
- **Ten new attack patterns** in the waves, from spirals and pincers to curtains.
- **New art**: the Knight and the Wisp redrawn from every side (their sprites are live already), the Lich as the Lich King.
- **The Knight's golden shield** in front of him instead of the thin violet arc, and a dash that looks like a shield ram.
- **Effects**: glows, ground fog, sparks, pickups you notice; every boss brings his own scene (the lamps die, the floor darkens, the
  crows leave). A dark rim under every threat; on phones, calmer markers at the edge of the view.
- **Light**: moonbeams, dust, pools of lamp light. EFFECTS LOW turns it off, and a phone that struggles does so by itself.
- Saved settings and local bests stay. Scores of before and after are not comparable: the rules are new.

## Before the day

1. The pull request is green and NOT merged.
2. Look at it on a real phone. Cloudflare builds a preview of every pull request and posts its address there (for this branch
   `https://u6-release-0-11-0.nightgrave.pages.dev`). It is the real build, but it cannot submit: its address is not in
   `ALLOWED_ORIGINS`. The light has never run on a real phone before: play a few minutes with a boss on the weakest one you have.
3. On your computer, get the OLD code ready, and do not pull again until step 6:

```powershell
git checkout main; git pull --autostash; npm ci; git log -1 --oneline
```

It must show `9fc51c9`, the last commit of 0.10.0 (or a later one, if something else was merged before this release).

## The cut-over

PowerShell, one block at a time, from the root of the repository. Times are UTC (`(Get-Date).ToUniversalTime()` prints it). Why around
midnight: the daily seed is the same for everyone, and the same seed plays differently now. So one date must never mix runs of both
rule sets, and the new rules start with a new date.

**1. Pause the verifier.** GitHub -> **Actions** -> **verify-replays** -> **...** -> **Disable workflow**. If a run is in progress, let it
finish. (The Action runs the code of `main`: after the merge it would skip the old runs in the queue as "other version".)

**2. At about 23:55 UTC, pause submissions, with the OLD Worker code.** In `server\wrangler.toml` set `SUBMISSIONS_ENABLED = "false"`, then
check:

```powershell
git log -1 --oneline; Select-String -Path src\shared\version.ts -Pattern "CLIENT_VERSION ="; Select-String -Path server\wrangler.toml -Pattern "^database_id|^SUBMISSIONS_ENABLED"
```

Expected: `9fc51c9`, `CLIENT_VERSION = '0.10.0'`, YOUR `database_id` (not `REPLACE_WITH_...`) and `"false"`. Then deploy:

```powershell
cd server; npx wrangler deploy; cd ..
```

and see that it is paused (this asks the submit address with an empty run; it writes nothing):

```powershell
curl.exe -s -X POST -H "Content-Type: application/json" -d "{}" https://nightgrave-api.emiontheautismspectrum.workers.dev/api/submit
```

Expected: `"reason":"paused"`. (`"reason":"invalid"` means that submissions are still open.) What it costs: the runs of the last minutes
of the old day, and of the 15 minutes of grace after midnight, are refused.

**3. Empty the queue, with the OLD code.** The token is asked for and never enters the history:

```powershell
$env:NG_VERIFIER = [System.Net.NetworkCredential]::new('', (Read-Host "Verifier token" -AsSecureString)).Password
$env:API_BASE = "https://nightgrave-api.emiontheautismspectrum.workers.dev"; $env:VERIFIER_TOKEN = $env:NG_VERIFIER; npm run verify:pending
```

Run the second line again until it prints `verify: nothing pending`. A line with `skipped (other version)` means that the wrong code is
checked out: go back to step 2 and check. Nothing can join the queue any more.

**4. After 00:00 UTC, merge the pull request** on GitHub ("Create a merge commit", as always). Pages builds and publishes the new
game by itself: **Workers & Pages** -> **nightgrave** -> **Deployments**, or the "Cloudflare Pages" check of the merge commit. From here until
step 7 the new page talks to the old, paused Worker ("Between the merge and the Worker" below): there is no hurry.

**5. Pull.** `--autostash` brings your `database_id` and the `"false"` back:

```powershell
git pull --autostash; git status; Select-String -Path src\shared\version.ts -Pattern "CLIENT_VERSION ="; Select-String -Path server\wrangler.toml -Pattern "^database_id|^SUBMISSIONS_ENABLED"
```

Expected: no conflict, `CLIENT_VERSION = '0.11.0'`, your `database_id`, still `"false"`.

**6. Deploy the new Worker, still paused**, and ask it for its version. There is no D1 migration.

```powershell
cd server; npx wrangler deploy; cd ..; curl.exe -s https://nightgrave-api.emiontheautismspectrum.workers.dev/api/health
```

Expected: `{"ok":true,"version":"0.11.0","oldestPendingMinutes":null}`. The `submit` line of step 2 still says `"reason":"paused"`.

**7. Not before 00:16 UTC, open submissions.** (Until 00:15 the Worker still takes runs of the day before: a run of the new rules
could reach the old day's board.) Set `SUBMISSIONS_ENABLED = "true"` in `server\wrangler.toml`, then:

```powershell
cd server; npx wrangler deploy; cd ..; git status
```

`git status` shows only your own `database_id` line in `server/wrangler.toml`. The `submit` line of step 2 now says `"reason":"invalid"`:
open again.

**8. Start the verifier.** GitHub -> **Actions** -> **verify-replays** -> **Enable workflow**, then **Run workflow** once. Its log ends with
`verify: nothing pending`, or with verified runs. Do not forget this one: without it no run ever reaches the board.

**9. Close the terminal**: it holds the token.

**If midnight UTC does not suit you:** do steps 1 to 6 at any hour, stay paused, and do steps 7 and 8 after the next 00:16 UTC. That
day's board keeps the entries it has and takes no more. Do not open submissions in the middle of a day.

## Between the merge and the Worker

| | what they see |
|---|---|
| The new page | the new game, complete. The board as before (the old Worker answers the same questions). A finished Hard run: "SUBMISSIONS ARE PAUSED", nothing is written. While the panel is open SUBMIT can be pressed again, and works after step 7 if it is still the same date |
| A page that was open before | the old game, and the same answer. After step 7: "GAME UPDATED: RELOAD THE PAGE", and a reload fixes it. Its board leaves out the rows of heroes it does not know, and mixes up the champion block when a Mage or a Monk leads ("The old page and a new champion" below) |
| The board | the verified entries, untouched. After 00:00 UTC the new date, empty until the first verified run |
| The queue and the verifier | empty, and off |

Without the pause the old Worker would refuse the new page's runs too, but with a misleading "GAME UPDATED: RELOAD THE PAGE" for the
Knight and the Wisp and "COULD NOT SUBMIT" for the Mage and the Monk. In no order of the steps can a run of one version be written by the
Worker of the other (`npm run e2e:old-worker`, `server/test/worker.test.ts`).

## After the deploy: check

1. The live page carries the new version (prints `True`):

```powershell
$page = (curl.exe -s https://nightgrave.com/) -join ""; $js = [regex]::Match($page, "assets/index-[\w-]+\.js").Value; ((curl.exe -s "https://nightgrave.com/$js") -join "").Contains('0.11.0')
```

2. The Worker does too: `/api/health` as in step 6. The fingerprint the build plays with is pinned in `tests/pins.ts` (`c436b153`); a run is
   only taken when page and Worker agree on it, so check 4 proves it.
3. Open https://nightgrave.com in a private window: HERO shows four heroes; start a run with each. No PREVIEW tag anywhere.
4. Play a Hard run to its end, submit it, run the workflow once more: "SUBMITTED ..." first, then the run stands on the board.
5. One run on a phone (an installed web app must be closed completely and opened again): it is smooth, the board opens, and
   EFFECTS LOW in Settings takes the light away.
6. An hour later `/api/health` still says `"ok":true`.

## Emergency switch: the light

If players report slowness: a pull request that sets `LIGHT_V2 = false` in `src/render/lightV2.ts`, that ONE line and nothing else (call
it 0.11.1), and merge it: Pages publishes it, and that is all.

- It is render only: rules, fingerprint, replays and board stay. No pause, no queue, no Worker deploy.
- Leave `CLIENT_VERSION` at 0.11.0. The Worker and the verifier compare it exactly: with a bump every run would be refused as outdated until
  the Worker is deployed too, and the queue would have to be emptied first, for a change that no rule can see.
- It was tried out in a copy: `npm run build` (all that Pages runs) is green, the fingerprint is still `c436b153`. `npm test` goes red on purpose
  where it demands the light: `light_v2`, `light_v2_scene`, `weak_devices`, `prodbundle`, and the recorded looks `fx_v2_look` and
  `marker_look`. Nothing else may be red. In a hurry merge first and let the tests follow.
- Until it is live, a player helps himself: Settings -> EFFECTS LOW.

## Rollback

First ask what is wrong. Slow phones: the switch above. A look that is broken: a small render-only fix, merged like any other. Only a
RULE that is broken (a boss nobody survives, runs that do not verify) needs the way back. It is the same cut-over in the other direction,
because the old rules are again another rule set:

1. **Pause the verifier** (Actions -> verify-replays -> Disable workflow).
2. **Pause submissions with the code that is LIVE** (0.11.0): `"false"` in `server\wrangler.toml`, `cd server; npx wrangler deploy; cd ..`. This
   alone takes the pressure off: the game and the board go on, nothing wrong can be written.
3. **Empty the queue with the LIVE code**: both lines of step 3 of the cut-over (that terminal is closed, so the token is asked for again),
   the second one until `verify: nothing pending`; then close the terminal. (If the runs do not verify, skip this: what is left expires
   after 2 days.)
4. **Bring the old page back.** On the merged pull request press **Revert**, and merge the pull request that GitHub makes (it is
   `git revert -m 1 <the merge commit of 0.11.0>`; nothing else has to be reverted). Pages builds the old game. Faster by a minute:
   **Workers & Pages** -> **nightgrave** -> **Deployments** -> the last deployment before the merge -> **Rollback**; the revert is needed all
   the same, or the next merge publishes 0.11.0 again.
5. **Bring the old Worker back, still paused**: `git pull --autostash`, check `CLIENT_VERSION = '0.10.0'` and `"false"`, `npx wrangler deploy`;
   `/api/health` says `"version":"0.10.0"`. (`npx wrangler rollback` without an id goes back ONE deployment, and during a cut-over that is
   the new code, paused. If you use it, take the id of the deployment of step 2 of the cut-over from `npx wrangler deployments list`.)
6. **Open submissions after the next 00:16 UTC** (that day's board keeps the runs of 0.11.0 and takes no others), then **enable the
   verifier**.

What a rollback costs: no board entry is lost. The old page does not know the Mage and the Monk: it leaves their rows out (they stay in the
database), a player who had picked one gets the Knight, and their local bests go when the old page saves next.

### The old page and a new champion

If a Mage or a Monk leads the board, the page of 0.10.0 shows **the champion's name and message with the score and the hero of the next
row it knows**, and the rows under it too high by one rank for every row left out. (The Worker sends the champion apart from the rows, and the old page takes the score
and the hero from the first row that is left.) If it knows no row at all, the name and the message stand there without a score.

- Who sees it: everybody after a rollback; on the day of the release only a tab that was open before the merge, until it is reloaded.
- How long: until midnight UTC. After it the same block can still stand there as "Yesterday's champion", until the first run of the new day
  is verified. (A tab of the old page that is never reloaded can meet it again on any day that a Mage or a Monk leads.)
- It is only what that page draws: the database, `/api/daily` and the new page are right. Nothing has to be repaired, and no entry may be
  deleted for it.

### Releasing again after a rollback

**Merging the release branch again brings nothing back**: for git its commits are already in `main`, and the revert is newer. What
brings them back is a revert of the revert:

1. On the pull request of step 4 (the one that GitHub made) press **Revert**. That makes a new pull request with all of 0.11.0 in it; it is
   `git revert -m 1 <the merge commit of the revert>`. Do not merge it yet.
2. Put the fix on that branch. If the fix changes a RULE, the fingerprint changes with it: give it a new `CLIENT_VERSION` (0.11.1; docs/DEPLOY.md
   "Upgrading the game", `tests/pins.ts`, the golden corpus). If it does not, the version and the fingerprint stay 0.11.0 and
   `c436b153`, and the entries that 0.11.0 has left on the board are of the same rules.
3. Do the whole cut-over again from "Before the day", with this pull request in the place of the first one: the rules change once more, so
   again the pause, the empty queue and the new date. Where the steps say `9fc51c9`, expect the merge commit of the revert; the
   version before is 0.10.0 again, and after step 5 it is the one of point 2.

## Replays, the board, old files

- **The board**: a verified entry is never checked again and names no version. Every entry of before stays, as in the releases before
  (`server/test/verify.test.ts`, "a release that changes the rules").
- **A run left in the queue** by mistake (step 3 skipped) is not judged by the new code: the verifier prints `skipped (other version)`,
  `/api/health` turns to `"ok":false` after 90 minutes, and after 2 days the run expires. It takes nothing with it: the player's verified
  entry stays.
- **An old replay file**: the game itself has no replay player. `npm run verify:replay -- file.json` plays a file of 0.10.0 under the rules
  of 0.10.0 (this build with every feature block off) and says so; any other version is refused with a message that names it. It never
  throws (`tests/verify_replay.test.ts`: all 20 runs of the old corpus play, score and length exact).
- **The golden corpus.** As at every rules change it was recorded anew (docs/FEATURES.md "Enabling a block"): the same first 20 runs (hero,
  seed, bot), plus four each of the Mage and the Monk. The old file is kept as `tests/fixtures/golden_corpus_0_10_0.json` and still has to
  replay exactly, under the rules of 0.10.0.

16 of the 20 changed, all for one reason: with the pattern pack, the drawn boss order and the bosses' new moves the same seed is
another run from the first set piece on. The four shortest ended before it and are the same run, tick for tick. In the 28 runs every
boss is met at least three times.

| hero, bot seed | 0.10.0: score, length (ticks), bosses | 0.11.0 |
|---|---|---|
| Knight 4 | 112, 9 s (528), no boss | the same run |
| Knight 26 | 121, 6 s (360), no boss | the same run |
| Knight 10 | 634, 21 s (1242), no boss | the same run |
| Knight 8 | 1522, 32 s (1893), no boss | 4755, 97 s (5805), 1 boss beaten |
| Knight 7 | 1425, 41 s (2475), no boss | 4332, 89 s (5342), 1 boss beaten |
| Knight 5 | 1963, 52 s (3133), boss reached | 6913, 176 s (10551), 2 bosses beaten |
| Knight 1 | 1750, 62 s (3707), boss reached | 4627, 116 s (6978), 1 boss beaten |
| Knight 15 | 4300, 85 s (5128), 1 boss beaten | 1993, 52 s (3129), boss reached |
| Knight 6 | 4436, 95 s (5724), 1 boss beaten | 2324, 62 s (3729), boss reached |
| Knight 19 | 7285, 168 s (10065), 2 bosses beaten | 3363, 86 s (5146), 1 boss beaten |
| Wisp 53 | 184, 11 s (677), no boss | the same run |
| Wisp 2 | 592, 20 s (1217), no boss | 4221, 95 s (5705), 1 boss beaten |
| Wisp 4 | 683, 27 s (1599), no boss | 1509, 49 s (2962), boss reached |
| Wisp 20 | 2180, 33 s (1969), no boss | 3248, 41 s (2436), no boss |
| Wisp 13 | 1449, 46 s (2760), no boss | 7690, 118 s (7095), 1 boss beaten |
| Wisp 5 | 1967, 52 s (3131), boss reached | 3351, 101 s (6041), 1 boss beaten |
| Wisp 10 | 2061, 66 s (3966), boss reached | 2011, 47 s (2844), boss reached |
| Wisp 7 | 3659, 84 s (5024), 1 boss beaten | 7112, 119 s (7115), 1 boss beaten |
| Wisp 6 | 3988, 91 s (5467), 1 boss beaten | 8964, 174 s (10464), 2 bosses beaten |
| Wisp 44 | 9017, 161 s (9666), 2 bosses beaten | 431, 29 s (1719), no boss |
| Mage 1 | - | 4410, 109 s (6558), 1 boss beaten |
| Mage 2 | - | 4139, 104 s (6270), 1 boss beaten |
| Mage 3 | - | 3704, 91 s (5482), 1 boss beaten |
| Mage 4 | - | 112, 9 s (528), no boss |
| Monk 1 | - | 3463, 82 s (4910), 1 boss beaten |
| Monk 2 | - | 1917, 45 s (2706), no boss |
| Monk 3 | - | 1699, 44 s (2651), no boss |
| Monk 4 | - | 2191, 44 s (2652), no boss |
