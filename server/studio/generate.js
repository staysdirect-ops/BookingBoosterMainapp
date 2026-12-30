// The AI art director. Claude reads the home's facts (and looks at its photos when they are public), picks an art
// direction from the design system, lays out the sections and writes every word. The answer is a small JSON spec,
// checked against the design rules (design.qa) and sent back once for a fix when a rule fails.
// Without an API key the same spec is built by rules, so the builder always works.
'use strict';
const D = require('./design');
const { facts } = require('./render');

const VIBES = { calm: 'calm and restful', luxe: 'luxurious and design-led', family: 'warm, joyful and family-friendly', rustic: 'rustic, honest and cosy', coastal: 'bright and coastal', urban: 'elegant and urban', adventurous: 'outdoorsy and adventurous', romantic: 'romantic, for couples',
  cosy: 'dark, cosy and wintry', minimal: 'minimal and Scandinavian', playful: 'playful and contemporary', grand: 'grand and traditional', wellness: 'soft, restorative, spa-like', glamorous: 'glamorous and sunny' };
const VIBE_DIR = { calm: 'linen', luxe: 'nocturne', family: 'sunlit', rustic: 'meadow', coastal: 'harbour', urban: 'georgian', adventurous: 'fell', romantic: 'ember', cosy: 'ember', minimal: 'nordic', playful: 'atelier', grand: 'manor', wellness: 'saltmarsh', glamorous: 'riviera' };
// Page templates that suit each direction best, in order of preference. The rules builder picks one per home.
const DIR_TEMPLATES = { linen: ['magazine', 'classic', 'minimal'], fell: ['classic', 'bold', 'cosy'], harbour: ['classic', 'showcase', 'cosy'], georgian: ['magazine', 'boutique', 'classic'], nocturne: ['bold', 'magazine', 'showcase'],
  modernist: ['showcase', 'bold', 'minimal'], meadow: ['cosy', 'classic', 'showcase'], sunlit: ['cosy', 'showcase', 'classic'], nordic: ['minimal', 'showcase', 'classic'], riviera: ['boutique', 'magazine', 'bold'],
  atelier: ['showcase', 'cosy', 'bold'], manor: ['magazine', 'boutique', 'classic'], saltmarsh: ['boutique', 'minimal', 'cosy'], ember: ['bold', 'cosy', 'boutique'] };

/* ---------- picking a direction by rules ---------- */
function guessDirection(f, brief) {
  if (brief && D.DIRECTIONS[brief.direction]) return brief.direction;
  if (brief && VIBE_DIR[brief.vibe]) return VIBE_DIR[brief.vibe];
  const t = (f.name + ' ' + f.about + ' ' + f.area + ' ' + f.amenities.join(' ')).toLowerCase();
  if (/manor|rectory|grange|hall\b|estate|country house/.test(t)) return 'manor';
  if (/barn|farm|shepherd|hut|meadow|orchard/.test(t)) return 'meadow';
  if (/sea|beach|harbour|coast|bay|cove|surf/.test(t)) return 'harbour';
  if (/contemporary|modern|architect|glass|concrete/.test(t)) return 'modernist';
  if (/wellness|yoga|retreat|\bspa\b/.test(t)) return 'saltmarsh';
  if (/scandi|nordic|minimalist/.test(t)) return 'nordic';
  if (/sauna|luxury|boutique/.test(t)) return 'nocturne';
  return { cabin: 'fell', lake: 'harbour', city: 'georgian' }[f.theme] || 'linen';
}
// A hero layout from the direction's favourites that works with the photos the home has, varied per home.
function pickHero(dir, n, key, tries) {
  if (!n) return 'type';
  const ok = (D.DIRECTIONS[dir] || D.DIRECTIONS.linen).heroes.filter(h => (h !== 'mosaic' || n >= 3) && (h !== 'arch' || n >= 2));
  return ok.length ? ok[(D.seed(key) + (tries || 0)) % ok.length] : 'split';
}
function heroFor(dir, n) {
  const order = (D.DIRECTIONS[dir] || D.DIRECTIONS.linen).heroes;
  if (!n) return 'type';
  return order.find(h => h !== 'mosaic' || n >= 3) || 'split';
}

/* ---------- rules-only copy (no API key) ---------- */
const PERKS = [
  [/hot tub|jacuzzi/i, 'The hot tub', 'Under the stars at the end of the day, with nobody else’s timetable but yours.'],
  [/wood ?burner|log burner|fire/i, 'A proper fire', 'Logs in the basket, a wood burner that draws well, and long evenings in front of it.'],
  [/dog/i, 'Dogs welcome', 'Bring the dog. Walks start at the door and there is room for muddy paws.'],
  [/sea view|sea|beach/i, 'The sea, close by', 'Wake to the light on the water and be on the sand before breakfast.'],
  [/garden|terrace|deck/i, 'Outdoor space', 'Coffee outside in the morning, a glass of something as the light goes.'],
  [/wi-?fi/i, 'Fast Wi-Fi', 'Good enough for a video call, a film, or a day of working away.'],
  [/parking/i, 'Easy parking', 'Pull up right outside. No circling, no permits.'],
  [/self check-?in/i, 'Arrive when you like', 'Self check-in from the afternoon, with clear directions sent before you travel.'],
  [/kitchen/i, 'A kitchen you can cook in', 'Proper pans, sharp knives and space to make dinner an event.'],
];
function rulesCopy(f, dir) {
  const words = String(f.headline || '').replace(/[.!]+$/, '').split(/\s+/).filter(Boolean);
  let h = words.length && words.length <= 9 ? words.join(' ') : (f.kind[0].toUpperCase() + f.kind.slice(1) + ' stays in ' + f.town);
  const hw = h.split(' '); if (hw.length > 2) hw[hw.length - 1] = '*' + hw[hw.length - 1] + '*'; h = hw.join(' ');
  const about = String(f.about || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  const story = about.length > 2 ? [about.slice(0, Math.ceil(about.length / 2)).join(' '), about.slice(Math.ceil(about.length / 2)).join(' ')] : [f.about].filter(Boolean);
  const hl = []; for (const [re, t, x] of PERKS) { if (hl.length >= 3) break; if (f.amenities.some(a => re.test(a))) hl.push({ eyebrow: 'Included', title: t, text: x }); }
  if (hl.length < 3) hl.push({ eyebrow: 'Space', title: 'Room for ' + f.maxGuests, text: f.bedrooms + ' bedroom' + (f.bedrooms === 1 ? '' : 's') + ' and ' + f.baths + ' bathroom' + (f.baths === 1 ? '' : 's') + ', set up for sleeping well.' });
  if (hl.length < 3) hl.push({ eyebrow: 'Direct', title: 'Talk to the owner', text: 'Questions go straight to ' + (f.owner || 'your host') + ', not a call centre.' });
  const trunc = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
  return {
    wordmark: f.short || f.name, tagline: f.town + ' · ' + f.kind, headline: h, subhead: f.sub ? f.sub.replace(/ · /g, ', ') + '.' : (about[0] || ''), cta: 'Check dates',
    storyEyebrow: 'The stay', storyTitle: f.name, story, pull: about[0] || f.headline,
    highlightsEyebrow: 'Why guests come back', highlightsTitle: 'The *good* bits', highlights: hl.slice(0, 3),
    galleryEyebrow: 'Look around', galleryTitle: 'Inside and *out*', amenitiesEyebrow: 'The details', amenitiesTitle: 'Everything you need',
    reviewsEyebrow: 'Guests say', reviewsTitle: 'In their *words*', areaEyebrow: 'Around ' + f.town, areaTitle: 'Days out, picked by your host', areaIntro: '',
    hostEyebrow: 'Your host', hostNote: f.hostNote, bookEyebrow: 'Book direct', bookTitle: 'Pick your *dates*', bookText: 'Book here with ' + (f.owner || 'your host') + ' and pay no platform booking fee. You get an instant answer and talk to your host directly.',
    faqEyebrow: 'Good to know', faqTitle: 'Questions guests ask', closing: 'Your dates are *waiting*', footerLine: 'Book direct with your host. No platform fees.',
    seoTitle: trunc(f.name + ' · ' + f.kind[0].toUpperCase() + f.kind.slice(1) + ' in ' + f.town + ' · Book direct', 62),
    seoDescription: trunc((f.headline ? f.headline + ' ' : '') + 'Sleeps ' + f.maxGuests + ' in ' + f.town + '. Book direct from £' + f.nightly + ' a night with no platform fees.', 160),
  };
}
// The looks the host's other homes already use, so a new design can avoid repeating them.
function usedLooks(s, pid) {
  return Object.entries(((s && s.studio) || {}).sites || {}).filter(([k]) => k !== pid).map(([, x]) => x.published || x.draft).filter(Boolean).map(x => ({ direction: x.direction, style: x.style || {}, template: x.template || '' }));
}
// Builds the sections for a page template, keeping only sections that have something to show.
function fromTemplate(f, tpl, hero) {
  const T = D.TEMPLATES[tpl] || D.TEMPLATES.classic, n = f.photos.length, v = Object.assign({}, T.v);
  if (hero) v.hero = hero;
  if (!n) v.hero = 'type'; else if (v.hero === 'mosaic' && n < 3) v.hero = 'split';
  if (v.highlights === 'panels' && n < 4) v.highlights = 'numbered';
  const secs = [{ type: 'hero', variant: v.hero }, { type: 'facts', variant: v.facts }, { type: 'story', variant: v.story }, { type: 'highlights', variant: v.highlights }];
  if (n >= 6) secs.splice(T.gallery || secs.length, 0, { type: 'gallery', variant: v.gallery });
  if (f.amenities.length) secs.push({ type: 'amenities', variant: v.amenities });
  if (f.reviews.length || (f.rating && f.reviewCount)) secs.push({ type: 'reviews', variant: v.reviews === 'cards' && f.reviews.length < 3 ? 'feature' : v.reviews });
  if (f.guide.length) secs.push({ type: 'area', variant: v.area });
  secs.push({ type: 'host', variant: v.host }, { type: 'book', variant: v.book }, { type: 'faq', variant: v.faq }, { type: 'closing', variant: v.closing });
  return secs;
}
// Picks a template for this home that its siblings are not already using.
function templateFor(dir, key, used, n) {
  const prefs = (DIR_TEMPLATES[dir] || ['classic']).concat(Object.keys(D.TEMPLATES));
  const taken = new Set((used || []).map(u => u.template));
  const free = prefs.filter((t, i) => prefs.indexOf(t) === i && !taken.has(t));
  const list = free.length ? free : prefs;
  return list[(D.seed(key) + (n || 0)) % Math.min(list.length, 3)];
}
function layoutFor(f, dir, hero) {
  const n = f.photos.length;
  const secs = [{ type: 'hero', variant: hero }, { type: 'facts', variant: 'ruled' }, { type: 'story', variant: dir === 'linen' || dir === 'georgian' ? 'pull' : 'lede' }, { type: 'highlights', variant: n >= 4 ? 'panels' : 'numbered' }];
  if (n >= 6) secs.push({ type: 'gallery', variant: dir === 'nocturne' || dir === 'modernist' ? 'strip' : 'grid' });
  if (f.amenities.length) secs.push({ type: 'amenities', variant: 'columns' });
  if (f.reviews.length || (f.rating && f.reviewCount)) secs.push({ type: 'reviews', variant: f.reviews.length >= 3 ? 'wall' : 'feature' });
  if (f.guide.length) secs.push({ type: 'area', variant: 'itinerary' });
  secs.push({ type: 'host', variant: 'note' }, { type: 'book', variant: 'panel' }, { type: 'faq', variant: 'accordion' }, { type: 'closing', variant: 'banner' });
  return secs;
}

/* ---------- ready-made looks: whole designs to pick from, built instantly by rules ---------- */
// Directions ranked for this home: the best guess first, then the ones whose "suits" match its kind, its words and
// the feel the host picked, then the rest. Stable per home, so the same page of looks always shows the same designs.
function rankDirections(f, vibe) {
  const first = guessDirection(f, vibe ? { vibe } : null);
  const t = (f.name + ' ' + f.about + ' ' + f.area + ' ' + f.kind + ' ' + (f.theme || '') + ' ' + f.amenities.join(' ')).toLowerCase();
  const kindWords = { cabin: /cabin|lodge|hut|fell|forest|wood/, beach: /sea|beach|coast|harbour|bay|cove|lake/, cottage: /cottage/, townhouse: /town|city|street|georgian/, apartment: /apartment|flat|loft/, barn: /barn/, farm: /farm/, luxury: /luxury|hot tub|sauna|boutique/, modern: /modern|contemporary|glass/, family: /family|kids|children/, hut: /hut|shepherd/, lodge: /lodge/ };
  const score = k => (D.DIRECTIONS[k].suits || []).reduce((n, s) => n + (kindWords[s] && kindWords[s].test(t) ? 2 : 0), 0) + (vibe && VIBE_DIR[vibe] === k ? 5 : 0);
  const rest = Object.keys(D.DIRECTIONS).filter(k => k !== first).sort((a, b) => (score(b) - score(a)) || ((D.seed(f.id + a) % 97) - (D.seed(f.id + b) % 97)));
  return [first].concat(rest);
}
// page: 0 for the first six looks, 1 for the next six and so on. vibe: an optional feel to lead with.
// Each look is a complete, checked spec with its own direction, page template, hero and style.
function looks(s, p, o) {
  o = o || {};
  const f = facts(s, p, o), page = Math.max(0, Math.min(20, parseInt(o.page, 10) || 0)), vibe = VIBES[o.vibe] ? o.vibe : '', n = o.count || 6;
  const dirs = rankDirections(f, vibe), used = usedLooks(s, p.id), copy = rulesCopy(f, dirs[0]);
  const tpls = Object.keys(D.TEMPLATES), out = [];
  for (let i = 0; i < n; i++) {
    const k = page * n + i, dir = dirs[k % dirs.length], round = Math.floor(k / dirs.length);
    // vary the page template across the set, starting from what suits each direction
    const pref = (DIR_TEMPLATES[dir] || []).concat(tpls), tpl = pref[(i + round) % 3] === (out[i - 1] || {}).template ? pref[(i + round + 1) % 3] : pref[(i + round) % 3];
    const raw = { direction: dir, template: tpl, style: D.varyStyle(dir, p.id + ':look', used, round), sections: fromTemplate(f, tpl, pickHero(dir, f.photos.length, p.id, i + round)), copy };
    const spec = normalize(raw, f, raw);
    spec.by = 'rules'; spec.qa = D.qa(spec, f); spec.look = k;
    out.push(spec);
  }
  return out;
}

/* ---------- normalising whatever comes back ---------- */
const str = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
function normalize(raw, f, fallback) {
  const r = raw || {}; const out = { v: 1 };
  out.direction = D.DIRECTIONS[r.direction] ? r.direction : fallback.direction;
  out.accent = D.hexOk(r.accent) ? r.accent.toUpperCase() : null;
  out.style = D.cleanStyle(r.style !== undefined ? r.style : fallback.style);
  out.template = D.TEMPLATES[r.template] ? r.template : (fallback.template || null);
  const seen = new Set(); let secs = [];
  for (const s of Array.isArray(r.sections) ? r.sections : []) {
    if (!s || !D.SECTIONS[s.type] || seen.has(s.type)) continue; seen.add(s.type);
    secs.push({ type: s.type, variant: D.SECTIONS[s.type].includes(s.variant) ? s.variant : D.SECTIONS[s.type][0] });
  }
  if (!secs.length) secs = fallback.sections.slice();
  secs = secs.filter(s => s.type !== 'hero'); const hv = D.SECTIONS.hero.includes(r.heroVariant) ? r.heroVariant : ((r.sections || []).find(s => s && s.type === 'hero') || {}).variant;
  secs.unshift({ type: 'hero', variant: D.SECTIONS.hero.includes(hv) ? hv : fallback.sections[0].variant });
  for (const t of D.REQUIRED) if (!secs.some(s => s.type === t)) secs.push({ type: t, variant: D.SECTIONS[t][0] });
  // closing banner always last when present; booking always before the FAQ
  const cl = secs.findIndex(s => s.type === 'closing'); if (cl >= 0) secs.push(secs.splice(cl, 1)[0]);
  const bi = secs.findIndex(s => s.type === 'book'), fi = secs.findIndex(s => s.type === 'faq'); if (fi >= 0 && bi > fi) secs.splice(fi, 0, secs.splice(bi, 1)[0]);
  // sections that have nothing to show are dropped, so the page never has empty blocks
  secs = secs.filter(s => !(s.type === 'gallery' && f.photos.length < 4) && !(s.type === 'area' && !f.guide.length) && !(s.type === 'amenities' && !f.amenities.length) && !(s.type === 'reviews' && !f.reviews.length && !(f.rating && f.reviewCount)));
  if (!f.photos.length) secs[0].variant = 'type';
  out.sections = secs.slice(0, 12);
  const c = r.copy || {}, fb = fallback.copy, k = {};
  const S = (key, n) => { k[key] = str(c[key], n) || fb[key] || ''; };
  [['wordmark', 40], ['tagline', 60], ['headline', 90], ['subhead', 240], ['cta', 28], ['storyEyebrow', 40], ['storyTitle', 90], ['pull', 220], ['highlightsEyebrow', 40], ['highlightsTitle', 80], ['galleryEyebrow', 40], ['galleryTitle', 80],
    ['amenitiesEyebrow', 40], ['amenitiesTitle', 80], ['reviewsEyebrow', 40], ['reviewsTitle', 80], ['areaEyebrow', 50], ['areaTitle', 80], ['areaIntro', 300], ['hostEyebrow', 40], ['hostNote', 260], ['bookEyebrow', 40], ['bookTitle', 80], ['bookText', 300],
    ['faqEyebrow', 40], ['faqTitle', 80], ['closing', 90], ['footerLine', 120], ['seoTitle', 62], ['seoDescription', 160]].forEach(([key, n]) => S(key, n));
  k.headline = k.headline.replace(/\\n/g, '\n');
  k.story = (Array.isArray(c.story) ? c.story : []).map(x => str(x, 900)).filter(Boolean).slice(0, 4); if (!k.story.length) k.story = fb.story;
  k.highlights = (Array.isArray(c.highlights) ? c.highlights : []).map(h => ({ eyebrow: str(h && h.eyebrow, 30), title: str(h && h.title, 70), text: str(h && h.text, 260) })).filter(h => h.title && h.text).slice(0, 4);
  if (k.highlights.length < 3) k.highlights = fb.highlights;
  // the host's own note is theirs: the AI may only polish one that exists
  if (!f.hostNote) k.hostNote = '';
  out.copy = k;
  out.rationale = str(r.rationale, 600);
  return out;
}

/* ---------- the Claude request ---------- */
function schema() {
  const s = { type: 'string' };
  const copyKeys = ['wordmark', 'tagline', 'headline', 'subhead', 'cta', 'storyEyebrow', 'storyTitle', 'pull', 'highlightsEyebrow', 'highlightsTitle', 'galleryEyebrow', 'galleryTitle', 'amenitiesEyebrow', 'amenitiesTitle', 'reviewsEyebrow', 'reviewsTitle',
    'areaEyebrow', 'areaTitle', 'areaIntro', 'hostEyebrow', 'hostNote', 'bookEyebrow', 'bookTitle', 'bookText', 'faqEyebrow', 'faqTitle', 'closing', 'footerLine', 'seoTitle', 'seoDescription'];
  const copy = { type: 'object', additionalProperties: false, required: copyKeys.concat(['story', 'highlights']), properties: Object.assign(Object.fromEntries(copyKeys.map(k => [k, s])), {
    story: { type: 'array', items: s },
    highlights: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['eyebrow', 'title', 'text'], properties: { eyebrow: s, title: s, text: s } } },
  }) };
  const opt = keys => ({ type: 'string', enum: [''].concat(keys) });
  const style = { type: 'object', additionalProperties: false, required: D.STYLE_KEYS, properties: Object.assign({ font: opt(Object.keys(D.FONTS)), palette: opt(Object.keys(D.PALETTES)) }, Object.fromEntries(Object.keys(D.STYLE).map(k => [k, opt(Object.keys(D.STYLE[k]))]))) };
  return { type: 'object', additionalProperties: false, required: ['rationale', 'direction', 'accent', 'style', 'heroVariant', 'sections', 'copy'], properties: {
    rationale: s, direction: { type: 'string', enum: Object.keys(D.DIRECTIONS) }, accent: s, style, heroVariant: { type: 'string', enum: D.SECTIONS.hero },
    sections: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['type', 'variant'], properties: { type: { type: 'string', enum: Object.keys(D.SECTIONS) }, variant: s } } },
    copy,
  } };
}
const SYSTEM = () => 'You are the art director and copywriter at a small, award-winning studio that builds direct-booking websites for UK holiday lets. Clients pay £10,000 for a site from you, and every page must look and read like it. ' +
  'You do not write code. You choose from a tested design system and write the words; the studio\'s renderer builds the page.\n\n' +
  'Design principles you work to:\n' + D.PRINCIPLES.map((x, i) => (i + 1) + '. ' + x).join('\n') + '\n\n' +
  'Art directions (pick exactly one, the one that fits this home and the host\'s brief best; do not default to the first):\n' + Object.entries(D.DIRECTIONS).map(([k, d]) => '- ' + k + ': ' + d.name + ' — ' + d.mood + ' Fonts: ' + d.fonts.display + ' with ' + d.fonts.text + '. Default accent ' + d.pal.accent + ' on ' + d.pal.bg + '.').join('\n') + '\n\n' +
  'style: optional overrides on top of the direction, so no two sites look alike. Use an empty string to keep what the direction does. ' +
  'font (pairings): ' + Object.entries(D.FONTS).map(([k, x]) => k + ' = ' + x.display + ' & ' + x.text + ' (' + x.feel + ')').join('; ') + '. ' +
  'palette: ' + Object.entries(D.PALETTES).map(([k, x]) => k + ' = ' + x.name + (x.dark ? ' (dark)' : '')).join('; ') + '. ' +
  Object.entries(D.STYLE).map(([k, v]) => k + ': ' + Object.keys(v).join('/')).join('; ') + '. ' +
  '(corners: shape of cards, buttons and photos; buttons: solid, outline or underlined link; spacing: space between sections; scale: headline size; headings: case or italic; texture: background texture; nav: the top bar layout; images: photo treatment; bands: how alternate sections are coloured.) ' +
  'Choose a combination that suits the home and is clearly different from the host\'s other sites when they are listed. Keep it coherent: change two to five things, not everything.\n\n' +
  'Sections and their layouts (type: variants): ' + Object.entries(D.SECTIONS).map(([k, v]) => k + ': ' + v.join('/')).join('; ') + '. ' +
  'hero must be first. Include book and faq. Use 8 to 12 sections. Vary rhythm: mix layouts (for example a band of reviews, cards for the area, a split closing) rather than the first layout of every section. Only include gallery with 6+ photos, panels highlights with 4+ photos, mosaic hero with 3+ photos, arch hero looks best with 2+ photos, area only if the host gave an area guide, reviews only if there are reviews or a rating. With no photos the hero must be "type".\n\n' +
  'accent: a hex colour (#RRGGBB) that suits the photos and the place, or an empty string to keep the direction\'s accent. It must read on the direction\'s background.\n\n' +
  'Copy rules: UK English. Sentence case. Concrete and sensory, from the facts only. Never invent prices, distances, awards, ratings, reviews, amenities or features that are not in the facts. ' +
  'headline: under nine words, one promise; you may put a line break as \\n (max 3 lines) and wrap one word in *asterisks* to set it in italic accent. Titles may also use *one* emphasised word. ' +
  'subhead: one or two sentences. story: two or three short paragraphs about the stay. pull: one line worth quoting. highlights: exactly three, each a real feature from the facts. ' +
  'hostNote: only polish the host\'s own note if one is given, otherwise empty. seoTitle under 60 characters including the home name and town; seoDescription 140 to 155 characters with a reason to book direct. ' +
  'Banned words and phrases: ' + D.CLICHES.join(', ') + '.\n\n' +
  'rationale: two sentences on why this direction and layout suit this home.';

function userPrompt(f, brief, previous, avoid, used) {
  const fx = {
    name: f.name, area: f.area, kind: f.kind, sleeps: f.maxGuests, bedrooms: f.bedrooms, bathrooms: f.baths, fromPerNight: '£' + f.nightly, cleaning: '£' + f.cleaning, minimumNights: f.minNights,
    dogs: f.pets ? 'welcome' + (f.petFee ? ', £' + f.petFee + ' per stay' : '') : 'not allowed', checkIn: f.checkin, checkout: f.checkout, parking: f.parking,
    hostHeadline: f.headline, hostSubheading: f.sub, about: f.about, hostNote: f.hostNote, amenities: f.amenities, houseRules: f.rules, areaGuide: f.guide,
    rating: f.rating && f.reviewCount ? f.rating + ' from ' + f.reviewCount + ' reviews' : 'none yet', guestReviews: f.reviews.slice(0, 6).map(r => r.stars + '★ ' + r.text),
    photos: f.photos.length + ' photos' + (f.photos.length ? ': ' + f.photos.slice(0, 12).map(p => p.cap || 'untitled').join('; ') : ''), host: f.owner + ' at ' + f.business,
  };
  const b = brief || {};
  return 'The home:\n' + JSON.stringify(fx, null, 1) + '\n\nThe host\'s brief:\n' +
    '- Feel: ' + (VIBES[b.vibe] || 'your call') + '\n- Guests they want: ' + (str(b.audience, 200) || 'not said') + '\n' + (b.direction && D.DIRECTIONS[b.direction] ? '- They chose the direction: ' + b.direction + '\n' : '') +
    (b.notes ? '- Notes from the host: ' + str(b.notes, 600) + '\n' : '') +
    (avoid && avoid.length ? '- Try a different direction from: ' + avoid.join(', ') + '\n' : '') +
    (used && used.length ? '- The host\'s other homes already use these looks, so make this one clearly different (another direction, or at least another font, palette and layout): ' + JSON.stringify(used.slice(0, 8)) + '\n' : '') +
    (previous ? '\nTheir current site spec (revise it; keep what works):\n' + JSON.stringify({ direction: previous.direction, accent: previous.accent, style: previous.style || {}, sections: previous.sections, copy: previous.copy }) + '\n' : '') +
    (b.instruction ? '\nWhat the host asked you to change: ' + str(b.instruction, 600) + '\n' : '') +
    '\nReturn the site spec.';
}

module.exports = function (cfg) {
  const key = cfg.ai.anthropic, base = cfg.ai.anthropicBase || 'https://api.anthropic.com', model = cfg.ai.studioModel || 'claude-opus-5-5';
  const enabled = !!key;

  // onUsage(model, usage) is told what each call used, so it can be charged to the host's AI credit.
  async function ask(system, content, sch, onUsage) {
    // The system prompt is the same on every call, so it is cached: the second round of a design (the fix-up after a
    // failed check) and the next design within five minutes read it at a tenth of the price.
    const body = { model, max_tokens: 16000, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content }], output_config: { effort: cfg.ai.studioEffort || 'medium', format: { type: 'json_schema', schema: sch || schema() } }, fallbacks: 'default' };
    const r = await fetch(base + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(140000),
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('Claude answered ' + r.status + ' ' + t.slice(0, 160)); }
    const j = await r.json();
    if (onUsage) await onUsage(j.model || model, j.usage);
    if (j.stop_reason === 'refusal') throw new Error('Claude declined this request');
    const text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
    try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { throw new Error('Claude did not return a usable design'); }
  }

  // s: workspace state, p: home, brief: {vibe, audience, notes, direction, instruction}, opts: {previous, avoid, samplePhotos}
  async function design(s, p, brief, opts) {
    opts = opts || {};
    const f = facts(s, p, opts);
    const used = usedLooks(s, p.id), tries = (opts.avoid || []).length;
    let dir = guessDirection(f, brief && !brief.instruction ? brief : null);
    if (opts.avoid && opts.avoid.length) { const keys = Object.keys(D.DIRECTIONS).filter(k => !opts.avoid.includes(k)); dir = keys[(D.seed(p.id) + tries * 5) % keys.length]; }
    const build = d => { const tpl = templateFor(d, p.id, used, tries); return { direction: d, template: tpl, style: D.varyStyle(d, p.id, used, tries), sections: fromTemplate(f, tpl, pickHero(d, f.photos.length, p.id, tries)), copy: rulesCopy(f, d) }; };
    const fallback = build(dir);
    if (!enabled) {
      const keep = opts.previous && brief && brief.instruction;
      const spec = normalize(keep ? Object.assign({}, fallback, { direction: opts.previous.direction, style: opts.previous.style || {}, sections: opts.previous.sections, template: opts.previous.template }) : fallback, f, fallback);
      spec.by = 'rules'; spec.qa = D.qa(spec, f); return spec;
    }
    const content = [];
    // Claude looks at up to four of the host's photos (public addresses only) to choose the direction and accent
    f.photos.filter(x => /^https:\/\//.test(x.url)).slice(0, 4).forEach(x => content.push({ type: 'image', source: { type: 'url', url: x.url } }));
    // the photos are the dearest part of the request and the same in both rounds, so the cache reaches past them
    if (content.length) content[content.length - 1].cache_control = { type: 'ephemeral' };
    content.push({ type: 'text', text: userPrompt(f, brief, opts.previous, opts.avoid, used) });
    let spec = normalize(await ask(SYSTEM(), content, null, opts.onUsage), f, fallback);
    let checks = D.qa(spec, f);
    const fixable = checks.filter(x => !x.ok && x.fix && !/photo/i.test(x.label));
    if (fixable.length) { // one review round: send the failed checks back and ask for a corrected spec
      content[content.length - 1] = { type: 'text',  text: userPrompt(f, brief, spec, opts.avoid, used) + '\n\nYour last version failed these design checks. Fix them and keep everything else: ' + fixable.map(x => x.label + ' (' + x.fix + ')').join('; ') };
      try { spec = normalize(await ask(SYSTEM(), content, null, opts.onUsage), f, fallback); checks = D.qa(spec, f); } catch (_) { /* keep the first version */ }
    }
    spec.by = 'ai'; spec.qa = checks; return spec;
  }
  return { enabled, design, ask, guessDirection, facts, normalize, SYSTEM };
};
module.exports.VIBES = VIBES;
module.exports.rulesCopy = rulesCopy;
module.exports.layoutFor = layoutFor;
module.exports.guessDirection = guessDirection;
module.exports.heroFor = heroFor;
module.exports.fromTemplate = fromTemplate;
module.exports.pickHero = pickHero;
module.exports.usedLooks = usedLooks;
module.exports.DIR_TEMPLATES = DIR_TEMPLATES;
module.exports.looks = looks;
module.exports.rankDirections = rankDirections;
