<?php
/* LCEM API — memorial park lots, reservations, visits, chat, users, sales & commission.
   Works on Apache, IIS, Nginx, LiteSpeed — any host with PHP 7.0+. No database needed:
   data is stored in datafile/data/*.php (protected: each file starts with an exit guard). */

// ---- First login (used only when no users exist yet). CHANGE THE PASSWORD after your first login. ----
define('DEFAULT_ADMIN_USER', 'admin');
define('DEFAULT_ADMIN_PASS', 'Lon3lyWoods2026');
// Test accounts created on a fresh install (for client demos). Remove or disable them in Admin > Users before going live.
$DEFAULT_TEST_USERS = [
  ['u' => 'testadmin', 'name' => 'Test Admin', 'role' => 'admin', 'pass' => 'TestAdmin1', 'rate' => ''],
  ['u' => 'testmanager', 'name' => 'Test Manager', 'role' => 'manager', 'pass' => 'TestManager1', 'rate' => ''],
  ['u' => 'salesagent', 'name' => 'Sales Agent (Test)', 'role' => 'agent', 'pass' => 'SalesAgent1', 'rate' => 5, 'phone' => '0917 000 1111'],
  ['u' => 'accounting', 'name' => 'Accounting (Test)', 'role' => 'accounting', 'pass' => 'Accounting1', 'rate' => ''],
  ['u' => 'salesdept', 'name' => 'Sales Department (Test)', 'role' => 'sales', 'pass' => 'SalesDept1', 'rate' => ''],
];

error_reporting(E_ALL & ~E_NOTICE & ~E_DEPRECATED);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

define('DIR', __DIR__ . '/data/');
define('UPL', __DIR__ . '/uploads/');
const GUARD = "<?php http_response_code(403); exit; ?>\n";

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
if (PHP_VERSION_ID >= 70300) session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
else session_set_cookie_params(0, '/', '', $https, true);
session_name('LCEMSESS');

function out($a) { echo json_encode(array_merge(['ok' => true], $a), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
function fail($m, $code = 400, $extra = []) { http_response_code($code); echo json_encode(array_merge(['ok' => false, 'error' => $m], $extra), JSON_UNESCAPED_UNICODE); exit; }
function now() { return gmdate('Y-m-d\TH:i:s\Z'); }
function uidp($p) { return $p . strtoupper(base_convert((string)time(), 10, 36)) . strtoupper(bin2hex(random_bytes(2))); }
function str($v, $n) { return mb_substr(trim((string)$v), 0, $n); }

if (!is_dir(DIR)) @mkdir(DIR, 0755, true);
if (!is_dir(UPL)) @mkdir(UPL, 0755, true);
if (!is_writable(DIR)) fail('The folder datafile/data is not writable. Give the web server write permission to datafile/data and datafile/uploads.', 500);

/* ---------- storage ---------- */
function load($name, $def = null) {
  $f = DIR . $name . '.php';
  if (!is_file($f)) return $def;
  $s = file_get_contents($f);
  $p = strpos($s, "\n");
  $j = json_decode(substr($s, $p + 1), true);
  return $j === null ? $def : $j;
}
function save($name, $data) {
  $f = DIR . $name . '.php';
  $tmp = $f . '.' . bin2hex(random_bytes(3)) . '.tmp';
  if (file_put_contents($tmp, GUARD . json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) === false) fail('Could not write data file', 500);
  if (!@rename($tmp, $f)) { @unlink($f); if (!@rename($tmp, $f)) { @unlink($tmp); fail('Could not save data', 500); } }
}
// one global lock keeps writes safe when several people use the site at once
$LOCK = fopen(DIR . 'lock.php', 'c');
if ($LOCK) flock($LOCK, LOCK_EX);

/* ---------- first-run setup ---------- */
function seed() {
  $s = @file_get_contents(__DIR__ . '/seed.js');
  if (!$s) fail('seed.js missing', 500);
  $a = strpos($s, '{'); $b = strrpos($s, '}');
  $j = json_decode(substr($s, $a, $b - $a + 1), true);
  if (!$j) fail('seed.js is not valid', 500);
  return $j;
}
// optional sample activity (datafile/demo.js) for client demos
function demo_data() {
  $s = @file_get_contents(__DIR__ . '/demo.js'); if (!$s) return null;
  $a = strpos($s, '{'); $b = strrpos($s, '}'); $j = json_decode(substr($s, $a, $b - $a + 1), true);
  return is_array($j) ? $j : null;
}
function install_fresh() {
  $sd = seed(); $site = ['settings' => $sd['settings'], 'world' => $sd['world'], 'groups' => $sd['groups'], 'lots' => $sd['lots']];
  $dm = demo_data();
  if ($dm) {
    $lp = isset($dm['lotPatch']) ? $dm['lotPatch'] : [];
    foreach ($site['lots'] as &$l) if (isset($lp[$l['id']])) $l = array_merge($l, $lp[$l['id']]); unset($l);
    save('requests', isset($dm['requests']) ? $dm['requests'] : []); save('sales', isset($dm['sales']) ? $dm['sales'] : []);
    save('chats', !empty($dm['chats']) ? $dm['chats'] : (object)[]);
  } else { save('requests', []); save('sales', []); save('chats', (object)[]); }
  save('site', $site);
  return $site;
}
$site = load('site');
if (!$site) $site = install_fresh();
$users = load('users');
if (!$users) {
  $users = [['u' => DEFAULT_ADMIN_USER, 'name' => 'Site Admin', 'role' => 'admin', 'h' => password_hash(DEFAULT_ADMIN_PASS, PASSWORD_DEFAULT), 'active' => true, 'created' => now()]];
  foreach ($DEFAULT_TEST_USERS as $t) { $h = password_hash($t['pass'], PASSWORD_DEFAULT); unset($t['pass']); $users[] = array_merge($t, ['h' => $h, 'active' => true, 'created' => now()]); }
  save('users', $users);
}
$BIZ0 = ['reservationFee' => 5000, 'holdDays' => 30, 'defaultRate' => 5, 'autoAssign' => true, 'notifyEmail' => '', 'rr' => 0, 'dpPercent' => 20, 'dpDueDays' => 7,
  'taxName' => 'VAT', 'taxRate' => 12, 'taxApply' => true, 'taxOnReceipt' => true,
  'fees' => [['name' => 'Documentation & processing fee', 'type' => 'fixed', 'v' => 3500], ['name' => 'Perpetual care fee', 'type' => 'percent', 'v' => 5]]];
$biz = array_merge($BIZ0, load('biz', []));

/* ---------- request ---------- */
$a = isset($_GET['a']) ? $_GET['a'] : '';
$in = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $a !== 'upload') { $in = json_decode(file_get_contents('php://input'), true); if (!is_array($in)) $in = []; }
$ip = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '0';

function rate_ok($key, $max, $win) {
  $r = load('rate', []); $t = time();
  foreach ($r as $k => $v) { $r[$k] = array_values(array_filter($v, function ($x) use ($t) { return $x > $t - 3600; })); if (!$r[$k]) unset($r[$k]); }
  $hits = isset($r[$key]) ? array_filter($r[$key], function ($x) use ($t, $win) { return $x > $t - $win; }) : [];
  if (count($hits) >= $max) { save('rate', $r); return false; }
  $r[$key][] = $t; save('rate', $r); return true;
}
// email staff by role and/or username (best effort; needs PHP mail())
function notify($roles, $unames, $subject, $body) {
  global $users, $site, $biz;
  if (!function_exists('mail')) return;
  $to = [];
  foreach ($users as $u) if (!empty($u['email']) && (!isset($u['active']) || $u['active'] !== false) && (in_array($u['role'], $roles, true) || in_array($u['u'], $unames, true))) $to[] = $u['email'];
  if (in_array('notify', $roles, true) && !empty($biz['notifyEmail'])) $to[] = $biz['notifyEmail'];
  if (!$to) return;
  $sn = preg_replace('/[\r\n]+/', ' ', $site['settings']['siteName']);
  @mail(implode(',', array_unique($to)), "[$sn] $subject", $body, "Content-Type: text/plain; charset=UTF-8");
}
function money($v) { global $site; return (isset($site['settings']['currency']) ? $site['settings']['currency'] : '') . number_format((float)$v, 2); }
function pub_user($u) { return ['u' => $u['u'], 'name' => $u['name'], 'role' => $u['role'], 'rate' => isset($u['rate']) ? $u['rate'] : '', 'phone' => isset($u['phone']) ? $u['phone'] : '', 'email' => isset($u['email']) ? $u['email'] : '', 'active' => !isset($u['active']) || $u['active'] !== false]; }

/* ================= PUBLIC ================= */
if ($a === 'ping') out(['php' => true, 'v' => 1]);

if ($a === 'public') {
  $req = load('requests', []);
  $pending = [];
  foreach ($req as $r) if ($r['kind'] === 'reservation' && in_array($r['status'], ['pending', 'for_sales'], true) && !empty($r['lotId'])) $pending[] = $r['lotId'];
  $lots = array_map(function ($l) { return ['id' => $l['id'], 'g' => $l['g'], 'poly' => $l['poly'], 'status' => $l['status'], 'price' => $l['price'], 'type' => isset($l['type']) ? $l['type'] : '', 'photo' => isset($l['photo']) ? $l['photo'] : '', 'desc' => isset($l['desc']) ? $l['desc'] : '']; }, $site['lots']);
  out(['settings' => $site['settings'], 'world' => $site['world'], 'groups' => $site['groups'], 'lots' => $lots, 'pending' => array_values(array_unique($pending))]);
}

if ($a === 'submit') {
  if (!empty($in['website'])) out(['id' => 'X']);
  if (!rate_ok('sub:' . $ip, 8, 600)) fail('Too many requests. Please try again later.', 429);
  $kind = isset($in['kind']) ? $in['kind'] : '';
  if (!in_array($kind, ['reservation', 'visit', 'inquiry'], true)) fail('Invalid request');
  $r = ['id' => uidp($kind === 'reservation' ? 'R' : ($kind === 'visit' ? 'V' : 'Q')), 'kind' => $kind, 'status' => $kind === 'inquiry' ? 'new' : 'pending', 'created' => now()];
  foreach (['name' => 80, 'phone' => 30, 'email' => 120, 'message' => 2000, 'lotId' => 40, 'payment' => 80, 'date' => 10, 'time' => 20, 'persons' => 3] as $k => $n) if (isset($in[$k]) && $in[$k] !== '') $r[$k] = str($in[$k], $n);
  if (empty($r['name']) || empty($r['phone'])) fail('Please enter your name and mobile number.');
  if ($kind === 'visit' && empty($r['date'])) fail('Please choose a date.');
  if ($kind === 'reservation') {
    $ok = false; foreach ($site['lots'] as $l) if ($l['id'] === (isset($r['lotId']) ? $r['lotId'] : '') && $l['status'] === 'available') $ok = true;
    if (!$ok) fail('Sorry, this lot is no longer available.');
  }
  if (!empty($biz['autoAssign'])) {
    $ag = array_values(array_filter($users, function ($u) { return $u['role'] === 'agent' && (!isset($u['active']) || $u['active'] !== false); }));
    if ($ag) { $i = (int)$biz['rr'] % count($ag); $r['agent'] = $ag[$i]['u']; $biz['rr'] = ($i + 1) % count($ag); save('biz', $biz); }
  }
  $req = load('requests', []); array_unshift($req, $r); save('requests', $req);
  if (!empty($r['agent'])) { $r['log'] = [['t' => now(), 'by' => 'system', 'x' => 'Auto-assigned to ' . $r['agent']]]; $req[0] = $r; save('requests', $req); }
  // email alerts (best effort)
  $to = [];
  if (!empty($biz['notifyEmail'])) $to[] = $biz['notifyEmail'];
  if (!empty($r['agent'])) foreach ($users as $u) if ($u['u'] === $r['agent'] && !empty($u['email'])) $to[] = $u['email'];
  if ($to && function_exists('mail')) {
    $body = "New {$kind} request #{$r['id']}\n\n";
    foreach (['name', 'phone', 'email', 'lotId', 'payment', 'date', 'time', 'persons', 'message'] as $k) if (!empty($r[$k])) $body .= ucfirst($k) . ": " . $r[$k] . "\n";
    $sn = preg_replace('/[\r\n]+/', ' ', $site['settings']['siteName']);
    @mail(implode(',', array_unique($to)), "[$sn] New $kind request", $body, "Content-Type: text/plain; charset=UTF-8");
  }
  out(['id' => $r['id']]);
}

if ($a === 'chat_send') {
  if (!rate_ok('chat:' . $ip, 30, 300)) fail('You are sending messages too fast. Please wait a moment.', 429);
  $text = str(isset($in['text']) ? $in['text'] : '', 2000); if ($text === '') fail('Empty message');
  $chats = load('chats', []);
  $tid = isset($in['tid']) ? (string)$in['tid'] : ''; $key = isset($in['key']) ? (string)$in['key'] : '';
  if (!$tid || !isset($chats[$tid]) || !hash_equals((string)$chats[$tid]['key'], $key)) {
    if (count($chats) > 3000) fail('Chat is busy, please call us instead.');
    $tid = uidp('C'); $key = bin2hex(random_bytes(16));
    $chats[$tid] = ['id' => $tid, 'key' => $key, 'created' => now(), 'msgs' => [], 'ua' => 0, 'uv' => 0];
  }
  $t = &$chats[$tid];
  if (!empty($in['name'])) $t['name'] = str($in['name'], 80);
  if (!empty($in['contact'])) $t['contact'] = str($in['contact'], 120);
  $t['msgs'][] = ['f' => 'v', 't' => now(), 'x' => $text]; $t['ua'] = (int)$t['ua'] + 1;
  if (!empty($in['bot'])) $t['msgs'][] = ['f' => 'b', 't' => now(), 'x' => str($in['bot'], 3000)];
  if (count($t['msgs']) > 400) $t['msgs'] = array_slice($t['msgs'], -400);
  $t['updated'] = now();
  if (empty($t['agent']) && !empty($biz['autoAssign'])) {
    $ag = array_values(array_filter($users, function ($u) { return $u['role'] === 'agent' && (!isset($u['active']) || $u['active'] !== false); }));
    if ($ag) { $i = (int)$biz['rr'] % count($ag); $t['agent'] = $ag[$i]['u']; $biz['rr'] = ($i + 1) % count($ag); save('biz', $biz); }
  }
  $msgs = $t['msgs']; unset($t);
  save('chats', $chats);
  out(['tid' => $tid, 'key' => $key, 'msgs' => $msgs]);
}

if ($a === 'chat_poll') {
  $chats = load('chats', []); $tid = isset($in['tid']) ? (string)$in['tid'] : ''; $key = isset($in['key']) ? (string)$in['key'] : '';
  if (!$tid || !isset($chats[$tid]) || !hash_equals((string)$chats[$tid]['key'], $key)) out(['msgs' => [], 'gone' => true]);
  $uv = (int)$chats[$tid]['uv'];
  if ($uv) { $chats[$tid]['uv'] = 0; save('chats', $chats); }
  out(['msgs' => $chats[$tid]['msgs'], 'uv' => $uv]);
}

/* ================= AUTH ================= */
session_start();
if ($a === 'login') {
  if (!rate_ok('login:' . $ip, 10, 900)) fail('Too many login attempts. Try again in 15 minutes.', 429);
  $un = strtolower(trim(isset($in['u']) ? $in['u'] : '')); $pw = isset($in['p']) ? (string)$in['p'] : '';
  foreach ($users as $u) if ($u['u'] === $un && (!isset($u['active']) || $u['active'] !== false) && password_verify($pw, $u['h'])) {
    session_regenerate_id(true);
    $_SESSION['u'] = $un; $_SESSION['tok'] = bin2hex(random_bytes(20)); $_SESSION['t'] = time();
    out(['token' => $_SESSION['tok'], 'user' => pub_user($u)]);
  }
  usleep(600000);
  fail('Wrong username or password.', 401);
}
if ($a === 'logout') { $_SESSION = []; session_destroy(); out([]); }

$ME = null;
if (!empty($_SESSION['u'])) foreach ($users as $u) if ($u['u'] === $_SESSION['u'] && (!isset($u['active']) || $u['active'] !== false)) $ME = $u;
$tok = isset($_SERVER['HTTP_X_TOKEN']) ? $_SERVER['HTTP_X_TOKEN'] : '';
if (!$ME || empty($_SESSION['tok']) || !hash_equals($_SESSION['tok'], $tok) || time() - (int)$_SESSION['t'] > 12 * 3600) fail('Please log in.', 401, ['auth' => true]);
$_SESSION['t'] = time();
session_write_close();

$PERMS = [
  'admin' => ['users', 'content', 'layout', 'system', 'reqdelete', 'chatdelete', 'upload', 'assign', 'chat', 'accounts'],
  'manager' => ['content', 'layout', 'pricing', 'lots', 'approve', 'sell', 'commission', 'reqdelete', 'chatdelete', 'upload', 'assign', 'chat', 'agent_ops', 'sales_ops', 'accounts', 'payments', 'payfix', 'commission_pay', 'breakdown'],
  'sales' => ['sales_ops', 'accounts', 'payments', 'breakdown'],
  'accounting' => ['accounts', 'payments', 'payfix', 'commission_pay', 'breakdown'],
  'agent' => ['chat', 'agent_ops']
];
function can($p) { global $ME, $PERMS; return isset($PERMS[$ME['role']]) && in_array($p, $PERMS[$ME['role']], true); }
function need($p) { if (!can($p)) fail('You do not have permission for this.', 403); }
$ROLES = ['admin', 'manager', 'sales', 'accounting', 'agent'];

// record a sale: lot -> SOLD, commission for the agent (requests are updated by the caller)
function do_sell($in) {
  global $site, $users, $biz, $ME;
  $li = -1; foreach ($site['lots'] as $i => $l) if ($l['id'] === @$in['lotId']) $li = $i;
  if ($li < 0) fail('Lot not found');
  $lot = &$site['lots'][$li]; if ($lot['status'] === 'sold') fail('Lot is already sold');
  $ag = null; foreach ($users as $u) if (!empty($in['agent']) && $u['u'] === $in['agent']) $ag = $u;
  $rate = (isset($in['rate']) && $in['rate'] !== '') ? (float)$in['rate'] : (($ag && isset($ag['rate']) && $ag['rate'] !== '') ? (float)$ag['rate'] : (float)$biz['defaultRate']);
  $price = (float)@$in['price'] ?: (float)$lot['price'];
  $s = ['total' => (float)@$in['total'] ?: $price, 'tax' => (float)@$in['tax'], 'id' => uidp('S'), 'lotId' => $lot['id'], 'buyer' => str(@$in['buyer'] ?: @$lot['holder'], 100), 'phone' => str(@$in['phone'], 30), 'price' => $price, 'agent' => $ag ? $ag['u'] : '', 'rate' => $ag ? $rate : 0, 'amount' => $ag ? round($price * $rate) / 100 : 0, 'date' => str(@$in['date'] ?: gmdate('Y-m-d'), 10), 'paid' => false, 'by' => $ME['u'], 'reqId' => str(@$in['reqId'] ?: @$lot['reqId'], 40), 'created' => now(), 'terms' => str(@$in['terms'], 120)];
  $lot['status'] = 'sold'; $lot['holder'] = $s['buyer']; $lot['agent'] = $s['agent']; $lot['saleId'] = $s['id']; unset($lot);
  $sales = load('sales', []); array_unshift($sales, $s); save('sales', $sales); save('site', $site);
  if ($s['agent']) notify([], [$s['agent']], 'Lot ' . $s['lotId'] . ' SOLD', "Lot {$s['lotId']} is fully paid by {$s['buyer']}.\nCommission: " . money($s['amount']));
  return $s;
}
function paid_of($r) { $t = 0; foreach ((isset($r['payments']) ? $r['payments'] : []) as $p) $t += (float)$p['amt']; return $t; }

/* ================= ADMIN ================= */
if ($a === 'me') out(['user' => pub_user($ME)]);

if ($a === 'all') {
  $req = load('requests', []); $chats = load('chats', []); $sales = load('sales', []);
  $agent = $ME['role'] === 'agent';
  if ($ME['role'] === 'sales' || $ME['role'] === 'accounting') { $req = array_values(array_filter($req, function ($r) { return $r['kind'] === 'reservation'; })); $chats = []; }
  if ($agent) { $req = array_values(array_map(function ($r) { if (!empty($r['contract'])) { $c = $r['contract']; $r['contract'] = ['price' => $c['price'], 'dp' => $c['dp'], 'dpDue' => $c['dpDue'], 'months' => $c['months'], 'monthly' => $c['monthly'], 'terms' => @$c['terms']]; } return $r; }, array_filter($req, function ($r) use ($ME) { return isset($r['agent']) && $r['agent'] === $ME['u']; }))); $sales = array_values(array_filter($sales, function ($s) use ($ME) { return isset($s['agent']) && $s['agent'] === $ME['u']; })); }
  $cl = [];
  foreach ($chats as $t) { if ($agent && !empty($t['agent']) && $t['agent'] !== $ME['u']) continue; unset($t['key']); $cl[] = $t; }
  usort($cl, function ($x, $y) { return strcmp(isset($y['updated']) ? $y['updated'] : '', isset($x['updated']) ? $x['updated'] : ''); });
  if ($ME['role'] === 'admin') $ul = array_map('pub_user', $users);
  elseif ($ME['role'] === 'manager') $ul = array_map('pub_user', $users);
  else $ul = array_map(function ($u) use ($ME) { return $u['u'] === $ME['u'] ? pub_user($u) : ['u' => $u['u'], 'name' => $u['name'], 'role' => $u['role'], 'active' => !isset($u['active']) || $u['active'] !== false]; }, $users);
  $b = $agent ? ['reservationFee' => $biz['reservationFee'], 'holdDays' => $biz['holdDays']] : $biz;
  out(['settings' => $site['settings'], 'world' => $site['world'], 'groups' => $site['groups'], 'lots' => $site['lots'], 'requests' => $req, 'chats' => $cl, 'sales' => $sales, 'users' => $ul, 'biz' => $b, 'me' => pub_user($ME)]);
}

if ($a === 'save_content') {
  need('content');
  $s = isset($in['settings']) && is_array($in['settings']) ? $in['settings'] : fail('Invalid data');
  if (!can('pricing')) { $s['lotTypes'] = $site['settings']['lotTypes']; $s['payments'] = $site['settings']['payments']; $s['currency'] = $site['settings']['currency']; }
  $site['settings'] = $s; save('site', $site); out([]);
}

if ($a === 'save_pricing') {
  need('pricing');
  $site['settings']['lotTypes'] = isset($in['lotTypes']) ? $in['lotTypes'] : [];
  $site['settings']['payments'] = isset($in['payments']) ? $in['payments'] : [];
  $site['settings']['currency'] = str(isset($in['currency']) ? $in['currency'] : '₱', 5);
  $nb = isset($in['biz']) && is_array($in['biz']) ? $in['biz'] : [];
  $biz = ['reservationFee' => (float)@$nb['reservationFee'], 'holdDays' => (int)@$nb['holdDays'], 'defaultRate' => (float)@$nb['defaultRate'], 'autoAssign' => !empty($nb['autoAssign']), 'dpPercent' => max(0, min(100, (float)@$nb['dpPercent'])), 'dpDueDays' => max(1, (int)@$nb['dpDueDays']),
    'taxName' => str(@$nb['taxName'] ?: 'Tax', 30), 'taxRate' => max(0, min(100, (float)@$nb['taxRate'])), 'taxApply' => !empty($nb['taxApply']), 'taxOnReceipt' => !empty($nb['taxOnReceipt']),
    'fees' => array_values(array_map(function ($f) { return ['name' => str(@$f['name'], 60), 'type' => @$f['type'] === 'percent' ? 'percent' : 'fixed', 'v' => max(0, (float)@$f['v'])]; }, array_filter(is_array(@$nb['fees']) ? $nb['fees'] : [], function ($f) { return !empty($f['name']); }))), 'notifyEmail' => filter_var(@$nb['notifyEmail'], FILTER_VALIDATE_EMAIL) ? $nb['notifyEmail'] : '', 'rr' => (int)$biz['rr']];
  save('biz', $biz);
  if (!empty($in['rates'])) { foreach ($in['rates'] as $x) foreach ($users as &$u) if ($u['u'] === @$x['u']) $u['rate'] = $x['rate'] === '' ? '' : (float)$x['rate']; unset($u); save('users', $users); }
  if (!empty($in['bulk'])) { $bk = $in['bulk']; foreach ($site['lots'] as &$l) if ((empty($bk['g']) || $l['g'] === $bk['g']) && (empty($bk['type']) || @$l['type'] === $bk['type']) && $l['status'] === 'available') $l['price'] = (float)$bk['price']; unset($l); }
  save('site', $site); out([]);
}

if ($a === 'save_layout') {
  need('layout');
  if (!isset($in['lots']) || !is_array($in['lots']) || !isset($in['world'])) fail('Invalid data');
  $old = []; foreach ($site['lots'] as $l) $old[$l['id']] = $l;
  $tp = []; foreach ($site['settings']['lotTypes'] as $t) $tp[$t['name']] = $t['price'];
  $ids = []; $lots = [];
  foreach ($in['lots'] as $n) {
    if (empty($n['id']) || empty($n['poly']) || !is_array($n['poly']) || count($n['poly']) < 3) continue;
    $n['id'] = str($n['id'], 40); if (isset($ids[$n['id']])) fail('Duplicate lot ID: ' . $n['id']); $ids[$n['id']] = 1;
    $n['poly'] = array_map(function ($p) { return [round((float)$p[0], 2), round((float)$p[1], 2)]; }, $n['poly']);
    if (!can('lots')) {
      if (isset($old[$n['id']])) { foreach (['status', 'price', 'holder', 'agent', 'reqId', 'saleId', 'notes'] as $k) { if (isset($old[$n['id']][$k])) $n[$k] = $old[$n['id']][$k]; else unset($n[$k]); } }
      else { $n['status'] = 'available'; $n['price'] = isset($tp[@$n['type']]) ? $tp[$n['type']] : 0; unset($n['holder'], $n['agent'], $n['reqId'], $n['saleId']); }
    }
    if (!in_array(@$n['status'], ['available', 'reserved', 'sold', 'unavailable'], true)) $n['status'] = 'available';
    $n['price'] = (float)@$n['price'];
    $lots[] = $n;
  }
  if (!can('lots')) foreach ($site['lots'] as $l) if ($l['status'] !== 'available' && !isset($ids[$l['id']])) fail('Only a manager can remove lots that are reserved or sold: ' . $l['id']);
  $site['lots'] = $lots; $site['world'] = $in['world']; $site['groups'] = isset($in['groups']) ? $in['groups'] : $site['groups'];
  save('site', $site); out([]);
}

if ($a === 'save_lots') {
  need('lots');
  $ch = []; foreach ((isset($in['changes']) ? $in['changes'] : []) as $c) $ch[$c['id']] = $c;
  foreach ($site['lots'] as &$l) if (isset($ch[$l['id']])) foreach (['price', 'status', 'type', 'holder', 'agent', 'desc', 'notes'] as $k) if (isset($ch[$l['id']][$k])) $l[$k] = $k === 'price' ? (float)$ch[$l['id']][$k] : str($ch[$l['id']][$k], 2000);
  unset($l); save('site', $site); out([]);
}

if ($a === 'req_update') {
  $req = load('requests', []); $idx = -1;
  foreach ($req as $i => $r) if ($r['id'] === @$in['id']) $idx = $i;
  if ($idx < 0) fail('Request not found');
  $r = &$req[$idx];
  if ($ME['role'] === 'agent' && @$r['agent'] !== $ME['u']) fail('You do not have permission for this.', 403);
  if ($ME['role'] === 'sales' && $r['kind'] !== 'reservation') fail('You do not have permission for this.', 403);
  $log = function ($x) use (&$r, $ME) { if (!isset($r['log'])) $r['log'] = []; $r['log'][] = ['t' => now(), 'by' => $ME['u'], 'x' => $x]; };
  if (array_key_exists('agent', $in)) { need('assign'); $r['agent'] = str($in['agent'], 30); $log($r['agent'] ? 'Assigned to ' . $r['agent'] : 'Unassigned'); if ($r['agent']) notify([], [$r['agent']], 'New client assigned: ' . $r['name'], "You were assigned {$r['kind']} #{$r['id']}\nClient: {$r['name']} {$r['phone']}\nLot: " . @$r['lotId']); }
  if (array_key_exists('note', $in) && $in['note'] !== @$r['note']) { $r['note'] = str($in['note'], 3000); $log('Note updated'); }
  $st = isset($in['status']) ? $in['status'] : '';
  if ($st && $st !== $r['status']) {
    if (!in_array($st, ['pending', 'new', 'approved', 'rejected', 'cancelled', 'done'], true)) fail('Invalid status');
    $li = -1; foreach ($site['lots'] as $i => $l) if ($l['id'] === @$r['lotId']) $li = $i;
    if ($r['kind'] === 'reservation') {
      if (!in_array($st, ['rejected', 'cancelled', 'pending'], true)) fail('Use the reservation workflow buttons.');
      if ($r['status'] === 'sold') fail('This reservation is already sold.');
      $okAgent = can('agent_ops') && ($ME['role'] !== 'agent' || @$r['agent'] === $ME['u']);
      if ($r['status'] === 'pending' && !$okAgent && !can('sales_ops')) fail('You do not have permission for this.', 403);
      if ($r['status'] !== 'pending' && !can('sales_ops') && !($st === 'pending' && $okAgent && in_array($r['status'], ['rejected', 'cancelled'], true) && empty($r['contract']))) fail('You do not have permission for this.', 403);
      if ($li >= 0 && @$site['lots'][$li]['reqId'] === $r['id'] && $site['lots'][$li]['status'] === 'reserved') { $site['lots'][$li]['status'] = 'available'; unset($site['lots'][$li]['holder'], $site['lots'][$li]['reqId']); save('site', $site); $log('Lot ' . $r['lotId'] . ' released'); }
      if ($st === 'pending') unset($r['contract']);
    }
    $log('Status: ' . $st); $r['status'] = $st;
  }
  $r['updated'] = now(); unset($r);
  save('requests', $req); out([]);
}

if ($a === 'req_delete') { need('reqdelete'); $req = array_values(array_filter(load('requests', []), function ($r) use ($in) { return $r['id'] !== @$in['id']; })); save('requests', $req); out([]); }

/* ---------- reservation workflow: agent -> sales (downpayment) -> reserved -> paid = sold ---------- */
if (in_array($a, ['res_forward', 'res_back', 'res_setdp', 'res_pay', 'res_paydel'], true)) {
  $req = load('requests', []); $idx = -1;
  foreach ($req as $i => $x) if ($x['id'] === @$in['id'] && $x['kind'] === 'reservation') $idx = $i;
  if ($idx < 0) fail('Reservation not found');
  $r = &$req[$idx];
  $log = function ($x) use (&$r, $ME) { if (!isset($r['log'])) $r['log'] = []; $r['log'][] = ['t' => now(), 'by' => $ME['u'], 'x' => $x]; };
  $li = -1; foreach ($site['lots'] as $i => $l) if ($l['id'] === @$r['lotId']) $li = $i;
  $res = [];
  if ($a === 'res_forward') {
    if (!can('agent_ops') || ($ME['role'] === 'agent' && @$r['agent'] !== $ME['u'])) fail('You do not have permission for this.', 403);
    if ($r['status'] !== 'pending') fail('This reservation is not waiting for the agent.');
    if ($li < 0) fail('Lot not found');
    if ($site['lots'][$li]['status'] !== 'available' && @$site['lots'][$li]['reqId'] !== $r['id']) fail('Lot ' . $r['lotId'] . ' is already ' . $site['lots'][$li]['status'] . '. Offer the client another lot.');
    if (empty($r['agent']) && $ME['role'] === 'agent') $r['agent'] = $ME['u'];
    $note = str(@$in['note'], 1500);
    $r['status'] = 'for_sales'; $r['fwdAt'] = now(); if ($note !== '') $r['agentNote'] = $note;
    $log('Agent approved — forwarded to Sales' . ($note !== '' ? ': ' . $note : ''));
    notify(['sales', 'notify'], [], 'Set downpayment: ' . $r['name'] . ' / lot ' . $r['lotId'], "Reservation #{$r['id']} was approved by the agent and needs a downpayment.\nClient: {$r['name']} {$r['phone']}\nLot: {$r['lotId']}\nAgent note: $note");
  }
  if ($a === 'res_back') {
    need('sales_ops'); if ($r['status'] !== 'for_sales') fail('Only reservations waiting for Sales can be sent back.');
    $r['status'] = 'pending'; $log('Sent back to agent' . (!empty($in['note']) ? ': ' . str($in['note'], 500) : ''));
    if (!empty($r['agent'])) notify([], [$r['agent']], 'Reservation returned: ' . $r['name'], 'Sales sent reservation #' . $r['id'] . ' back to you. Reason: ' . str(@$in['note'], 500));
  }
  if ($a === 'res_setdp') {
    need('sales_ops');
    if (!in_array($r['status'], ['for_sales', 'reserved', 'approved'], true)) fail('This reservation is not with Sales.');
    if ($li < 0) fail('Lot not found');
    $lot = &$site['lots'][$li];
    if ($lot['status'] !== 'available' && @$lot['reqId'] !== $r['id']) fail('Lot ' . $lot['id'] . ' is already ' . $lot['status'] . ' by another client.');
    $selling = (can('lots') && (float)@$in['selling'] > 0) ? (float)$in['selling'] : (!empty($r['contract']['selling']) ? (float)$r['contract']['selling'] : (float)$lot['price']);
    $taxRate = !empty($in['applyTax']) ? (float)$biz['taxRate'] : 0; $tax = round($selling * $taxRate / 100, 2);
    $fees = []; foreach ((is_array(@$in['fees']) ? $in['fees'] : []) as $f) { $amt = round(max(0, (float)@$f['amt']), 2); if ($amt > 0 && count($fees) < 12) $fees[] = ['name' => str(@$f['name'] ?: 'Fee', 60), 'amt' => $amt]; }
    $misc = 0; foreach ($fees as $f) $misc += $f['amt']; $misc = round($misc, 2);
    if ($misc > $selling) fail('Misc fees look too high — please check the amounts.');
    $price = round($selling + $tax + $misc, 2);
    $dp = round((float)@$in['dp'], 2); $months = max(0, min(120, (int)@$in['months']));
    if ($dp <= 0 || $dp > $price) fail('Enter a downpayment between 1 and the contract price.');
    $due = str(@$in['dpDue'], 10); if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $due)) fail('Set the downpayment due date.');
    $first = empty($r['contract']);
    $r['contract'] = ['selling' => $selling, 'taxName' => $biz['taxName'], 'taxRate' => $taxRate, 'tax' => $tax, 'fees' => $fees, 'misc' => $misc, 'price' => $price, 'dp' => $dp, 'dpDue' => $due, 'months' => $months, 'monthly' => $months ? round(($price - $dp) / $months, 2) : 0, 'terms' => str(@$in['terms'], 200), 'setBy' => $ME['u'], 'setAt' => now()];
    $lot['status'] = 'reserved'; $lot['holder'] = $r['name']; $lot['reqId'] = $r['id']; $lot['agent'] = isset($r['agent']) ? $r['agent'] : ''; unset($lot);
    $r['status'] = 'reserved';
    save('site', $site);
    $log(($first ? 'Downpayment set' : 'Terms updated') . ': ' . money($dp) . " due $due" . ($months ? ", balance in $months months" : ', balance in full') . ' — lot ' . $r['lotId'] . ' RESERVED');
    if (!empty($r['agent'])) notify([], [$r['agent']], 'Lot ' . $r['lotId'] . ' reserved for ' . $r['name'], 'Downpayment ' . money($dp) . " due $due.");
  }
  if ($a === 'res_pay') {
    need('payments');
    if (!in_array($r['status'], ['reserved', 'approved'], true) || empty($r['contract'])) fail('Set the downpayment first.');
    $amt = round((float)@$in['amt'], 2); if ($amt <= 0) fail('Enter the amount received.');
    $before = paid_of($r);
    if (!isset($r['payments'])) $r['payments'] = [];
    $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)@$in['date']) ? $in['date'] : gmdate('Y-m-d');
    $r['payments'][] = ['id' => uidp('P'), 'amt' => $amt, 'date' => $date, 'ref' => str(@$in['ref'], 60), 'method' => str(@$in['method'], 30), 'by' => $ME['u'], 't' => now()];
    $total = $before + $amt;
    $log('Payment ' . money($amt) . (!empty($in['ref']) ? ' (OR ' . str($in['ref'], 60) . ')' : '') . ' — total paid ' . money($total));
    if ($before < $r['contract']['dp'] && $total >= $r['contract']['dp']) { $r['dpPaidAt'] = now(); $log('Downpayment complete'); }
    $res['sold'] = false;
    if ($total >= $r['contract']['price'] - 0.009) {
      do_sell(['lotId' => $r['lotId'], 'reqId' => $r['id'], 'buyer' => $r['name'], 'phone' => @$r['phone'], 'price' => !empty($r['contract']['selling']) ? $r['contract']['selling'] : $r['contract']['price'], 'total' => $r['contract']['price'], 'tax' => (float)@$r['contract']['tax'], 'agent' => @$r['agent'], 'date' => $date, 'terms' => $r['contract']['months'] ? $r['contract']['months'] . ' months' : 'Full payment']);
      $r['status'] = 'sold'; $log('Fully paid — SOLD'); $res['sold'] = true;
    }
  }
  if ($a === 'res_paydel') {
    need('payfix');
    if ($r['status'] === 'sold') fail('Sold accounts cannot be changed. Delete the sale record first.');
    $keep = []; $gone = null; foreach ((isset($r['payments']) ? $r['payments'] : []) as $p) { if ($p['id'] === @$in['pid']) $gone = $p; else $keep[] = $p; }
    if (!$gone) fail('Payment not found');
    $r['payments'] = $keep; $log('Payment ' . money($gone['amt']) . ' removed (correction)');
  }
  $r['updated'] = now(); unset($r);
  save('requests', $req); out($res);
}

if ($a === 'sell') {
  need('sell');
  $s = do_sell($in);
  if ($s['reqId']) { $req = load('requests', []); foreach ($req as &$r) if ($r['id'] === $s['reqId']) { $r['status'] = 'sold'; $r['log'][] = ['t' => now(), 'by' => $ME['u'], 'x' => 'Sold']; } unset($r); save('requests', $req); }
  out(['sale' => $s]);
}

if ($a === 'sale_update') {
  if (!can('commission')) { need('commission_pay'); foreach (array_keys($in) as $k) if ($k !== 'id' && $k !== 'paid') fail('You do not have permission for this.', 403); }
  $sales = load('sales', []); $found = false;
  foreach ($sales as &$s) if ($s['id'] === @$in['id']) {
    $found = true;
    if (array_key_exists('paid', $in)) { $s['paid'] = !empty($in['paid']); $s['paidDate'] = $s['paid'] ? gmdate('Y-m-d') : ''; }
    if (array_key_exists('agent', $in) || array_key_exists('rate', $in) || array_key_exists('price', $in)) {
      if (array_key_exists('agent', $in)) $s['agent'] = str($in['agent'], 30);
      if (array_key_exists('rate', $in)) $s['rate'] = (float)$in['rate'];
      if (array_key_exists('price', $in)) $s['price'] = (float)$in['price'];
      $s['amount'] = $s['agent'] ? round($s['price'] * $s['rate']) / 100 : 0;
      foreach ($site['lots'] as &$l) if (@$l['saleId'] === $s['id']) $l['agent'] = $s['agent']; unset($l); save('site', $site);
    }
  }
  unset($s); if (!$found) fail('Sale not found');
  save('sales', $sales); out([]);
}

if ($a === 'sale_delete') {
  need('commission');
  $sales = load('sales', []); $keep = []; $del = null;
  foreach ($sales as $s) { if ($s['id'] === @$in['id']) $del = $s; else $keep[] = $s; }
  save('sales', $keep);
  if ($del && !empty($in['restore'])) { foreach ($site['lots'] as &$l) if ($l['id'] === $del['lotId'] && @$l['saleId'] === $del['id']) { $l['status'] = 'available'; unset($l['holder'], $l['agent'], $l['saleId'], $l['reqId']); } unset($l); save('site', $site); }
  out([]);
}

if (in_array($a, ['chat_reply', 'chat_read', 'chat_assign', 'chat_delete'], true)) {
  $chats = load('chats', []); $tid = (string)@$in['tid'];
  if (!isset($chats[$tid])) fail('Chat not found');
  $t = &$chats[$tid];
  if ($a === 'chat_reply') {
    need('chat');
    if ($ME['role'] === 'agent' && !empty($t['agent']) && $t['agent'] !== $ME['u']) fail('You do not have permission for this.', 403);
    if ($ME['role'] === 'agent' && empty($t['agent'])) $t['agent'] = $ME['u'];
    $x = str(@$in['text'], 3000); if ($x === '') fail('Empty message');
    $t['msgs'][] = ['f' => 'a', 't' => now(), 'x' => $x, 'by' => $ME['name']]; $t['uv'] = (int)@$t['uv'] + 1; $t['ua'] = 0; $t['updated'] = now();
  }
  if ($a === 'chat_read') $t['ua'] = 0;
  if ($a === 'chat_assign') { need('assign'); $t['agent'] = str(@$in['agent'], 30); }
  unset($t);
  if ($a === 'chat_delete') { need('chatdelete'); unset($chats[$tid]); }
  save('chats', $chats); out([]);
}

if ($a === 'upload') {
  need('upload');
  if (empty($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) fail('Upload failed. The file may be too large for your hosting (check upload_max_filesize).');
  $f = $_FILES['file'];
  if ($f['size'] > 15 * 1024 * 1024) fail('File too large (max 15 MB)');
  $info = @getimagesize($f['tmp_name']);
  $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
  if (!$info || !isset($ext[$info['mime']])) fail('Only JPG, PNG, WEBP or GIF images are allowed');
  $kind = preg_replace('/[^a-z]/', '', (string)@$_POST['kind']) ?: 'img';
  $name = $kind . '-' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.' . $ext[$info['mime']];
  if (!move_uploaded_file($f['tmp_name'], UPL . $name)) fail('Could not save the file. Check write permission on datafile/uploads', 500);
  @chmod(UPL . $name, 0644);
  out(['url' => 'datafile/uploads/' . $name]);
}

if ($a === 'user_save') {
  need('users');
  $un = strtolower(trim((string)@$in['u']));
  if (!preg_match('/^[a-z0-9._-]{3,30}$/', $un)) fail('Username: 3–30 letters, numbers, dot, dash or underscore.');
  $role = in_array(@$in['role'], $ROLES, true) ? $in['role'] : 'agent';
  $idx = -1; foreach ($users as $i => $u) if ($u['u'] === $un) $idx = $i;
  if ($idx < 0) { if (empty($in['password'])) fail('Set a password for the new user.'); $users[] = ['u' => $un, 'created' => now(), 'rate' => '']; $idx = count($users) - 1; }
  if ($un === $ME['u'] && $role !== 'admin') fail('You cannot remove your own admin role.');
  if ($un === $ME['u'] && isset($in['active']) && $in['active'] === false) fail('You cannot deactivate yourself.');
  $users[$idx]['name'] = str(@$in['name'] ?: $un, 80); $users[$idx]['role'] = $role;
  $users[$idx]['phone'] = str(@$in['phone'], 30); $users[$idx]['email'] = str(@$in['email'], 120);
  $users[$idx]['active'] = !isset($in['active']) || $in['active'] !== false;
  if (!empty($in['password'])) { if (strlen($in['password']) < 8) fail('Password must be at least 8 characters.'); $users[$idx]['h'] = password_hash($in['password'], PASSWORD_DEFAULT); }
  save('users', $users); out([]);
}

if ($a === 'user_delete') {
  need('users'); if (@$in['u'] === $ME['u']) fail('You cannot delete yourself.');
  $users = array_values(array_filter($users, function ($u) use ($in) { return $u['u'] !== @$in['u']; })); save('users', $users); out([]);
}

if ($a === 'password') {
  if (!password_verify((string)@$in['old'], $ME['h'])) fail('Current password is wrong.');
  if (strlen((string)@$in['new']) < 8) fail('New password must be at least 8 characters.');
  foreach ($users as &$u) if ($u['u'] === $ME['u']) $u['h'] = password_hash($in['new'], PASSWORD_DEFAULT); unset($u);
  save('users', $users); out([]);
}

if ($a === 'export') {
  need('system');
  $d = $site; $d['requests'] = load('requests', []); $d['chats'] = load('chats', []); $d['sales'] = load('sales', []); $d['biz'] = $biz; $d['users'] = $users;
  out(['data' => $d]);
}

if ($a === 'import') {
  need('system');
  $d = @$in['data']; if (!is_array($d) || empty($d['settings']) || !isset($d['lots'])) fail('Invalid backup file');
  save('site', ['settings' => $d['settings'], 'world' => $d['world'], 'groups' => $d['groups'], 'lots' => $d['lots']]);
  save('requests', isset($d['requests']) ? $d['requests'] : []); save('chats', isset($d['chats']) ? (object)$d['chats'] : (object)[]); save('sales', isset($d['sales']) ? $d['sales'] : []);
  if (!empty($d['biz'])) save('biz', $d['biz']);
  // users: only accept server-format hashes (from a server backup); otherwise keep current accounts
  if (!empty($d['users']) && is_array($d['users'])) {
    $ok = array_values(array_filter($d['users'], function ($u) { return !empty($u['h']) && strpos($u['h'], '$') === 0; }));
    $hasAdmin = false; foreach ($ok as $u) if ($u['role'] === 'admin' && (!isset($u['active']) || $u['active'] !== false)) $hasAdmin = true;
    if ($ok && $hasAdmin) save('users', $ok);
  }
  out([]);
}

if ($a === 'reset') {
  need('system');
  install_fresh();
  out([]);
}

fail('Unknown action', 404);
