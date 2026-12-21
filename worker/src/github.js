// Read and write data files in the GitHub repository through the Contents API.
// Scope the token to this repository with contents write access only.

import { utf8ToB64, b64ToUtf8 } from './util.js';

function api(env, path) {
  return `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`;
}

function headers(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'kalocsa-programok-worker',
  };
}

export async function readJsonFile(env, path, fetchImpl = fetch) {
  const res = await fetchImpl(`${api(env, path)}?ref=${encodeURIComponent(env.GITHUB_BRANCH || 'main')}`, { headers: headers(env) });
  if (res.status === 404) return { data: [], sha: null };
  if (!res.ok) throw new Error(`GitHub olvasási hiba (${res.status}).`);
  const body = await res.json();
  return { data: JSON.parse(b64ToUtf8(body.content.replace(/\n/g, ''))), sha: body.sha };
}

export async function writeJsonFile(env, path, data, sha, message, fetchImpl = fetch) {
  const res = await fetchImpl(api(env, path), {
    method: 'PUT',
    headers: { ...headers(env), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: utf8ToB64(`${JSON.stringify(data, null, 1)}\n`),
      sha: sha || undefined,
      branch: env.GITHUB_BRANCH || 'main',
      committer: { name: 'Kalocsai programok bot', email: 'bot@users.noreply.github.com' },
    }),
  });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (!res.ok) throw new Error(`GitHub írási hiba (${res.status}).`);
  return { conflict: false };
}

/**
 * Read, modify, and write; retry on conflicts because submissions can arrive concurrently.
 * @param {(data:any[]) => Promise<{data:any[], changed:boolean, result?:any}>} mutate
 */
export async function updateJsonFile(env, path, mutate, message, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, sha } = await readJsonFile(env, path, fetchImpl);
    const out = await mutate(data);
    if (!out.changed) return out.result;
    const w = await writeJsonFile(env, path, out.data, sha, message, fetchImpl);
    if (!w.conflict) return out.result;
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  throw new Error('Túl sok egyidejű módosítás, kérjük, próbáld újra.');
}
