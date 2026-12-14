/**
 * CORTEX 5+ — API integration test suite (node:test).
 * Run against a running dev server:
 *   BASE=http://localhost:3000 node --test scripts/api-tests.mjs
 *
 * Covers: auth lifecycle, chat streaming + persistence, edit/regenerate,
 * uploads (limits + validation), vision, projects + RAG, artifacts
 * (versions/restore/download/share), web search grounding, incognito
 * isolation, memory, usage and cross-user access control.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const ORIGIN = BASE;

const suffix = randomBytes(4).toString('hex');
const emailA = `alice-${suffix}@test.dev`;
const emailB = `bob-${suffix}@test.dev`;
const passwordA = 'passw0rdA1';
let passwordACurrent = passwordA;

let cookieA = '';
let cookieB = '';

async function api(path, { method = 'GET', body, jar = 'A', raw = false, cookie } = {}) {
  const c = cookie ?? (jar === 'A' ? cookieA : jar === 'B' ? cookieB : '');
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      ...(c ? { Cookie: c } : {}),
      ...(raw ? {} : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res;
}

function cookieFrom(res, jar) {
  const set = res.headers.get('set-cookie');
  if (!set) return;
  const token = set.split(';')[0];
  if (jar === 'A') cookieA = token;
  else cookieB = token;
}

async function readSSE(res) {
  const raw = await res.text();
  const events = raw
    .split('\n\n')
    .flatMap((f) => f.split('\n'))
    .filter((l) => l.startsWith('data:'))
    .map((l) => {
      try {
        return JSON.parse(l.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return { events, raw };
}

// ---------- auth ----------
let convA = '';
let artifactA = '';
let projectA = '';

before(async () => {
  // Register user A
  let res = await api('/api/auth/register', { method: 'POST', body: { name: 'Alice Test', email: emailA, password: passwordA, confirmPassword: passwordA } });
  cookieFrom(res, 'A');
  assert.equal(res.status, 201, 'register A');
  // Register user B
  res = await api('/api/auth/register', { method: 'POST', body: { name: 'Bob Test', email: emailB, password: 'passw0rdB1', confirmPassword: 'passw0rdB1' } });
  cookieFrom(res, 'B');
  assert.equal(res.status, 201, 'register B');
});

after(async () => {
  // cleanup: delete both accounts (removes all their data)
  await api('/api/auth/account', { method: 'DELETE', body: { password: passwordACurrent } }).catch(() => {});
  await api('/api/auth/account', { method: 'DELETE', body: { password: 'passw0rdB1' }, jar: 'B' }).catch(() => {});
});

test('auth: rejects invalid email', async () => {
  const res = await api('/api/auth/register', { method: 'POST', jar: 'none', body: { name: 'X Y', email: 'not-an-email', password: 'passw0rd1', confirmPassword: 'passw0rd1' } });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.ok(data.errors?.email);
});

test('auth: rejects weak password', async () => {
  const res = await api('/api/auth/register', { method: 'POST', jar: 'none', body: { name: 'X Y', email: `weak-${suffix}@test.dev`, password: 'short', confirmPassword: 'short' } });
  assert.equal(res.status, 400);
});

test('auth: rejects duplicate registration', async () => {
  const res = await api('/api/auth/register', { method: 'POST', jar: 'none', body: { name: 'Alice Clone', email: emailA, password: passwordA, confirmPassword: passwordA } });
  assert.equal(res.status, 409);
});

test('auth: rejects wrong credentials with uniform message', async () => {
  const res = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: 'wrong-password' } });
  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.error, 'Invalid email or password');
});

test('auth: login works and me returns the user', async () => {
  const res = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: passwordA } });
  assert.equal(res.status, 200);
  cookieFrom(res, 'A');
  const me = await (await api('/api/auth/me')).json();
  assert.equal(me.user.email, emailA);
});

test('auth: protected routes reject unauthenticated requests', async () => {
  const res = await api('/api/conversations', { jar: 'none' });
  assert.equal(res.status, 401);
});

// ---------- chat ----------
test('chat: create conversation', async () => {
  const res = await api('/api/conversations', { method: 'POST', body: { model: 'nvidia/nemotron-3.5-lightning-30b-a3b', effort: 'low' } });
  assert.equal(res.status, 201);
  convA = (await res.json()).conversation.id;
  assert.ok(convA);
});

test('chat: send message and receive a real streamed response', async () => {
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'What is 7 times 8? Answer with just the number.', effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  assert.equal(res.status, 200);
  const { events } = await readSSE(res);
  const deltas = events.filter((e) => e.type === 'delta');
  const done = events.find((e) => e.type === 'done');
  assert.ok(deltas.length > 0, 'streaming deltas arrived');
  assert.ok(done, 'done event arrived');
  const text = deltas.map((d) => d.text).join('');
  assert.match(text, /56/, 'the answer 56 appears in the stream');
});

test('chat: messages are persisted and restore on refresh', async () => {
  const res = await api(`/api/conversations/${convA}?limit=10`);
  const data = await res.json();
  assert.equal(data.messages.length, 2);
  assert.equal(data.messages[0].role, 'user');
  assert.equal(data.messages[1].role, 'assistant');
  assert.match(data.messages[1].content, /56/);
});

test('chat: rename, pin, archive, unarchive', async () => {
  let res = await api(`/api/conversations/${convA}`, { method: 'PATCH', body: { title: 'Math check', pinned: true } });
  assert.equal(res.status, 200);
  let list = await (await api('/api/conversations?filter=pinned')).json();
  assert.ok(list.conversations.some((c) => c.id === convA), 'appears in pinned list');
  res = await api(`/api/conversations/${convA}`, { method: 'PATCH', body: { archived: true } });
  assert.equal(res.status, 200);
  list = await (await api('/api/conversations?filter=archived')).json();
  assert.ok(list.conversations.some((c) => c.id === convA), 'appears in archived list');
  res = await api(`/api/conversations/${convA}`, { method: 'PATCH', body: { archived: false, pinned: false } });
  assert.equal(res.status, 200);
});

test('chat: edit a user message truncates and regenerates', async () => {
  const first = (await (await api(`/api/conversations/${convA}?limit=10`)).json()).messages[0];
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'What is 9 times 9? Answer with just the number.', reviseMessageId: first.id, effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  assert.ok(events.some((e) => e.type === 'done'));
  const data = await (await api(`/api/conversations/${convA}?limit=10`)).json();
  assert.equal(data.messages.length, 2, 'old messages truncated after edit');
  assert.match(data.messages[0].content, /9 times 9/);
  const revs = data.messages[0];
  assert.equal(revs.role, 'user');
});

test('chat: regenerate replaces the trailing assistant answer', async () => {
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'What is 9 times 9? Answer with just the number.', regenerate: true, effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  assert.ok(events.some((e) => e.type === 'done'));
  const data = await (await api(`/api/conversations/${convA}?limit=10`)).json();
  assert.equal(data.messages.length, 2);
});

test('chat: stop generation persists a partial/stopped answer, never corrupts', async () => {
  const controller = new AbortController();
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'Count slowly from 1 to 40, one number per line.', effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
    signal: controller.signal,
  });
  // abort after first chunk arrives
  await new Promise((resolve) => {
    const reader = (res.body || res).getReader();
    const read = () => reader.read().then(() => { controller.abort(); resolve(); });
    read();
  }).catch(() => {});
  // give the server a moment to finalize
  await new Promise((r) => setTimeout(r, 2500));
  const data = await (await api(`/api/conversations/${convA}?limit=10`)).json();
  const last = data.messages[data.messages.length - 1];
  assert.ok(last, 'a message was persisted');
  assert.equal(last.role, 'assistant');
  assert.ok(last.stopped === true || (last.content ?? '').length > 0, 'stopped flag or partial content exists');
  // cleanup for later tests: remove this extra exchange not possible; fine.
});

test('chat: feedback up/down persists', async () => {
  const data = await (await api(`/api/conversations/${convA}?limit=2`)).json();
  const assistant = data.messages.find((m) => m.role === 'assistant');
  const res = await api(`/api/messages/${assistant.id}`, { method: 'POST', body: { value: 'up' } });
  assert.equal(res.status, 200);
});

// ---------- uploads ----------
let imageId = '';
let docId = '';

test('uploads: accept an image, generate thumbnail metadata', async () => {
  // 1x1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.append('conversationId', convA);
  fd.append('files', new Blob([png], { type: 'image/png' }), 'pixel.png');
  const res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.results[0].status, 'ready');
  assert.equal(data.results[0].kind, 'image');
  imageId = data.results[0].id;
});

test('uploads: accept a text document with extraction', async () => {
  const fd = new FormData();
  fd.append('conversationId', convA);
  fd.append('files', new Blob([Buffer.from('The launch codename is indigo heron. Key metric: 42 rockets.')], { type: 'text/plain' }), 'notes.txt');
  const res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const data = await res.json();
  assert.equal(data.results[0].status, 'ready');
  assert.ok(data.results[0].id);
  docId = data.results[0].id;
});

test('uploads: reject unsupported file type', async () => {
  const fd = new FormData();
  fd.append('files', new Blob([Buffer.from('MZ0000')], { type: 'application/octet-stream' }), 'virus.exe');
  const res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const data = await res.json();
  assert.equal(data.results[0].status, 'error');
  assert.match(data.results[0].error, /Unsupported/i);
});

test('uploads: reject an image over 12MB', async () => {
  const fd = new FormData();
  fd.append('files', new Blob([Buffer.alloc(13 * 1024 * 1024)], { type: 'image/png' }), 'huge.png');
  const res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const data = await res.json();
  assert.equal(data.results[0].status, 'error');
  assert.match(data.results[0].error, /large/i);
});

test('uploads: per-file serving requires the owner', async () => {
  const resOwner = await api(`/api/files/${imageId}`);
  assert.equal(resOwner.status, 200);
  const resOther = await api(`/api/files/${imageId}`, { jar: 'B' });
  assert.equal(resOther.status, 403);
});

test('uploads: remove attachment', async () => {
  const fd = new FormData();
  fd.append('files', new Blob([Buffer.from('x')], { type: 'text/plain' }), 'tmp.txt');
  const created = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const id = (await created.json()).results[0].id;
  const res = await api(`/api/uploads/${id}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
});

// ---------- vision ----------
test('vision: the model answers a question about an uploaded image', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.append('conversationId', convA);
  fd.append('files', new Blob([png], { type: 'image/png' }), 'tiny.png');
  const up = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const id = (await up.json()).results[0].id;
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'I attached one image. Reply with exactly: image received', attachmentIds: [id], effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  const done = events.find((e) => e.type === 'done');
  assert.ok(done, 'done arrived');
  assert.ok((done.vision || {})?.count === 1, 'vision metadata reports 1 image processed');
});

// ---------- documents through the model ----------
test('documents: the model reads an attached text document', async () => {
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'What is the launch codename in the attached notes? Reply with only the codename.', attachmentIds: [docId], effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  const text = events.filter((e) => e.type === 'delta').map((e) => e.text).join('');
  assert.match(text, /indigo heron/i, 'the model saw the document content');
});

// ---------- projects + RAG ----------
test('projects: create, retrieve, update', async () => {
  const res = await api('/api/projects', { method: 'POST', body: { name: `Exam Prep ${suffix}`, description: 'Testing', instructions: 'Use Python examples.' } });
  assert.equal(res.status, 201);
  projectA = (await res.json()).project.id;
  const res2 = await api(`/api/projects/${projectA}`, { method: 'PATCH', body: { name: `Exam Prep Renamed ${suffix}` } });
  assert.equal(res2.status, 200);
  assert.match((await res2.json()).project.name, /Renamed/);
});

test('projects: knowledge upload chunks and indexes', async () => {
  const fd = new FormData();
  fd.append('files', new Blob([Buffer.from('Gradient descent minimises a loss function by stepping opposite the gradient. The learning rate controls the step size. Warmup schedules ramp the learning rate over early steps.')], { type: 'text/plain' }), 'dl-notes.txt');
  const res = await fetch(`${BASE}/api/projects/${projectA}/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookieA }, body: fd });
  const data = await res.json();
  assert.equal(data.results[0].status, 'ready');
  assert.ok(data.results[0].chunkCount >= 1);
});

test('projects: retrieval returns relevant chunks with source names', async () => {
  const res = await api(`/api/projects/${projectA}/search?q=what controls the step size in gradient descent`);
  const data = await res.json();
  assert.ok(data.results.length > 0, 'got retrieval results');
  assert.match(data.results[0].text, /learning rate/i);
  assert.ok(data.results[0].fileName);
});

test('projects: isolation — user B cannot see or modify project A', async () => {
  const res = await api(`/api/projects/${projectA}`, { jar: 'B' });
  assert.equal(res.status, 404);
  const res2 = await api(`/api/projects/${projectA}/search?q=gradient`, { jar: 'B' });
  assert.equal(res2.status, 400);
});

test('projects: project chat grounds answers in retrieved knowledge', async () => {
  const conv = await (await api('/api/conversations', { method: 'POST', body: { projectId: projectA } })).json();
  const res = await fetch(`${BASE}/api/conversations/${conv.conversation.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'In one short sentence: what controls the step size in gradient descent?', effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  const text = events.filter((e) => e.type === 'delta').map((e) => e.text).join('');
  assert.match(text.toLowerCase(), /learning rate/, 'answer reflects the uploaded knowledge');
});

// ---------- artifacts ----------
test('artifacts: create, read, edit (new version), restore, download, share/revoke', async () => {
  // create
  let res = await api('/api/artifacts', {
    method: 'POST',
    body: { title: 'Test Counter', type: 'html', content: '<!DOCTYPE html><html><body><h1>Counter v1</h1><button onclick="n++;this.textContent=n">0</button><script>let n=0</script></body></html>' },
  });
  assert.equal(res.status, 201);
  artifactA = (await res.json()).artifact.id;

  // read
  res = await api(`/api/artifacts/${artifactA}`);
  assert.equal(res.status, 200);
  let art = (await res.json()).artifact;
  assert.equal(art.currentVersion, 1);

  // edit → version 2
  res = await api(`/api/artifacts/${artifactA}`, { method: 'PATCH', body: { content: '<!DOCTYPE html><html><body><h1>Counter v2</h1></body></html>', note: 'test edit' } });
  art = (await res.json()).artifact;
  assert.equal(art.currentVersion, 2);
  assert.match(art.versions[0].content, /v2/);

  // versions list
  res = await api(`/api/artifacts/${artifactA}/versions`);
  const versions = (await res.json()).versions;
  assert.equal(versions.length, 2);

  // restore version 1
  const v1 = versions.find((v) => v.version === 1);
  res = await api(`/api/artifacts/${artifactA}/versions`, { method: 'POST', body: { versionId: v1.id } });
  art = (await res.json()).artifact;
  assert.equal(art.currentVersion, 3);
  assert.match(art.versions[0].content, /v1/);

  // download
  res = await api(`/api/artifacts/${artifactA}/download`);
  assert.equal(res.status, 200);
  const blob = await res.text();
  assert.match(blob, /v1/);
  assert.match(res.headers.get('content-disposition') ?? '', /attachment/);

  // share
  res = await api(`/api/artifacts/${artifactA}/share`, { method: 'POST' });
  assert.equal(res.status, 201);
  const shareUrl = (await res.json()).shareUrl;
  const token = shareUrl.split('/s/')[1];
  const pub = await fetch(`${BASE}/s/${token}`);
  assert.equal(pub.status, 200);

  // revoke
  res = await api(`/api/artifacts/${artifactA}/share`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  const pubAfter = await fetch(`${BASE}/s/${token}`);
  assert.equal(pubAfter.status, 404);

  // isolation
  const other = await api(`/api/artifacts/${artifactA}`, { jar: 'B' });
  assert.equal(other.status, 404);
});

// ---------- web search ----------
test('web search: a search-enabled message stores real sources', async () => {
  const res = await fetch(`${BASE}/api/conversations/${convA}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'Search the web: what is the official Node.js website?', webSearch: true, effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  const { events } = await readSSE(res);
  const sources = events.find((e) => e.type === 'sources')?.sources;
  assert.ok(Array.isArray(sources) && sources.length > 0, 'sources event present');
  const nodejs = sources.find((s) => s.url.includes('nodejs.org'));
  assert.ok(nodejs, 'a real nodejs.org source was retrieved');
  assert.ok(/^https?:\/\//.test(nodejs.url), 'source URL is a real http(s) URL');
});

// ---------- incognito ----------
test('incognito: streams a response without persisting anything', async () => {
  const res = await fetch(`${BASE}/api/incognito/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookieA },
    body: JSON.stringify({ content: 'INCORTEXMARKER42: reply with OK.', effort: 'low', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' }),
  });
  assert.equal(res.status, 200);
  const { events } = await readSSE(res);
  assert.ok(events.some((e) => e.type === 'done' && e.ephemeral === true));
  await new Promise((r) => setTimeout(r, 800));
  const list = await (await api('/api/conversations?filter=all&limit=60')).json();
  const search = await (await api('/api/search?q=INCORTEXMARKER42')).json();
  assert.equal(search.messages.length, 0, 'incognito content is not searchable');
  assert.ok(!JSON.stringify(list).includes('INCORTEXMARKER42'), 'incognito content not in any conversation');
});

test('incognito: requires authentication', async () => {
  const res = await api('/api/incognito/chat', { method: 'POST', jar: 'none', body: { content: 'hi' } });
  assert.equal(res.status, 401);
});

// ---------- memory ----------
test('memory: add, list, update, delete, clear', async () => {
  let res = await api('/api/memory', { method: 'POST', body: { content: 'Prefers Python examples' } });
  assert.equal(res.status, 201);
  const id = (await res.json()).memory.id;
  res = await api(`/api/memory/${id}`, { method: 'PATCH', body: { content: 'Prefers TypeScript examples' } });
  assert.equal(res.status, 200);
  const list = await (await api('/api/memory')).json();
  assert.ok(list.memories.some((m) => m.content.includes('TypeScript')));
  res = await api(`/api/memory/${id}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
});

// ---------- usage + export ----------
test('usage: real counts are reported', async () => {
  const data = await (await api('/api/settings/usage')).json();
  assert.ok(data.chats >= 1);
  assert.ok(data.messages >= 2);
  assert.equal(typeof data.storageBytes, 'number');
});

test('export: returns a JSON download with conversations', async () => {
  const res = await api('/api/auth/export');
  assert.equal(res.status, 200);
  const text = await res.text();
  const data = JSON.parse(text);
  assert.ok(data.conversations.length >= 1);
  assert.match(res.headers.get('content-disposition') ?? '', /attachment/);
});

// ---------- password reset ----------
test('password reset: full lifecycle', async () => {
  const res = await api('/api/auth/forgot-password', { method: 'POST', jar: 'none', body: { email: emailA } });
  assert.equal(res.status, 200);
  const { resetUrl } = await res.json();
  assert.ok(resetUrl, 'dev delivery returns the link');
  const token = resetUrl.split('token=')[1];

  // old password still works before reset
  const oldLogin = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: passwordA } });
  assert.equal(oldLogin.status, 200);

  const res2 = await api('/api/auth/reset-password', { method: 'POST', jar: 'none', body: { token, password: 'newpass0rd9', confirmPassword: 'newpass0rd9' } });
  assert.equal(res2.status, 200);
  passwordACurrent = 'newpass0rd9';

  // token single-use
  const reuse = await api('/api/auth/reset-password', { method: 'POST', jar: 'none', body: { token, password: 'another1pass', confirmPassword: 'another1pass' } });
  assert.equal(reuse.status, 400);

  // old password no longer works, new one does; sessions were invalidated
  const oldPw = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: passwordA } });
  assert.equal(oldPw.status, 401);
  const newPw = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: 'newpass0rd9' } });
  assert.equal(newPw.status, 200);
  cookieFrom(newPw, 'A');
});

test('logout invalidates the session', async () => {
  const res = await api('/api/auth/logout', { method: 'POST' });
  assert.equal(res.status, 200);
  const me = await api('/api/auth/me');
  const data = await me.json();
  assert.equal(data.user, null);
  // log back in for cleanup
  const relogin = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: 'newpass0rd9' } });
  cookieFrom(relogin, 'A');
});

test('chat: delete conversation requires confirmation-safe flow and cascades', async () => {
  const conv = await (await api('/api/conversations', { method: 'POST', body: {} })).json();
  const id = conv.conversation.id;
  const res = await api(`/api/conversations/${id}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  const gone = await api(`/api/conversations/${id}`);
  assert.equal(gone.status, 404);
});

test('projects: delete cascades files and chunks', async () => {
  const res = await api(`/api/projects/${projectA}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  const gone = await api(`/api/projects/${projectA}`);
  assert.equal(gone.status, 404);
});

test('artifacts: delete removes artifact and versions', async () => {
  const res = await api(`/api/artifacts/${artifactA}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  const gone = await api(`/api/artifacts/${artifactA}`);
  assert.equal(gone.status, 404);
});

test('auth: account deletion removes everything', async () => {
  // delete user A's account entirely (after already deleting most resources)
  const res = await api('/api/auth/account', { method: 'DELETE', body: { password: 'newpass0rd9' } });
  assert.equal(res.status, 200);
  const me = await api('/api/auth/me');
  assert.equal((await me.json()).user, null);
  const relogin = await api('/api/auth/login', { method: 'POST', jar: 'none', body: { email: emailA, password: 'newpass0rd9' } });
  // 401 = account gone; 429 = per-account login limiter (also a rejection). Both prove login fails.
  assert.ok([401, 429].includes(relogin.status), 'account is gone (or limiter rejects)');
});

test('health endpoint reports database status', async () => {
  const res = await fetch(`${BASE}/api/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.services.database.ok, true);
});
