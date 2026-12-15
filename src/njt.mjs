// NJ Transit RailData API client.
//
// The API's one sharp edge: only 10 logins (getToken) per day, and a token
// lasts about 24 hours. So we save the token to .token.json and reuse it,
// logging in again only when it's missing, old, or rejected.

import { readFile, writeFile } from "node:fs/promises";

const TOKEN_FILE = new URL("../.token.json", import.meta.url);
const MAX_TOKEN_AGE_MS = 20 * 60 * 60 * 1000; // refresh a bit before 24h

function config() {
  const { NJT_USERNAME, NJT_PASSWORD, NJT_BASE_URL } = process.env;
  if (!NJT_USERNAME || !NJT_PASSWORD || !NJT_BASE_URL) {
    throw new Error("Missing NJT_* settings. Run with: node --env-file=.env ...");
  }
  return { username: NJT_USERNAME, password: NJT_PASSWORD, baseUrl: NJT_BASE_URL };
}

// Every call is a POST with form fields. Responses are usually JSON, but
// errors can come back as the bare word "Null", so parse defensively.
async function post(method, fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);

  // Give up after 20 seconds so a hung NJ Transit can't stall the server.
  const res = await fetch(`${config().baseUrl}/${method}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${method}: unexpected response (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
}

async function readSavedToken() {
  try {
    const saved = JSON.parse(await readFile(TOKEN_FILE, "utf8"));
    const fresh = Date.now() - saved.savedAt < MAX_TOKEN_AGE_MS;
    // A test-environment token won't work in production, and vice versa.
    if (fresh && saved.baseUrl === config().baseUrl) return saved.token;
  } catch {
    // No file or unreadable file: fall through and log in.
  }
  return null;
}

async function login() {
  const { username, password, baseUrl } = config();
  const data = await post("getToken", { username, password });
  if (data?.Authenticated !== "True" || !data.UserToken) {
    // Never include the password or token in errors.
    throw new Error(`Login failed: ${data?.errorMessage ?? "credentials rejected"}`);
  }
  // mode 0o600: only your user account can read the file.
  await writeFile(
    TOKEN_FILE,
    JSON.stringify({ token: data.UserToken, savedAt: Date.now(), baseUrl }),
    { mode: 0o600 },
  );
  return data.UserToken;
}

export async function getToken({ forceLogin = false } = {}) {
  return (!forceLogin && (await readSavedToken())) || login();
}

// Call any data method with a token. If NJ Transit rejects the saved token,
// log in once more and retry. (We skip isValidToken: it counts against the
// same 10-a-day limit as logging in.)
export async function call(method, fields = {}) {
  let data = await post(method, { token: await getToken(), ...fields });
  if (data?.errorMessage === "Invalid token.") {
    data = await post(method, { token: await getToken({ forceLogin: true }), ...fields });
  }
  if (data?.errorMessage) throw new Error(`${method}: ${data.errorMessage}`);
  return data;
}
