// Plain-English changes to a site design, done by rules. A host types what they want ("make it darker, more space
// between sections, move the reviews up, change the headline to 'Sea air and log fires'") and this turns each part
// into a change to the design spec, from the same design system the AI uses. It needs no API key and costs nothing,
// so it runs first: what it understands is done at once, and only what it cannot do goes to Claude (when a key is set).
// Every change it makes is listed back to the host in plain words, and so is anything it could not do.
'use strict';
const D = require('./design');

/* ---------- words for things ---------- */
// Section names as hosts say them. Order matters: longer phrases first, so "area guide" wins over "guide".
const SECTION_WORDS = [
  ['area', /\b(area guide|local area|things to do|days out|the area|area section|nearby|around the area)\b/],
  ['reviews', /\b(reviews?|testimonials?|guest quotes?|what guests say|ratings?)\b/],
  ['highlights', /\b(highlights?|features?|good bits|perks?|selling points?)\b/],
  ['amenities', /\b(amenities|amenity|facilities|what'?s included|the details|equipment)\b/],
  ['gallery', /\b(gallery|photo gallery|photos|pictures|pics)\b/],
  ['host', /\b(host note|host section|about the host|meet the host|the host|owner note|about (?:me|us))\b/],
  ['book', /\b(booking section|booking calendar|booking|calendar|availability|book now section|book section)\b/],
  ['faq', /\b(faqs?|questions|good to know)\b/],
  ['closing', /\b(closing|final banner|last banner|bottom banner|closing banner|end banner)\b/],
  ['facts', /\b(key facts|facts|fact bar|details bar|stats)\b/],
  ['story', /\b(story|about section|description|intro|introduction|about the (?:house|home|cottage|place|property))\b/],
  ['hero', /\b(hero|top banner|header image|top photo|main photo|cover photo|top of the page|header)\b/],
];
const SEC_LABEL = { hero: 'top banner', facts: 'key facts', story: 'story', highlights: 'highlights', gallery: 'gallery', amenities: 'amenities', reviews: 'reviews', area: 'area guide', host: 'host note', book: 'booking section', faq: 'FAQ', closing: 'closing banner' };
function sectionIn(t, from) {
  let best = null;
  for (const [k, re] of SECTION_WORDS) { const m = re.exec(t.slice(from || 0)); if (m && (!best || m.index < best.i)) best = { k, i: m.index + (from || 0), len: m[0].length }; }
  return best;
}
// Layout words for each section's variants (the names shown in the console, plus what people say).
const VARIANT_WORDS = {
  cinematic: /\b(cinematic|full[- ]?(?:screen|width|bleed)|big photo|huge photo)\b/, split: /\bsplit\b|\bside by side\b/, editorial: /\beditorial|magazine[- ]style\b/, mosaic: /\bmosaic|photo grid\b/,
  centered: /\bcent(?:er|re)d?\b/, framed: /\bframed?\b/, arch: /\barch(?:ed)?\b/, type: /\b(type[- ]led|text[- ]only|no photo|without (?:a )?photo|just text)\b/,
  ruled: /\bruled?\b/, tiles: /\btiles?\b/, inline: /\b(inline|one line|single line)\b/, lede: /\blede\b/, pull: /\bpull[- ]?quote\b/, photo: /\bwith (?:a )?photo\b/,
  numbered: /\bnumbered\b/, panels: /\b(?:photo )?panels\b/, cards: /\bcards?\b/, grid: /\bgrid\b/, strip: /\b(strip|scrolling|carousel|slider)\b/, masonry: /\bmasonry\b/,
  columns: /\bcolumns?\b/, wall: /\bwall\b/, feature: /\b(featured?|single quote|one quote)\b/, band: /\b(band|colour band|color band)\b/, itinerary: /\b(itinerary|list)\b/,
  note: /\bnote\b/, panel: /\b(dark panel|panel)\b/, accordion: /\b(accordion|drop ?downs?|collapsible)\b/, banner: /\bbanner\b/, minimal: /\b(minimal|simple|plain)\b/,
};
const TEMPLATE_WORDS = { classic: /\bclassic\b/, magazine: /\bmagazine\b/, showcase: /\b(photo showcase|showcase|photos? first)\b/, minimal: /\bminimal(?:ist)?\b/, bold: /\bbold\b/, boutique: /\bboutique\b/, cosy: /\bcos[yi]e?\b/ };

// Colours by name: shades to try, darkest first for light pages and then lighter ones for dark pages.
// The first shade the palette accepts (it checks button and text contrast) is used.
const COLOURS = {
  green: ['#2F6B3A', '#3E7D4A', '#8CC79A'], 'forest green': ['#1F4D2E', '#8CC79A'], 'dark green': ['#1F4D2E', '#8CC79A'], sage: ['#4F6B58', '#A7C4AE'], olive: ['#5E6E2E', '#B5C27A'],
  teal: ['#1F6F6A', '#6CC3BA'], turquoise: ['#16707A', '#6CCFD6'], blue: ['#2952A3', '#3B4FD8', '#7FB3D5'], navy: ['#1D3461', '#9BB4E0'], 'sky blue': ['#2A6F97', '#8EC9EA'], 'light blue': ['#2A6F97', '#8EC9EA'],
  red: ['#B23A3A', '#E08A80'], burgundy: ['#7A2631', '#D98B95'], claret: ['#7A2631', '#D98B95'], wine: ['#7A2631', '#D98B95'], pink: ['#B0446A', '#E7A0B8'], rose: ['#A23E48', '#E7A0B8'],
  coral: ['#B8432A', '#F0A08A'], orange: ['#B5541C', '#E0A458'], terracotta: ['#A4502E', '#E09A78'], rust: ['#9C4A22', '#E09A78'], yellow: ['#8A6A0A', '#E3C565'], mustard: ['#8A6A0A', '#D9B35B'],
  gold: ['#8E6B1F', '#C9A46B', '#D9B35B'], brass: ['#8E6B1F', '#C9A46B'], brown: ['#7A5230', '#D2A679'], purple: ['#6B3FA0', '#B8A1E3'], lilac: ['#6E5A9E', '#C3B4E8'], lavender: ['#6E5A9E', '#C3B4E8'],
  black: ['#111111', '#EDE6DA'], charcoal: ['#2B2B2B', '#D6D6D6'], grey: ['#4F5560', '#B5BAC2'], gray: ['#4F5560', '#B5BAC2'],
};
const COLOUR_RE = new RegExp('\\b(' + Object.keys(COLOURS).sort((a, b) => b.length - a.length).join('|') + ')\\b');
// Whole-page colours: a palette for a light or a dark page in that colour family.
const PAGE_COLOURS = { green: ['sage', 'pine'], sage: ['sage', 'pine'], olive: ['meadow', 'pine'], 'forest green': ['heritage', 'pine'], 'dark green': ['heritage', 'pine'], blue: ['harbour', 'midnight'], navy: ['riviera', 'midnight'],
  teal: ['sage', 'midnight'], pink: ['blush', 'ember'], rose: ['blush', 'ember'], yellow: ['ochre', 'ember'], mustard: ['ochre', 'ember'], gold: ['ochre', 'pine'], cream: ['sunlit', 'ember'], beige: ['linen', 'ember'],
  white: ['mono', 'mono'], black: ['nocturne', 'nocturne'], grey: ['modernist', 'midnight'], gray: ['modernist', 'midnight'], red: ['birch', 'ember'], orange: ['sunlit', 'ember'], terracotta: ['linen', 'ember'], purple: ['cobalt', 'midnight'] };

const FONT_GROUPS = {
  serif: ['fraunces', 'dmserif', 'newsreader', 'young', 'cormorant'], sans: ['bricolage', 'syne', 'space', 'unbounded'], elegant: ['cormorant', 'italiana', 'bodoni', 'playfair', 'caslon'],
  playful: ['bricolage', 'unbounded', 'young'], bold: ['gloock', 'abril', 'dmserif', 'syne'], traditional: ['caslon', 'marcellus', 'dmserif'], modern: ['instrument', 'syne', 'space', 'bricolage'],
};
const VIBE_DIR = { calm: 'linen', restful: 'linen', luxurious: 'nocturne', luxury: 'nocturne', upmarket: 'nocturne', premium: 'nocturne', family: 'sunlit', 'family-friendly': 'sunlit', rustic: 'meadow', coastal: 'harbour', seaside: 'harbour', beachy: 'harbour',
  urban: 'georgian', city: 'georgian', outdoorsy: 'fell', adventurous: 'fell', romantic: 'ember', scandi: 'nordic', scandinavian: 'nordic', playful: 'atelier', grand: 'manor', 'country house': 'manor', spa: 'saltmarsh', wellness: 'saltmarsh', glamorous: 'riviera', sunny: 'riviera',
  cosy: 'ember', cozy: 'ember', snug: 'ember', wintry: 'ember', minimal: 'nordic', minimalist: 'nordic', modern: 'modernist', contemporary: 'modernist', traditional: 'manor', homely: 'meadow', countryside: 'meadow', farmhouse: 'meadow', fun: 'atelier', elegant: 'georgian', editorial: 'linen' };
const VIBE_RE = new RegExp('\\b(?:more|feel|feels|look|looks|vibe|style|feeling)\\b[^.]*?\\b(' + Object.keys(VIBE_DIR).sort((a, b) => b.length - a.length).join('|') + ')\\b');

const COPY_FIELDS = [
  ['seoTitle', /\b(?:seo|search|google|page) title\b/, 62], ['seoDescription', /\b(?:seo|search|google|meta) description\b/, 160],
  ['headline', /\b(?:main )?(?:headline|heading|title)\b/, 90], ['subhead', /\b(?:subhead|subheading|sub-heading|subtitle|strapline|intro line)\b/, 240],
  ['cta', /\b(?:button|cta|call to action)(?: text| words| label)?\b/, 28], ['tagline', /\btagline\b/, 60], ['wordmark', /\b(?:logo text|wordmark|site name|brand name)\b/, 40],
  ['closing', /\b(?:closing line|closing headline|final line|closing banner text)\b/, 90], ['footerLine', /\bfooter(?: line| text)?\b/, 120], ['bookTitle', /\bbooking (?:title|heading)\b/, 80],
];

/* ---------- the interpreter ---------- */
// spec: the current draft. f: the home's facts (render.facts). Returns { spec, did: [text], missed: [text] }.
// The spec returned is the changed draft before normalising; the caller normalises it and runs the design checks.
function interpret(text, spec, f) {
  const did = [], missed = [];
  const w = { direction: spec.direction, accent: spec.accent || null, style: Object.assign({}, spec.style || {}), template: spec.template || null,
    sections: (spec.sections || []).map(x => ({ type: x.type, variant: x.variant })), copy: JSON.parse(JSON.stringify(spec.copy || {})) };
  let raw = String(text || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').slice(0, 600);

  // 1. words to put on the page, quoted or to the end of the line: "change the headline to 'Sea air and log fires'"
  raw = raw.replace(/\b(?:change|set|make|update|replace|rename|call)\s+(?:the\s+)?([a-z -]{3,40}?)\s+(?:to|say|says|read|reads|as|into|with)\s*[:=]?\s*(?:"([^"]{1,300})"|'([^']{1,300})'|([^\n]{1,300}))/gi, (all, field, q1, q2, plain) => {
    const fl = field.toLowerCase(), hit = COPY_FIELDS.find(([, re]) => re.test(fl));
    if (!hit) return all;
    let v = (q1 || q2 || plain || '').trim().replace(/[<>]/g, '');
    if (!q1 && !q2) v = v.replace(/[.!]+$/, '').replace(/^"|"$/g, '');
    if (!v) return all;
    const [key, , max] = hit;
    if (v.length > max) { missed.push('The ' + labelOf(key) + ' can be up to ' + max + ' characters, so "' + v.slice(0, 40) + '…" is too long'); return ' '; }
    w.copy[key] = v; did.push('Changed the ' + labelOf(key) + ' to "' + v + '"');
    return ' ';
  });

  // 2. the rest, a clause at a time
  // Clauses split on punctuation and "and"; a piece that means nothing alone ("bigger and bolder headlines") is read
  // again together with the next one.
  const pieces = raw.split(/[\n;.!?]+|,|\bthen\b|\balso\b|\band\b|\bplus\b|&/i).map(x => x.trim().toLowerCase()).filter(x => x && /[a-z]/.test(x) && !/^(please|thanks?|thank you|ok|okay|cheers)$/.test(x));
  for (let i = 0; i < pieces.length; i++) {
    const c = pieces[i], n = did.length + missed.length;
    clause(c.replace(/^(please|can you|could you|i want|i'd like|i would like|let's|lets)\s+/g, '').replace(/\bplease\b/g, '').trim(), w, f, did, missed);
    if (did.length + missed.length > n) continue;
    if (i + 1 < pieces.length && c.split(' ').length <= 2) { pieces[i + 1] = c + ' and ' + pieces[i + 1]; continue; }
    missed.push('"' + c + '"');
  }
  return { spec: w, did, missed };
}
function labelOf(k) { return { seoTitle: 'Google title', seoDescription: 'Google description', headline: 'headline', subhead: 'subheading', cta: 'button text', tagline: 'tagline', wordmark: 'site name', closing: 'closing line', footerLine: 'footer line', bookTitle: 'booking heading' }[k] || k; }

const darkPal = k => !!(D.PALETTES[k] || {}).dark;
function curPalette(w) { return w.style.palette || D.DIRECTIONS[w.direction].palette; }
function isDark(w) { return w.style.palette ? darkPal(w.style.palette) : !!D.DIRECTIONS[w.direction].dark; }
function setPalette(w, k, did, why) {
  if (curPalette(w) === k && !w.accent) return false;
  w.style.palette = k; w.accent = null; did.push(why + ', with the ' + D.PALETTES[k].name + ' colours'); return true;
}
function setStyle(w, key, val, did, words) {
  if (w.style[key] === val) { did.push(words + ' (it already was)'); return; }
  w.style[key] = val; did.push(words);
}
function moveTo(w, type, i) { const k = w.sections.findIndex(x => x.type === type); if (k < 0) return false; const [x] = w.sections.splice(k, 1); w.sections.splice(Math.max(1, Math.min(i, w.sections.length)), 0, x); return true; }

function clause(c, w, f, did, missed) {
  let m;
  // rewriting words is a job for the AI designer: the rules only place words the host typed themselves
  if (/\b(rewrite|re-?word|write|shorter|longer|punchier|snappier|tone|sounds?|wording|copy)\b/.test(c)) return;
  let sec = sectionIn(c);

  /* colours */
  if (/\b(dark(?:er)?|moodier|moody|night ?time|dark mode|black background)\b/.test(c) && !/\b(dark(?:er)? (?:text|font|green|blue|red|accent|button)s?)\b/.test(c) && !/\bless dark\b/.test(c)) {
    if (isDark(w)) { did.push('The page is already dark'); return; }
    const d = D.DIRECTIONS[w.direction], own = [d.palette].concat(d.alts.palettes).find(darkPal);
    setPalette(w, own || (/(fell|meadow|sage|nordic)/.test(w.direction) ? 'pine' : /(harbour|modernist|georgian)/.test(w.direction) ? 'midnight' : 'ember'), did, 'Made it dark');
    return;
  }
  if (/\b(light(?:er)?|brighter|less dark|white background|light background|airier colours|fresher)\b/.test(c) && !/\blight(?:er)? (?:text|font)\b/.test(c) && !/\b(sky|light) blue\b/.test(c)) {
    if (/\bwhite\b/.test(c)) { setPalette(w, 'mono', did, 'Made the page white'); return; }
    if (!isDark(w) && !/\bfresher\b/.test(c)) { did.push('The page is already light'); return; }
    const d = D.DIRECTIONS[w.direction], own = [d.palette].concat(d.alts.palettes).find(k => !darkPal(k));
    setPalette(w, /\bfresher\b/.test(c) && !isDark(w) ? (curPalette(w) === 'harbour' ? 'sage' : 'harbour') : own || 'linen', did, 'Made it lighter');
    return;
  }
  if (/\bwarm(?:er|th)?\b/.test(c) && !sec) {
    const opts = isDark(w) ? ['ember', 'nocturne'] : ['linen', 'sunlit', 'ochre', 'georgian'];
    setPalette(w, opts.find(k => k !== curPalette(w)), did, 'Made it warmer');
    return;
  }
  if (/\b(cool(?:er)?|crisper|colder)\b/.test(c) && !sec) {
    const opts = isDark(w) ? ['midnight', 'pine'] : ['harbour', 'sage', 'cobalt'];
    setPalette(w, opts.find(k => k !== curPalette(w)), did, 'Made it cooler');
    return;
  }
  if ((m = /#([0-9a-f]{6})\b/i.exec(c))) { accent(w, '#' + m[1].toUpperCase(), m[0], did, missed); return; }
  if ((m = COLOUR_RE.exec(c)) || /\b(cream|beige|white)\b/.test(c)) {
    const name = m ? m[1] : /\b(cream|beige|white)\b/.exec(c)[1];
    if (/\b(background|page|whole|overall|everything|site|theme|colours|colors|palette)\b/.test(c) && !/\b(button|accent|link|highlight)s?\b/.test(c) || !COLOURS[name]) {
      const pair = PAGE_COLOURS[name]; if (!pair) { missed.push('There is no ' + name + ' colour scheme yet'); return; }
      setPalette(w, isDark(w) && pair[1] !== pair[0] ? pair[1] : pair[0], did, 'Changed the colours to ' + name);
      return;
    }
    const ok = COLOURS[name].find(h => D.palette(w.direction, h, w.style.palette).accent.toUpperCase() === h);
    if (ok) accent(w, ok, name, did, missed); else missed.push('A ' + name + ' accent would be hard to read on this background, so I left the colour as it is');
    return;
  }

  /* the page template (a whole-page layout) */
  if (/\b(layout|template|page style|whole page)\b/.test(c) && !sec) {
    const t = Object.keys(TEMPLATE_WORDS).find(k => TEMPLATE_WORDS[k].test(c));
    if (t) { if (w.template === t) did.push('It already uses the ' + D.TEMPLATES[t].name + ' layout'); else { w.template = t; w.relay = t; did.push('Switched to the ' + D.TEMPLATES[t].name + ' page layout'); } return; }
  }

  /* section order and which sections show */
  // "frame the photos", "centre the logo in the header": a style, not the section
  if (sec && ((sec.k === 'gallery' && /\b(frames?|borders?|shadows?|print|corners?|round(?:ed)?|square|plain)\b/.test(c)) || /\b(menu|nav|navigation|logo|top bar)\b/.test(c))) sec = null;
  if (sec && sec.k === 'hero' && VARIANT_WORDS.type.test(c)) {
    const s = w.sections.find(x => x.type === 'hero'); s.variant = 'type'; did.push('Set the top banner to words only, with no photo'); return;
  }
  if (sec) {
    const type = sec.k, lab = SEC_LABEL[type], has = w.sections.some(x => x.type === type), rest = c.slice(sec.i + sec.len);
    if (/\b(remove|hide|drop|delete|get rid of|lose|take out|take away|cut|don'?t (?:want|need|show))\b/.test(c.slice(0, sec.i + 1)) || /^(no)\s/.test(c)) {
      if (/\b(frame|border|shadow)s?\b/.test(c) && type === 'gallery') { setStyle(w, 'images', 'plain', did, 'Took the frames and shadows off the photos'); return; }
      if (D.REQUIRED.includes(type)) { missed.push('The ' + lab + ' has to stay, so guests can book'); return; }
      if (!has) { did.push('The ' + lab + ' is not on the page'); return; }
      w.sections = w.sections.filter(x => x.type !== type); did.push('Removed the ' + lab); return;
    }
    if (/\b(add|show|bring back|include|put back|put in|i want|need)\b/.test(c.slice(0, sec.i + 1)) && !/\b(move|above|below|before|after|up|down|top|bottom)\b/.test(rest)) {
      if (has) { did.push('The ' + lab + ' is already on the page'); return; }
      const why = emptyWhy(type, f); if (why) { missed.push(why); return; }
      const at = D.ORDER.indexOf(type); let i = w.sections.findIndex(x => D.ORDER.indexOf(x.type) > at); if (i < 1) i = w.sections.length;
      w.sections.splice(i, 0, { type, variant: D.SECTIONS[type][0] }); did.push('Added the ' + lab); return;
    }
    // lead with / move / swap
    const other = sectionIn(c, sec.i + sec.len);
    if (/\b(lead with|start with|open with|first thing)\b/.test(c) || /\b(to|at) the top\b|\bfirst\b|\bstraight after the (?:hero|top|header)\b/.test(rest)) {
      if (type === 'hero') { did.push('The top banner is always first'); return; }
      if (!has) { missed.push('The ' + lab + ' is not on the page, so there is nothing to move'); return; }
      moveTo(w, type, 1); did.push('Moved the ' + lab + ' to just under the top banner'); return;
    }
    if (/\bswap\b/.test(c) && other) {
      const a = w.sections.findIndex(x => x.type === type), b = w.sections.findIndex(x => x.type === other.k);
      if (a > 0 && b > 0) { [w.sections[a], w.sections[b]] = [w.sections[b], w.sections[a]]; did.push('Swapped the ' + lab + ' and the ' + SEC_LABEL[other.k]); return; }
    }
    if ((m = /\b(above|before|below|after|under|beneath)\b/.exec(rest)) && other && /\b(move|put|place|show|bring|have)\b/.test(c)) {
      if (!has || !w.sections.some(x => x.type === other.k)) { missed.push('Both the ' + lab + ' and the ' + SEC_LABEL[other.k] + ' need to be on the page to move one next to the other'); return; }
      const [x] = w.sections.splice(w.sections.findIndex(q => q.type === type), 1);
      const j = w.sections.findIndex(q => q.type === other.k) + (/above|before/.test(m[1]) ? 0 : 1);
      w.sections.splice(Math.max(1, j), 0, x); did.push('Moved the ' + lab + ' ' + (/above|before/.test(m[1]) ? 'above' : 'below') + ' the ' + SEC_LABEL[other.k]); return;
    }
    if (/\b(move|put|bring|push)\b/.test(c) && /\b(up|higher|earlier|further up|nearer the top|closer to the top)\b/.test(rest) && type !== 'hero') {
      if (!has) { missed.push('The ' + lab + ' is not on the page, so there is nothing to move'); return; }
      const k = w.sections.findIndex(x => x.type === type); moveTo(w, type, k - 2); did.push('Moved the ' + lab + ' up'); return;
    }
    if (/\b(move|put|push|send)\b/.test(c) && /\b(down|lower|later|further down|to the (?:bottom|end)|last)\b/.test(rest) && type !== 'hero') {
      if (!has) { missed.push('The ' + lab + ' is not on the page, so there is nothing to move'); return; }
      const k = w.sections.findIndex(x => x.type === type), toEnd = /\b(bottom|end|last)\b/.test(rest);
      moveTo(w, type, toEnd ? w.sections.length : k + 2); did.push('Moved the ' + lab + (toEnd ? ' to the end' : ' down')); return;
    }
    // a layout for that section: "reviews as cards", "full-width hero", "gallery as a scrolling strip"
    const word = Object.keys(VARIANT_WORDS).find(v => D.SECTIONS[type].includes(v) && VARIANT_WORDS[v].test(c.replace(SECTION_WORDS.find(x => x[0] === type)[1], ' ')));
    if (word) {
      if (!has) { missed.push(emptyWhy(type, f) || 'Add the ' + lab + ' first, then pick its layout'); return; }
      if (type === 'hero' && word !== 'type' && !f.photos.length) { missed.push('Add photos to the home to use a photo at the top'); return; }
      if (type === 'hero' && word === 'mosaic' && f.photos.length < 3) { missed.push('The mosaic top banner needs at least 3 photos'); return; }
      const s = w.sections.find(x => x.type === type); s.variant = word; did.push('Set the ' + lab + ' to the ' + (D.VARIANT_NAMES[word] || word) + ' layout'); return;
    }
  }

  /* style switches */
  if (/\b(more|extra|lots of|bigger|larger)\s+(space|spacing|room|white ?space|breathing room|air)\b|\bairier\b|\bspacious\b|\bless (?:cramped|busy|cluttered)\b/.test(c)) return setStyle(w, 'spacing', 'airy', did, 'Added more space between sections');
  if (/\b(less|smaller|tighter|reduce the)\s+(space|spacing|gaps?|white ?space)\b|\b(tighter|more compact|compact|denser)\b/.test(c)) return setStyle(w, 'spacing', 'compact', did, 'Tightened the space between sections');
  if (/\b(normal|regular|default) spacing\b/.test(c)) return setStyle(w, 'spacing', 'regular', did, 'Put the spacing back to regular');
  if (/\b(bigger|larger|louder|bolder|huge|massive|more dramatic)\s+(headlines?|headings?|titles?|text|type|writing)\b|\b(headlines?|headings?|titles?)\s+(bigger|larger|louder)\b/.test(c)) return setStyle(w, 'scale', 'loud', did, 'Made the headlines bigger');
  if (/\b(smaller|quieter|subtler|less shouty)\s+(headlines?|headings?|titles?|text|type)\b|\b(headlines?|headings?|titles?)\s+(smaller|quieter)\b/.test(c)) return setStyle(w, 'scale', 'quiet', did, 'Made the headlines smaller');
  if (/\b(capitals|uppercase|upper case|all caps|caps)\b/.test(c) && !/\b(no|not|without|don'?t|less|remove)\b/.test(c)) return setStyle(w, 'headings', 'upper', did, 'Set the headlines in capitals');
  if (/\b(sentence case|lower ?case|no capitals|not capitals|without capitals|no caps|less shouty)\b/.test(c)) return setStyle(w, 'headings', 'sentence', did, 'Set the headlines in sentence case');
  if (/\bitalics?\b/.test(c) && /\b(headlines?|headings?|titles?)\b/.test(c) && !/\b(no|not|without|remove)\b/.test(c)) return setStyle(w, 'headings', 'italic', did, 'Set the headlines in italic');
  if (/\b(round(?:ed|er)?|softer|curved|pill)\b/.test(c) && /\b(corners?|edges?|buttons?|cards?|photos?|images?|shapes?|it)\b/.test(c)) return setStyle(w, 'corners', /\b(very|more|pill|rounder)\b/.test(c) ? 'pebble' : 'round', did, 'Rounded the corners');
  if (/\b(sharp(?:er)?|square|straight|crisp)\b/.test(c) && /\b(corners?|edges?|buttons?|cards?|photos?|images?|shapes?)\b/.test(c)) return setStyle(w, 'corners', 'sharp', did, 'Made the corners square');
  if (/\boutline(?:d)?\b/.test(c) && /\bbuttons?\b/.test(c)) return setStyle(w, 'buttons', 'outline', did, 'Made the buttons outlined');
  if (/\b(solid|filled)\b/.test(c) && /\bbuttons?\b/.test(c)) return setStyle(w, 'buttons', 'solid', did, 'Made the buttons solid');
  if (/\b(link|underlined?|text)\b/.test(c) && /\bbuttons?\b/.test(c) && /\b(as|like|into|underlined)\b/.test(c)) return setStyle(w, 'buttons', 'link', did, 'Made the buttons underlined links');
  if (/\b(film )?grain\b|\bgrainy\b|\bfilmic\b/.test(c)) return /\b(no|remove|without|less|off)\b/.test(c) ? setStyle(w, 'texture', 'none', did, 'Took the texture off the background') : setStyle(w, 'texture', 'grain', did, 'Added a film-grain texture');
  if (/\bpaper\b/.test(c) && /\b(texture|feel|background|look)\b/.test(c)) return setStyle(w, 'texture', 'paper', did, 'Added a paper texture');
  if (/\b(no|remove|without|plain|clean(?:er)?)\s+(texture|background texture|background)\b/.test(c)) return setStyle(w, 'texture', 'none', did, 'Made the background plain');
  if (/\b(menu|nav|navigation|top bar|logo)\b/.test(c)) {
    if (/\bcent(?:er|re)d?\b|\bin the middle\b/.test(c)) return setStyle(w, 'nav', 'centered', did, 'Centred the top bar');
    if (/\b(minimal|simpler|smaller|less)\b/.test(c)) return setStyle(w, 'nav', 'minimal', did, 'Made the top bar minimal');
    if (/\b(classic|normal|left)\b/.test(c)) return setStyle(w, 'nav', 'classic', did, 'Put the top bar back to classic');
  }
  if (/\b(photos?|pictures?|images?)\b/.test(c)) {
    if (/\b(frame|border|print|polaroid)s?\b/.test(c) && !/\b(no|remove|without)\b/.test(c)) return setStyle(w, 'images', 'framed', did, 'Gave the photos a print border');
    if (/\bshadows?\b/.test(c) && !/\b(no|remove|without)\b/.test(c)) return setStyle(w, 'images', 'shadow', did, 'Gave the photos a soft shadow');
    if (/\b(plain|no frames?|no borders?|no shadows?|remove the (?:frames?|borders?|shadows?)|without)\b/.test(c)) return setStyle(w, 'images', 'plain', did, 'Made the photos plain');
  }
  if (/\b(bold|strong|more) colou?r(?:ed)? (bands?|blocks?|sections?)\b|\bmore colou?r\b|\bcolou?rful\b/.test(c)) return setStyle(w, 'bands', 'bold', did, 'Gave alternate sections bold colour bands');
  if (/\b(less colou?r|flat(?:ter)?|calmer|plainer sections|lines between sections|rules between sections)\b/.test(c)) return setStyle(w, 'bands', 'flat', did, 'Made the sections flat, with fine lines between them');

  /* fonts */
  const font = Object.keys(D.FONTS).find(k => { const x = D.FONTS[k]; return new RegExp('\\b(' + [x.display].concat(['space', 'young', 'bold'].includes(k) ? [] : [k]).map(s => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b').test(c); });
  if (font) { w.style.font = font; did.push('Changed the fonts to ' + D.FONTS[font].name); return; }
  if (/\b(fonts?|typeface|type|lettering|writing|text)\b/.test(c)) {
    const g = /\bsans[- ]?serif|\bsans\b|\bno serifs?\b/.test(c) ? 'sans' : /\bserif\b/.test(c) ? 'serif' : /\b(elegant|classy|refined|luxur\w*)\b/.test(c) ? 'elegant' : /\b(playful|fun|friendly|quirky)\b/.test(c) ? 'playful'
      : /\b(bold|chunky|strong|heavy)\b/.test(c) ? 'bold' : /\b(traditional|classic|old[- ]fashioned|timeless)\b/.test(c) ? 'traditional' : /\b(modern|clean|contemporary|simple|minimal)\b/.test(c) ? 'modern' : /\b(different|another|change|new)\b/.test(c) ? 'any' : '';
    if (g) {
      const cur = w.style.font || D.DIRECTIONS[w.direction].font, list = g === 'any' ? [D.DIRECTIONS[w.direction].font].concat(D.DIRECTIONS[w.direction].alts.fonts) : FONT_GROUPS[g];
      const k = list.find(x => x !== cur) || list[0]; w.style.font = k; did.push('Changed the fonts to ' + D.FONTS[k].name + ' (' + D.FONTS[k].feel.toLowerCase() + ')'); return;
    }
  }

  /* a whole new feel: a different art direction (its own fonts and colours) */
  if ((m = VIBE_RE.exec(c))) {
    const dir = VIBE_DIR[m[1]];
    if (dir === w.direction) { did.push('It already uses the ' + D.DIRECTIONS[dir].name + ' look, which is the ' + m[1] + ' one'); return; }
    w.direction = dir; delete w.style.font; delete w.style.palette; w.accent = null;
    did.push('Switched to the ' + D.DIRECTIONS[dir].name + ' look for a ' + m[1] + ' feel'); return;
  }

  /* lead with a feature: put the matching highlight first and the highlights near the top */
  if ((m = /\b(?:lead with|start with|open with|focus on|show off|highlight|put|make)\s+(?:the\s+|our\s+|my\s+)?([a-z][a-z -]{2,30}?)(?:\s+(?:first|more|up front|at the top|the main thing|the star))?$/.exec(c))) {
    const want = m[1].replace(/\b(the|our|my)\b/g, '').trim(), hl = w.copy.highlights || [];
    const i = hl.findIndex(h => (h.title + ' ' + h.text).toLowerCase().includes(want));
    if (i >= 0) { hl.unshift(hl.splice(i, 1)[0]); if (w.sections.some(x => x.type === 'highlights')) moveTo(w, 'highlights', 1); did.push('Put "' + hl[0].title + '" first and moved the highlights up'); return; }
  }
}
function accent(w, hex, name, did, missed) {
  if (D.palette(w.direction, hex, w.style.palette).accent.toUpperCase() !== hex) { missed.push('The colour ' + name + ' would be hard to read on this background, so I left the accent as it is'); return; }
  w.accent = hex; did.push('Changed the accent colour (buttons and highlights) to ' + name + (name[0] === '#' ? '' : ' (' + hex + ')'));
}
function emptyWhy(type, f) {
  if (type === 'gallery' && f.photos.length < 4) return 'The gallery needs at least 4 photos. Add them in Website & SEO.';
  if (type === 'area' && !f.guide.length) return 'The area guide needs a few places from you first. Add them in Website & SEO.';
  if (type === 'amenities' && !f.amenities.length) return 'Add the home’s amenities first, then the amenities section can show.';
  if (type === 'reviews' && !f.reviews.length && !(f.rating && f.reviewCount)) return 'There are no reviews yet. Real reviews show here once guests leave them, and we never make any up.';
  return '';
}

// A page template re-lays every section the page has (keeping which sections are there), as the console does.
function relay(f, sections, tpl, fromTemplate) {
  const have = new Set(sections.map(q => q.type)), T = D.TEMPLATES[tpl];
  const laid = fromTemplate(f, tpl).filter(q => have.has(q.type));
  sections.forEach(q => { if (!laid.some(r => r.type === q.type)) laid.splice(Math.max(1, laid.findIndex(r => r.type === 'book')), 0, { type: q.type, variant: T.v[q.type] || q.variant }); });
  return laid;
}

// Examples shown to hosts, all things the rules understand.
const EXAMPLES = ['Make it darker', 'More space between sections', 'Move the highlights up', 'Remove the FAQ… (it has to stay, try the area guide)', 'Green buttons', 'Bigger headlines', 'Rounded corners', 'Use a serif font', 'Highlights as cards', 'Change the headline to "Sea air and log fires"', 'Magazine layout', 'Make it feel more coastal'];

module.exports = { interpret, relay, EXAMPLES: EXAMPLES.filter(x => !x.includes('…')), COLOURS };
