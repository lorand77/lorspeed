#!/bin/bash
# The nightly backup (docs/setup.md, "Backups"): a consistent copy of the database, sent to
# Backblaze B2, old ones pruned. From LorConquest. Cron, as the lorspeed user:
#   0 3 * * * /home/lorspeed/lorspeed/scripts/backup.sh >> /home/lorspeed/backups/backup.log 2>&1
set -e
export PATH=/usr/local/bin:/usr/bin:/bin
cd "$(dirname "$0")/.."

# The copy is made by Node's own SQLite (tools/backup.ts), so the sqlite3 program isn't needed;
# 7 days are kept here.
FILE=$(node --env-file-if-exists=.env tools/backup.ts "$HOME/backups" --keep-days 7)
rclone copy "$FILE" b2:lorspeed-backups/

# and 90 days there
rclone delete b2:lorspeed-backups/ --min-age 90d --b2-hard-delete

echo "$(date) backup OK: $FILE"
