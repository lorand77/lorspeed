# LorSpeed: Setup

LorSpeed is developed directly on an **Ubuntu server** (no dev container). Milestone 0 adds the
project's own commands here; milestone 4 adds putting it online.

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
| New packages, Vite plugins | ask first; the plan needs only `three`, `@dimforge/rapier3d-compat`, `express`, `typescript`, `vite` |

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
- **Install scripts don't run** (`ignore-scripts`). LorSpeed's packages (`three`,
  `@dimforge/rapier3d-compat`, `express`, `typescript`, `vite`) don't need theirs. Vite's native
  helpers come as ordinary platform packages. If a package ever fails because its script didn't
  run, **stop and ask** before running `npm rebuild` or allowing scripts.
- `npx <tool>` runs a tool already installed in the project (`node_modules/.bin`) without
  downloading anything. It is used only for those, e.g. `npx tsc --noEmit`. Don't use npx to fetch
  and run packages that aren't in `package.json`.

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

## The project (after milestone 0)

```sh
npm install              # through Socket, 7-day rule, no scripts
npm run dev              # Vite dev server
npm test                 # node --test
npx tsc --noEmit         # type check (local TypeScript, no download)
npm run shot             # screenshots: runs python3 tools/shot.py
```

## Playing while developing (controller)

Browsers only give controller access to **secure** pages: HTTPS or `localhost`. The dev server
runs on the Ubuntu server, so open it on your computer as **`http://localhost:<port>`** through a
forwarded port (VS Code Remote-SSH forwards ports automatically, or
`ssh -L 5173:localhost:5173 <server>`). `http://<server-ip>:5173` would load, but the controller
wouldn't work.

For the Xbox, the MacBook and phones, use HTTPS: the deployed site, or a local certificate set up
when first needed.

Xbox: open the address in **Edge**, then press a controller button so the page sees the controller.

## Putting it online (milestone 4)

The production server needs only **Node 24, pm2 and Caddy**: no Python, pip or Playwright
(those are for screenshots on the dev server). Everything that runs on the server, such as the
nightly Daily Stage job and later replay checking, is TypeScript run by Node.

EC2 + pm2 + Caddy, as in LorChess's `docs/operations.md`: `lorspeed.lorand77.dev`, HTTPS by
Caddy, the database in `data/`, nightly backups and the nightly Daily Stage job.
