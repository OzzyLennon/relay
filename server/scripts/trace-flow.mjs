// End-to-end trace: register → project → agent → @Claude ping
const BASE = 'http://localhost:4000';

async function req(method, path, body, token) {
  const r = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}

const uname = 'trace5_' + Date.now();
const reg = await req('POST', '/auth/register', { username: uname, password: 'test1234' });
const token = reg.json.data.token;
console.log('TOKEN ok, user:', reg.json.data.username);

const proj = await req('POST', '/api/projects', { name: 'trace-v5' }, token);
const projectId = proj.json.data.id;
console.log('PROJ:', projectId);

const ag = await req('POST', `/api/projects/${projectId}/agents`, {
  name: 'Claude', kind: 'claude-code', command: 'claude',
  argsTemplate: ['-p', '{prompt}'], systemPrompt: 'You are Claude',
}, token);
console.log('AGENT:', ag.json.data.id);

const m = await req('POST', `/api/projects/${projectId}/messages`, {
  sender: 'user', senderName: 'You', content: '@Claude ping',
}, token);
console.log('MSG:', m.json.data.id, 'status:', m.json.data.status);
console.log('Sleeping 6s for server processing...');
await new Promise((r) => setTimeout(r, 6000));
console.log('Done waiting');
