// A small SMTP client for the sales mailboxes (server/sales-mail.js). One connection per email: connect, log in,
// send, quit. Port 465 uses TLS from the start (Supabase blocks outbound 25 and 587). Tests can set secure: false to
// talk to a plain local server.
'use strict';
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('crypto');

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
// RFC 2047 for headers that are not plain ASCII (subjects with £ signs, names with accents)
const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=';
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n');
const addrOf = s => { const m = String(s).match(/<([^>]+)>/); return (m ? m[1] : String(s)).trim(); };
const fromHeader = s => { const m = String(s).match(/^\s*(.*?)\s*<([^>]+)>\s*$/); return m && m[1] ? hdr(m[1].replace(/^"|"$/g, '')) + ' <' + m[2] + '>' : addrOf(s); };

// Builds the message: plain text, or text plus HTML as multipart/alternative. Bodies are base64, so any line length
// and any character is safe, and no line can start with a lone dot.
function build({ from, to, subject, text, html, replyTo, headers, messageId, date }) {
  const domain = addrOf(from).split('@')[1] || 'localhost';
  const h = ['From: ' + fromHeader(from), 'To: ' + addrOf(to), 'Subject: ' + hdr(subject || ''), 'Date: ' + (date || new Date()).toUTCString().replace('GMT', '+0000'),
    'Message-ID: ' + (messageId || '<' + crypto.randomUUID() + '@' + domain + '>'), 'MIME-Version: 1.0'];
  if (replyTo) h.push('Reply-To: ' + addrOf(replyTo));
  for (const [k, v] of Object.entries(headers || {})) if (v) h.push(k + ': ' + v);
  const part = (type, body) => 'Content-Type: ' + type + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + wrap76(b64(body));
  if (!html) return h.join('\r\n') + '\r\n' + part('text/plain', text || '');
  const bnd = 'bb_' + crypto.randomBytes(12).toString('hex');
  return h.join('\r\n') + '\r\nContent-Type: multipart/alternative; boundary="' + bnd + '"\r\n\r\n--' + bnd + '\r\n' + part('text/plain', text || '') + '--' + bnd + '\r\n' + part('text/html', html) + '--' + bnd + '--\r\n';
}

// Sends one message. Resolves with the server's reply to DATA; rejects with .status set to the SMTP code
// (4xx is temporary, 5xx is permanent) or no status for a network problem.
function send({ host, port, secure, user, pass, timeoutMs }, mail) {
  return new Promise((resolve, reject) => {
    const opts = { host, port: port || 465, servername: host };
    const sock = secure === false ? net.connect(opts) : tls.connect(opts);
    let buf = '', waiting = null, done = false;
    const fail = e => { if (done) return; done = true; try { sock.destroy(); } catch (_) {} reject(e); };
    sock.setTimeout(timeoutMs || 30e3, () => fail(new Error('SMTP timed out')));
    sock.on('error', e => fail(new Error('SMTP connection failed: ' + e.message)));
    sock.on('close', () => fail(new Error('SMTP connection closed early')));
    sock.on('data', d => {
      buf += d.toString('utf8');
      // a reply is complete at a line "ddd text" (a space, not a dash, after the code)
      const lines = buf.split('\r\n'); const last = lines.length > 1 ? lines[lines.length - 2] : '';
      if (!/^\d{3}( |$)/.test(last)) return;
      const reply = buf; buf = '';
      const w = waiting; waiting = null; if (w) w(reply);
    });
    const read = () => new Promise(r => { waiting = r; });
    const cmd = async (line, ok) => {
      const p = read(); if (line != null) sock.write(line + '\r\n');
      const reply = await p, code = +reply.slice(0, 3);
      if (!ok.includes(code)) throw Object.assign(new Error('SMTP ' + reply.trim().split('\r\n').pop()), { status: code });
      return reply;
    };
    (async () => {
      await cmd(null, [220]);
      await cmd('EHLO ' + (addrOf(mail.from).split('@')[1] || 'localhost'), [250]);
      await cmd('AUTH PLAIN ' + b64('\0' + user + '\0' + pass), [235]);
      await cmd('MAIL FROM:<' + addrOf(mail.from) + '>', [250]);
      await cmd('RCPT TO:<' + addrOf(mail.to) + '>', [250, 251]);
      await cmd('DATA', [354]);
      const reply = await cmd(build(mail) + '\r\n.', [250]);
      done = true; try { sock.end('QUIT\r\n'); } catch (_) {}
      resolve(reply.trim());
    })().catch(fail);
  });
}

module.exports = { send, build, addrOf };
