const { TOTP } = require('otplib');
const secret = 'YBTEXWKH4EWFMEYOLEIZ52IIDLS6U65M';
const totp = new TOTP({ secret });
totp.generate().then(code => console.log(code));
