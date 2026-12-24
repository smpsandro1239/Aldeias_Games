const crypto = require('crypto');
const secret = 'YBTEXWKH4EWFMEYOLEIZ52IIDLS6U65M';
const base32 = require('base64-arraybuffer');
const secretBuffer = Buffer.from(secret, 'base64'); // secret is base64 string

function getTOTP(secret, time) {
  const hmac = crypto.createHmac('sha1', secretBuffer);
  const timeBytes = Buffer.from(time.toString(), 'utf8');
  const hmacResult = hmac.update(timeBytes).digest();
  const offset = hmacResult[19] & 0x0F;
  const bytes = hmacResult.slice(offset, offset + 4);
  const value = bytes.readUInt32BE(0);
  return (bytes[0] & 0x7F) | ((bytes[1] & 0x7F) << 8) | ((bytes[2] & 0x7F) << 16) | ((bytes[3] & 0x7F) << 24);
}

const now = Math.floor(Date.now() / 30000); // 30 seconds
const token = getTOTP(secret, now);
console.log(String(token % 1000000).padStart(6, '0'));