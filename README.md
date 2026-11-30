# Kingslake Memorial Park — 3D Lot Sales Website

Interactive 3D map of a memorial park: visitors explore lots, see prices, reserve and book site visits.
Staff work a reservation pipeline in the admin panel:

**Customer reserves → Agent talks to client → Sales sets downpayment, tax & fees (lot shows RESERVED) → Accounting records payments & prints receipts → fully paid = SOLD + agent commission**

- `lcem.html` – the website
- `datafile/` – app, 3D engine, admin, PHP API (`api.php`), saved data (`data/`) and uploads (`uploads/`)
- No database needed. PHP 7.0+.

## Deploy on Render (free)
1. Push this repository to GitHub.
2. On render.com: **New → Blueprint** → choose this repo (uses `render.yaml`), or **New → Web Service** → this repo → Runtime **Docker** → Instance **Free**.
3. Open `https://<your-service>.onrender.com/` and click **Admin** at the bottom of the page.

The free plan sleeps after 15 minutes without visitors, and saved data resets each time it sleeps or redeploys.
For permanent data, use a paid plan with a disk mounted at `/var/data` (see `render.yaml`), or any normal PHP host.

## Any PHP host (cPanel, Apache, IIS, Nginx)
Upload `lcem.html` and `datafile/`, make `datafile/data` and `datafile/uploads` writable. See `datafile/README.txt`.
On Linux you can run: `sudo bash datafile/setup-linux.sh /var/www/html`

## Roles
| Role | Can do |
|---|---|
| Site Admin | users, map & areas, site content, backups |
| Manager | prices, business rules, everything in the pipeline, commissions |
| Sales Department | set downpayment, tax & misc fees (reserves the lot), record payments, cancel/release |
| Sales Accounting | record payments, print receipts, client accounts & ledger, mark commissions paid |
| Agent / Employee | talk to assigned clients, forward reservations to Sales, visits, chat |

First login: user `admin`, password set in `datafile/api.php` (`DEFAULT_ADMIN_PASS`). Change it after logging in.

## Test accounts (created on a fresh install)
| Username | Password | Role |
|---|---|---|
| admin | (see api.php) | Site Admin |
| TestAdmin | TestAdmin1 | Site Admin |
| TestManager | TestManager1 | Manager (prices, tax & fees, approvals) |
| salesdept | SalesDept1 | Sales Department |
| Accounting | Accounting1 | Sales Accounting |
| SalesAgent | SalesAgent1 | Agent |

Sample activity (sales, reservations, payments, chats) comes from `datafile/demo.js`.
Before going live: delete `datafile/demo.js`, disable the test users, and reset the data.
