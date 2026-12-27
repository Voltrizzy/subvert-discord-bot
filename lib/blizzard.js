// Minimal Blizzard Battle.net API client (OAuth client-credentials). Shared by any
// feature that needs official WoW game data. Credentials come from the environment.

const TOKEN_URL = 'https://oauth.battle.net/token';

let accessToken = null;
let expiresAt = 0;

function isConfigured() {
  return Boolean(process.env.BLIZZARD_CLIENT_ID && process.env.BLIZZARD_CLIENT_SECRET);
}

async function getToken() {
  if (accessToken && Date.now() < expiresAt - 60_000) return accessToken;
  const basic = Buffer.from(
    `${process.env.BLIZZARD_CLIENT_ID}:${process.env.BLIZZARD_CLIENT_SECRET}`,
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
  if (!res.ok) throw new Error(`Blizzard token request failed: ${res.status}`);
  const json = await res.json();
  accessToken = json.access_token;
  expiresAt = Date.now() + json.expires_in * 1000;
  return accessToken;
}

// GET a Game Data API path for a region, e.g. get('us', '/data/wow/token/index', 'dynamic-us')
async function get(region, apiPath, namespacePrefix) {
  const token = await getToken();
  const url = `https://${region}.api.blizzard.com${apiPath}?namespace=${namespacePrefix}&locale=en_US`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) accessToken = null; // refresh next time
  if (!res.ok) throw new Error(`Blizzard API ${apiPath} failed: ${res.status}`);
  return res.json();
}

module.exports = { isConfigured, get };
