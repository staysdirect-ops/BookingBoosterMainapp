// The team's contact list, /admin/contacts: every row in the leads table (website forms, imports, ManyChat), so the
// team can find, edit, tag and delete contacts, one at a time or several at once. Team only: index.js checks the
// admin list before calling this.
//
// Nothing here sends a message or starts a series. Saving only rewrites the leads row; lead_seq is never touched,
// except that deleting a contact also removes its series row and dial lock so nothing is left pointing at it.
// Deleting someone who unsubscribed or is marked "Do not contact" keeps their email on lead_optout, so a later
// import cannot bring them back into a campaign.
'use strict';

const PAGE = 100;
const SOURCE_LABELS = { 'file-upload-1': 'File upload 1', scraped: 'Scraped', 'web-research': 'Web research', website: 'Website', manychat: 'ManyChat', 'stays-direct': 'Stays Direct', 'contractor-stop': 'Contractor Stop' };
const sourceLabel = s => SOURCE_LABELS[s] || (s ? String(s) : 'Website');
const STATUSES = ['Not contacted', 'Called, no answer', 'Left a message', 'Call back later', 'Spoke, interested', 'Spoke, not interested', 'Demo booked', 'Wrong number', 'Do not contact'];
const cleanTag = t => String(t || '').replace(/[,<>"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const tagsOf = d => [...new Set(String((d && d.Tags) || '').split(',').map(cleanTag).filter(Boolean))];
const cleanEmail = e => { e = String(e || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : ''; };

module.exports = function ({ db, E, ui, email, send, redirect, formBody, now }) {
  now = now || (() => Date.now());
  const page = async (res, o) => send(res, 200, ui.shell(Object.assign({ email: await email(), active: 'contacts' }, o)), 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
  const q = {
    all: db.prepare('SELECT id, kind, email, name, phone, source, data, created_at FROM leads ORDER BY created_at DESC, id DESC'),
    one: db.prepare('SELECT * FROM leads WHERE id = ?'),
    save: db.prepare('UPDATE leads SET name = ?, email = ?, phone = ?, source = ?, data = ?, has_email = ? WHERE id = ?'),
    setData: db.prepare('UPDATE leads SET data = ? WHERE id = ?'),
    opted: db.prepare('SELECT email FROM lead_optout WHERE email = ?'),
    optout: db.prepare('INSERT INTO lead_optout (email, at) VALUES (?, ?) ON CONFLICT (email) DO NOTHING'),
    delSeq: db.prepare('DELETE FROM lead_seq WHERE lead_id = ?'),
    delLock: db.prepare('DELETE FROM dial_locks WHERE lead_id = ?'),
    del: db.prepare('DELETE FROM leads WHERE id = ?'),
  };
  const parse = r => { let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {} if (typeof d !== 'object' || Array.isArray(d)) d = {}; return Object.assign(r, { d, tags: tagsOf(d) }); };
  async function load() { return (await q.all.all()).map(parse); }

  async function remove(r) {
    const e = cleanEmail(r.email);
    if (e && (r.d['Outreach status'] === 'Do not contact' || await q.opted.get(e))) await q.optout.run(e, now()); // keep them out of every later import and campaign
    await q.delSeq.run(r.id); await q.delLock.run(r.id); await q.del.run(r.id);
  }

  const CSS = '<style>.x-app .ct-chips{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}.x-app .ct-chips a{text-decoration:none}' +
    '.x-app .ct-filters{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:0 0 14px}.x-app .ct-filters .field{min-width:160px;margin:0}.x-app .ct-filters .field input,.x-app .ct-filters .field select{padding:8px 10px;font-size:13.5px}' +
    '.x-app .ct-bulk{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:14px 20px;border-bottom:1px solid var(--line)}.x-app .ct-bulk input[type=text]{font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:inherit;width:170px}' +
    '.x-app .ct-tags{display:flex;gap:4px;flex-wrap:wrap}.x-app .ct-pager{display:flex;gap:8px;justify-content:space-between;align-items:center;padding:14px 20px}' +
    '.x-app .ct-edit .field{margin:0 0 10px}.x-app .ct-kv{display:grid;grid-template-columns:minmax(140px,220px) 1fr auto;gap:8px;align-items:center;margin:0 0 8px}.x-app .ct-kv input,.x-app .ct-kv textarea{font:inherit;font-size:13.5px;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:inherit;width:100%;box-sizing:border-box}' +
    '.x-app .ct-kv small{white-space:nowrap}.x-app .ct-danger{border-color:#f3c2c2}</style>';
  const JS = '<script>document.addEventListener("change",function(e){if(e.target&&e.target.id==="ct-all"){document.querySelectorAll("input.ct-pick").forEach(function(c){c.checked=e.target.checked;});}});' +
    'document.addEventListener("submit",function(e){var f=e.target;if(!f.classList||!f.classList.contains("ct-confirm"))return;var b=e.submitter;if(f.id==="ct-bulk"&&(!b||b.value!=="delete"))return;' +
    'var n=f.id==="ct-bulk"?document.querySelectorAll("input.ct-pick:checked").length:1;if(!n){e.preventDefault();alert("Tick at least one contact first.");return;}' +
    'if(!confirm("Delete "+n+" contact"+(n===1?"":"s")+" for good? This cannot be undone.")){e.preventDefault();return;}var c=f.querySelector("input[name=confirm]");if(c)c.value="yes";});</script>';

  async function list(res, u, note, err) {
    const sp = u.searchParams, all = await load();
    const f = { src: sp.get('src') || '', tag: sp.get('tag') || '', q: (sp.get('q') || '').trim() };
    const counts = {}; for (const r of all) counts[r.source || 'website'] = (counts[r.source || 'website'] || 0) + 1;
    const tags = [...new Set(all.flatMap(r => r.tags))].sort((a, b) => a.localeCompare(b));
    const needle = f.q.toLowerCase();
    let rows = all.filter(r => (!f.src || (r.source || 'website') === f.src) && (!f.tag || r.tags.includes(f.tag)) &&
      (!needle || [r.name, r.email, r.phone, r.d.Town, r.d['Company / legal entity'], r.tags.join(' ')].join(' ').toLowerCase().includes(needle)));
    const n = rows.length, pg = Math.max(1, Math.min(Math.ceil(n / PAGE) || 1, parseInt(sp.get('page'), 10) || 1));
    rows = rows.slice((pg - 1) * PAGE, pg * PAGE);
    const qs = o => { const p = new URLSearchParams(Object.fromEntries(Object.entries(Object.assign({}, f, o)).filter(([, v]) => v))).toString(); return '/admin/contacts' + (p ? '?' + p : ''); };
    const back = qs({ page: pg > 1 ? pg : '' });
    const chip = (label, n, on, href) => '<a class="btn sm' + (on ? ' primary' : '') + '" href="' + E(href) + '">' + E(label) + ' (' + n + ')</a>';
    const chips = '<div class="ct-chips">' + chip('All contacts', all.length, !f.src, qs({ src: '', page: '' })) +
      Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, c]) => chip(sourceLabel(s), c, f.src === s, qs({ src: s, page: '' }))).join('') + '</div>';
    const filters = '<form method="get" action="/admin/contacts" class="ct-filters">' + (f.src ? '<input type="hidden" name="src" value="' + E(f.src) + '">' : '') +
      '<label class="field"><span>Search</span><input name="q" value="' + E(f.q) + '" placeholder="Name, email, phone, town or tag"></label>' +
      '<label class="field"><span>Tag</span><select name="tag"><option value="">Any tag</option>' + tags.map(t => '<option' + (t === f.tag ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select></label>' +
      '<button class="btn sm">Filter</button>' + (f.q || f.tag || f.src ? '<a class="btn sm ghost" href="/admin/contacts">Clear</a>' : '') + '</form>';
    const row = r => '<tr><td><input type="checkbox" class="ct-pick" name="id_' + r.id + '" value="1" aria-label="Select"></td>' +
      '<td><a href="/admin/contacts/' + r.id + '"><b>' + E(r.name || r.email || r.phone || 'No name') + '</b></a><small>' + E(r.d['Company / legal entity'] || r.d.Town || '') + '</small></td>' +
      '<td>' + E(r.email || '') + '<small>' + E(r.phone || '') + '</small></td><td>' + E(sourceLabel(r.source)) + '</td>' +
      '<td><div class="ct-tags">' + r.tags.map(t => ui.pill('muted', t)).join('') + '</div></td>' +
      '<td>' + (r.d['Outreach status'] === 'Do not contact' ? ui.pill('bad', 'Do not contact') : E(r.d['Outreach status'] || '')) + '</td>' +
      '<td class="num" style="white-space:nowrap">' + new Date(+r.created_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' }) + '</td>' +
      '<td style="white-space:nowrap"><a class="btn sm" href="/admin/contacts/' + r.id + '">Edit</a>' + (r.email ? ' <a class="btn sm" href="/admin/mail?to=' + E(encodeURIComponent(r.email)) + '">Email</a>' : '') + '</td></tr>';
    const heads = ['<input type="checkbox" id="ct-all" aria-label="Select all on this page">', 'Name', 'Email and phone', 'Source', 'Tags', 'Status', 'Added', ''];
    const table = '<div class="tblwrap"><table class="tbl a-tbl"><thead><tr>' + heads.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.map(row).join('') : '<tr><td colspan="8"><div class="a-empty"><p>No contacts match.</p></div></td></tr>') + '</tbody></table></div>';
    const bulk = '<div class="ct-bulk"><b>With the ticked contacts:</b><input type="text" name="tag" placeholder="Tag, e.g. Priority" maxlength="40">' +
      '<button class="btn sm" name="act" value="tag">Add tag</button><button class="btn sm" name="act" value="untag">Remove tag</button>' +
      '<span style="flex:1"></span><input type="hidden" name="confirm" value=""><button class="btn sm ghost" name="act" value="delete">Delete</button></div>';
    const pager = n > PAGE ? '<div class="ct-pager"><span class="adm-help">' + ((pg - 1) * PAGE + 1) + '–' + Math.min(pg * PAGE, n) + ' of ' + n + '</span><span class="adm-inline">' +
      (pg > 1 ? '<a class="btn sm" href="' + E(qs({ page: pg - 1 })) + '">Previous</a>' : '') + (pg * PAGE < n ? '<a class="btn sm" href="' + E(qs({ page: pg + 1 })) + '">Next</a>' : '') + '</span></div>' : '';
    return page(res, { title: 'Contacts', heading: 'Contacts', note, err,
      sub: all.length + ' contacts from the website, ManyChat and uploaded files. Click a name to edit it. Editing, tagging or deleting never sends anything.',
      actions: '<a class="btn sm" href="/admin/leads">' + ui.icon('plus') + 'Import a CSV</a>',
      body: CSS + chips + filters + '<form method="post" action="/admin/contacts/bulk" id="ct-bulk" class="ct-confirm"><input type="hidden" name="back" value="' + E(back) + '"><section class="a-card a-flush">' + bulk + table + pager + '</section></form>' + JS });
  }

  async function edit(res, r, note, err) {
    const fields = Object.entries(r.d).filter(([k]) => k !== 'Tags');
    const txt = v => (v != null && typeof v === 'object' ? JSON.stringify(v) : String(v == null ? '' : v));
    const srcs = [...new Set(Object.keys(SOURCE_LABELS).concat(r.source || 'website'))];
    const kv = fields.map(([k, v], i) => '<div class="ct-kv"><input name="k_' + i + '" value="' + E(k) + '" aria-label="Field name">' +
      (txt(v).length > 80 ? '<textarea name="v_' + i + '" rows="2" aria-label="' + E(k) + '">' + E(txt(v)) + '</textarea>' : '<input name="v_' + i + '" value="' + E(txt(v)) + '" aria-label="' + E(k) + '">') +
      '<small><label><input type="checkbox" name="x_' + i + '" value="1"> Remove</label></small></div>').join('');
    const status = r.d['Outreach status'] || '';
    const form = '<form method="post" action="/admin/contacts/' + r.id + '" class="adm-form ct-edit"><input type="hidden" name="n" value="' + fields.length + '">' +
      '<div class="adm-two">' + ui.field('name', r.name || '', 'Name') + ui.field('email', r.email || '', 'Email', { type: 'email' }) + '</div>' +
      '<div class="adm-two">' + ui.field('phone', r.phone || '', 'Phone') + '<label class="field"><span>Source</span><select name="source">' + srcs.map(s => '<option value="' + E(s) + '"' + (s === (r.source || 'website') ? ' selected' : '') + '>' + E(sourceLabel(s)) + '</option>').join('') + '</select></label></div>' +
      '<div class="adm-two">' + ui.field('tags', r.tags.join(', '), 'Tags, separated by commas') +
      '<label class="field"><span>Outreach status</span><select name="status"><option value="">Not set</option>' + STATUSES.map(s => '<option' + (s === status ? ' selected' : '') + '>' + E(s) + '</option>').join('') + '</select></label></div>' +
      '<h4 style="margin:18px 0 8px">Other details</h4>' + (kv || '<p class="adm-help">No other details yet.</p>') +
      '<div class="ct-kv"><input name="k_new" placeholder="New field name"><input name="v_new" placeholder="Value"><small></small></div>' +
      '<div class="row"><button class="btn primary">Save</button>' + (r.email ? '<a class="btn" href="/admin/mail?to=' + E(encodeURIComponent(r.email)) + '">Email</a>' : '') + '<a class="btn ghost" href="/admin/contacts">Back to contacts</a></div></form>';
    const del = '<form method="post" action="/admin/contacts/' + r.id + '/delete" class="ct-confirm"><input type="hidden" name="confirm" value=""><p class="adm-help" style="margin:0 0 10px">Deletes this contact for good. ' +
      (r.email ? 'If they unsubscribed or are marked Do not contact, their email stays on the opt-out list so they are never emailed again.' : '') + '</p><button class="btn sm ghost">Delete this contact</button></form>';
    return page(res, { title: 'Contacts', heading: r.name || r.email || r.phone || 'Contact', note, err,
      sub: sourceLabel(r.source) + ' · added ' + new Date(+r.created_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' }) + '. Saving changes never sends anything.',
      body: CSS + '<div class="adm-stack">' + ui.card('Details', '', form) + ui.card('Delete', '', del, 'ct-danger') + '</div>' + JS });
  }

  const backTo = v => (/^\/admin\/contacts(\?[^\s"<>]*)?$/.test(String(v || '')) ? String(v) : '/admin/contacts');
  const withNote = (url, note) => url + (url.includes('?') ? '&' : '?') + 'note=' + encodeURIComponent(note);

  return async function (req, res, p, m, u) {
    const note = u.searchParams.get('note') || '';
    if (p === '/admin/contacts' && m === 'GET') return list(res, u, note);
    const mm = p.match(/^\/admin\/contacts\/(\d+)(\/delete)?$/);
    if (mm && m === 'GET' && !mm[2]) { const r = await q.one.get(+mm[1]); return r ? edit(res, parse(r), note) : redirect(res, '/admin/contacts'); }
    if (m !== 'POST') return false;
    const f = await formBody(req);
    if (p === '/admin/contacts/bulk') {
      const ids = Object.keys(f).filter(k => /^id_\d+$/.test(k)).map(k => +k.slice(3)), back = backTo(f.back);
      if (!ids.length) return redirect(res, withNote(back, 'Tick at least one contact first.'));
      const rows = (await Promise.all(ids.map(id => q.one.get(id)))).filter(Boolean).map(parse);
      if (f.act === 'delete') {
        if (f.confirm !== 'yes') return redirect(res, withNote(back, 'Nothing deleted: please confirm the delete.'));
        for (const r of rows) await remove(r);
        return redirect(res, withNote(back, 'Deleted ' + rows.length + ' contact' + (rows.length === 1 ? '' : 's') + '.'));
      }
      const tag = cleanTag(f.tag); if (!tag) return redirect(res, withNote(back, 'Type a tag first.'));
      let n = 0;
      for (const r of rows) {
        const has = r.tags.includes(tag), tags = f.act === 'untag' ? r.tags.filter(t => t !== tag) : has ? r.tags : r.tags.concat(tag);
        if (tags.length === r.tags.length && (f.act === 'untag' ? !has : has)) continue;
        if (tags.length) r.d.Tags = tags.join(', '); else delete r.d.Tags;
        await q.setData.run(JSON.stringify(r.d), r.id); n++;
      }
      return redirect(res, withNote(back, (f.act === 'untag' ? 'Removed “' + tag + '” from ' : 'Tagged ') + n + ' contact' + (n === 1 ? '' : 's') + (f.act === 'untag' ? '.' : ' “' + tag + '”.')));
    }
    if (!mm) return false;
    const cur = await q.one.get(+mm[1]); if (!cur) return redirect(res, '/admin/contacts');
    const r = parse(cur);
    if (mm[2]) {
      if (f.confirm !== 'yes') return redirect(res, withNote('/admin/contacts/' + r.id, 'Nothing deleted: please confirm the delete.'));
      await remove(r);
      return redirect(res, withNote('/admin/contacts', 'Deleted ' + (r.name || r.email || 'the contact') + '.'));
    }
    // save: rebuild the details from the form, keeping anything the form did not list
    const d = {}, n = Math.min(500, parseInt(f.n, 10) || 0);
    for (let i = 0; i < n; i++) {
      const k = String(f['k_' + i] || '').trim().slice(0, 80); if (!k || f['x_' + i] || k === 'Tags') continue;
      d[k] = String(f['v_' + i] == null ? '' : f['v_' + i]).slice(0, 5000);
    }
    const nk = String(f.k_new || '').trim().slice(0, 80); if (nk && nk !== 'Tags') d[nk] = String(f.v_new || '').slice(0, 5000);
    const tags = [...new Set(String(f.tags || '').split(',').map(cleanTag).filter(Boolean))]; if (tags.length) d.Tags = tags.join(', ');
    if (STATUSES.includes(f.status)) d['Outreach status'] = f.status; else delete d['Outreach status'];
    const e = f.email === undefined ? r.email : cleanEmail(f.email);
    if (f.email && !e) return edit(res, r, '', 'That email address does not look right. Nothing was saved.');
    const src = String(f.source || r.source || 'website').trim().slice(0, 40);
    await q.save.run(String(f.name == null ? r.name || '' : f.name).trim().slice(0, 200) || null, e || null, String(f.phone == null ? r.phone || '' : f.phone).trim().slice(0, 40) || null, src, JSON.stringify(d), e ? 1 : 0, r.id);
    if (e && d['Outreach status'] === 'Do not contact') await q.optout.run(e, now()); // marking someone Do not contact also keeps them off every email
    return redirect(res, withNote('/admin/contacts/' + r.id, 'Saved.'));
  };
};
Object.assign(module.exports, { SOURCE_LABELS, sourceLabel, tagsOf });
