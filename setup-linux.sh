#!/usr/bin/env bash
# Grants the web server access to the cemetery website on Linux.
# Usage:  sudo bash setup-linux.sh /var/www/html
#         (pass the folder that contains lcem.html; default = parent of this script's folder)
set -e

SITE="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
SITE="$(cd "$SITE" && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Please run with sudo:  sudo bash $0 $SITE"; exit 1; fi
if [ ! -f "$SITE/lcem.html" ] || [ ! -d "$SITE/datafile" ]; then
  echo "lcem.html / datafile not found in: $SITE"; echo "Usage: sudo bash $0 /path/to/site"; exit 1
fi

# --- find the web server user ---
WEBUSER=""
for u in www-data apache nginx http lighttpd nobody; do
  if id "$u" >/dev/null 2>&1; then
    if ps -eo user=,comm= 2>/dev/null | grep -Eq "^$u +(apache2|httpd|nginx|php-fpm|php|lighttpd|lsphp)"; then WEBUSER="$u"; break; fi
  fi
done
if [ -z "$WEBUSER" ]; then for u in www-data apache nginx http; do id "$u" >/dev/null 2>&1 && { WEBUSER="$u"; break; }; done; fi
if [ -z "$WEBUSER" ]; then echo "Could not detect the web server user. Run: WEBUSER=youruser sudo -E bash $0 $SITE"; exit 1; fi
WEBUSER="${WEBUSER_OVERRIDE:-$WEBUSER}"
WEBGROUP="$(id -gn "$WEBUSER")"
echo "Site folder : $SITE"
echo "Web user    : $WEBUSER:$WEBGROUP"

D="$SITE/datafile"
mkdir -p "$D/data" "$D/uploads"

# --- read-only for everything, writable only for data + uploads ---
find "$SITE/lcem.html" "$D" -type d -exec chmod 755 {} \;
find "$SITE/lcem.html" "$D" -type f -exec chmod 644 {} \;
chmod 755 "$D/setup-linux.sh" 2>/dev/null || true

chown -R "$WEBUSER:$WEBGROUP" "$D/data" "$D/uploads"
chmod 775 "$D/data" "$D/uploads"
find "$D/data" "$D/uploads" -type f -exec chmod 664 {} \;

# --- SELinux (CentOS / RHEL / Rocky / Alma / Fedora) ---
if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
  echo "SELinux     : $(getenforce) — setting contexts"
  if command -v semanage >/dev/null 2>&1; then
    semanage fcontext -a -t httpd_sys_content_t "$SITE(/.*)?" 2>/dev/null || semanage fcontext -m -t httpd_sys_content_t "$SITE(/.*)?"
    for f in data uploads; do
      semanage fcontext -a -t httpd_sys_rw_content_t "$D/$f(/.*)?" 2>/dev/null || semanage fcontext -m -t httpd_sys_rw_content_t "$D/$f(/.*)?"
    done
    restorecon -R "$SITE"
  else
    chcon -R -t httpd_sys_content_t "$SITE"
    chcon -R -t httpd_sys_rw_content_t "$D/data" "$D/uploads"
  fi
  setsebool -P httpd_can_sendmail 1 2>/dev/null || true   # for email alerts
fi

# --- checks ---
echo
if command -v php >/dev/null 2>&1; then
  echo "PHP         : $(php -r 'echo PHP_VERSION;')"
  php -r 'exit(version_compare(PHP_VERSION,"7.0","<")?1:0);' || echo "WARNING: PHP 7.0 or newer is required."
else
  echo "WARNING: php command not found. Install PHP for your web server, e.g.:"
  echo "  Ubuntu/Debian Apache : sudo apt install php libapache2-mod-php"
  echo "  Ubuntu/Debian Nginx  : sudo apt install php-fpm"
  echo "  RHEL/Rocky/Alma      : sudo dnf install php php-fpm"
fi
if sudo -u "$WEBUSER" test -w "$D/data" && sudo -u "$WEBUSER" test -w "$D/uploads"; then
  echo "Write test  : OK — $WEBUSER can write to data/ and uploads/"
else
  echo "Write test  : FAILED — check folder ownership or SELinux"
fi
if command -v nginx >/dev/null 2>&1 && pgrep -x nginx >/dev/null; then
  echo
  echo "Nginx detected. Add inside your server { } block, then: sudo nginx -t && sudo systemctl reload nginx"
  echo "  index lcem.html index.html;"
  echo "  location ^~ /datafile/data/ { deny all; }"
  echo "  location ~* ^/datafile/uploads/.*\\.php\$ { deny all; }"
fi
if command -v apache2ctl >/dev/null 2>&1 || command -v httpd >/dev/null 2>&1; then
  echo
  echo "Apache: make sure AllowOverride is enabled for $SITE so the .htaccess protection works."
fi
echo
echo "Done. Open http://YOUR-SERVER/lcem.html — click 'Admin' at the bottom to log in."
