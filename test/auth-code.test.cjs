const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '../auth.html'), 'utf8');
for (const [next, expected] of [['/post.html?id=post', '/post.html?id=post'], ['/help-feedback.html', '/help-feedback.html'], ['//example.com', '/web/'], ['/\\example.com', '/web/']]) test(`password/code login preserves safe return path: ${next}`, async () => {
  const elements = new Map();
  for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
    const classes = new Set();
    elements.set(id, {parentElement: {classList: {toggle() {}}}, value: '', classList: {
      toggle(n, v) { v ? classes.add(n) : classes.delete(n); },
      add(n) { classes.add(n); }, remove(n) { classes.delete(n); },
      contains(n) { return classes.has(n); },
    }});
  }
  const calls = [];
  let destination;
  const context = vm.createContext({ MutationObserver: class { observe() {} },
    document: {documentElement: {lang: 'en'}, querySelectorAll: () => [], getElementById: id => elements.get(id)},
    window: {}, URLSearchParams, setTimeout() {}, history: {replaceState() {}},
    location: {search: '?next=' + encodeURIComponent(next), hash: '', replace(v) { destination = v; }},
    console: {warn() {}},
    SheSayLegal: {locale: () => 'en', index: async () => ({documents: new Proxy({}, {get: () => ({current: '1.0.0'})})})},
    SheSay: {
      client: {auth: {getSession: async () => ({data: {session: null}}), 
        async verifyOtp(args) { calls.push(['verify', args]); return {data: {user: {id: 'reader'}}}; },
      }, from: () => ({select: () => ({eq: () => ({maybeSingle: async () => ({data: {id: 'reader'}})})})}),
      rpc: async () => ({data: {id: 'selection'}})},
      async sendCode(args) { calls.push(['send', args]); return {ok: true}; },
      humanPass: () => null,
    },
  });
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  const get = id => elements.get(id);
  assert.equal(get('passwordField').classList.contains('hidden'), false);
  get('otpLoginTab').onclick();
  assert.equal(get('passwordField').classList.contains('hidden'), true);
  assert.equal(get('verifyFields').classList.contains('hidden'), false);
  assert.equal(get('registrationNote').classList.contains('hidden'), true);
  get('consent').checked = true;
  get('email').value = 'reader@example.com';
  vm.runInContext("captchaToken = 'test-captcha'", context);
  await get('sendCode').onclick();
  assert.equal(calls[0][0], 'send');
  assert.equal(calls[0][1].email, 'reader@example.com');
  get('code').value = '123456';
  await get('form').onsubmit({preventDefault() {}});
  assert.equal(calls[1][0], 'verify');
  assert.equal(calls[1][1].token, '123456');
  assert.equal(destination, expected);
  get('passwordLoginTab').onclick();
  assert.equal(get('passwordField').classList.contains('hidden'), false);
  assert.equal(get('verifyFields').classList.contains('hidden'), true);
});
