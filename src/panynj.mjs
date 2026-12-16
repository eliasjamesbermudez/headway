// Calls to the Port Authority's public PATH data: the live arrivals feed and
// two alert endpoints, all behind PATH's own website. No key or login.
// Undocumented, so a change on their side shows up as a failed fetch (decision 17).

const BASE = "https://www.panynj.gov/bin/portauthority";
export const PATH_ALERT_URLS = [
  `${BASE}/alerts`,
  `${BASE}/everbridge/incidents?status=All&department=Path`,
];

async function getJSON(url) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Headway (personal transit app)" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).pathname}`);
  return res.json();
}

export const fetchPathFeed = () => getJSON(`${BASE}/ridepath.json`);
export const fetchPathAlerts = (url) => getJSON(url);
