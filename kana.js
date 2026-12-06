// Kana rows in teaching order. [character, romaji]
(function () {
  const H = [
    ['Vowels', 'あa いi うu えe おo'], ['K', 'かka きki くku けke こko'], ['S', 'さsa しshi すsu せse そso'],
    ['T', 'たta ちchi つtsu てte とto'], ['N', 'なna にni ぬnu ねne のno'], ['H', 'はha ひhi ふfu へhe ほho'],
    ['M', 'まma みmi むmu めme もmo'], ['Y', 'やya ゆyu よyo'], ['R', 'らra りri るru れre ろro'],
    ['W, N', 'わwa をwo んn'], ['G, Z', 'がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo'],
    ['D, B, P', 'だda ぢji づzu でde どdo ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo'],
    ['Combos 1', 'きゃkya きゅkyu きょkyo しゃsha しゅshu しょsho ちゃcha ちゅchu ちょcho にゃnya にゅnyu にょnyo'],
    ['Combos 2', 'ひゃhya ひゅhyu ひょhyo みゃmya みゅmyu みょmyo りゃrya りゅryu りょryo'],
    ['Combos 3', 'ぎゃgya ぎゅgyu ぎょgyo じゃja じゅju じょjo びゃbya びゅbyu びょbyo ぴゃpya ぴゅpyu ぴょpyo'],
    ['Small っ and long vowels', 'っ(pause) ー(long)'],
  ];
  const toKata = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  function parse(rows, kata) {
    return rows.map(([name, list], i) => ({
      id: (kata ? 'K' : 'H') + i, name,
      chars: list.split(' ').map(t => {
        const m = t.match(/^([^\x00-\x7f]+)(.*)$/);
        let ch = m[1]; if (kata) ch = toKata(ch);
        return { ch, ro: m[2] };
      }).filter(c => !(c.ch === 'ー' && !kata) || true),
    }));
  }
  const hira = parse(H.slice(0, 15).concat([['Small っ', 'っ(pause)']]), false);
  const kataRows = H.slice(0, 15).concat([['Small ッ and long ー', 'っ(pause) ー(long)'], ['Foreign sounds', 'ふぁfa ふぃfi ふぇfe ふぉfo てぃti でぃdi うぃwi うぇwe ゔvu']]);
  const kata = parse(kataRows, true);
  window.JT_KANA = { hira, kata };
})();
