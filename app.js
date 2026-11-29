const $ = (s) => document.querySelector(s);
const view = $('#view');
const MASK = '••••••••••••••••';
const TOKEN_KEY = 'fp_session';
let timer = null;
let range = 'today';
let fw = 'html';
let showKey = false;

const getToken = () => localStorage.getItem(TOKEN_KEY);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const tile = (cls, icon, label, value) =>
  `<div class="tile ${cls}"><span class="ico">${icon}</span><span class="lbl">${label}</span><strong>${value}</strong></div>`;
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

async function api(url, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (getToken()) headers.Authorization = 'Bearer ' + getToken();
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    showLogin();
    throw new Error('Please sign in again.');
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.hidden = true), 2800);
}

function copyText(text, label) {
  navigator.clipboard.writeText(text).then(
    () => toast(label + ' copied'),
    () => toast('Copy failed. Select the text and copy it manually.', true)
  );
}

function locked(title, text) {
  view.innerHTML = `
    <header class="head"><h1 class="greet">${title}</h1></header>
    <div class="card lock"><p>${text}</p><a class="btn primary" href="#integration">Go to Integration</a></div>`;
}

const getStatus = () => api('/api/status');

// ---------- sign-in ----------
async function showLogin() {
  clearInterval(timer);
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#loginNote').textContent = '';
  const cfg = await fetch('/api/config').then((r) => r.json());
  const init = () => {
    google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: onGoogle });
    google.accounts.id.renderButton($('#gbtn'), { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 280 });
  };
  if (window.google?.accounts) return init();
  const wait = setInterval(() => {
    if (window.google?.accounts) { clearInterval(wait); init(); }
  }, 200);
}

async function onGoogle(resp) {
  try {
    const r = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: resp.credential }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    localStorage.setItem(TOKEN_KEY, data.token);
    startApp();
  } catch (e) {
    $('#loginNote').textContent = e.message;
  }
}

function setIdentity(st) {
  const name = st.signedInName || 'Account';
  $('#who').textContent = name;
  $('#email').textContent = st.signedInEmail || '';
  $('#avatar').textContent = name.charAt(0).toUpperCase();
}

async function startApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  try {
    setIdentity(await getStatus());
  } catch {
    if (!getToken()) return;
  }
  route();
}

$('#logoutBtn').onclick = async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  localStorage.removeItem(TOKEN_KEY);
  openDrawer(false);
  showLogin();
};

// ---------- side menu ----------
function openDrawer(open) {
  $('#drawer').classList.toggle('open', open);
  $('#overlay').hidden = !open;
}
$('#menuBtn').onclick = () => openDrawer(true);
$('#closeBtn').onclick = () => openDrawer(false);
$('#overlay').onclick = () => openDrawer(false);
document.querySelectorAll('[data-tab]').forEach((a) => a.addEventListener('click', () => openDrawer(false)));

// ---------- dashboard ----------
async function pageDashboard() {
  const st = await getStatus();
  const first = (st.signedInName || '').split(' ')[0] || 'there';
  const imap = !st.connected
    ? '<span class="pill-bad">Gmail not connected</span>'
    : st.lastError
      ? '<span class="pill-bad">IMAP Sync Error</span>'
      : '<span class="pill-ok">IMAP Sync Healthy</span>';

  view.innerHTML = `
    <header class="head">
      <h1 class="greet">${greeting()}, ${esc(first)} 👋</h1>
      <p class="muted">Here's what's happening with your API today.</p>
    </header>
    <div class="pill-row">${imap}</div>
    <div class="seg">
      <button data-range="today" class="${range === 'today' ? 'on' : ''}">Today</button>
      <button data-range="all" class="${range === 'all' ? 'on' : ''}">All time</button>
    </div>
    <section class="grid" id="tiles"></section>`;
  view.querySelectorAll('[data-range]').forEach((b) =>
    (b.onclick = () => { range = b.dataset.range; route(); }));

  const paint = async () => {
    try {
      const d = await api('/api/dashboard?range=' + range);
      $('#tiles').innerHTML = [
        tile('rev', '₹', range === 'today' ? 'Revenue today' : 'Total revenue', money(d.rangeReceived)),
        tile('req', '↗', 'Total requests', d.requests),
        tile('ok', '✓', 'Successful', d.successCount),
        tile('bad', '!', 'Failed / pending', d.failedCount + d.pendingCount),
      ].join('');
    } catch (e) { toast(e.message, true); }
  };
  await paint();
  timer = setInterval(paint, 5000);
}

// ---------- test payment ----------
const orderRow = (o) => `
  <li class="order">
    <div class="ord-top"><strong>${money(o.amount)}</strong><span class="pill ${o.status}">${o.status}</span></div>
    <span class="muted small">${when(o.createdAt)}</span>
    <code class="link">${esc(location.origin + o.pay_url)}</code>
    <div class="acts">
      <button class="btn small" data-act="open" data-id="${o.id}">Open</button>
      ${o.status !== 'pending' ? `<button class="btn small ghost" data-act="clear" data-id="${o.id}">Clear</button>` : ''}
    </div>
  </li>`;

async function pageTest() {
  const st = await getStatus();
  if (!st.connected)
    return locked('Test payment', 'Connect your Gmail in Integration first. Payments are only confirmed after the inbox connects.');

  view.innerHTML = `
    <header class="head"><h1 class="greet">Test payment</h1>
      <p class="muted">Each payment gets its own amount, from +₹0.01 to +₹0.20, so every payment matches the right email.</p></header>
    <form class="card row" id="payForm">
      <label class="field"><span>Amount (₹)</span><input id="amt" inputmode="decimal" placeholder="10" autocomplete="off" required></label>
      <button class="btn primary" type="submit">Pay</button>
    </form>
    <div class="split"><h2>Payment links</h2><button class="btn small ghost" id="clearDone" type="button">Clear finished</button></div>
    <ul class="orders" id="orders"></ul>`;

  const list = async () => {
    try {
      const orders = await api('/api/orders');
      $('#orders').innerHTML = orders.length
        ? orders.map(orderRow).join('')
        : '<li class="empty">No payment links yet. Enter an amount and tap Pay.</li>';
    } catch (e) { toast(e.message, true); }
  };

  $('#payForm').onsubmit = async (e) => {
    e.preventDefault();
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups for this site, then tap Pay again.', true);
    try {
      const o = await api('/api/orders', { method: 'POST', body: { amount: $('#amt').value } });
      w.location.href = o.pay_url;
      $('#amt').value = '';
      toast('Payment window opened for ' + money(o.amount));
      list();
    } catch (err) {
      w.close();
      toast(err.message, true);
    }
  };

  $('#clearDone').onclick = async () => {
    await api('/api/orders', { method: 'DELETE' }).catch((err) => toast(err.message, true));
    list();
  };

  $('#orders').onclick = async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'open') window.open('/pay.html?id=' + b.dataset.id, '_blank');
    if (b.dataset.act === 'clear') {
      await api('/api/orders/' + b.dataset.id, { method: 'DELETE' }).catch((err) => toast(err.message, true));
      list();
    }
  };

  await list();
  timer = setInterval(list, 4000);
}

// ---------- integration ----------
async function pageIntegration() {
  const st = await getStatus();
  view.innerHTML = `
    <header class="head"><h1 class="greet">Integration</h1>
      <p class="muted">Connect the Gmail that receives your FamePay alerts. Test payments and the API unlock after this succeeds.</p></header>
    ${st.connected ? `
      <div class="card split">
        <div><strong>Connected</strong>
          <p class="muted">${esc(st.email)} · inbox checked every 8 seconds</p>
          ${st.lastError ? `<p class="err">${esc(st.lastError)}</p>` : ''}
        </div>
        <button class="btn small ghost" id="disconnect" type="button">Disconnect</button>
      </div>` : ''}
    <form class="card form" id="intForm">
      <label class="field"><span>Gmail address</span>
        <input name="email" type="email" value="${esc(st.email || '')}" placeholder="you@gmail.com" required></label>
      <label class="field"><span>Google app password</span>
        <input name="appPassword" type="password" value="${st.connected ? MASK : ''}" placeholder="xxxx xxxx xxxx xxxx" autocomplete="new-password" required></label>
      <label class="field"><span>FamePay UPI ID</span>
        <input name="upiId" value="${esc(st.upiId || '')}" placeholder="yourname@fam" required></label>
      <label class="field"><span>Merchant name (shown on payment page)</span>
        <input name="merchantName" value="${esc(st.merchantName || '')}" placeholder="Your shop name"></label>
      <button class="btn primary wide" type="submit">${st.connected ? 'Save and reconnect' : 'Connect'}</button>
    </form>`;

  $('#intForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const keep = f.appPassword === MASK;
    try {
      await api('/api/integration', { method: 'POST', body: { ...f, keep } });
      toast('Gmail connected');
      location.hash = '#test';
    } catch (err) { toast(err.message, true); }
  };

  const d = $('#disconnect');
  if (d) d.onclick = async () => {
    await api('/api/integration', { method: 'DELETE' });
    toast('Disconnected');
    pageIntegration();
  };
}

// ---------- API docs: instructions an AI can follow ----------
const SHARED_DOCS = `ROLE
You are adding the FamGateway payment system to the user's project. Follow every rule below exactly. Do not invent endpoints, fields, or URLs. If anything is missing or contradictory, ask the developer before implementing.

GATEWAY CONFIG
- Base URL: __BASE__/api/v1 (always use this full URL, never a relative path)
- API key: __KEY__
- Every gateway request sends the header X-API-Key: __KEY__
- Every POST sends the header Content-Type: application/json

SECURITY RULES (mandatory)
- The API key must stay on YOUR SERVER only, stored in an environment variable or server config.
- Never put the API key in HTML, CSS, browser JavaScript, Flutter, Android, or any app a customer can download or inspect.
- Your frontend calls YOUR server (for example /create_payment.php). Your server calls FamGateway. The customer never receives the API key.
- Never accept a user ID or wallet balance from the frontend as trusted. Link each payment to the logged-in user on your server.
- Never credit a balance from URL parameters.

UNIVERSAL RULES
1. Use only the endpoints listed in this document. Do not guess or change paths.
2. Validate the amount on your server before creating a payment (0.01 to 100000).
3. Save the returned id in your database, with the user id and requested_amount, before sending the customer to pay_url.
4. Use pay_url exactly as returned. Open it in the same tab.
5. Show the payable amount (amount) exactly as returned. Never calculate or guess it.
6. Credit only requested_amount, and only after your SERVER confirms status "success" with GET /payments/{id}.
7. Credit each payment id only once. Use a unique constraint on the id and a database transaction.
8. Never credit failed or pending payments.
9. Reloading any page must never credit the same payment twice.

HOW THE GATEWAY WORKS
Each payment gets a unique payable amount: requested amount + 0.01 to 0.20. Example: 10 becomes 10.07. The customer scans the QR on pay_url and pays that exact amount. The gateway reads the owner's Gmail for the bank alert and sets the payment to success.

ENDPOINT 1: CREATE A PAYMENT (server only)
POST __BASE__/payments
Headers: Content-Type: application/json, X-API-Key: __KEY__
Body: {"amount": 10, "return_url": "https://yoursite.com/wallet"}
- amount: required, 0.01 to 100000, decimals allowed.
- return_url: optional. Must start with http:// or https://.
Response, HTTP 200:
{
  "id": "a1b2c3d4e5f60718",
  "requested_amount": 10,
  "amount": 10.07,
  "status": "pending",
  "return_url": "https://yoursite.com/wallet",
  "pay_url": "__BASE__/pay.html?id=a1b2c3d4e5f60718",
  "expires_at": 1731400180000
}
- id: save it with the user id and requested_amount.
- amount: the exact payable amount to show the customer.
- requested_amount: the amount to credit on success.
- pay_url: send the customer here, unchanged.
- expires_at: Unix time in milliseconds. The payment expires after this time.

ENDPOINT 2: CHECK A PAYMENT (server only)
GET __BASE__/payments/{id}
Headers: X-API-Key: __KEY__
Response, HTTP 200:
{
  "id": "a1b2c3d4e5f60718",
  "requested_amount": 10,
  "amount": 10.07,
  "status": "pending",
  "paid_at": null
}
status values:
- pending: keep checking.
- success: credit requested_amount once, then stop checking.
- failed: credit nothing, then stop checking.

RETURN URL
After payment, the gateway sends the customer to return_url with these query parameters added: payment_id, status, amount, requested_amount. Use payment_id only to look up the payment. Always verify it with ENDPOINT 2 on your server before crediting. Never trust the status parameter.

POLLING RULES
- Check every 3 seconds. Never faster.
- Stop when status is success or failed.
- Stop after expires_at + 60 seconds and treat the payment as failed.
- Check from your server, so a page reload can continue the check.

CREDITING RULES
- Credit only requested_amount. Never amount.
- Credit only after ENDPOINT 2 returns status success.
- Store the payment id with a unique constraint.
- In one transaction: insert the id, then add the balance only if the insert succeeded.
- A second attempt with the same id must change nothing.

ERROR HANDLING (handle every case)
- 400: invalid amount or return_url. Show the "error" text to the developer, and a safe message to the customer.
- 401: missing or wrong X-API-Key. Log it, show "Payment service unavailable." Never show the key.
- 403: Gmail is not connected on the gateway. Show "Payment service not ready."
- 404: unknown payment id. Stop checking and mark it failed only after confirming the id is correct.
- 429: too many pending payments for this amount. Tell the customer to wait one minute and try again.
- 5xx: temporary gateway error. Retry the status check after 5 seconds, up to the expiry limit. Never create a new payment automatically.
- Network failure or timeout: retry the same GET request. Never call POST again after a failure, because that creates a duplicate payment.
- Empty, plain-text, or malformed response: do not crash. Treat it like a temporary error and retry the status check.
- Always check the HTTP status code and content type before parsing JSON.

ORDER OF OPERATIONS
1. The customer enters an amount on your site. Your frontend sends it to YOUR server.
2. Your server validates the amount and the logged-in user, calls ENDPOINT 1, and saves id, user id, requested_amount, and status pending.
3. Your frontend opens pay_url in the same tab.
4. The customer pays the amount shown on the gateway page. The gateway sends them to return_url.
5. Your server calls ENDPOINT 2 with payment_id. If status is success and the id is not yet credited, credit requested_amount once for that user.
6. Show the updated balance. If the status is still pending, keep checking every 3 seconds on the server.

TESTING CHECKLIST (complete every item before going live)
1. Create a payment for 10. Confirm amount is between 10.01 and 10.20.
2. Open pay_url. Confirm the amount shown equals amount.
3. Pay exactly that amount. Confirm the success page appears and the customer reaches return_url.
4. On return_url, confirm the server verifies success and credits 10 (requested_amount), not 10.07.
5. Reload return_url. Confirm the balance is not credited twice.
6. Let a payment expire. Confirm nothing is credited.
7. Use a wrong API key on a test server. Confirm the error is handled and the key is never shown.
8. Turn off internet or use a wrong base URL. Confirm the app shows a safe message and creates no duplicate payments.
9. Let two different users pay. Confirm each balance is credited to the correct user.
10. Do not declare the integration complete until a real payment has succeeded end to end.
`;

const FW_DOCS = {
  html: {
    label: 'HTML',
    title: 'HTML frontend (calls your own server)',
    body: `YOUR TASK: build the customer page. The page never talks to FamGateway directly and never contains the API key.
Step 1: Build the server endpoint create_payment.php (see PHP docs). It must check that the user is logged in.
Step 2: Save the code below as index.html on your website.
Step 3: The page sends the amount to YOUR server, then opens pay_url in the same tab.
Step 4: Crediting happens on the server when the customer returns to wallet_return.php. Never credit in this page.

--- FILE: index.html ---
<!DOCTYPE html>
<html>
<body>
<input id="amount" type="number" value="10" min="0.01" step="0.01">
<button id="payBtn" onclick="pay()">Pay</button>
<p id="msg"></p>
<script>
async function pay() {
  const msg = document.getElementById("msg");
  const btn = document.getElementById("payBtn");
  const amount = Number(document.getElementById("amount").value);
  btn.disabled = true;
  msg.textContent = "Creating your payment...";
  let r, data;
  try {
    r = await fetch("/create_payment.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amount })
    });
    data = await r.json().catch(() => null);
  } catch (e) {
    msg.textContent = "Network problem. Check your connection and try again. Nothing was charged.";
    btn.disabled = false;
    return;
  }
  if (!r.ok || !data || !data.pay_url) {
    msg.textContent = (data && data.error) || "Payment service is busy. Please try again.";
    btn.disabled = false;
    return;
  }
  window.location.href = data.pay_url;
}
</script>
</body>
</html>
--- END FILE ---`,
  },

  php: {
    label: 'PHP',
    title: 'PHP (recommended for real websites)',
    body: `YOUR TASK: add FamGateway to a PHP website. All gateway calls happen on the server. The API key lives in the server config only.
Step 1: Enable the PHP curl, session, and pdo_sqlite extensions.
Step 2: Create famepay.php (gateway helper). It handles network errors and invalid responses.
Step 3: Create create_payment.php. Your frontend calls it. It checks the login, validates the amount, creates the payment, and saves it for that user.
Step 4: Create wallet_return.php. The customer lands here after paying. It verifies the payment on the server and credits once.

--- FILE: famepay.php ---
<?php
const FP_BASE = "__BASE__/api/v1";
const FP_KEY = "__KEY__";

// Returns [http_code, data_array_or_null, error_message_or_null]
function fp_call($method, $path, $body = null) {
    $ch = curl_init(FP_BASE . $path);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ["Content-Type: application/json", "X-API-Key: " . FP_KEY]);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    $res = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($res === false) return [0, null, "network: " . $err];
    $data = json_decode($res, true);
    if (!is_array($data)) return [$code, null, "invalid response"];
    return [$code, $data, null];
}
--- END FILE ---

--- FILE: create_payment.php ---
<?php
session_start();
require "famepay.php";
header("Content-Type: application/json");

if (empty($_SESSION["user_id"])) {
    http_response_code(401);
    echo json_encode(["error" => "Please log in first."]);
    exit;
}

$body = json_decode(file_get_contents("php://input"), true);
$amount = (float)($body["amount"] ?? 0);
if ($amount < 0.01 || $amount > 100000) {
    http_response_code(400);
    echo json_encode(["error" => "Enter an amount between 0.01 and 100000."]);
    exit;
}

[$code, $res, $err] = fp_call("POST", "/payments", [
    "amount" => $amount,
    "return_url" => "https://yoursite.com/wallet_return.php",
]);

if ($err !== null || $code >= 500 || $code === 0) {
    http_response_code(503);
    echo json_encode(["error" => "Payment service is busy. Please try again."]);
    exit;
}
if ($code !== 200 || !isset($res["id"])) {
    http_response_code($code ?: 502);
    echo json_encode(["error" => $res["error"] ?? "Payment could not be created."]);
    exit;
}

// Save the payment for this user BEFORE sending them to pay_url
$pdo = new PDO("sqlite:wallet.db");
$pdo->exec("CREATE TABLE IF NOT EXISTS pending_payments (id TEXT PRIMARY KEY, user_id TEXT, requested_amount REAL, status TEXT DEFAULT 'pending')");
$pdo->prepare("INSERT INTO pending_payments (id, user_id, requested_amount) VALUES (?, ?, ?)")
    ->execute([$res["id"], (string)$_SESSION["user_id"], $res["requested_amount"]]);

echo json_encode(["id" => $res["id"], "pay_url" => $res["pay_url"]]);
--- END FILE ---

--- FILE: wallet_return.php ---
<?php
session_start();
require "famepay.php";

if (empty($_SESSION["user_id"])) { header("Location: /login.php"); exit; }
$userId = (string)$_SESSION["user_id"];
$id = $_GET["payment_id"] ?? "";

$pdo = new PDO("sqlite:wallet.db");
$pdo->exec("CREATE TABLE IF NOT EXISTS pending_payments (id TEXT PRIMARY KEY, user_id TEXT, requested_amount REAL, status TEXT DEFAULT 'pending')");
$pdo->exec("CREATE TABLE IF NOT EXISTS credited_payments (id TEXT PRIMARY KEY, user_id TEXT, requested_amount REAL)");
$pdo->exec("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, balance REAL DEFAULT 0)");

// Only this user's own payments can be checked or credited
$own = $pdo->prepare("SELECT id FROM pending_payments WHERE id = ? AND user_id = ?");
$own->execute([$id, $userId]);
if (!$own->fetch()) { exit("Payment not found for this account."); }

// Verify with the gateway (never trust URL parameters)
[$code, $p, $err] = fp_call("GET", "/payments/" . urlencode($id));
if ($err !== null || $code >= 500 || $code === 0) {
    exit("Payment check is temporarily unavailable. Refresh this page in a few seconds.");
}
if ($code !== 200 || !isset($p["status"])) { exit("Payment could not be verified."); }
if ($p["status"] === "pending") { exit("Payment still pending. Refresh in a few seconds."); }
if ($p["status"] === "failed") { exit("Payment expired. Nothing was added to your wallet."); }

// status is success: credit requested_amount ONCE, in one transaction
if ($p["status"] === "success") {
    $pdo->beginTransaction();
    $ins = $pdo->prepare("INSERT OR IGNORE INTO credited_payments (id, user_id, requested_amount) VALUES (?, ?, ?)");
    $ins->execute([$id, $userId, $p["requested_amount"]]);
    if ($ins->rowCount() === 1) {
        $pdo->prepare("INSERT OR IGNORE INTO users (id, balance) VALUES (?, 0)")->execute([$userId]);
        $pdo->prepare("UPDATE users SET balance = balance + ? WHERE id = ?")->execute([$p["requested_amount"], $userId]);
        $pdo->prepare("UPDATE pending_payments SET status = 'credited' WHERE id = ?")->execute([$id]);
    }
    $pdo->commit();
}

header("Location: /wallet.php");
--- END FILE ---

Browser side: the page calls YOUR create_payment.php with {"amount": 10}, then opens the returned pay_url in the same tab. Never call the gateway URL from the browser.`,
  },

  python: {
    label: 'Python',
    title: 'Python (Flask, Django, or scripts)',
    body: `YOUR TASK: add FamGateway to a Python project. Keep the API key in an environment variable on the server.
Step 1: Run: pip install requests
Step 2: Set the environment variable FAMGATEWAY_KEY to your API key on the server. Do not hard-code it in client code.
Step 3: Create famepay.py with the code below.
Step 4: Create the payment with create_payment, save it for the logged-in user, then send the customer to pay_url.
Step 5: Verify with wait_for_payment on the server. Credit requested_amount once per id.

--- FILE: famepay.py ---
import os
import time
import requests

BASE = "__BASE__/api/v1"
KEY = os.environ.get("FAMGATEWAY_KEY", "__KEY__")
HEADERS = {"X-API-Key": KEY, "Content-Type": "application/json"}

def fg_request(method, path, body=None):
    # Returns (http_status, data). Status 0 means a network failure.
    try:
        r = requests.request(method, BASE + path, json=body, headers=HEADERS, timeout=15)
    except requests.RequestException as e:
        return 0, {"error": "network: " + str(e)}
    try:
        data = r.json()
    except ValueError:
        data = {"error": "invalid response"}
    return r.status_code, data

def create_payment(amount, return_url):
    code, data = fg_request("POST", "/payments", {"amount": amount, "return_url": return_url})
    if code != 200:
        raise RuntimeError(data.get("error", "Payment could not be created"))
    return data  # id, requested_amount, amount, pay_url, expires_at

def wait_for_payment(payment_id, expires_at_ms):
    deadline = expires_at_ms + 60000
    while time.time() * 1000 < deadline:
        time.sleep(3)
        code, p = fg_request("GET", "/payments/" + payment_id)
        if code == 200 and p.get("status") in ("success", "failed"):
            return p
        if code == 404:
            return {"status": "failed"}
        if code in (401, 403):
            raise RuntimeError("Gateway configuration problem. Check the API key.")
        # 0 (network), 5xx, or invalid response: keep checking. Never create a new payment here.
    return {"status": "failed"}
--- END FILE ---

Usage (server side only):
p = create_payment(10, "https://yoursite.com/wallet")
# save p["id"], the user id, and requested_amount 10 in your database, then redirect the customer to p["pay_url"]
result = wait_for_payment(p["id"], p["expires_at"])
if result["status"] == "success":
    # credit requested_amount (10) once for this user, using a unique constraint on p["id"]
    pass`,
  },

  flutter: {
    label: 'Flutter',
    title: 'Flutter (calls your own server)',
    body: `YOUR TASK: add payments to a Flutter app. The app calls YOUR server only. The API key stays on your server and never goes into the app.
Step 1: Run: flutter pub add http url_launcher
Step 2: Create lib/payment_service.dart with the code below. Set myServer to your website address.
Step 3: The server endpoint create_payment.php must be built first (see PHP docs). It needs the logged-in user's session. Send the same login cookie or token your app uses.
Step 4: Open the returned pay_url in the browser. Never credit balances in the app. Your server credits the wallet after verification.

--- FILE: lib/payment_service.dart ---
import 'dart:convert';
import 'package:http/http.dart' as http;

const String myServer = 'https://yoursite.com';

// Asks YOUR server to create a payment. Returns {id, pay_url}.
Future<Map<String, dynamic>> startPayment(double amount) async {
  late http.Response res;
  try {
    res = await http
        .post(
          Uri.parse(myServer + '/create_payment.php'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({'amount': amount}),
        )
        .timeout(const Duration(seconds: 20));
  } catch (e) {
    throw Exception('Network problem. Nothing was charged. Please try again.');
  }

  Map<String, dynamic> data;
  try {
    data = jsonDecode(res.body) as Map<String, dynamic>;
  } catch (e) {
    throw Exception('Unexpected server response. Please try again.');
  }

  if (res.statusCode != 200) {
    throw Exception(data['error'] ?? 'Payment could not be started.');
  }
  return data;
}
--- END FILE ---

Usage:
final p = await startPayment(10);
await launchUrl(Uri.parse(p['pay_url']), mode: LaunchMode.externalApplication);
// Show "Waiting for payment". Refresh the wallet screen from your server after the customer returns.`,
  },

  java: {
    label: 'Java',
    title: 'Java (server side, Java 11+ and Gson)',
    body: `YOUR TASK: add FamGateway to a Java server. The API key is read from an environment variable on the server.
Step 1: Add the Gson dependency (com.google.code.gson:gson).
Step 2: Set the environment variable FAMGATEWAY_KEY on the server.
Step 3: Create FamePay.java with the code below.
Step 4: Create the payment, save it for the logged-in user, then send the customer to pay_url.
Step 5: Verify with waitForPayment on the server. Credit requested_amount once per id.

--- FILE: FamePay.java ---
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class FamePay {
    static final String BASE = "__BASE__/api/v1";
    static final String KEY = System.getenv("FAMGATEWAY_KEY") != null ? System.getenv("FAMGATEWAY_KEY") : "__KEY__";
    static final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    // Returns the HTTP status (0 on network failure) and the parsed body (or an error object)
    static Object[] call(HttpRequest req) {
        try {
            HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
            JsonObject body;
            try {
                body = JsonParser.parseString(res.body()).getAsJsonObject();
            } catch (Exception e) {
                body = new JsonObject();
                body.addProperty("error", "invalid response");
            }
            return new Object[] { res.statusCode(), body };
        } catch (IOException | InterruptedException e) {
            JsonObject body = new JsonObject();
            body.addProperty("error", "network: " + e.getMessage());
            return new Object[] { 0, body };
        }
    }

    public static JsonObject createPayment(double amount, String returnUrl) throws Exception {
        String body = "{\\"amount\\": " + amount + ", \\"return_url\\": \\"" + returnUrl + "\\"}";
        HttpRequest req = HttpRequest.newBuilder(URI.create(BASE + "/payments"))
            .header("Content-Type", "application/json")
            .header("X-API-Key", KEY)
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build();
        Object[] r = call(req);
        if ((int) r[0] != 200) throw new Exception(((JsonObject) r[1]).get("error").getAsString());
        return (JsonObject) r[1];
    }

    public static JsonObject checkPayment(String id) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(BASE + "/payments/" + id))
            .header("X-API-Key", KEY)
            .GET()
            .build();
        Object[] r = call(req);
        return (JsonObject) r[1];
    }

    public static JsonObject waitForPayment(String id, long expiresAtMillis) throws Exception {
        while (System.currentTimeMillis() < expiresAtMillis + 60000) {
            Thread.sleep(3000);
            HttpRequest req = HttpRequest.newBuilder(URI.create(BASE + "/payments/" + id))
                .header("X-API-Key", KEY).GET().build();
            Object[] r = call(req);
            int code = (int) r[0];
            JsonObject p = (JsonObject) r[1];
            if (code == 200 && p.has("status")) {
                String s = p.get("status").getAsString();
                if (s.equals("success") || s.equals("failed")) return p;
            }
            if (code == 404) break;
            // 0, 5xx, or invalid response: keep checking. Never create a new payment here.
        }
        JsonObject failed = new JsonObject();
        failed.addProperty("status", "failed");
        return failed;
    }
}
--- END FILE ---

Usage (server side only):
JsonObject p = FamePay.createPayment(10, "https://yoursite.com/wallet");
// save p.get("id"), the user id, and requested_amount 10, then send the customer to p.get("pay_url")
JsonObject r = FamePay.waitForPayment(p.get("id").getAsString(), p.get("expires_at").getAsLong());
if (r.get("status").getAsString().equals("success")) {
    // credit requested_amount (10) once per id, using a unique constraint
}`,
  },

  kotlin: {
    label: 'Kotlin',
    title: 'Kotlin (server side, JVM or Ktor)',
    body: `YOUR TASK: add FamGateway to a Kotlin server (JVM, Ktor, or Spring). The API key is read from an environment variable on the server. For Android apps, call your own server instead (see Flutter docs for the same pattern).
Step 1: Set the environment variable FAMGATEWAY_KEY on the server.
Step 2: Create FamePay.kt with the code below. It uses only the JDK and org.json.
Step 3: Create the payment, save it for the logged-in user, then send the customer to pay_url.
Step 4: Verify with waitForPayment on the server. Credit requested_amount once per id.

--- FILE: FamePay.kt ---
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

const val FP_BASE = "__BASE__/api/v1"
val FP_KEY: String = System.getenv("FAMGATEWAY_KEY") ?: "__KEY__"

// Returns Pair(httpCode, json). httpCode 0 means a network failure.
fun fpRequest(method: String, path: String, body: String? = null): Pair<Int, JSONObject> {
    return try {
        val conn = URL(FP_BASE + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10000
        conn.readTimeout = 15000
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("X-API-Key", FP_KEY)
        if (body != null) {
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
        val json = try { JSONObject(text) } catch (e: Exception) { JSONObject().put("error", "invalid response") }
        Pair(code, json)
    } catch (e: Exception) {
        Pair(0, JSONObject().put("error", "network: " + (e.message ?: "unknown")))
    }
}

fun createPayment(amount: Double, returnUrl: String): JSONObject {
    val (code, json) = fpRequest("POST", "/payments",
        JSONObject().put("amount", amount).put("return_url", returnUrl).toString())
    if (code != 200) throw Exception(json.optString("error", "Payment could not be created"))
    return json
}

fun waitForPayment(id: String, expiresAtMillis: Long): JSONObject {
    while (System.currentTimeMillis() < expiresAtMillis + 60000) {
        Thread.sleep(3000)
        val (code, json) = fpRequest("GET", "/payments/" + id)
        if (code == 200) {
            val status = json.optString("status")
            if (status == "success" || status == "failed") return json
        }
        if (code == 404) break
        // 0, 5xx, or invalid response: keep checking. Never create a new payment here.
    }
    return JSONObject().put("status", "failed")
}
--- END FILE ---

Usage (server side only):
val p = createPayment(10.0, "https://yoursite.com/wallet")
// save p.getString("id"), the user id, and requested_amount 10.0, then send the customer to p.getString("pay_url")
val result = waitForPayment(p.getString("id"), p.getLong("expires_at"))
if (result.getString("status") == "success") {
    // credit requested_amount once per id
}`,
  },
};

function buildDocs(key, base, apiKey) {
  return (SHARED_DOCS + '\n' + FW_DOCS[key].body)
    .replaceAll('__BASE__', base)
    .replaceAll('__KEY__', apiKey);
}

async function pageApi() {
  const st = await getStatus();
  if (!st.connected)
    return locked('API docs', 'Connect Gmail first. Your API key is created after the inbox connects.');

  const base = location.origin;
  const render = () => {
    const docs = buildDocs(fw, base, st.apiKey);
    const f = FW_DOCS[fw];
    view.innerHTML = `
      <header class="head"><h1 class="greet">API docs</h1>
        <p class="muted">Copy the docs for your framework and give them to an AI. The API key must stay on your server.</p></header>
      <section class="card form">
        <div class="split"><strong>Your API key</strong><button class="btn small ghost" id="regen" type="button">Regenerate</button></div>
        <p class="key">${showKey ? esc(st.apiKey) : MASK}</p>
        <div class="row">
          <button class="btn small" id="toggleKey" type="button">${showKey ? 'Hide' : 'Show'} key</button>
          <button class="btn small" id="copyKey" type="button">Copy key</button>
        </div>
      </section>
      <div class="tabsx">
        ${Object.entries(FW_DOCS).map(([k, v]) =>
          `<button class="btn small ${k === fw ? 'primary' : 'ghost'}" data-fw="${k}" type="button">${v.label}</button>`).join('')}
      </div>
      <section class="card form">
        <h2>${f.title}</h2>
        <button class="btn primary wide" id="copyDocs" type="button">Copy ${f.label} AI docs</button>
        <pre><code>${esc(docs)}</code></pre>
      </section>`;

    view.querySelectorAll('[data-fw]').forEach((b) => (b.onclick = () => { fw = b.dataset.fw; render(); }));
    $('#toggleKey').onclick = () => { showKey = !showKey; render(); };
    $('#copyKey').onclick = () => copyText(st.apiKey, 'API key');
    $('#copyDocs').onclick = () => copyText(docs, f.label + ' docs');
    $('#regen').onclick = async () => {
      if (!confirm('The old key will stop working. Continue?')) return;
      const r = await api('/api/integration/apikey', { method: 'POST' });
      st.apiKey = r.apiKey;
      toast('New key created');
      render();
    };
  };
  render();
}

// ---------- router ----------
const pages = { dashboard: pageDashboard, test: pageTest, integration: pageIntegration, api: pageApi };

async function route() {
  clearInterval(timer);
  const name = location.hash.slice(1) in pages ? location.hash.slice(1) : 'dashboard';
  document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
  try { await pages[name](); }
  catch (e) { toast(e.message, true); }
}

window.addEventListener('hashchange', route);

async function boot() {
  if (!getToken()) return showLogin();
  startApp();
}
boot();
