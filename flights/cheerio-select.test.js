import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {load} from 'cheerio';

// cheerio runs on domutils 4.1 through vendor/cheerio-select (its README says
// why and when to remove it).
const PAGE = '<ul id="u"><li class="a">1</li><li>2 <a href="/x"><img alt="i"></a></li><li class="a b">3</li><li>4</li></ul><p>PHP 1,200</p><p title="t">end</p>';

test('selectors, sets and edits read a page as before', () => {
  const $ = load(PAGE), texts = s => $(s).toArray().map(e => $(e).text().trim());
  assert.deepEqual(texts('li.a, p[title]'), ['1', '3', 'end']);
  assert.deepEqual(texts('li:nth-child(2n), li.b'), ['2', '3', '4']);
  assert.deepEqual(texts('li:has(img)'), ['2']);
  assert.deepEqual(texts('p:contains("PHP")'), ['PHP 1,200']);
  assert.deepEqual(texts('.a + li'), ['2', '4']);
  // jQuery's position selectors are this library's own work.
  assert.deepEqual([texts('li:first'), texts('li:eq(2)'), texts('li:last'), texts('li:gt(1)'), texts('li:even'), texts('li:not(:first)')],
    [['1'], ['3'], ['4'], ['3', '4'], ['1', '3'], ['2', '3', '4']]);
  assert.equal($('img').closest('li').text().trim(), '2'); assert.equal($('li').filter('.a').length, 2); assert.ok($('li').first().is('.a'));
  $('li.a').remove(); $('a').replaceWith('link'); assert.deepEqual(texts('li'), ['2 link', '4']);
  const feed = load('<rss><item><title>Sale</title><content:encoded><![CDATA[<p>x</p>]]></content:encoded></item></rss>', {xmlMode: true});
  assert.equal(feed('item').find('content\\:encoded').text(), '<p>x</p>');
});
test('every installed domutils is on the fixed line, and a very deep page does not crash the reader', () => {
  const found = [], look = dir => { for (const e of existsSync(dir) ? readdirSync(dir, {withFileTypes: true}) : []) {
    if (!e.isDirectory() || e.name === '.bin') continue;
    const here = new URL(e.name + '/', dir);
    if (e.name.startsWith('@')) { look(here); continue; }
    if (e.name === 'domutils') found.push(JSON.parse(readFileSync(new URL('package.json', here), 'utf8')).version);
    look(new URL('node_modules/', here));
  } };
  look(new URL('./node_modules/', import.meta.url));
  assert.ok(found.length, 'domutils is installed');
  for (const v of found) { const [major, minor] = v.split('.').map(Number); assert.ok(major > 4 || major === 4 && minor >= 1, 'domutils ' + v); }
  const $ = load('<div>'.repeat(4000) + 'x' + '</div>'.repeat(4000), {xmlMode: true});
  assert.equal($('div').first().text(), 'x');
});
