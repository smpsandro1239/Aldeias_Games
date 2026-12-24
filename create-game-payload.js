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
    ativo: true
  })
};
console.log(JSON.stringify(payload, null, 2));
