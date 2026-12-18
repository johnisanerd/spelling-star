// Fractions & decimals practice: problem generator, answer checking, and
// helpers to show (stacked fractions) and read aloud (number words) math text.
// All arithmetic uses exact fractions, never floating point.
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Basics
  // ---------------------------------------------------------------------------
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const chance = (p) => Math.random() < p;
  const pow10 = (k) => 10 ** k;
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function gcd(a, b) {
    a = Math.abs(a); b = Math.abs(b);
    while (b) [a, b] = [b, a % b];
    return a || 1;
  }
  const lcm = (a, b) => (a / gcd(a, b)) * b;

  // Exact fractions, always in lowest terms.
  function R(n, d = 1) {
    if (d < 0) { n = -n; d = -d; }
    const g = gcd(n, d);
    return { n: n / g, d: d / g };
  }
  const add = (a, b) => R(a.n * b.d + b.n * a.d, a.d * b.d);
  const sub = (a, b) => R(a.n * b.d - b.n * a.d, a.d * b.d);
  const mul = (a, b) => R(a.n * b.n, a.d * b.d);
  const div = (a, b) => R(a.n * b.d, a.d * b.n);
  const cmp = (a, b) => Math.sign(a.n * b.d - b.n * a.d);
  const same = (a, b) => a.n === b.n && a.d === b.d;
  const key = (r) => `${r.n}/${r.d}`;

  // ---------------------------------------------------------------------------
  // Writing numbers
  // ---------------------------------------------------------------------------
  const fracStr = (r) => (r.d === 1 ? String(r.n) : `${r.n}/${r.d}`);
  function mixedStr(r) {
    if (r.d === 1 || r.n < r.d) return fracStr(r);
    const w = Math.floor(r.n / r.d);
    return `${w} ${r.n - w * r.d}/${r.d}`;
  }
  function terminates(r) {
    let d = r.d;
    while (d % 2 === 0) d /= 2;
    while (d % 5 === 0) d /= 5;
    return d === 1;
  }
  function decStr(r) {
    if (!terminates(r)) return (r.n / r.d).toFixed(2);
    let k = 0;
    let p = 1;
    while (p % r.d !== 0) { p *= 10; k++; }
    const int = r.n * (p / r.d);
    if (k === 0) return String(int);
    const s = String(Math.abs(int)).padStart(k + 1, '0');
    return (int < 0 ? '-' : '') + s.slice(0, -k) + '.' + s.slice(-k);
  }
  const approxStr = (r) => (terminates(r) ? decStr(r) : `about ${(r.n / r.d).toFixed(2)}`);
  // How a fraction answer is shown: "5/4 or 1 1/4"
  function fracAnswer(r) {
    if (r.d === 1) return String(r.n);
    return r.n > r.d ? `${fracStr(r)} or ${mixedStr(r)}` : fracStr(r);
  }
  // Pad decimals to the same number of places, to line them up.
  function padDecs(strs) {
    const places = Math.max(...strs.map((s) => (s.split('.')[1] || '').length));
    return strs.map((s) => {
      if (!places) return s;
      const [a, b = ''] = s.split('.');
      return `${a}.${b.padEnd(places, '0')}`;
    });
  }

  // ---------------------------------------------------------------------------
  // Number words, for reading aloud
  // ---------------------------------------------------------------------------
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function intWords(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + intWords(n % 100) : '');
    if (n < 1e6) return intWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + intWords(n % 1000) : '');
    return String(n);
  }
  const IRREG = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  function ordWord(d, plural) {
    let w;
    if (d === 2) w = 'half';
    else if (d === 100) w = 'hundredth';
    else if (d === 1000) w = 'thousandth';
    else w = intWords(d).replace(/([a-z]+)$/, (last) => IRREG[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th'));
    if (!plural) return w;
    return w === 'half' ? 'halves' : w + 's';
  }
  const fracWords = (n, d) => (d === 1 ? intWords(n) : `${intWords(n)} ${ordWord(d, n !== 1)}`);
  const mixedWords = (w, n, d) => `${intWords(w)} and ${fracWords(n, d)}`;
  function decWords(s) {
    const [a, b = ''] = String(s).split('.');
    const whole = parseInt(a || '0', 10);
    if (!b || /^0+$/.test(b)) return intWords(whole);
    if (b.length > 3) return `${intWords(whole)} point ${b.split('').map((c) => ONES[+c]).join(' ')}`;
    const n = parseInt(b, 10);
    const fw = `${intWords(n)} ${['tenth', 'hundredth', 'thousandth'][b.length - 1]}${n === 1 ? '' : 's'}`;
    return whole ? `${intWords(whole)} and ${fw}` : fw;
  }
  // Turn math text into something a voice can read.
  function speakify(text) {
    return String(text)
      .replace(/(\d+) (\d+)\/(\d+)/g, (m, w, n, d) => mixedWords(+w, +n, +d))
      .replace(/(\d+)\/(\d+)/g, (m, n, d) => fracWords(+n, +d))
      .replace(/\?\/(\d+)/g, (m, d) => `how many ${ordWord(+d, true)}`)
      .replace(/(\d+)\/\?/g, (m, n) => `${intWords(+n)} over what number`)
      .replace(/\d*\.\d+/g, (m) => decWords(m))
      .replace(/×/g, ' times ').replace(/÷/g, ' divided by ').replace(/\+/g, ' plus ').replace(/−/g, ' minus ')
      .replace(/=/g, ' equals ').replace(/☐/g, ' blank ').replace(/</g, ' is less than ').replace(/>/g, ' is greater than ')
      .replace(/\?/g, ' what ').replace(/\s+/g, ' ').trim();
  }

  // ---------------------------------------------------------------------------
  // Showing math: "3/4" becomes a stacked fraction, "?" becomes a blank box
  // ---------------------------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const box = (x) => (x === '?' ? '<span class="blank">?</span>' : x);
  const fr = (n, d) => `<span class="fr"><span class="fn">${box(n)}</span><span class="fd">${box(d)}</span></span>`;
  function mathHTML(text) {
    return esc(text)
      .replace(/(\d+) (\d+|\?)\/(\d+|\?)/g, (m, w, n, d) => `<span class="mixed">${w}${fr(n, d)}</span>`)
      .replace(/(\d+|\?)\/(\d+|\?)/g, (m, n, d) => fr(n, d))
      .replace(/☐/g, '<span class="blank sign-box">?</span>');
  }

  // ---------------------------------------------------------------------------
  // Reading answers she types: 3, 0.75, .75, 3/4, 1 1/2, 1-1/2
  // ---------------------------------------------------------------------------
  function parseNum(raw) {
    const s = String(raw).replace(/[⁄∕]/g, '/').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!s) return null;
    let m;
    if ((m = s.match(/^(\d+)(?: and | |-| - )(\d+)\/(\d+)$/))) {
      const [w, n, d] = [+m[1], +m[2], +m[3]];
      if (!d) return null;
      return { v: add(R(w), R(n, d)), form: 'mixed', w, n, d };
    }
    if ((m = s.match(/^(\d+)\/(\d+)$/))) {
      const [n, d] = [+m[1], +m[2]];
      if (!d) return null;
      return { v: R(n, d), form: 'fraction', n, d };
    }
    if ((m = s.match(/^(\d*)\.(\d+)$/))) {
      return { v: R(parseInt((m[1] || '0') + m[2], 10), pow10(m[2].length)), form: 'decimal' };
    }
    if ((m = s.match(/^(\d+)\.?$/))) return { v: R(+m[1]), form: 'whole' };
    return null;
  }

  // Check a typed answer against a question. Returns { ok, invalid, why, tip }.
  function check(q, raw) {
    const p = parseNum(raw);
    if (!p) return { invalid: true };
    const eqv = same(p.v, q.answer);
    const simplestFrac = (p.form === 'fraction' && gcd(p.n, p.d) === 1) || (p.form === 'mixed' && gcd(p.n, p.d) === 1 && p.n < p.d) || p.form === 'whole';
    switch (q.accept) {
      case 'whole':
        return { ok: eqv && p.form === 'whole' };
      case 'decimal':
        if (eqv && p.form !== 'decimal' && p.form !== 'whole') return { ok: false, why: "That's the right amount, but write it as a decimal (with a point)." };
        return { ok: eqv };
      case 'simplest':
        if (eqv && p.form === 'decimal') return { ok: false, why: "That's the right amount, but write it as a fraction." };
        if (eqv && !simplestFrac) return { ok: false, why: "That's equal, but it isn't in simplest form yet." };
        return { ok: eqv };
      case 'improper':
        if (eqv && p.form === 'mixed') return { ok: false, why: "That's equal, but write it as one fraction (top bigger than bottom)." };
        if (eqv && p.form === 'decimal') return { ok: false, why: "That's the right amount, but write it as a fraction." };
        return { ok: eqv };
      case 'mixed':
        if (eqv && p.form !== 'mixed' && p.form !== 'whole') return { ok: false, why: "That's equal, but write it as a mixed number, like 2 1/3." };
        if (eqv && p.form === 'mixed' && p.n >= p.d) return { ok: false, why: 'The fraction part should be less than 1.' };
        return { ok: eqv };
      case 'exactFrac':
        if (p.form === 'fraction' && p.n === q.rn && p.d === q.rd) return { ok: true };
        if (eqv) return { ok: false, why: `That's equal, but write the exact fraction you were given: ${q.rn}/${q.rd}.` };
        return { ok: false };
      case 'exactMixed':
        if (p.form === 'mixed' && p.w === q.rw && p.n === q.rn && p.d === q.rd) return { ok: true };
        if (eqv) return { ok: false, why: `That's equal, but write it as a mixed number: ${q.rw} ${q.rn}/${q.rd}.` };
        return { ok: false };
      default: { // 'any'
        if (!eqv) return { ok: false };
        let tip = '';
        if (p.form === 'fraction' && gcd(p.n, p.d) > 1) tip = `Bonus: it simplifies to ${fracAnswer(q.answer)}.`;
        else if (p.form === 'mixed' && gcd(p.n, p.d) > 1) tip = `Bonus: it simplifies to ${mixedStr(q.answer)}.`;
        return { ok: true, tip };
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Number building blocks
  // ---------------------------------------------------------------------------
  const DENS = { 1: [2, 3, 4, 5, 6, 8, 10, 12], 2: [2, 3, 4, 5, 6, 7, 8, 9, 10, 12] };
  const dens = (L) => DENS[L] || DENS[1];
  const TERM = {
    1: [[1, 2], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 10], [3, 10], [7, 10], [9, 10]],
    2: [[1, 2], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [3, 10], [7, 10], [1, 8], [3, 8], [5, 8], [7, 8],
      [1, 20], [3, 20], [7, 20], [9, 20], [1, 25], [4, 25], [1, 50], [3, 50]],
  };
  const fracTok = (n, d) => ({ t: `${n}/${d}`, v: R(n, d), kind: 'frac', n, d });
  function decTok(whole, digits) {
    const p = digits.length;
    return { t: `${whole}.${digits}`, v: R(whole * pow10(p) + parseInt(digits, 10), pow10(p)), kind: 'dec', places: p, whole, digits };
  }
  function randDecTok(L, o = {}) {
    const p = o.places || (L === 1 ? pick([1, 2]) : pick([1, 2, 2, 3]));
    const whole = o.whole ?? (chance(0.55) ? 0 : randInt(1, o.maxWhole || (L === 1 ? 9 : 20)));
    let f;
    do { f = randInt(1, pow10(p) - 1); } while (f % 10 === 0);
    return decTok(whole, String(f).padStart(p, '0'));
  }
  function properFrac(L, maxD) {
    const ds = dens(L).filter((d) => !maxD || d <= maxD);
    const d = pick(ds);
    return { n: randInt(1, d - 1), d };
  }
  function reducedProper(L, maxD) {
    let f;
    do { f = properFrac(L, maxD); } while (gcd(f.n, f.d) !== 1);
    return f;
  }
  const PLACE = ['', 'tenths', 'hundredths', 'thousandths'];
  const tokText = (tok) => tok.t;
  const tokDec = (tok) => (tok.kind === 'dec' ? tok.t : approxStr(tok.v));

  // Wrong-but-close numbers for multiple choice, as strings.
  function altNums(tok, L) {
    const out = [];
    if (tok.kind === 'frac') {
      const { n, d } = tok;
      out.push(`${d}/${n}`, `${n}/${pick(dens(L).filter((x) => x !== d && x > n))}`, `${Math.min(d - 1, n + 1) === n ? n - 1 : n + 1}/${d}`, `${n}/${d * 10}`);
    } else {
      const v = tok.v;
      out.push(decStr(mul(v, R(10))), decStr(div(v, R(10))));
      if (tok.places >= 2) out.push(`${tok.whole}.${tok.digits[0]}0${tok.digits.slice(1)}`);
      out.push(`${tok.whole + 1}.${tok.digits}`, `${tok.digits.replace(/^0+/, '')}.${tok.whole}`);
    }
    for (let i = 0; i < 6; i++) out.push(tok.kind === 'frac' ? `${randInt(1, 9)}/${pick(dens(L))}` : randDecTok(L).t);
    const seen = new Set([key(tok.v)]);
    return out.filter((s) => {
      const p = parseNum(s);
      if (!p || p.v.n <= 0 || seen.has(key(p.v)) || s.includes('/0')) return false;
      seen.add(key(p.v));
      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // 1. Read & write
  // ---------------------------------------------------------------------------
  function genRead(L) {
    const kinds = ['hearFrac', 'hearDec', 'hearDec', 'seeFrac', 'seeDec', 'numToWords', 'numToWords', 'wordsToNum'];
    if (L === 2) kinds.push('hearMixed', 'seeMixed');
    const k = pick(kinds);

    if (k === 'hearFrac' || k === 'seeFrac') {
      const listen = k === 'hearFrac';
      const { n, d } = properFrac(L);
      const w = fracWords(n, d);
      return {
        type: 'input', listen, say: w,
        prompt: listen ? 'Listen, then write the fraction.' : `Write this as a fraction: "${w}"`,
        text: `Write as a fraction: "${w}"`,
        answer: R(n, d), accept: 'exactFrac', rn: n, rd: d, answerText: `${n}/${d}`, placeholder: 'like 3/4',
        explain: `"${w}" means ${n} of ${d} equal parts. The top number is ${n} and the bottom number is ${d}.`,
      };
    }
    if (k === 'hearMixed' || k === 'seeMixed') {
      const listen = k === 'hearMixed';
      const w = randInt(1, 9);
      const { n, d } = properFrac(L);
      const words = mixedWords(w, n, d);
      return {
        type: 'input', listen, say: words,
        prompt: listen ? 'Listen, then write the mixed number.' : `Write this as a mixed number: "${words}"`,
        text: `Write as a mixed number: "${words}"`,
        answer: add(R(w), R(n, d)), accept: 'exactMixed', rw: w, rn: n, rd: d, answerText: `${w} ${n}/${d}`, placeholder: 'like 2 1/4',
        explain: `"${words}" is the whole number ${w} and then the fraction ${n}/${d}. Use the space key between them.`,
      };
    }
    if (k === 'hearDec' || k === 'seeDec') {
      const listen = k === 'hearDec';
      const tok = randDecTok(L);
      const w = decWords(tok.t);
      return {
        type: 'input', listen, say: w,
        prompt: listen ? 'Listen, then write the decimal.' : `Write this as a decimal: "${w}"`,
        text: `Write as a decimal: "${w}"`,
        answer: tok.v, accept: 'decimal', answerText: tok.t, placeholder: 'like 0.25',
        explain: `"${w}" ends in ${PLACE[tok.places]}, so there ${tok.places === 1 ? 'is 1 digit' : `are ${tok.places} digits`} after the decimal point.`,
      };
    }
    // Multiple choice: number <-> words
    let tok;
    if (chance(0.5)) { const f = properFrac(L); tok = fracTok(f.n, f.d); } else tok = randDecTok(L);
    const words = (t) => (t.includes('/') ? fracWords(...t.split('/').map(Number)) : decWords(t));
    const alts = altNums(tok, L).slice(0, 3);
    const right = words(tok.t);
    const placeNote = tok.kind === 'dec' ? ` The last digit is in the ${PLACE[tok.places]} place.` : '';
    if (k === 'numToWords') {
      return {
        type: 'choice', layout: 'stack',
        prompt: `Which words mean ${tok.t}?`, text: `Which words mean ${tok.t}?`,
        choices: shuffle([right, ...alts.map(words)].map((label) => ({ label, value: label }))), correct: right,
        answerText: right, explain: `${tok.t} is read "${right}".${placeNote}`,
      };
    }
    return {
      type: 'choice', layout: 'grid',
      prompt: `Which number is "${right}"?`, text: `Which number is "${right}"?`, say: `Which number is ${right}?`,
      choices: shuffle([tok.t, ...alts].map((label) => ({ label, value: label }))), correct: tok.t,
      answerText: tok.t, explain: `"${right}" is written ${tok.t}.${placeNote}`,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Equivalents
  // ---------------------------------------------------------------------------
  function genEquiv(L) {
    const kinds = ['missingNum', 'missingDen', 'simplify', 'simplify', 'fracToDec', 'decToFrac', 'improperToMixed', 'pickDecimal'];
    if (L === 2) kinds.push('mixedToImproper', 'fracToDec', 'decToFrac');
    const k = pick(kinds);

    if (k === 'missingNum' || k === 'missingDen') {
      const { n: a, d: b } = reducedProper(L, 10);
      const m = randInt(2, L === 1 ? 5 : 10);
      const top = k === 'missingNum';
      const t = top ? `${a}/${b} = ?/${b * m}` : `${a}/${b} = ${a * m}/?`;
      return {
        type: 'input', prompt: `Fill in the missing number: ${t}`, text: t,
        answer: R(top ? a * m : b * m), accept: 'whole', answerText: String(top ? a * m : b * m), placeholder: 'a number',
        explain: top
          ? `The bottom went from ${b} to ${b * m}: that's × ${m}. Do the same to the top: ${a} × ${m} = ${a * m}. So ${a}/${b} = ${a * m}/${b * m}.`
          : `The top went from ${a} to ${a * m}: that's × ${m}. Do the same to the bottom: ${b} × ${m} = ${b * m}. So ${a}/${b} = ${a * m}/${b * m}.`,
      };
    }
    if (k === 'simplify') {
      const { n: a, d: b } = reducedProper(L, 12);
      const g = randInt(2, L === 1 ? 5 : 8);
      return {
        type: 'input', prompt: `Write ${a * g}/${b * g} in simplest form.`, text: `Simplify ${a * g}/${b * g}`,
        answer: R(a, b), accept: 'simplest', answerText: `${a}/${b}`, placeholder: 'like 2/3',
        explain: `The biggest number that goes into both ${a * g} and ${b * g} is ${g}. Divide the top and the bottom by ${g}: ${a * g} ÷ ${g} = ${a}, and ${b * g} ÷ ${g} = ${b}. So it's ${a}/${b}.`,
      };
    }
    if (k === 'fracToDec') {
      let n;
      let d;
      if (chance(0.25)) { d = pick([10, 100]); n = randInt(1, d - 1); if (d === 100 && n % 10 === 0) n += 3; } else [n, d] = pick(TERM[L] || TERM[1]);
      const v = R(n, d);
      const dec = decStr(v);
      let p = 1;
      while (p % d !== 0) p *= 10;
      const steps = d === p ? `${n}/${d} means ${n} ${ordWord(d, true)}, which is ${dec}.` : `Make the bottom ${p}: multiply the top and bottom by ${p / d}. ${n}/${d} = ${n * (p / d)}/${p}, which is ${dec}.`;
      return {
        type: 'input', prompt: `Write ${n}/${d} as a decimal.`, text: `${n}/${d} as a decimal`,
        answer: v, accept: 'decimal', answerText: dec, placeholder: 'like 0.5', explain: steps,
      };
    }
    if (k === 'decToFrac') {
      const tok = randDecTok(L, { places: L === 1 ? pick([1, 2]) : pick([1, 2, 2]), whole: L === 2 && chance(0.3) ? randInt(1, 3) : 0 });
      const p = tok.places;
      const raw = tok.whole * pow10(p) + parseInt(tok.digits, 10);
      const v = tok.v;
      const g = gcd(raw, pow10(p));
      let explain = `${tok.t} = ${raw}/${pow10(p)}.`;
      if (g > 1) explain += ` Divide the top and the bottom by ${g} to get ${fracStr(v)}.`;
      else explain += ` That's already in simplest form.`;
      if (v.n > v.d) explain += ` As a mixed number that's ${mixedStr(v)}.`;
      return {
        type: 'input', prompt: `Write ${tok.t} as a fraction in simplest form.`, text: `${tok.t} as a fraction`,
        answer: v, accept: 'simplest', answerText: fracAnswer(v), placeholder: 'like 3/4', explain,
      };
    }
    if (k === 'improperToMixed' || k === 'mixedToImproper') {
      const d = pick([2, 3, 4, 5, 6, 8].filter((x) => L === 2 || x <= 6));
      const w = randInt(1, L === 1 ? 3 : 6);
      let r;
      do { r = randInt(1, d - 1); } while (gcd(r, d) !== 1);
      const n = w * d + r;
      if (k === 'improperToMixed') {
        return {
          type: 'input', prompt: `Write ${n}/${d} as a mixed number.`, text: `${n}/${d} as a mixed number`,
          answer: R(n, d), accept: 'mixed', answerText: `${w} ${r}/${d}`, placeholder: 'like 2 1/3',
          explain: `How many times does ${d} go into ${n}? ${w} times (${w} × ${d} = ${w * d}), with ${r} left over. So ${n}/${d} = ${w} ${r}/${d}.`,
        };
      }
      return {
        type: 'input', prompt: `Write ${w} ${r}/${d} as a fraction.`, text: `${w} ${r}/${d} as a fraction`,
        answer: R(n, d), accept: 'improper', answerText: `${n}/${d}`, placeholder: 'like 7/4',
        explain: `Multiply the whole number by the bottom: ${w} × ${d} = ${w * d}. Add the top: ${w * d} + ${r} = ${n}. Keep the same bottom: ${n}/${d}.`,
      };
    }
    // pickDecimal: which decimal equals this fraction?
    const [n, d] = pick(TERM[L] || TERM[1]);
    const v = R(n, d);
    const right = decStr(v);
    const cands = [`0.${n}${d}`, `${n}.${d}`, `0.${n}`, `0.${d}`, decStr(div(v, R(10))), decStr(R(d, n)), randDecTok(L, { places: 2, whole: 0 }).t];
    const seen = new Set([key(v)]);
    const alts = cands.filter((s) => {
      const p = parseNum(s);
      if (!p || seen.has(key(p.v))) return false;
      seen.add(key(p.v));
      return true;
    }).slice(0, 3);
    let p10 = 1;
    while (p10 % d !== 0) p10 *= 10;
    return {
      type: 'choice', layout: 'grid', prompt: `Which decimal is equal to ${n}/${d}?`, text: `Which decimal equals ${n}/${d}?`,
      choices: shuffle([right, ...alts].map((label) => ({ label, value: label }))), correct: right, answerText: right,
      explain: d === p10 ? `${n}/${d} is ${n} ${ordWord(d, true)}: ${right}.` : `${n}/${d} = ${n * (p10 / d)}/${p10}, which is ${right}.`,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. Compare (<, =, >)
  // ---------------------------------------------------------------------------
  function genCompare(L) {
    const k = pick(['sameDen', 'sameNum', 'unlike', 'fracDec', 'fracDec', 'decDec', 'decDec', 'equal']);
    let A;
    let B;
    if (k === 'sameDen') {
      const d = pick(dens(L).filter((x) => x >= 4));
      const n1 = randInt(1, d - 1);
      let n2;
      do { n2 = randInt(1, d - 1); } while (n2 === n1);
      A = fracTok(n1, d); B = fracTok(n2, d);
    } else if (k === 'sameNum') {
      const ds = shuffle(dens(L).filter((x) => x >= 3)).slice(0, 2);
      const n = randInt(1, Math.min(...ds) - 1);
      A = fracTok(n, ds[0]); B = fracTok(n, ds[1]);
    } else if (k === 'unlike') {
      const f1 = properFrac(L);
      let f2;
      do { f2 = properFrac(L); } while (f2.d === f1.d);
      A = fracTok(f1.n, f1.d); B = fracTok(f2.n, f2.d);
    } else if (k === 'fracDec') {
      const [n, d] = pick(TERM[L].concat(L === 2 ? [[1, 3], [2, 3], [1, 6]] : []));
      A = fracTok(n, d);
      const hundredths = Math.round((n / d) * 100) + pick([-15, -10, -5, -3, 3, 5, 10, 15]);
      const h = Math.min(99, Math.max(1, hundredths));
      B = h % 10 === 0 ? decTok(0, String(h / 10)) : decTok(0, String(h).padStart(2, '0'));
    } else if (k === 'decDec') {
      const whole = chance(0.6) ? 0 : randInt(1, 9);
      const t = randInt(2, 9);
      const style = pick(['shortBigger', 'longBigger', 'tiny']);
      if (style === 'shortBigger') { A = decTok(whole, String(t)); B = decTok(whole, `${t - 1}${randInt(1, 9)}`); }
      else if (style === 'longBigger') { A = decTok(whole, String(t)); B = decTok(whole, `${t}${randInt(1, 9)}`); }
      else { A = decTok(whole, `0${randInt(1, 9)}`); B = decTok(whole, String(randInt(1, 3))); }
    } else {
      const [n, d] = pick(TERM[L]);
      const style = pick(['fracDec', 'fracFrac', 'decDec']);
      if (style === 'fracDec') { A = fracTok(n, d); B = { t: decStr(R(n, d)), v: R(n, d), kind: 'dec' }; }
      else if (style === 'fracFrac') { const m = randInt(2, 4); A = fracTok(n, d); B = fracTok(n * m, d * m); }
      else { const s = decStr(R(n, d)); A = { t: s, v: R(n, d), kind: 'dec' }; B = { t: s + '0', v: R(n, d), kind: 'dec' }; }
    }
    if (chance(0.5)) [A, B] = [B, A];
    const c = cmp(A.v, B.v);
    const sign = c < 0 ? '<' : c > 0 ? '>' : '=';
    let explain;
    if (A.kind === 'frac' && B.kind === 'frac' && A.d === B.d) {
      explain = `The bottoms are the same, so compare the tops: ${A.n} ${sign} ${B.n}.`;
    } else if (A.kind === 'frac' && B.kind === 'frac' && A.n === B.n) {
      explain = `The tops are the same. A bigger bottom number means smaller pieces, so ${A.t} ${sign} ${B.t}.`;
    } else if (A.kind === 'frac' && B.kind === 'frac') {
      const D = lcm(A.d, B.d);
      explain = `Use the same bottom number, ${D}: ${A.t} = ${A.n * (D / A.d)}/${D} and ${B.t} = ${B.n * (D / B.d)}/${D}. Now compare the tops: ${A.n * (D / A.d)} ${sign} ${B.n * (D / B.d)}.`;
    } else {
      const [a, b] = terminates(A.v) && terminates(B.v) ? padDecs([decStr(A.v), decStr(B.v)]) : [tokDec(A), tokDec(B)];
      const conv = [A, B].filter((x) => x.kind === 'frac').map((x) => `${x.t} = ${tokDec(x)}`).join(', ');
      explain = `${conv ? `Change to decimals: ${conv}. ` : ''}Line up the decimal points and compare: ${a} and ${b}.`;
    }
    explain += ` So ${A.t} ${sign} ${B.t}.`;
    return {
      type: 'choice', layout: 'signs', prompt: `Which sign goes in the box?  ${A.t} ☐ ${B.t}`, text: `${A.t} ☐ ${B.t}`,
      say: `Compare ${speakify(A.t)} and ${speakify(B.t)}.`,
      choices: ['<', '=', '>'].map((s) => ({ label: s, value: s })), correct: sign, answerText: `${A.t} ${sign} ${B.t}`, explain,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Add, subtract, multiply, divide
  // ---------------------------------------------------------------------------
  function simplifyNote(n, d) {
    const r = R(n, d);
    let s = '';
    if (r.n !== n) s += ` That simplifies to ${fracStr(r)}.`;
    if (r.n > r.d && r.d !== 1) s += ` As a mixed number: ${mixedStr(r)}.`;
    return s;
  }
  function decimalOp(L, op) {
    const p1 = pick([1, 2]);
    const p2 = pick([1, 2]);
    let a = randDecTok(L, { places: p1, whole: randInt(0, L === 1 ? 9 : 20) });
    let b = randDecTok(L, { places: p2, whole: randInt(0, L === 1 ? 9 : 20) });
    if (op === '−' && cmp(a.v, b.v) < 0) [a, b] = [b, a];
    if (op === '−' && same(a.v, b.v)) return null;
    const v = op === '+' ? add(a.v, b.v) : sub(a.v, b.v);
    const [pa, pb, pv] = padDecs([a.t, b.t, decStr(v)]);
    return {
      type: 'input', prompt: `${a.t} ${op} ${b.t} = ?`, text: `${a.t} ${op} ${b.t}`,
      answer: v, accept: 'any', answerText: decStr(v), placeholder: 'like 3.25',
      explain: `Line up the decimal points (add zeros so they have the same number of places): ${pa} ${op} ${pb} = ${pv}.`,
    };
  }
  function genOps(L) {
    const kinds = ['addLike', 'subLike', 'mulWhole', 'decAdd', 'decSub'];
    if (L === 2) kinds.push('addUnlike', 'addUnlike', 'subUnlike', 'subUnlike', 'addMixed', 'mulFrac', 'mulFrac', 'divWholeUnit', 'divUnitWhole', 'decMulWhole', 'decMulDec', 'decDivWhole');
    const k = pick(kinds);

    if (k === 'addLike' || k === 'subLike') {
      const d = pick(dens(L).filter((x) => x >= 3));
      let a = randInt(1, d - 1);
      let b = randInt(1, d - 1);
      if (k === 'subLike') { if (a === b) a = Math.min(d - 1, a + 1); if (a === b) b = a - 1; if (a < b) [a, b] = [b, a]; }
      const op = k === 'addLike' ? '+' : '−';
      const top = op === '+' ? a + b : a - b;
      const v = R(top, d);
      return {
        type: 'input', prompt: `${a}/${d} ${op} ${b}/${d} = ?`, text: `${a}/${d} ${op} ${b}/${d}`,
        answer: v, accept: 'any', answerText: fracAnswer(v), placeholder: 'like 3/8',
        explain: `The bottoms are the same, so keep the bottom and ${op === '+' ? 'add' : 'subtract'} the tops: ${a} ${op} ${b} = ${top}. The answer is ${top}/${d}.${simplifyNote(top, d)}`,
      };
    }
    if (k === 'mulWhole') {
      const w = randInt(2, 6);
      const { n, d } = properFrac(L);
      const v = R(w * n, d);
      return {
        type: 'input', prompt: `${w} × ${n}/${d} = ?`, text: `${w} × ${n}/${d}`,
        answer: v, accept: 'any', answerText: fracAnswer(v), placeholder: 'like 6/5',
        explain: `Multiply the top by ${w} and keep the bottom: ${w} × ${n} = ${w * n}, so it's ${w * n}/${d}.${simplifyNote(w * n, d)}`,
      };
    }
    if (k === 'decAdd' || k === 'decSub') {
      let q;
      do { q = decimalOp(L, k === 'decAdd' ? '+' : '−'); } while (!q);
      return q;
    }
    if (k === 'addUnlike' || k === 'subUnlike') {
      let f1;
      let f2;
      let D;
      do { f1 = properFrac(L, 12); f2 = properFrac(L, 12); D = lcm(f1.d, f2.d); } while (f1.d === f2.d || D > 24);
      if (k === 'subUnlike') {
        if (cmp(R(f1.n, f1.d), R(f2.n, f2.d)) < 0) [f1, f2] = [f2, f1];
        if (cmp(R(f1.n, f1.d), R(f2.n, f2.d)) === 0) return genOps(L);
      }
      const op = k === 'addUnlike' ? '+' : '−';
      const x = f1.n * (D / f1.d);
      const y = f2.n * (D / f2.d);
      const top = op === '+' ? x + y : x - y;
      const v = R(top, D);
      return {
        type: 'input', prompt: `${f1.n}/${f1.d} ${op} ${f2.n}/${f2.d} = ?`, text: `${f1.n}/${f1.d} ${op} ${f2.n}/${f2.d}`,
        answer: v, accept: 'any', answerText: fracAnswer(v), placeholder: 'like 5/6',
        explain: `First find a common bottom number: ${D}. Then ${f1.n}/${f1.d} = ${x}/${D}, and ${f2.n}/${f2.d} = ${y}/${D}. Now ${op === '+' ? 'add' : 'subtract'} the tops: ${x} ${op} ${y} = ${top}, so the answer is ${top}/${D}.${simplifyNote(top, D)}`,
      };
    }
    if (k === 'addMixed') {
      const w1 = randInt(1, 4);
      const w2 = randInt(1, 4);
      const f1 = properFrac(L, 8);
      const d2 = pick([f1.d, f1.d * 2 <= 12 ? f1.d * 2 : f1.d, ...dens(L).filter((x) => x <= 8 && lcm(x, f1.d) <= 12)]);
      const f2 = { n: randInt(1, d2 - 1), d: d2 };
      const fsum = add(R(f1.n, f1.d), R(f2.n, f2.d));
      const v = add(R(w1 + w2), fsum);
      const carry = fsum.n >= fsum.d;
      return {
        type: 'input', prompt: `${w1} ${f1.n}/${f1.d} + ${w2} ${f2.n}/${f2.d} = ?`, text: `${w1} ${f1.n}/${f1.d} + ${w2} ${f2.n}/${f2.d}`,
        answer: v, accept: 'any', answerText: mixedStr(v), placeholder: 'like 3 1/4',
        explain: `Add the whole numbers: ${w1} + ${w2} = ${w1 + w2}. Add the fractions: ${f1.n}/${f1.d} + ${f2.n}/${f2.d} = ${fracStr(fsum)}.${carry ? ` That fraction is more than 1, so it's ${mixedStr(fsum)}.` : ''} Put them together: ${mixedStr(v)}.`,
      };
    }
    if (k === 'mulFrac') {
      const f1 = properFrac(L, 10);
      const f2 = properFrac(L, 10);
      const top = f1.n * f2.n;
      const bot = f1.d * f2.d;
      const v = R(top, bot);
      return {
        type: 'input', prompt: `${f1.n}/${f1.d} × ${f2.n}/${f2.d} = ?`, text: `${f1.n}/${f1.d} × ${f2.n}/${f2.d}`,
        answer: v, accept: 'any', answerText: fracAnswer(v), placeholder: 'like 3/10',
        explain: `Multiply top times top and bottom times bottom. Top: ${f1.n} × ${f2.n} = ${top}. Bottom: ${f1.d} × ${f2.d} = ${bot}. That's ${top}/${bot}.${simplifyNote(top, bot)}`,
      };
    }
    if (k === 'divWholeUnit') {
      const w = randInt(2, 8);
      const u = randInt(2, 8);
      return {
        type: 'input', prompt: `${w} ÷ 1/${u} = ?`, text: `${w} ÷ 1/${u}`,
        answer: R(w * u), accept: 'any', answerText: String(w * u), placeholder: 'a number',
        explain: `How many pieces of size 1/${u} fit into ${w}? Each whole holds ${u} of them, so ${w} × ${u} = ${w * u}.`,
      };
    }
    if (k === 'divUnitWhole') {
      const u = randInt(2, 6);
      const w = randInt(2, 6);
      return {
        type: 'input', prompt: `1/${u} ÷ ${w} = ?`, text: `1/${u} ÷ ${w}`,
        answer: R(1, u * w), accept: 'any', answerText: `1/${u * w}`, placeholder: 'like 1/8',
        explain: `Split 1/${u} into ${w} equal parts. Each part is 1/${u * w}, because the bottom becomes ${u} × ${w} = ${u * w}.`,
      };
    }
    if (k === 'decMulWhole') {
      const a = randDecTok(L, { places: pick([1, 2]), whole: randInt(0, 5) });
      const w = randInt(2, 9);
      const v = mul(a.v, R(w));
      const digits = a.whole * pow10(a.places) + parseInt(a.digits, 10);
      return {
        type: 'input', prompt: `${a.t} × ${w} = ?`, text: `${a.t} × ${w}`,
        answer: v, accept: 'any', answerText: decStr(v), placeholder: 'like 2.4',
        explain: `Ignore the decimal point and multiply: ${digits} × ${w} = ${digits * w}. ${a.t} has ${a.places} decimal place${a.places > 1 ? 's' : ''}, so put ${a.places > 1 ? 'them' : 'it'} back: ${decStr(v)}.`,
      };
    }
    if (k === 'decMulDec') {
      const a = decTok(randInt(0, 3), String(randInt(1, 9)));
      const b = decTok(0, String(randInt(1, 9)));
      const v = mul(a.v, b.v);
      const da = a.whole * 10 + parseInt(a.digits, 10);
      const db = parseInt(b.digits, 10);
      return {
        type: 'input', prompt: `${a.t} × ${b.t} = ?`, text: `${a.t} × ${b.t}`,
        answer: v, accept: 'any', answerText: decStr(v), placeholder: 'like 0.12',
        explain: `Ignore the decimal points and multiply: ${da} × ${db} = ${da * db}. There are 2 decimal places in all (1 in each number), so the answer is ${padDecs([decStr(v), '0.00'])[0]}${decStr(v) !== padDecs([decStr(v), '0.00'])[0] ? `, which is the same as ${decStr(v)}` : ''}.`,
      };
    }
    // decDivWhole
    const ans = randDecTok(L, { places: pick([1, 2]), whole: randInt(0, 6) });
    const w = randInt(2, 9);
    const dividend = mul(ans.v, R(w));
    return {
      type: 'input', prompt: `${decStr(dividend)} ÷ ${w} = ?`, text: `${decStr(dividend)} ÷ ${w}`,
      answer: ans.v, accept: 'any', answerText: decStr(ans.v), placeholder: 'like 1.2',
      explain: `Think: what times ${w} makes ${decStr(dividend)}? ${decStr(ans.v)} × ${w} = ${decStr(dividend)}, so ${decStr(dividend)} ÷ ${w} = ${decStr(ans.v)}. Keep the decimal point in the same place as you divide.`,
    };
  }

  // ---------------------------------------------------------------------------
  // 5. Order least to greatest
  // ---------------------------------------------------------------------------
  function genOrder(L) {
    const count = L === 1 ? 4 : 5;
    const items = [];
    const seen = new Set();
    const ORDER_DENS = L === 1 ? [2, 3, 4, 5, 8, 10] : [2, 3, 4, 5, 6, 8, 10, 12, 20, 25];
    const tryAdd = (tok, gap = 0.03) => {
      if (!tok || seen.has(key(tok.v)) || tok.v.n <= 0) return;
      const x = tok.v.n / tok.v.d;
      if (items.some((it) => Math.abs(it.v.n / it.v.d - x) < gap)) return; // keep them tellable apart
      seen.add(key(tok.v));
      items.push(tok);
    };
    // Start with a classic trap pair, then fill in.
    const trap = pick(['decimals', 'fracdec', 'none']);
    if (trap === 'decimals') { const t = randInt(2, 8); tryAdd(decTok(0, String(t))); tryAdd(decTok(0, `${t - 1}${randInt(5, 9)}`), 0.01); }
    if (trap === 'fracdec') { const [n, d] = pick(TERM[L]); tryAdd(fracTok(n, d)); const h = Math.round((n / d) * 100) + pick([-5, 5, -10, 10]); if (h > 0 && h < 100) tryAdd(h % 10 ? decTok(0, String(h).padStart(2, '0')) : decTok(0, String(h / 10)), 0.01); }
    let guard = 0;
    while (items.length < count && guard++ < 200) {
      if (chance(0.5)) {
        const d = pick(ORDER_DENS);
        const f = { n: randInt(1, d - 1), d };
        tryAdd(L === 2 && chance(0.2) ? fracTok(f.d + f.n, f.d) : fracTok(f.n, f.d));
      } else {
        tryAdd(randDecTok(L, { places: pick([1, 2]), whole: L === 2 && chance(0.2) ? 1 : 0 }));
      }
    }
    const shown = shuffle(items);
    const sorted = items.slice().sort((a, b) => cmp(a.v, b.v));
    return {
      type: 'order', prompt: 'Tap the numbers in order from least to greatest.',
      text: `Order: ${shown.map(tokText).join(', ')}`,
      say: `Put these in order from least to greatest: ${shown.map((t) => speakify(t.t)).join(', ')}.`,
      items: shown.map((t) => ({ t: t.t, v: t.v })),
      answerText: sorted.map(tokText).join(' < '),
      explain: `Change them to decimals so they're easy to compare: ${sorted.map((t) => (t.kind === 'frac' ? `${t.t} = ${tokDec(t)}` : t.t)).join(', ')}. Smallest to biggest: ${sorted.map(tokText).join(' < ')}.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Quizzes
  // ---------------------------------------------------------------------------
  const TOPICS = [
    { id: 'read', name: 'Read & write', emoji: '📖', desc: 'Hear or read fractions and decimals, then write them' },
    { id: 'equiv', name: 'Equivalents', emoji: '🟰', desc: 'Equal fractions, simplest form, fractions ↔ decimals' },
    { id: 'compare', name: 'Compare', emoji: '⚖️', desc: 'Is it <, = or > ?' },
    { id: 'ops', name: 'Add, subtract, multiply, divide', emoji: '➗', desc: 'Do math with fractions and decimals' },
    { id: 'order', name: 'Least to greatest', emoji: '📶', desc: 'Put mixed fractions and decimals in order' },
  ];
  const GEN = { read: genRead, equiv: genEquiv, compare: genCompare, ops: genOps, order: genOrder };

  function weightedPick(weights) {
    const ids = TOPICS.map((t) => t.id);
    const ws = ids.map((id) => weights[id] ?? 1);
    let r = Math.random() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ids.length; i++) { r -= ws[i]; if (r <= 0) return ids[i]; }
    return ids[ids.length - 1];
  }

  function makeQuiz(topic, level, n = 10, weights = {}) {
    const L = level === 2 ? 2 : 1;
    const out = [];
    const seen = new Set();
    let guard = 0;
    while (out.length < n && guard++ < n * 40) {
      const t = topic === 'mixed' ? weightedPick(weights) : topic;
      const q = GEN[t](L);
      if (!q || seen.has(q.text)) continue;
      seen.add(q.text);
      q.topic = t;
      out.push(q);
    }
    return out;
  }

  window.MathGen = {
    TOPICS, makeQuiz, check, parseNum, mathHTML, speakify, cmp, same,
    _internals: { R, decStr, fracWords, decWords, mixedStr, GEN },
  };
})();
