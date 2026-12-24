const { TOTP } = require('otplib');
const { NobleCryptoPlugin } = require('@otplib/plugin-crypto-noble');
const { ScureBase32Plugin } = require('@otplib/plugin-base32-scure');
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const t = new TOTP({ secret, crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });
t.generate().then(code => console.log(code));
