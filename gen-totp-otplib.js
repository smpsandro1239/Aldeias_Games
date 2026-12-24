const { TOTP } = require('otplib');
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
console.log('TOTP:', TOTP.generate(secret));