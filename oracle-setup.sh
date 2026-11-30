#!/usr/bin/env bash
# One-step installer for the Memorial Park website on an Oracle Cloud (or any) Ubuntu / Oracle Linux server.
#
#   Upload the zip to your home folder, then:
#     unzip cemetery-3d-site.zip -d site && cd site
#     sudo bash oracle-setup.sh                                   # http://YOUR-IP/
#     sudo bash oracle-setup.sh --domain lots.example.com --email you@example.com   # + free HTTPS
#
# Installs Apache + PHP, copies the site to /var/www/html, sets folder permissions,
# opens ports 80/443 in the server firewall, and (optionally) gets a Let's Encrypt certificate.
set -e

DOMAIN=""; EMAIL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email)  EMAIL="$2";  shift 2 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo:  sudo bash $0"; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SRC/lcem.html" ] && [ -d "$SRC/datafile" ] || { echo "Run this from the unzipped site folder (lcem.html + datafile)."; exit 1; }
WEB=/var/www/html

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

if command -v apt-get >/dev/null 2>&1; then
  # ---------- Ubuntu / Debian ----------
  say "Installing Apache and PHP (Ubuntu)"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y apache2 php libapache2-mod-php php-mbstring unzip
  a2enmod headers rewrite >/dev/null
  CONF=/etc/apache2/apache2.conf; WEBUSER=www-data; SVC=apache2
  # allow .htaccess protection in /var/www
  sed -ri '/<Directory \/var\/www\/>/,/<\/Directory>/ s/AllowOverride None/AllowOverride All/' "$CONF"
  printf 'DirectoryIndex lcem.html index.html index.php\nServerTokens Prod\nServerSignature Off\n' > /etc/apache2/conf-available/lcem.conf
  a2enconf lcem >/dev/null
  PHPINI_DIR=$(ls -d /etc/php/*/apache2/conf.d 2>/dev/null | head -1)
elif command -v dnf >/dev/null 2>&1; then
  # ---------- Oracle Linux / RHEL / Rocky ----------
  say "Installing Apache and PHP (Oracle Linux)"
  dnf install -y httpd php php-mbstring php-json unzip mod_ssl
  CONF=/etc/httpd/conf/httpd.conf; WEBUSER=apache; SVC=httpd
  sed -ri '/<Directory "\/var\/www\/html">/,/<\/Directory>/ s/AllowOverride None/AllowOverride All/' "$CONF"
  printf 'DirectoryIndex lcem.html index.html index.php\nServerTokens Prod\nServerSignature Off\n' > /etc/httpd/conf.d/lcem.conf
  PHPINI_DIR=/etc/php.d
else
  echo "Unsupported system (need apt or dnf)."; exit 1
fi

# bigger uploads for site maps / photos
[ -n "$PHPINI_DIR" ] && printf 'upload_max_filesize=16M\npost_max_size=20M\nexpose_php=Off\n' > "$PHPINI_DIR/99-lcem.ini"

say "Copying the website to $WEB"
mkdir -p "$WEB"
[ -f "$WEB/index.html" ] && grep -qi "apache\|it works\|test page" "$WEB/index.html" && rm -f "$WEB/index.html"
# keep existing live data if this is an update
cp -f "$SRC/lcem.html" "$WEB/"
mkdir -p "$WEB/datafile"
( cd "$SRC/datafile" && tar cf - --exclude='data/*.php' --exclude='uploads/*.jpg' --exclude='uploads/*.png' . ) | ( cd "$WEB/datafile" && tar xf - )

say "Setting folder permissions"
bash "$WEB/datafile/setup-linux.sh" "$WEB" || true

say "Opening ports 80 and 443 in the server firewall"
if command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http --add-service=https && firewall-cmd --reload
fi
if command -v iptables >/dev/null 2>&1; then
  # Oracle's Ubuntu images ship with iptables rules that reject everything except SSH
  for p in 80 443; do
    iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp -m state --state NEW --dport $p -j ACCEPT
  done
  if command -v netfilter-persistent >/dev/null 2>&1; then netfilter-persistent save >/dev/null 2>&1 || true
  elif [ -d /etc/iptables ]; then iptables-save > /etc/iptables/rules.v4; fi
fi

systemctl enable --now $SVC >/dev/null 2>&1 || true
systemctl restart $SVC

if [ -n "$DOMAIN" ]; then
  say "Getting a free HTTPS certificate for $DOMAIN"
  if command -v apt-get >/dev/null 2>&1; then apt-get install -y certbot python3-certbot-apache
  else dnf install -y certbot python3-certbot-apache || { dnf install -y oracle-epel-release-el9 || dnf install -y epel-release; dnf install -y certbot python3-certbot-apache; }; fi
  if [ -n "$EMAIL" ]; then MAILOPT=(-m "$EMAIL"); else MAILOPT=(--register-unsafely-without-email); fi
  certbot --apache -d "$DOMAIN" --non-interactive --agree-tos "${MAILOPT[@]}" --redirect
fi

IP=$(curl -s --max-time 5 https://ifconfig.me || hostname -I | awk '{print $1}')
say "Done!"
echo "  Website : http://${DOMAIN:-$IP}/"
echo "  Admin   : click 'Admin' at the bottom of the page (user: admin)"
echo
echo "  Can't open it? In the Oracle Cloud console add Ingress Rules for TCP 80 and 443"
echo "  (source 0.0.0.0/0) to your instance's VCN Security List."
echo "  Change the admin password after the first login."
