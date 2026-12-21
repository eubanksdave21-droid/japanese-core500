// Shared by build-data.js and build-scenes.js: text to tokens with readings, furigana segments and romaji.
// Needs kuromoji: npm install kuromoji (anywhere on NODE_PATH, or in this repo; node_modules is git-ignored).
const path = require('path');
const kuromoji = require('kuromoji');
const dicPath = path.join(path.dirname(require.resolve('kuromoji/package.json')), 'dict');

const kata2hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const hasKanji = s => /[㐀-鿿々]/.test(s);
const isKana = c => /[\u3041-\u309f\u30a0-\u30ff\u301c]/.test(c);

// kuromoji splits numbers from counters and reads 何 as なに, so these are fixed by hand. First match wins.
const FIXED = [
  ['二十分', 'にじゅっぷん'], ['十分', 'じゅっぷん'], ['五分', 'ごふん'], ['十時半', 'じゅうじはん'], ['七時半', 'しちじはん'],
  ['三時', 'さんじ'], ['四時', 'よじ'], ['六時', 'ろくじ'], ['八時', 'はちじ'], ['七時', 'しちじ'], ['九時', 'くじ'], ['一時間半', 'いちじかんはん'],
  ['一人', 'ひとり'], ['二人', 'ふたり'], ['三人', 'さんにん'], ['四人', 'よにん'],
  ['三百', 'さんびゃく'], ['三千', 'さんぜん'], ['一本', 'いっぽん'], ['一杯', 'いっぱい'],
  ['八歳', 'はっさい'], ['十歳', 'じゅっさい'], ['三日間', 'みっかかん'], ['四月', 'しがつ'], ['五個', 'ごこ'],
  ['何時', 'なんじ'], ['何人', 'なんにん'], ['何名様', 'なんめいさま'], ['何名', 'なんめい'], ['何歳', 'なんさい'], ['何階', 'なんかい'],
  [/^何(?=[でとのだ])/, 'なん'], ['日本人', 'にほんじん'], ['日本語', 'にほんご'], ['日本', 'にほん'],
];

// split a surface/reading pair into ruby segments, trimming shared kana at the ends
function rubyPair(surface, reading) {
  if (!hasKanji(surface) || !reading) return [[surface, null]];
  let s = surface, r = reading, pre = '', suf = '';
  while (s.length && r.length && isKana(s[0]) && kata2hira(s[0]) === r[0]) { pre += s[0]; s = s.slice(1); r = r.slice(1); }
  while (s.length && r.length && isKana(s[s.length - 1]) && kata2hira(s[s.length - 1]) === r[r.length - 1]) { suf = s[s.length - 1] + suf; s = s.slice(0, -1); r = r.slice(0, -1); }
  const out = [];
  if (pre) out.push([pre, null]);
  out.push([s, r || null]);
  if (suf) out.push([suf, null]);
  return out;
}

const ROMA = { あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ぇ: 'e' };
const SPECIAL = { こんにちは: 'こんにちわ', そうですね: 'そう です ね', 本当に: 'ほんとう に', もう一度: 'もう いちど' }; // spacing and sound exceptions, romaji only
function romaji(kana) {
  let out = '', dbl = false; const s = kata2hira(kana);
  for (let i = 0; i < s.length; i++) {
    let r;
    if (s[i] === 'っ') { dbl = true; continue; }
    if (s[i] === 'ー') { out += (out.match(/[aeiou]$/) || [''])[0]; continue; }
    if ('ゃゅょ'.includes(s[i + 1] || '#')) {
      const v = { ゃ: 'a', ゅ: 'u', ょ: 'o' }[s[i + 1]], b = ROMA[s[i]].slice(0, -1);
      r = /(sh|ch|j)$/.test(b) ? b + v : b + 'y' + v; i++;
    } else if (s[i + 1] === 'ぇ') { r = ROMA[s[i]].slice(0, -1) + 'e'; i++; }
    else r = ROMA[s[i]];
    if (r === undefined) throw new Error('No romaji for ' + s[i] + ' in ' + kana);
    if (dbl) { out += r.startsWith('ch') ? 't' : r[0]; dbl = false; }
    out += r;
  }
  return out;
}

function make(tk) {
  // tokens: [{ s: surface, r: hiragana reading or null, base, pos, pos1 }]
  function tokens(text) {
    const out = []; let plain = '', i = 0;
    const flush = () => {
      if (plain) for (const t of tk.tokenize(plain)) out.push({ s: t.surface_form, r: t.reading && t.reading !== '*' ? kata2hira(t.reading) : null, base: t.basic_form, pos: t.pos, pos1: t.pos_detail_1 });
      plain = '';
    };
    while (i < text.length) {
      const rest = text.slice(i);
      const f = FIXED.find(([k]) => typeof k === 'string' ? rest.startsWith(k) : k.test(rest));
      if (f) { const s = typeof f[0] === 'string' ? f[0] : rest.match(f[0])[0]; flush(); out.push({ s, r: f[1], base: s, pos: '名詞', pos1: 'fixed' }); i += s.length; }
      else plain += text[i++];
    }
    flush();
    return out;
  }
  function ruby(toks) {
    const out = [];
    for (const t of toks) for (const seg of rubyPair(t.s, t.r)) {
      const last = out[out.length - 1];
      if (!seg[1] && last && !last[1]) last[0] += seg[0]; else out.push(seg);
    }
    return out;
  }
  function toRomaji(toks) {
    const words = []; let glue = false; // each word is kana, or { p: punctuation }
    for (const t of toks) {
      if (t.pos === '記号') { words.push({ p: { '。': '.', '、': ',', '？': '?', '…': '...' }[t.s] || '' }); glue = false; continue; }
      const k = SPECIAL[t.s] || (t.pos === '助詞' && t.s === 'は' ? 'わ' : t.pos === '助詞' && t.s === 'へ' ? 'え' : hasKanji(t.s) ? t.r : t.s);
      const prev = words[words.length - 1];
      const join = typeof prev === 'string' && (glue || /っ$/.test(prev) || (t.pos === '助動詞' && !/^(です|でし|な|だ|で|ござい)$/.test(t.s))
        || (t.pos === '助詞' && t.pos1 === '接続助詞' && /^[てで]$/.test(t.s)) || (t.pos === '名詞' && t.pos1 === '接尾' && t.s !== 'さん') || /^(てる|らっしゃい)$/.test(t.s));
      if (join) words[words.length - 1] += k; else words.push(k);
      glue = t.pos === '接頭詞';
    }
    return words.map((w, i) => w.p !== undefined ? w.p : (i ? ' ' : '') + w.split(' ').map(romaji).join(' ')).join('').trim();
  }
  return { tokens, ruby, toRomaji };
}

const load = () => new Promise((ok, bad) => kuromoji.builder({ dicPath }).build((e, tk) => e ? bad(e) : ok(make(tk))));
module.exports = { load, rubyPair, hasKanji, kata2hira };
