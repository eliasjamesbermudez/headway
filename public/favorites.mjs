// Favorites: NJ Transit trips (one direction each) and PATH stations, saved on
// the phone. Runs in the browser and in tests. Spec: test/favorites.test.mjs

export const MAX_FAVORITES = 6;
const NJT_CODE = /^[A-Z0-9]{2}$/; // NJ Transit's 2-character station codes
const PATH_CODE = /^[A-Z0-9]{3}$/; // PATH feed codes, like HOB

// A clean copy of a favorite with only the fields it needs, or null if invalid.
function clean(item) {
  if (item?.type === "njt" && NJT_CODE.test(item.from ?? "") && NJT_CODE.test(item.to ?? "") && item.from !== item.to) {
    return { type: "njt", from: item.from, to: item.to };
  }
  if (item?.type === "path" && PATH_CODE.test(item.station ?? "")) {
    return { type: "path", station: item.station };
  }
  return null;
}

export function sameFavorite(a, b) {
  if (a?.type !== b?.type) return false;
  return a.type === "njt" ? a.from === b.from && a.to === b.to : a.station === b.station;
}

// `saved` is the favorites text stored on the phone, or null if never saved.
// `oldRoute` is the usual trip from before favorites existed. It becomes the
// first favorite only when favorites were never saved, so removing every
// favorite later doesn't bring it back.
export function readFavorites(saved, oldRoute) {
  if (saved === null || saved === undefined) {
    const route = parse(oldRoute);
    const first = clean({ type: "njt", from: route?.from, to: route?.to });
    return first ? [first] : [];
  }
  const list = parse(saved);
  if (!Array.isArray(list)) return [];
  const favorites = [];
  for (const item of list) {
    const fav = clean(item);
    if (!fav || favorites.some((f) => sameFavorite(f, fav))) continue;
    favorites.push(fav);
    if (favorites.length === MAX_FAVORITES) break;
  }
  return favorites;
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function isFavorite(favorites, item) {
  return favorites.some((f) => sameFavorite(f, item));
}

// The star: adds or removes `item`. Returns a new list and what happened:
// "added", "removed", or "full" (at the limit, nothing changes; the rider
// removes one on purpose, nothing is dropped for them).
export function toggleFavorite(favorites, item) {
  if (isFavorite(favorites, item)) {
    return { favorites: favorites.filter((f) => !sameFavorite(f, item)), result: "removed" };
  }
  if (favorites.length >= MAX_FAVORITES) return { favorites, result: "full" };
  const fav = clean(item);
  return fav ? { favorites: [...favorites, fav], result: "added" } : { favorites, result: "invalid" };
}

// A setup link like /?from=HD&to=HB: with no favorites yet, the linked trip
// becomes the first one. With favorites, the link only opens the trip.
export function favoritesWithLink(favorites, link) {
  if (favorites.length) return favorites;
  const fav = clean({ type: "njt", from: link?.from, to: link?.to });
  return fav ? [fav] : favorites;
}

// One tab's favorites, for its row of chips.
export function favoritesOfType(favorites, type) {
  return favorites.filter((f) => f.type === type);
}
