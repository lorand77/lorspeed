# LorSpeed: Setup

LorSpeed is developed directly on an **Ubuntu server** (no dev container). Milestone 0 adds the
project's own commands here; milestone 4a adds putting it online.

## The package rule: nothing younger than 7 days

npm is configured to **only install package versions published at least 7 days ago**
(`min-release-age=7`). This protects against freshly published malicious versions. **Never work
around it**:

- no `--min-release-age=0`, no `--before=<date>`, no `min-release-age-exclude` entries;
- no `npm_config_*` environment overrides of these settings;
- no installing from git URLs, tarballs or other registries to get a newer version;
- if a package version is too new, wait, or use an older version.

Exact versions, like LorChess and LorConquest: no `^` or `~` in `package.json`
(`save-exact=true` does this), and `package-lock.json` is committed, with an integrity hash for
every package, including the indirect ones.

Supply-chain attacks mostly come through **npm and pip**: anyone can publish there, and a hijacked
maintainer account can push a malicious version within minutes. That is what the rules guard:

| Way in | Protection |
|---|---|
| npm packages and everything they depend on | 7-day age (`min-release-age=7`), Socket scan, install scripts off, exact versions, **committed `package-lock.json`** |
| `npx` | same settings; only used for tools already in `node_modules` |
| pip packages and their dependencies | 7-day age (`uploaded-prior-to = P7D`), wheels only (no build scripts) |
| Playwright's Chromium | one fixed build per Playwright version |
| **The production server** | **`npm ci --ignore-scripts`**: installs exactly the committed lockfile and checks every package against its integrity hash, so the age rule is not needed for it. Never `npm install`, `npm update`, `npm audit fix` or `npx` of something not installed there (as in LorChess's operations doc). Global tools (pm2, Socket CLI) **do** pick versions: set `min-release-age=7` on the server too, or pin them (`npm install -g pm2@<exact version>`), never `@latest` |
| **Code loaded at runtime from a CDN** | **not allowed in the game**: everything is bundled from npm, no `<script src="https://…">`. (`prototype/` loads a pinned old Three.js from jsDelivr; it is a local throwaway.) |
| New packages, Vite plugins | ask first; the plan needs only `three`, `@dimforge/rapier3d-compat`, `express`, `typescript`, `vite`, plus the type-only `@types/three`, `@types/express`, `@types/node` (approved in milestone 0) |

Not covered by a cool-off, and fine: **apt packages** from Ubuntu and other official signed
repositories (Node.js from NodeSource, Caddy in production, Chromium's libraries), pip's one-time
bootstrap below (an exact, older pip), and **assets** (models, textures, fonts: data, not code).

## Server setup (once)

Node 24 from NodeSource, npm's safety settings, and the Socket wrapper:

```sh
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs

npm config set ignore-scripts true     # packages may not run install scripts
npm config set save-exact true         # package.json gets exact versions
npm config set min-release-age=7       # only versions at least 7 days old

npm config set prefix ~/.npm-global    # global packages without sudo
echo 'export PATH=~/.npm-global/bin:$PATH' >> ~/.bashrc

# open a new terminal

npm install -g @socketsecurity/cli

cat >> ~/.bashrc <<'EOF'

# Socket only for commands that add packages (its npm breaks audit, rebuild, test)
npm() {
  case "$1" in
    install|i|in|ins|add|update|up|upgrade|ci|clean-install|ic) socket npm "$@" ;;
    *) command npm "$@" ;;
  esac
}
alias npx="socket npx"
EOF
```

What this means for the project:

- `npm install` goes through **Socket**, which checks packages for supply-chain risks first.
  The wrapper lives in `.bashrc`, so only interactive shells have it: scripts and Claude's shell
  call `socket npm install …` directly.
- **Install scripts don't run** (`ignore-scripts`). LorSpeed's packages (`three`,
  `@dimforge/rapier3d-compat`, `express`, `typescript`, `vite`, and the type-only `@types/three`,
  `@types/express`, `@types/node`) don't need theirs. Vite's and TypeScript 7's native parts come
  as ordinary platform packages. If a package ever fails because its script didn't run, **stop
  and ask** before running `npm rebuild` or allowing scripts.
- **No `npx` in this repo.** The repo lives on a VMware shared folder (`~/shares`, `vmhgfs`),
  which can't make symlinks, so the project's `.npmrc` sets `bin-links=false` and
  `node_modules/.bin` stays empty. `npx tsc` would then not find the local TypeScript and would
  try to download an unrelated `tsc` package instead. The npm scripts call the tools directly
  (`node node_modules/typescript/bin/tsc`), so use `npm run typecheck`, `npm run dev`, and so on.
- The project's `.npmrc` repeats `ignore-scripts`, `save-exact` and `min-release-age=7`, so the
  rules hold even on a machine without the global settings.

### Python and pip (already set up)

pip comes from a pinned wheel, not from apt, and is configured with the same 7-day rule:

```sh
sudo apt-get update
sudo apt-get install -y python3 python3-venv        # do NOT install python3-pip

mkdir -p ~/.config/pip
cat > ~/.config/pip/pip.conf <<'EOF'
[global]
# Ignore package versions uploaded in the last 7 days (needs pip >= 26.1)
uploaded-prior-to = P7D
# Never build from source: no setup.py / build scripts run at install time
only-binary = :all:
# Allow `pip install --user` despite Ubuntu's PEP 668 marker (CLAUDE.md: apt first, pip --user second)
break-system-packages = true
EOF

python3 -m venv /tmp/pipboot
/tmp/pipboot/bin/pip download --no-deps --only-binary :all: -d /tmp/pipboot/w "pip==26.3"
python3 /tmp/pipboot/w/pip-26.3-py3-none-any.whl/pip install --user /tmp/pipboot/w/pip-26.3-py3-none-any.whl
rm -rf /tmp/pipboot

echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc
```

The same "never work around it" list applies to pip: no `--uploaded-prior-to` overrides, no
`--no-binary`, no `PIP_*` environment overrides.

### Playwright (screenshots), already installed

LorSpeed uses the server's **Python** Playwright with its headless Chromium, not the npm package:

```sh
sudo apt-get install -y --no-install-recommends \
  libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libdbus-1-3 libxcomposite1 libxdamage1 \
  libxfixes3 libxrandr2 libgbm1 libxkbcommon0 libasound2t64 libnss3 libnspr4

# Playwright itself
pip install --user playwright

# Headless Chromium, about 290 MB in ~/.cache/ms-playwright
python3 -m playwright install --only-shell chromium
```

- Test: `python3 -m playwright screenshot https://example.com /tmp/t.png && file /tmp/t.png`
- It is a user install: run it with `python3`, **not** `python3 -I` (that hides user packages).
- WebGL in headless Chromium needs `--use-angle=swiftshader --enable-unsafe-swiftshader`
  (software rendering: right look, slow speed).
- Upgrading: `pip install --user --upgrade playwright` (pip's 7-day rule picks the newest version
  that is old enough), then run the `install --only-shell chromium` line again (each version needs
  its own browser build).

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
runs on the Ubuntu server, so open it on your computer as **`http://localhost:<port>`** through a
forwarded port (VS Code Remote-SSH forwards ports automatically, or
`ssh -L 5173:localhost:5173 <server>`). `http://<server-ip>:5173` would load, but the controller
wouldn't work.

For the Xbox, the MacBook and phones, use HTTPS: the deployed site, or a local certificate set up
when first needed.

Xbox: open the address in **Edge**, then press a controller button so the page sees the controller.

## Putting it online (milestone 4a)

The production server needs only **Node 24, pm2 and Caddy**: no Python, pip or Playwright
(those are for screenshots on the dev server). Everything that runs on the server, such as
making the Daily Stage and later replay checking, is TypeScript run by Node. Everyday work on
the live server (deploying, logs, rolling back) is in [operations.md](operations.md).

LorSpeed runs on the **same EC2 instance as LorChess, LorCiv and LorConquest** (t4g.small: ARM64,
2 GB), as a separate process under its own system user, on its own port (**3003**; LorChess has
3000, LorCiv 3001, LorConquest 3002), with its own `.env` and pm2 daemon. Node 24, the global
pm2, Caddy and rclone are already installed there by the LorChess setup and are not repeated
here. Commands starting with `sudo` run as `ubuntu`; everything else as `lorspeed`, after
`sudo -u lorspeed -i`.

Unlike the other apps, **the game is built on the server** (design.md §4): `npm ci` installs the
development tools too (Vite, TypeScript), and `npm run build` makes `dist/`. Measured on the dev
server: the build takes a few seconds and at most about 350 MB of memory; the lockfile has Vite's
ARM64 parts.

### Swap (once per machine)

The four games and their pm2 processes leave about 900 of the machine's 1,834 MB available after a
reboot, less as they fill up; a build here takes up to 350 MB and making a Daily Stage about 210.
Without swap, Linux kills a program when memory runs out, possibly another game's; with it, idle
programs move to the disk instead. As `ubuntu`, once for all four games:

```sh
df -h /; swapon --show             # 5 GB or more available, and no swap yet
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab   # keeps it after a restart
sudo systemctl daemon-reload       # systemd reads the changed fstab
swapon --show; free -m; sudo findmnt --verify     # swap is on, 0 errors (a warning that /swapfile is a regular file is normal)
```

Looking at the memory later, and removing the swap: [operations.md](operations.md), "Memory and swap".

### The user and the code

```sh
ssh ubuntu@IP_ADDRESS
sudo ss -ltnp | grep 3003          # prints nothing: the port is free
sudo adduser --disabled-password --gecos "" lorspeed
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

Port 3003 **must stay closed** in the EC2 firewall: only Caddy reaches it. In production the server
listens on 127.0.0.1 only.

### Run it under pm2

```sh
# node directly, not `npm start`: npm would stay in memory beside the game.
# The same command as "start" in package.json: when that changes, `pm2 delete` it,
# start it again with the new command, then `pm2 save`.
pm2 start node --name lorspeed -- --env-file-if-exists=.env server/index.ts
pm2 save
pm2 startup     # prints a `sudo env PATH=... pm2 startup ... -u lorspeed --hp /home/lorspeed` line: run that as ubuntu
systemctl is-enabled pm2-lorspeed     # "enabled", or the game won't start after a reboot
pm2 list        # lorspeed "online"
```

Logs are kept for 14 days, as the privacy page promises. Ubuntu's logrotate does it for all five
games: [lorgames-server](https://github.com/lorand77/lorgames-server), `logrotate.conf` and
`docs/setup.md`. Don't install pm2-logrotate.

### HTTPS with the domain (Caddy)

DNS at name.com: an **A record, host `lorspeed`**, to the server's elastic IP. Then add a block to
`/etc/caddy/Caddyfile`:

```
lorspeed.lorand77.dev {
    header Strict-Transport-Security "max-age=31536000"
    encode zstd gzip
    reverse_proxy localhost:3003
}
```

and `sudo systemctl reload caddy`. Caddy gets the certificate by itself on the first visit (port
80 is already open for that). `encode` compresses what is sent: the game is about 19 MB
uncompressed (the sky 5 MB, physics 4 MB, the three stages 4 MB, the car 2 MB), and the stages
and code shrink to a fraction. The build's files carry their content's hash in their names, so
the server lets browsers keep them for a year (`server/app.ts`): a returning player downloads
only what changed.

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

rclone is installed on the machine, but its settings are per user. Make a bucket
`lorspeed-backups` in Backblaze B2 (and an application key for it), then as `lorspeed`:

```sh
mkdir -p ~/backups
rclone config                      # a remote named b2, with the bucket's key
node tools/backup.ts ~/backups     # a first copy by hand: prints the file
rclone copy ~/backups b2:lorspeed-backups/ && rclone ls b2:lorspeed-backups/
```

Then the nightly job: `crontab -e` and add one line (`scripts/backup.sh` makes the copy, keeps 7
days in `~/backups`, sends it to B2 and keeps 90 days there):

```
0 3 * * * /home/lorspeed/lorspeed/scripts/backup.sh >> /home/lorspeed/backups/backup.log 2>&1 && curl -fsS -m 10 --retry 3 -o /dev/null <heartbeat URL>
```

Restoring is in [operations.md](operations.md).
