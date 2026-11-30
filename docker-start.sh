#!/bin/sh
# If a persistent disk is mounted at /var/data (paid Render plan, Railway volume, etc.),
# keep the website data and uploaded photos there so they survive restarts and redeploys.
set -e
SITE=/var/www/html/datafile
if [ -d /var/data ] && [ -w /var/data ]; then
  for f in data uploads; do
    mkdir -p "/var/data/$f"
    for p in .htaccess web.config index.html; do
      [ -f "$SITE/$f/$p" ] && cp -n "$SITE/$f/$p" "/var/data/$f/$p" 2>/dev/null || true
    done
    if [ ! -L "$SITE/$f" ]; then rm -rf "$SITE/$f"; ln -s "/var/data/$f" "$SITE/$f"; fi
  done
  chown -R www-data:www-data /var/data/data /var/data/uploads
  echo "Using persistent storage at /var/data"
else
  echo "No persistent disk: data resets when the container restarts (fine for demos)"
fi
exec apache2-foreground
