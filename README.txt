MEMORIAL PARK 3D LOT WEBSITE — SETUP GUIDE
===========================================

FILES
  lcem.html              <- the website (put in your web root)
  datafile/              <- everything else
    app.js, app.css      public site
    viewer.js            3D map engine (no internet/CDN needed)
    admin.js             admin panel
    api.php              server back-end (PHP 7.0 or newer, no database)
    seed.js              default content and demo lots
    data/                saved data (must be WRITABLE, blocked from public)
    uploads/             uploaded photos/maps (must be WRITABLE)

INSTALL (any host with PHP: Apache, IIS, Nginx, LiteSpeed, cPanel, Plesk)
  1. Upload lcem.html and the whole datafile folder to your site root.
  2. Give the web server write permission to datafile/data and datafile/uploads
     - Linux/cPanel: folders 755 (or 775), owned by the web user
     - IIS: give IIS_IUSRS "Modify" permission on both folders
  3. Open  https://yourdomain/lcem.html
  4. Optional: make lcem.html the home page
     - Apache (.htaccess in root):   DirectoryIndex lcem.html
     - IIS: Default Document -> add lcem.html
     - Nginx: index lcem.html;

  IIS needs PHP installed (Web Platform Installer / PHP Manager for IIS).
  Nginx: data files are already protected (each one starts with a PHP exit
  guard). For extra safety add:   location ^~ /datafile/data/ { deny all; }

FIRST LOGIN
  Click the small "Admin" link at the bottom of the page.
  Username: admin
  Password: the temporary password you were given (set in api.php,
            DEFAULT_ADMIN_PASS — used only the first time).
  -> Change it right away in "Account & System".

ROLES
  Site Admin        users, map & area layout, site content, photos, backups
  Manager           prices, lot types, payment terms, business rules,
                    approve/reject reservations, record sales, commission
                    rates & payouts, assign agents
  Sales Department  sets downpayment, tax & misc fees (lot becomes RESERVED)
  Sales Accounting  records payments, prints receipts, marks commission paid
  Agent / Employee  sees only customers assigned to them; confirms site
                    visits, adds notes, answers chats, views own commission

  Only the Manager can change prices. Create a Manager account first
  (Users -> Add user).

ADDING YOUR OWN CEMETERY MAP
  Admin -> Map & Areas
  1. Upload map (site plan, drone photo or satellite screenshot)
  2. Press "Delete all available lots" to remove the demo lots
  3. "Set scale": drag a line over a known distance, type the real meters
  4. Draw lots for sale: Rectangle lot / Free-shape area / Grid of lots
  5. Press Save. Visitors now see your map in 3D.
  Turn off Roads / Chapel in "3D scene" if your map already shows them.

RESERVATION FLOW (automatic)
  1. Customer requests a lot -> auto-assigned to an agent (round-robin)
  2. Agent talks to the client -> "Forward to Sales"
  3. Sales sets downpayment, tax and misc fees -> lot shows RESERVED
  4. Accounting/Sales records payments (receipt printed each time)
  5. Fully paid -> lot SOLD automatically + agent commission recorded
  Misc fees are added to the total but hidden from agents and receipts.
  Commission is computed on the selling price (not on tax or fees).

DEMO MODE
  If PHP is not available (opening the file directly, or static hosting),
  the site still works but saves data ONLY in that browser. Use a PHP
  host for real customers.

BACKUP
  Account & System -> Download backup (Site Admin). Do it regularly.
