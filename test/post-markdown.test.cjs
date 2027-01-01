const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const postHtml = fs.readFileSync(path.join(root, 'post.html'), 'utf8');
const siteCss = fs.readFileSync(path.join(root, 'site.css'), 'utf8');
const shareCss = fs.readFileSync(path.join(root, 'share.css'), 'utf8');
const markedSrc = fs.readFileSync(path.join(root, 'vendor/marked-12.0.2.min.js'), 'utf8');

test('site.css does not list Regular CJK faces inside the 600-900 bold @font-face', () => {
  const blocks = [...siteCss.matchAll(/@font-face\s*\{[^}]*\}/g)].map(m => m[0]);
  const boldCjk = blocks.find(b => b.includes('"SheSay CJK"') && /font-weight\s*:\s*600\s+900/.test(b));
  assert.ok(boldCjk, 'Expected 600-900 @font-face for SheSay CJK');
  assert.doesNotMatch(boldCjk, /local\("Noto Sans CJK SC"\)/);
  assert.doesNotMatch(boldCjk, /local\("NotoSansCJKsc-Regular"\)/);
  assert.doesNotMatch(boldCjk, /local\("Noto Sans CJK JP"\)/);
  assert.doesNotMatch(boldCjk, /local\("NotoSansCJKjp-Regular"\)/);
});

test('share.css preserves leading spaces in post text blocks and styles Markdown elements', () => {
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+p\s*\{[^}]*white-space\s*:\s*pre-wrap/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+li\s*\{[^}]*white-space\s*:\s*pre-wrap/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+strong[^{]*\{[^}]*font-weight\s*:\s*700/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+h1\s*\{\s*font-size\s*:\s*24px/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+pre\s*\{/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+table\s*\{/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+mark\.md-mark\s*\{/);
  assert.match(shareCss, /\.share-page\s+\.shared-post\s+\.body\s+a\.md-hashtag\s*\{[^}]*#bb69fb/);
});

test('post.html cache-busts updated stylesheets and marks body containers data-no-translate', () => {
  assert.match(postHtml, /href="site\.css\?v=[0-9a-z]+"/i);
  assert.match(postHtml, /href="share\.css\?v=[0-9a-z]+"/i);
  assert.match(postHtml, /box\.querySelectorAll\('\.body-image'\)/);
  assert.match(postHtml, /<div class="body" data-no-translate>\$\{bodyHtml\(row\.content\)\}<\/div>/);
  assert.match(postHtml, /<div class="body" data-no-translate>\$\{bodyHtml\(update\.content\)\}<\/div>/);
});

test('post.html marked pipeline preserves leading spaces, bold, footnotes, and task checkboxes', () => {
  const scripts = [...postHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(scripts.length, 1, 'Expected one inline script in post.html');
  const script = scripts[0];

  // Extract pure helper functions and marked parsing setup without DOM rendering.
  const sb = { console };
  sb.window = sb; sb.self = sb; sb.globalThis = sb;
  vm.runInNewContext(markedSrc, sb);

  const fnStart = script.indexOf('const SUPERSCRIPTS =');
  const fnEnd = script.indexOf('\n    };', script.indexOf('const renderFootnotes =')) + 7;
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  vm.runInNewContext(script.slice(fnStart, fnEnd) + '; globalThis.renderFootnotes = renderFootnotes;', sb);

  const withFn = sb.renderFootnotes('正文引用[^a]\n\n[^a]: 注释内容');
  assert.ok(withFn.includes('正文引用¹'));
  assert.ok(withFn.includes('¹ 注释内容'));

  // Exact user post pattern: bold title + 4 leading spaces after single newline.
  const sample = '**模拟人生4日程表mod**\n因此\n    ✅第一行\n    ✅第二行\n\n  两格缩进\n\n- [x] 已完成\n- [ ] 未完成';
  const html = sb.marked.parse(sample, { breaks: true, gfm: true })
    .replace(/<li><input checked="" disabled="" type="checkbox">/g, '<li>☑')
    .replace(/<li><input disabled="" type="checkbox">/g, '<li>☐');
  assert.ok(html.includes('<strong>模拟人生4日程表mod</strong>'));
  assert.ok(html.includes('<br>    ✅第一行<br>    ✅第二行'));
  assert.ok(html.includes('<p>  两格缩进</p>'));
  assert.ok(html.includes('<li>☑ 已完成</li>'));
  assert.ok(html.includes('<li>☐ 未完成</li>'));
});
