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
driving is not affected (the game is in their browser). A restart loses nothing: accounts and
sessions are in the database, and players stay logged in.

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

pm2 runs `node` directly, with its own copy of the `start` command in `package.json` (`npm start`
would keep npm in memory beside the game). A deploy doesn't change that copy, so when `start`
changes, after deploying (the game is down for a few seconds):

```sh
cd ~/lorspeed && pm2 delete lorspeed && pm2 start node --name lorspeed -- --env-file-if-exists=.env server/index.ts
pm2 list                        # "online"? then:
pm2 save                        # or the old command comes back after a reboot
```

## Updating Node and pm2

Node and the global pm2 are shared with the other apps on the machine; update them as in
LorChess's `docs/operations.md`. Afterwards, as `lorspeed`: `pm2 update`, then `pm2 list`.

## Memory and swap

The machine has 2 GB for all four games, plus a swap file, `/swapfile` (setup.md, "Swap"). A
little swap in use is normal. As `ubuntu`:

```sh
free -m                                                         # "available" is what counts, not "free"
sudo ps -eo user:12,pid,rss,etime,args --sort=-rss | head -30 | cut -c1-130     # the biggest programs (RSS in KB)
vmstat 1 5                                                      # si and so: swap traffic; skip the first line
sudo journalctl -k | grep -i "out of memory"                    # did Linux kill something?
```

If `si` and `so` stay above 0 in everyday use, the machine is short of memory: free some, don't
add more swap. RSS counts memory that programs share once for each of them, so it adds up to too much.

To remove the swap file (only with more memory available than swap in use):

```sh
sudo swapoff /swapfile && sudo sed -i '\#^/swapfile #d' /etc/fstab && sudo rm /swapfile
```

## Rebooting the server

It stops all four games for a minute or two, so when nobody is playing. As `ubuntu`, first check that
every game will come back: four times "enabled" and `/usr/bin/node`.

```sh
for u in lorchess lorciv lorconquest lorspeed; do echo "$u: $(systemctl is-enabled pm2-$u 2>&1), $(sudo grep -m1 pm_exec_path /home/$u/.pm2/dump.pm2)"; done
```

If one says `not-found`, its `pm2 startup` was never finished (setup.md, "Run it under pm2"): do that
first. Then `sudo reboot`, log in again after a minute or two, and check:

```sh
uptime; free -m; swapon --show; systemctl is-active caddy      # /swapfile listed, "active"
for u in lorchess lorciv lorconquest lorspeed; do echo "$u: $(sudo -u $u -i pm2 pid $u)"; done     # a number each; 0 or nothing: not running
curl -s https://lorspeed.lorand77.dev/health; echo             # {"ok":true}
```

Then open all four sites. If a game is missing, this starts its saved list (here LorSpeed's):
`sudo -u lorspeed -i pm2 resurrect`.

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

If the whole machine is gone: set up a new one from setup.md, "Putting it online", then restore.
