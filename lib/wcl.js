// Shared Warcraft Logs v2 client (OAuth client-credentials + GraphQL).
// Credentials are read from the environment at call time.

const TOKEN_URL = 'https://www.warcraftlogs.com/oauth/token';
const API_URL = 'https://www.warcraftlogs.com/api/v2/client';

let accessToken = null;
let tokenExpiresAt = 0;

async function getToken() {
  if (accessToken && Date.now() < tokenExpiresAt - 60_000) return accessToken;
  const basic = Buffer.from(
    `${process.env.WCL_CLIENT_ID}:${process.env.WCL_CLIENT_SECRET}`,
  ).toString('base64');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`token request failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  accessToken = json.access_token;
  tokenExpiresAt = Date.now() + json.expires_in * 1000;
  return accessToken;
}

// Runs a GraphQL query and returns its `data`. Throws on HTTP or GraphQL errors.
async function query(gql, variables = {}) {
  const token = await getToken();
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: gql, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) accessToken = null; // force a fresh token next time
  if (!res.ok) throw new Error(`API failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(`API errors: ${JSON.stringify(json.errors)}`);
  return json.data;
}

module.exports = { query };
