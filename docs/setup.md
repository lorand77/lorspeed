# LorSpeed: Setup

LorSpeed is developed in an Ubuntu VM. How that is set up is in
[lorvm](https://github.com/lorand77/lorvm); here is what LorSpeed itself needs, and how it is put
online.

## The package rule: nothing younger than 7 days

npm and pip only install versions published at least 7 days ago. **Never work around it**:
[lorvm, packages.md](https://github.com/lorand77/lorvm/blob/main/docs/packages.md) has the whole rule.

In LorSpeed:

- **Its packages:** `three`, `@dimforge/rapier3d-compat` and `express`; for development
  `typescript`, `vite` and the type-only `@types/three`, `@types/express`, `@types/node`. **Ask
  before adding one**, Vite plugins too.
- **None needs its install script:** Vite's and TypeScript 7's native parts come as ordinary
  platform packages. If a package ever fails because its script didn't run, stop and ask.
- **Exact versions:** no `^` or `~` in `package.json`, and `package-lock.json` is committed.
- **The project's `.npmrc`** repeats `ignore-scripts`, `save-exact` and `min-release-age=7`, so the
  rules hold even on a machine without the global settings.
- **No `npx` in this repo.** It lives on a VMware shared folder, which can't make symlinks, so
  `.npmrc` sets `bin-links=false` and `node_modules/.bin` stays empty: `npx tsc` would download an
  unrelated `tsc` package. The npm scripts call the tools directly
  (`node node_modules/typescript/bin/tsc`), so use `npm run typecheck`, `npm run dev`, and so on.
- **No code from a CDN in the game:** everything is bundled from npm. (`prototype/` loads a pinned
  old Three.js from jsDelivr; it is a local throwaway.)
- **On the production server** only `npm ci --ignore-scripts`: exactly the lockfile.

## Server setup (once)

Node 24, npm's safety settings and Socket:
[lorvm, setup.md, step 6](https://github.com/lorand77/lorvm/blob/main/docs/setup.md#6-node-npm-and-socket).

### Python and pip (already set up)

[lorvm, setup.md, step 7](https://github.com/lorand77/lorvm/blob/main/docs/setup.md#7-pip).

### Playwright (screenshots), already installed

[lorvm, setup.md, step 8](https://github.com/lorand77/lorvm/blob/main/docs/setup.md#8-playwright-a-browser-for-scripts-and-screenshots);
upgrading it: [operations.md](https://github.com/lorand77/lorvm/blob/main/docs/operations.md#updates).

LorSpeed uses this **Python** Playwright with its headless Chromium, not the npm package.
`tools/shot.py` starts it with `--use-angle=swiftshader --enable-unsafe-swiftshader` (software
rendering: right look, slow speed).

## The project

```sh
npm install              # through Socket, 7-day rule, no scripts (socket npm install in scripts)
npm run dev              # Vite dev server, http://localhost:5173
npm test                 # node --test
npm run typecheck        # type check (local TypeScript 7; not npx, see above)
npm run shot             # screenshots into shots/: runs python3 tools/shot.py
npm run build            # Vite build into dist/
npm start                # Express server: serves dist/ and /health on PORT (default 3000)
```

GitHub runs the type check and the tests too, after every push (`.github/workflows/test.yml`): a green
tick or a red cross beside the commit, the details under the repo's Actions tab.

Accounts and leaderboards need the Express server: run `npm start` beside `npm run dev` (Vite
passes `/api` on to port 3000). For a throwaway database, start it as
`DB_PATH=/tmp/lorspeed-dev.sqlite npm start`. Without it the game runs offline, as a static copy
would: every stage open, bests kept in the browser.

The VMware shared folder doesn't report file changes, so `vite.config.ts` makes the dev server
poll for them (every 300 ms); without it, Vite keeps serving the old code after an edit.

Versions installed in milestone 0 (December 2026, each at least 7 days old): `three` 0.187.0,
`@dimforge/rapier3d-compat` 0.21.0, `express` 5.3.0, `typescript` 7.0.2, `vite` 8.4.2,
`@types/three` 0.187.0, `@types/express` 5.0.6, `@types/node` 24.19.5 (Node 24's types, to match
the runtime).

## Playing while developing (controller)

Browsers only give controller access to **secure** pages: HTTPS or `localhost`. The dev server
runs in the VM, so **`http://localhost:5173`** is the address in a browser inside the VM. On the
Windows PC, `http://<address of the VM>:5173` would not give the page the controller. It would need
a forwarded port (`ssh -L 5173:localhost:5173 <VM>`), and the VM has no SSH server running; or use
the deployed site.

For the Xbox, the MacBook and phones, use HTTPS: the deployed site, or a local certificate set up
when first needed.

Xbox: open the address in **Edge**, then press a controller button so the page sees the controller.

## Putting it online (milestone 4a)

The production server needs only **Node 24, pm2 and Caddy**: no Python, pip or Playwright
(those are for screenshots on the dev server). Everything that runs on the server, such as
making the Daily Stage and later replay checking, is TypeScript run by Node. Everyday work on
the live server (deploying, logs, rolling back) is in [operations.md](operations.md).

LorSpeed shares its server with LorChess, LorCiv, LorConquest and LorCraft, and has its own system user,
port (**3003**), `.env`, database and pm2 daemon. What the games share comes first and is in
[lorgames-server](https://github.com/lorand77/lorgames-server): its
[setup.md](https://github.com/lorand77/lorgames-server/blob/main/docs/setup.md) has the machine, swap,
Node, pm2, Caddy, the user `lorspeed`, the nightly job and log rotation. Here is what LorSpeed itself
needs (step 7 there). Commands starting with `sudo` run as `ubuntu`; everything else as `lorspeed`,
after `sudo -u lorspeed -i`.

Unlike LorChess, LorCiv and LorConquest, **the game is built on the server** (design.md §4): `npm ci` installs the
development tools too (Vite, TypeScript), and `npm run build` makes `dist/`. Measured on the dev
server: the build takes a few seconds and at most about 350 MB of memory, and making a Daily Stage
about 210; the lockfile has Vite's ARM64 parts.

### The code

```sh
sudo -u lorspeed -i
git clone https://github.com/lorand77/lorspeed.git
cd lorspeed
npm ci --ignore-scripts            # exactly the committed lockfile, no install scripts
npm run build                      # makes dist/
```

### Configure

`.env` in the project folder (git-ignored; `npm start` loads it). Write it with an editor
(`nano .env`), two lines:

```
PORT=3003
NODE_ENV=production
```

then `chmod 600 .env`. Try it by hand: `npm start` prints "LorSpeed server on
http://localhost:3003"; in a second terminal, `curl localhost:3003/health` answers `{"ok":true}`;
then Ctrl+C the first.

Port 3003 **must stay closed** to the world: only Caddy reaches it. In production the server
listens on 127.0.0.1 only.

### Run it under pm2

```sh
# node directly, not `npm start`: npm would stay in memory beside the game.
# The same command as "start" in package.json: when that changes, `pm2 delete` it,
# start it again with the new command, then `pm2 save`.
pm2 start node --name lorspeed -- --env-file-if-exists=.env server/index.ts
pm2 list        # lorspeed "online"
```

Then `pm2 save` and `pm2 startup`, so that it comes back after a reboot:
[step 7](https://github.com/lorand77/lorgames-server/blob/main/docs/setup.md#7-each-game).

Logs are kept for 14 days, as the privacy page promises: change both together (a test compares
them). The number is in `server/logrotate.conf` of lorgames-server. Don't install pm2-logrotate.

### HTTPS with the domain (Caddy)

The site `lorspeed.lorand77.dev` is in `server/Caddyfile` of lorgames-server. Its `encode` line
compresses what is sent: the game is about 19 MB uncompressed (the sky 5 MB, physics 4 MB, the three
stages 4 MB, the car 2 MB), and the stages and code shrink to a fraction. The build's files carry
their content's hash in their names, so the server lets browsers keep them for a year
(`server/app.ts`): a returning player downloads only what changed.

Check: `https://lorspeed.lorand77.dev/health` answers `{"ok":true}`, and the game loads and
drives, on PC and on the Xbox.

### The database

The Daily Stages need no setup either: the app makes them into `data/daily/`
([operations.md](operations.md)).

`data/lorspeed.sqlite` (git-ignored), made by the server on its first start: accounts, sessions
and, later, runs. Nothing to set up; `sqlite3` isn't needed (Node has SQLite built in).

### Monitoring

- A Better Stack monitor on `https://lorspeed.lorand77.dev/health`, every 3 minutes. It answers
  503 when the database can't be read, the disk is more than 90 % full, today's
  Daily Stage couldn't be made, or the built game is missing.
- A Better Stack heartbeat, daily with 2 hours' grace, pinged by the nightly backup (below). Keep
  its address out of the repo.

### Backups

The bucket is `lorspeed-backups`. Setting up rclone and the nightly cron line:
[step 8](https://github.com/lorand77/lorgames-server/blob/main/docs/setup.md#8-the-nightly-backups).
`scripts/backup.sh` makes the copy, keeps 7 days in `~/backups`, sends it to B2 and keeps 90 days
there.

By hand, and restoring: [operations.md](operations.md).
