// A fake SMTP server for tests: accepts any login, and records each message as { from, to, subject, text, html, headers, user }.
'use strict';
const net = require('node:net');

const dec2047 = s => String(s || '').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (m, b) => Buffer.from(b, 'base64').toString('utf8'));
function parse(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n'); const body = rest.join('\r\n\r\n');
  const headers = {};
  for (const line of head.split('\r\n')) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i)] = line.slice(i + 1).trim(); }
  const out = { headers, subject: dec2047(headers.Subject), text: '', html: '' };
  const b = (headers['Content-Type'] || '').match(/boundary="([^"]+)"/);
  const parts = b ? body.split('--' + b[1]).slice(1, -1) : [head.split('\r\n').filter(l => /^Content-/.test(l)).join('\r\n') + '\r\n\r\n' + body];
  for (const p of parts) {
    const [ph, ...pb] = p.replace(/^\r\n/, '').split('\r\n\r\n');
    const txt = Buffer.from(pb.join('').replace(/\s+/g, ''), 'base64').toString('utf8');
    if (/text\/html/.test(ph)) out.html = txt; else out.text = txt;
  }
  return out;
}

module.exports = function fakeSmtp(opts) {
  opts = opts || {};
  const mails = [];
  const server = net.createServer(sock => {
    let buf = '', inData = false, cur = { to: [] };
    sock.write('220 fake ESMTP\r\n');
    sock.on('data', d => {
      buf += d.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n'); if (end < 0) return;
          const m = Object.assign(parse(buf.slice(0, end)), { from: cur.from, to: cur.to, user: cur.user });
          buf = buf.slice(end + 5); inData = false;
          if (opts.reject && opts.reject(m)) { sock.write('550 rejected\r\n'); cur = { to: [], user: cur.user }; continue; }
          mails.push(m); cur = { to: [], user: cur.user };
          sock.write('250 queued as fake-' + mails.length + '\r\n'); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/i.test(line)) sock.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN /i.test(line)) { const [, u, p] = Buffer.from(line.slice(11), 'base64').toString('utf8').split('\0'); cur.user = u; sock.write(opts.badPass && p === opts.badPass ? '535 bad login\r\n' : '235 ok\r\n'); }
        else if (/^MAIL FROM:/i.test(line)) { cur.from = line.replace(/^MAIL FROM:<|>$/gi, ''); sock.write('250 ok\r\n'); }
        else if (/^RCPT TO:/i.test(line)) { cur.to.push(line.replace(/^RCPT TO:<|>$/gi, '')); sock.write('250 ok\r\n'); }
        else if (/^DATA/i.test(line)) { inData = true; sock.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) { sock.end('221 bye\r\n'); return; }
        else sock.write('500 what\r\n');
      }
    });
    sock.on('error', () => {});
  }).listen(0, '127.0.0.1');
  return { mails, server, port: () => server.address().port, close: () => server.close() };
};
