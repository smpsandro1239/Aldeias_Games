const crypto = require('crypto');
const secretB32 = 'YBTEXWKH4EWFMEYOLEIZ52IIDLS6U65M';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(s) {
  s = s.replace(/=+$/, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error('bad char ' + ch);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}
const key = base32Decode(secretB32);
console.log('keylen', key.length);
function totp(counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const o = h[19] & 0xf;
  const code = ((h[o] & 0x7f) << 24) | ((h[o+1] & 0x7f) << 16) | ((h[o+2] & 0x7f) << 8) | (h[o+3] & 0x7f);
  return String(code % 1000000).padStart(6, '0');
}
const counter = Math.floor(Date.now() / 30000);
console.log('TOTP:', totp(counter), 'at', new Date().toISOString());
