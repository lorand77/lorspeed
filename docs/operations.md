# LorSpeed: Operations

Everything done again and again on the live server (installing it is in [setup.md](setup.md),
"Putting it online"). Commands starting with `sudo` run as `ubuntu`; everything else as
`lorspeed`, after `sudo -u lorspeed -i`, in `~/lorspeed`.

## Deploying new code

As `ubuntu`; it shows what is new, asks, and puts the old version back if the install or the build
fails ([more](https://github.com/lorand77/lorgames-server/blob/main/docs/operations.md#deploying-the-games)):

```sh
cd ~/lorgames-server && git pull && bash deploy-games.sh lorspeed
```

If the build stops with "The driving or a stage changed", the version of the driving wasn't raised
(`src/sim/handling.ts`): fix that, push, deploy again.

By hand, as `lorspeed` (a failed step stops it before the restart):

```sh
cd ~/lorspeed && git pull && npm ci --ignore-scripts && npm run build && pm2 restart lorspeed
```

Never `npm install`, `npm update` or `npm audit fix` on the server: change dependencies on the dev
server, test, commit the lockfile, deploy.

The build empties `dist/` first, so for its few seconds the site can't load; a player already
driving is not affected (the game is in their browser). A restart loses nothing: accounts and
sessions are in the database, and players stay logged in.

**If the build fails** by hand, `dist/` may be left empty or half-written, and the site with no game:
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

pm2 runs `node` directly, with its own copy of the `start` command in `package.json` (`npm start`
would keep npm in memory beside the game). A deploy doesn't change that copy, so when `start`
changes, after deploying (the game is down for a few seconds):

```sh
cd ~/lorspeed && pm2 delete lorspeed && pm2 start node --name lorspeed -- --env-file-if-exists=.env server/index.ts
pm2 list                        # "online"? then:
pm2 save                        # or the old command comes back after a reboot
```

## Node, pm2, memory, rebooting

All five games share these. How to update Node, pm2 and Ubuntu, look at the memory and the swap, and
reboot is in [lorgames-server, operations.md](https://github.com/lorand77/lorgames-server/blob/main/docs/operations.md).

## Accounts

There is no email, so a player who forgot their password asks you. All of these are safe while
the server runs; names are matched whatever their case.

```sh
node tools/user.ts password <name>      # asks for the new password twice, hidden; they stay logged in
node tools/user.ts deactivate <name>    # no log-in, logged out, shown nowhere; nothing deleted
node tools/user.ts reactivate <name>    # back as it was
node tools/user.ts delete <name>        # the account and its times, for good; asks for the name typed back
```

Delete only when the request comes from the account's owner: ask them to prove it from inside
the account (for example, to post a time on a stage you name).

## Monitoring

`/health` answers `{"ok":true}` when the app runs, the database reads and the disk has more than
10 % free, today's Daily Stage didn't fail and the built game is there; otherwise 503, with the reason
in `pm2 logs lorspeed` (`health.failed`: `disk_low`, `no_daily_stage`, `no_build` or `error`).
`no_build`: the page or a file it needs has been missing from `dist/` for over a minute, so the last
build failed: see "If the build fails" above. The alert comes at the second check that finds it so.

- Better Stack monitor alert: the app, Caddy or the machine is down, or `/health` failed. Start
  with `pm2 list` and `pm2 logs lorspeed`.
- Heartbeat alert: the nightly backup failed or didn't run; see `~/backups/backup.log`.

## The Daily Stage

Nothing to do: the app makes today's and tomorrow's stage itself when they are missing (at the
start, then checked every 5 minutes), into `data/daily/`, and deletes them after 7 days. The log
says `daily.made` or `daily.failed` with the reason; a failure is tried again 5 minutes later.
Right after the very first start there is no Daily Stage for about half a minute.

```sh
pm2 logs lorspeed --lines 500 --nostream | grep daily     # what was made, and when
ls -l data/daily
node tools/makeDaily.ts 2026-12-31                         # one day by hand
```

By hand it replaces the day's file: never do that for a day someone has already driven. The
files aren't in the backup; after restoring on a new machine the app makes them again from the date.

## Backups

`scripts/backup.sh` runs every night at 03:00 (setup.md, "Backups"): 7 days in `~/backups/`, 90 in
B2. By hand, any time:

```sh
scripts/backup.sh                       # the same as the nightly job
node tools/backup.ts ~/backups          # a local copy only
```

### Restoring

```sh
ls ~/backups                                                     # or: rclone ls b2:lorspeed-backups/
rclone copy b2:lorspeed-backups/lorspeed-backup-DATE.sqlite ~/backups/   # only if it isn't in ~/backups
pm2 stop lorspeed
cp ~/backups/lorspeed-backup-DATE.sqlite data/lorspeed.sqlite
rm -f data/lorspeed.sqlite-wal data/lorspeed.sqlite-shm
pm2 start lorspeed
```

If the whole server is gone:
[lorgames-server, "If the server is lost"](https://github.com/lorand77/lorgames-server/blob/main/docs/operations.md#if-the-server-is-lost),
then restore as above.
