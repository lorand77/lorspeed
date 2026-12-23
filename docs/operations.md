# LorSpeed: Operations

Everything done again and again on the live server (installing it is in [setup.md](setup.md),
"Putting it online"). Commands starting with `sudo` run as `ubuntu`; everything else as
`lorspeed`, after `sudo -u lorspeed -i`, in `~/lorspeed`.

## Deploying new code

As one line (a failed step stops it before the restart):

```sh
cd ~/lorspeed && git pull && npm ci --ignore-scripts && npm run build && pm2 restart lorspeed
```

Never `npm install`, `npm update` or `npm audit fix` on the server: change dependencies on the dev
server, test, commit the lockfile, deploy.

The build empties `dist/` first, so for its few seconds the site can't load; a player already
driving is not affected (the game is in their browser). Nothing is kept on the server between
runs yet, so a restart loses nothing.

**If the build fails,** `dist/` may be left empty or half-written, and the site with no game:
go back to the last good commit and build that, then fix it on the dev server.

```sh
git log --oneline -5                       # find the last good commit
git checkout <commit> && npm ci --ignore-scripts && npm run build && pm2 restart lorspeed
git checkout main                          # once the fix is pushed, then deploy as above
```

## pm2

```sh
pm2 list                        # lorspeed "online"
pm2 logs lorspeed               # live logs
pm2 logs lorspeed --lines 100   # the last 100 lines
pm2 restart lorspeed
pm2 monit                       # live CPU, memory, logs
```

## Updating Node and pm2

Node and the global pm2 are shared with the other apps on the machine; update them as in
LorChess's `docs/operations.md`. Afterwards, as `lorspeed`: `pm2 update`, then `pm2 list`.

## Monitoring

`/health` answers `{"ok":true}` while the app runs. A Better Stack alert means the app, Caddy or
the machine is down: start with `pm2 list` and `pm2 logs lorspeed`.

## Backups

None needed yet: nothing is stored on the server. They come with the database (accounts, runs) in
milestone 4a.
