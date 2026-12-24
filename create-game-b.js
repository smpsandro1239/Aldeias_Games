const fs = require('fs');
const crypto = require('crypto');
const { TOTP } = require('otplib'); // not needed here
// payload
const payload = {
  nome: 'QA-Cross-Tenant-B',
  tipo: 'rifa',
  eventoId: 'cmxyosate000j288swu0jn0lh',
  stockInicial: 1,
  preco: 100,
  estado: 'ativo',
  configuracao: JSON.stringify({
    dataSorteio: '2026-12-30',
    horaSorteio: '21:30',
    localSorteio: 'Aldeia B',
    numeroInicial: 1,
    numeroFinal: 1,
    ativo: true,
  })
};
const { res, jar } = await fetchWithJar('http://localhost:3000/api/jogos', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
}, adminBJar);
console.log('STATUS:', res.status);
console.log('HEADERS:', res.headers);
console.log('BODY:', await res.json().data?.map((d,i)=>i+1).slice(0,2));
