// Small Raider.IO helper (public API, no key needed). Shared by any feature that
// needs character lookups. Lives in lib/ so the feature loader doesn't treat it as a feature.

const BASE = 'https://raider.io/api/v1/characters/profile';

// "Panic-Thrall", "Panic - Thrall" or "Panic Thrall" -> { name, realm }
function parseCharacter(text) {
  const t = (text || '').trim();
  let m = t.match(/^([^\s\-–—]+)\s*[-–—]\s*(.+)$/);
  if (!m) m = t.match(/^(\S+)\s+(.+)$/);
  return m ? { name: m[1], realm: m[2].trim() } : null;
}

// "Mal'Ganis" -> "malganis", "Area 52" -> "area-52"
function realmSlug(realm) {
  return realm.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, '-');
}

// Returns the profile object, or null if the character isn't found. Throws on other errors.
async function fetchProfile(region, realmSlugValue, name) {
  const params = new URLSearchParams({
    region,
    realm: realmSlugValue,
    name,
    fields: 'gear,mythic_plus_scores_by_season:current,raid_progression',
  });
  const res = await fetch(`${BASE}?${params}`, { signal: AbortSignal.timeout(10_000) });
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Raider.IO responded ${res.status}`);
  return res.json();
}

module.exports = { parseCharacter, realmSlug, fetchProfile };
