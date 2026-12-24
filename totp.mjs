import { TOTP } from 'otplib';
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const totp = new TOTP({ secret });
console.log('TOTP:', await totp.generate());
