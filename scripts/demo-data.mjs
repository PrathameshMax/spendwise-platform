// Fills one environment with Alice's demo data through the real API, the way the app calls it.
// Usage: node scripts/demo-data.mjs local|dev|sit|uat
// Safe to run again: it only creates what is missing.
import { BUDGETS, CATEGORIES, plan } from './demo-plan.mjs';

const env = process.argv[2] ?? 'local';
const gateway = env === 'local' ? 'http://localhost:8080' : `https://api-${env}.spendwise.one`;
const keycloak = env === 'local' ? 'http://localhost:8180' : `https://auth-${env}.spendwise.one`;

// Test users imported with the realm (spendwise-realm.json); its dev client allows password sign-in
const ADMIN = ['ops-admin@spendwise.dev', 'OpsAdmin#Dev2026!'];
const ALICE = ['alice@spendwise.dev', 'Alice#Dev2026!'];

async function signIn([username, password]) {
  const response = await fetch(`${keycloak}/realms/spendwise/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'spendwise-dev-cli', scope: 'openid', username, password }),
  });
  if (!response.ok) {
    throw new Error(`sign-in as ${username}: HTTP ${response.status} ${await response.text()}`);
  }
  return (await response.json()).access_token;
}

// One call through the gateway; waits and retries when its rate limit answers 429
async function api(token, method, path, body, ok = [200, 201]) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${gateway}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (response.status === 429 && attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * Number(response.headers.get('Retry-After') ?? 1)));
      continue;
    }
    const result = { status: response.status, body: await response.json().catch(() => null) };
    if (!ok.includes(result.status)) {
      throw new Error(`${method} ${path}: HTTP ${result.status} ${JSON.stringify(result.body)}`);
    }
    return result;
  }
}

// Dates in UTC, like the services: from midnight to 05:30 in India, India's date is a day ahead of UTC
const now = new Date();
const data = plan({ year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() });

// 1. Categories are shared and ADMIN-only: ops-admin creates the missing ones
const admin = await signIn(ADMIN);
const ids = Object.fromEntries((await api(admin, 'GET', '/api/v1/categories')).body.map((c) => [c.name, c.id]));
const missing = CATEGORIES.filter((name) => !ids[name]);
for (const name of missing) {
  ids[name] = (await api(admin, 'POST', '/api/v1/categories', { name })).body.id;
}
console.log(`categories: created ${missing.length}, already there ${CATEGORIES.length - missing.length}`);

// 2. Alice: her profile first (budget-service checks it exists), then each month's budgets and transactions
const alice = await signIn(ALICE);
await api(alice, 'GET', '/api/v1/users/me');
for (const month of data.months) {
  let budgets = 0;
  for (const [category, cappedAmount] of Object.entries(BUDGETS)) {
    const { status } = await api(alice, 'POST', '/api/v1/budgets', { category, cappedAmount, periodMonth: month }, [201, 409]);
    if (status === 201) budgets++;
  }

  // A month that already has transactions is left alone, so a second run adds none
  const [year, mon] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const page = (await api(alice, 'GET', `/api/v1/transactions?fromDate=${month}-01&toDate=${month}-${lastDay}&size=1`)).body;
  const toAdd = page.content.length === 0 ? data.transactions[month] : [];
  for (const t of toAdd) {
    const { category, ...fields } = t;
    await api(alice, 'POST', '/api/v1/transactions', { ...fields, categoryId: ids[category], currency: 'INR' });
  }
  console.log(`${month}: budgets created ${budgets}, transactions created ${toAdd.length}`);
}
console.log(`Done. Sign in as ${ALICE[0]} to see the dashboard.`);
