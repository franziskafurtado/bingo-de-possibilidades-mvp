import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { applyAction, canClaimBingo, createPairing, findPlayer, makeToken, newPlayer, newRoom, publicRoom, redeemPairing, type Room } from './rules.js';

function setup(): Room {
  const room = newRoom('Ana', '🐱', makeToken());
  for (let i = 0; i < 8; i++) applyAction(room, room.players[0].id, 'possibility:add', { text: `Possibilidade ${i}` });
  return room;
}

for (const size of [8, 14] as const) {
  test(`sorteio de ${size} frases respeita o anfitrião e exige confirmação individual`, () => {
    const room = setup();
    const host = room.players[0].id;
    const guest = newPlayer('Beto', '🐸', makeToken());
    room.players.push(guest);
    delete room.cardMode;
    assert.equal(publicRoom(room, guest.id, () => true).cardMode, 'manual');
    assert.throws(() => applyAction(room, guest.id, 'round:mode', { mode: 'random' }), { status: 403 });
    assert.throws(() => applyAction(room, host, 'round:mode', { mode: 'other' }), /inválido/);
    applyAction(room, host, 'round:size', { size });
    applyAction(room, host, 'round:mode', { mode: 'random' });
    for (let i = 0; i < 12; i++) applyAction(room, host, 'possibility:add', { text: 'Extra ' + i });
    applyAction(room, host, 'round:prepare');
    assert.throws(() => applyAction(room, host, 'round:mode', { mode: 'manual' }), /antes/);
    const ids = room.possibilities.map(p => p.id);
    for (const player of room.players) {
      const view = publicRoom(room, player.id, () => true);
      assert.equal(view.cardMode, 'random');
      assert.equal(view.myCard?.slots.length, size + 1);
      assert.equal(view.myCard?.slots[size / 2], null);
      const drawn = view.myCard!.slots.filter((id): id is string => id !== null);
      assert.equal(new Set(drawn).size, size);
      assert.ok(drawn.every(id => ids.includes(id)));
      assert.throws(() => applyAction(room, player.id, 'card:choose', { ids: ids.slice(0, size) }), /sorteadas/);
      assert.throws(() => applyAction(room, host, 'round:start'), /Todos/);
      applyAction(room, player.id, 'player:ready');
    }
    applyAction(room, host, 'round:start');
    room.cards[host].slots.forEach((id, index) => {
      if (id) applyAction(room, host, 'card:mark', { index, marked: true });
    });
    applyAction(room, host, 'round:bingo');
    applyAction(room, host, 'round:next', { keepPossibilities: true });
    applyAction(room, host, 'round:mode', { mode: 'manual' });
    applyAction(room, host, 'round:prepare');
    assert.deepEqual(room.cards, {});
    applyAction(room, guest.id, 'card:choose', { ids: ids.slice(0, size) });
  });
}

test('ranking prioriza jogadores online e atualiza a ordem ao marcar, desmarcar e reconectar', () => {
  const room = setup();
  const host = room.players[0].id;
  const guest = newPlayer('Beto', '🐸', makeToken());
  room.players.push(guest);
  applyAction(room, host, 'round:prepare');
  for (const p of room.players) applyAction(room, p.id, 'player:ready');
  applyAction(room, host, 'round:start');
  const late = newPlayer('Carla', '🐝', makeToken());
  room.players.push(late);
  const ranking = (offline?: string) =>
    publicRoom(room, host, id => id !== offline).players.map(p => p.id);
  applyAction(room, guest.id, 'card:mark', { index: 0, marked: true });
  assert.deepEqual(ranking(), [guest.id, host, late.id]);
  assert.deepEqual(ranking(guest.id), [host, guest.id, late.id]);
  assert.deepEqual(ranking(), [guest.id, host, late.id]);
  applyAction(room, guest.id, 'card:mark', { index: 0, marked: false });
  assert.deepEqual(ranking(), [host, guest.id, late.id]);
  assert.equal(room.players[0].id, host);
});

test('precisa de 8 possibilidades para preparar', () => {
  const room = newRoom('Ana', '🐱', makeToken());
  assert.throws(() => applyAction(room, room.players[0].id, 'round:prepare'), /pelo menos 8/);
});
test('sala com 8 possibilidades distribui cartela automática e só inicia após todos prontos', () => {
  const room = setup();
  const bob = newPlayer('Beto', '🐸', makeToken()); room.players.push(bob);
  const host = room.players[0].id;
  assert.throws(() => applyAction(room, bob.id, 'round:prepare'), { status: 403 });
  applyAction(room, host, 'round:prepare');
  assert.equal(room.phase, 'preparing');
  assert.equal(room.cards[bob.id].slots.filter(Boolean).length, 8);
  applyAction(room, bob.id, 'player:ready');
  assert.throws(() => applyAction(room, host, 'round:start'), /Todos/);
  applyAction(room, room.players[0].id, 'player:ready');
  assert.throws(() => applyAction(room, bob.id, 'round:start'), { status: 403 });
  applyAction(room, host, 'round:start');
  assert.equal(room.phase, 'playing');
});
test('BINGO só é válido após 8 marcações; a primeira vitória encerra a partida', () => {
  const room = setup(); const player = room.players[0];
  applyAction(room, player.id, 'round:prepare');
  applyAction(room, player.id, 'player:ready');
  applyAction(room, player.id, 'round:start');
  assert.throws(() => applyAction(room, player.id, 'round:bingo'), /Marque as 8/);
  for (const index of [0,1,2,3,5,6,7,8]) applyAction(room, player.id, 'card:mark', { index, marked: true });
  assert.equal(canClaimBingo(room.cards[player.id]), true);
  applyAction(room, player.id, 'round:bingo');
  assert.equal(room.winnerId, player.id);
  assert.throws(() => applyAction(room, player.id, 'round:bingo'), /terminou/);
});
test('jogadores novos não entram no meio da preparação', () => {
  const room = setup(); const owner = room.players[0];
  applyAction(room, owner.id, 'round:prepare');
  const late = newPlayer('Carla', '🐝', makeToken()); room.players.push(late);
  assert.throws(() => applyAction(room, late.id, 'player:ready'), /próxima rodada/);
});
test('só o autor remove possibilidade; seleção não permite repetições', () => {
  const room = setup(); const other = newPlayer('Beto', '🐸', makeToken()); room.players.push(other);
  assert.throws(() => applyAction(room, other.id, 'possibility:delete', { id: room.possibilities[0].id }), /próprias/);
  applyAction(room, other.id, 'possibility:add', { text: 'Possibilidade extra' });
  applyAction(room, room.players[0].id, 'round:prepare');
  assert.throws(() => applyAction(room, other.id, 'card:choose', { ids: Array(8).fill(room.possibilities[0].id) }), /diferentes/);
});
test('nova rodada limpa ou mantém as frases', () => {
  const room = setup(); const id = room.players[0].id;
  applyAction(room, id, 'round:prepare'); applyAction(room, id, 'player:ready'); applyAction(room, id, 'round:start');
  for (const index of [0,1,2,3,5,6,7,8]) applyAction(room, id, 'card:mark', { index, marked: true });
  applyAction(room, id, 'round:bingo');
  applyAction(room, id, 'round:next', { keepPossibilities: false });
  assert.equal(room.phase, 'lobby'); assert.equal(room.possibilities.length, 0);
});
test('token de sessão recupera jogador original', () => {
  const token = makeToken(); const room = newRoom('Ana', '🐱', token);
  assert.equal(findPlayer(room, token)?.id, room.players[0].id);
  assert.equal(findPlayer(room, makeToken()), undefined);
});
test('não permite tirar jogador pronto ou online da preparação', () => {
  const room = setup(); const id = room.players[0].id;
  const b = newPlayer('Beto', '🐸', makeToken()); room.players.push(b);
  applyAction(room, id, 'round:prepare');
  b.lastSeen = Date.now() - 65000;
  assert.throws(() => applyAction(room, id, 'round:removeInactive', {playerId: b.id}, () => true), /desconectado/);
  applyAction(room, id, 'round:removeInactive', {playerId: b.id}, () => false);
  assert.equal(room.roundPlayers.includes(b.id), false);
});

test('CSV aceita BOM, acentos e aspas e ignora duplicatas normalizadas', () => {
  const room = setup();
  const id = room.players[0].id;
  const csv = '\uFEFFPossibilidade\r\n  POSSIBILIDADE 0\r\n"Uma a\u00e7\u00e3o, com ""caf\u00e9"""\r\nCaf\u00e9\r\n CAFE\u0301 \r\n';
  assert.deepEqual(applyAction(room, id, 'possibility:import', { csv }), { imported: 2, duplicates: 2 });
  assert.deepEqual(room.possibilities.slice(0, 2).map(p => p.text), ['Caf\u00e9', 'Uma a\u00e7\u00e3o, com "caf\u00e9"']);
  assert.throws(() => applyAction(room, id, 'possibility:add', { text: 'CAFE\u0301' }), /cadastrada/);
  const csvMultiline = 'Frase\n"um caf\u00e9\nquente"\nfrase';
  assert.deepEqual(applyAction(room, id, 'possibility:import', { csv: csvMultiline }), { imported: 2, duplicates: 0 });
});

test('CSV malformado, vazio, grande ou fora do lobby falha sem gravar frases', () => {
  const room = setup();
  const id = room.players[0].id;
  for (const [csv, error] of [
    ['Frase\nNova\numa,duas', /Registro 3/],
    ['Frase\nNova\n"sem fechar', /Registro 3/],
    ['Frase\nNova\n' + 'a'.repeat(91), /Registro 3/],
    ['Frase\n  \n', /cont\u00e9m possibilidades/],
    ['a'.repeat(65537), /64 KiB/],
    ['a\uFFFD', /UTF-8/]
  ] as const) {
    assert.throws(() => applyAction(room, id, 'possibility:import', { csv }), error);
    assert.equal(room.possibilities.length, 8);
  }
  applyAction(room, id, 'round:prepare');
  assert.throws(() => applyAction(room, id, 'possibility:import', { csv: 'Outra' }), /prepara/);
});

test('cartela de 14 exige o total correto, usa centro livre e permite mudar na rodada seguinte', () => {
  const room = setup();
  const host = room.players[0].id;
  const other = newPlayer('Beto', '🐸', makeToken());
  room.players.push(other);
  assert.throws(() => applyAction(room, other.id, 'round:size', { size: 14 }), { status: 403 });
  assert.throws(() => applyAction(room, host, 'round:size', { size: '14' }), /8 ou 14/);
  applyAction(room, host, 'round:size', { size: 14 });
  assert.throws(() => applyAction(room, host, 'round:prepare'), /pelo menos 14/);
  for (let i = 8; i < 15; i++) applyAction(room, host, 'possibility:add', { text: 'Possibilidade ' + i });
  applyAction(room, host, 'round:prepare');
  assert.throws(() => applyAction(room, host, 'round:size', { size: 8 }), /antes da prepara/);
  const ids = room.possibilities.map(p => p.id);
  assert.throws(() => applyAction(room, host, 'card:choose', { ids: ids.slice(0, 8) }), /exatamente 14/);
  for (const player of room.players) {
    applyAction(room, player.id, 'card:choose', { ids: ids.slice(0, 14) });
    applyAction(room, player.id, 'player:ready');
    assert.equal(room.cards[player.id].slots.length, 15);
    assert.equal(room.cards[player.id].slots[7], null);
    assert.equal(room.cards[player.id].marks[7], true);
  }
  applyAction(room, host, 'round:start');
  assert.throws(() => applyAction(room, host, 'card:mark', { index: 7, marked: true }), /Quadrado/);
  for (let index = 0; index < 14; index++) {
    if (index !== 7) applyAction(room, host, 'card:mark', { index, marked: true });
  }
  assert.throws(() => applyAction(room, host, 'round:bingo'), /Marque as 14/);
  applyAction(room, host, 'card:mark', { index: 14, marked: true });
  applyAction(room, host, 'round:bingo');
  applyAction(room, other.id, 'round:next', { keepPossibilities: true });
  applyAction(room, host, 'round:size', { size: 8 });
  applyAction(room, host, 'round:prepare');
  applyAction(room, host, 'card:choose', { ids: ids.slice(0, 8) });
  assert.equal(room.cards[host].slots.length, 9);
});

test('salas da v1 usam a primeira pessoa como anfitri\u00e3, mant\u00eam cartelas existentes e adotam tamanho 8', () => {
  const room = setup();
  const id = room.players[0].id;
  applyAction(room, id, 'round:prepare');
  delete room.hostId;
  delete room.cardSize;
  const restored = JSON.parse(JSON.stringify(room)) as Room;
  const view = publicRoom(restored, id, () => true);
  assert.equal(view.hostId, id);
  assert.equal(view.cardSize, 8);
  assert.deepEqual(view.myCard, room.cards[id]);
  applyAction(restored, id, 'player:ready');
  applyAction(restored, id, 'round:start');
});

test('recupera o mesmo perfil entre dispositivos com segredo tempor\u00e1rio de uso \u00fanico e atualiza placar privado', () => {
  const token = makeToken();
  const room = newRoom('Ana', '🐸', token);
  const host = room.players[0].id;
  const other = newPlayer('Ana', '🐸', makeToken());
  room.players.push(other);
  for (let i = 0; i < 14; i++) applyAction(room, host, 'possibility:add', { text: 'Frase ' + i });
  applyAction(room, host, 'round:size', { size: 14 });
  applyAction(room, host, 'round:prepare');
  assert.equal(room.cards[host].slots.length, 15);
  for (const p of room.players) applyAction(room, p.id, 'player:ready');
  applyAction(room, host, 'round:start');
  applyAction(room, host, 'card:mark', { index: 0, marked: true });

  assert.throws(() => createPairing(room, 'Ana'), { status: 401 });
  const expired = createPairing(room, token, 1000);
  assert.throws(() => redeemPairing(room, expired, 301000), { status: 401 });
  const replaced = createPairing(room, token, 302000);
  const code = createPairing(room, token, 303000);
  assert.throws(() => redeemPairing(room, replaced, 303001), { status: 401 });
  assert.equal(findPlayer(room, code), undefined);
  const secondToken = redeemPairing(room, code, 303001);
  assert.notEqual(secondToken, token);
  assert.throws(() => redeemPairing(room, code, 303002), { status: 401 });

  const persisted = JSON.stringify(room);
  for (const secret of [token, secondToken, code]) assert.equal(persisted.includes(secret), false);
  const restored = JSON.parse(persisted) as Room;
  const secondId = findPlayer(restored, secondToken)!.id;
  assert.equal(secondId, findPlayer(restored, token)?.id);
  assert.equal(restored.players.length, 2);
  const firstView = publicRoom(restored, host, () => true);
  const observerView = publicRoom(restored, other.id, () => true);
  assert.deepEqual(publicRoom(restored, secondId, () => true).myCard, firstView.myCard);
  assert.equal(observerView.players[0].markedCount, 1);
  assert.deepEqual(observerView.myCard, restored.cards[other.id]);
  for (const field of ['cards', 'sessionHash', 'deviceHashes', 'pairing', 'token']) {
    assert.equal(JSON.stringify(observerView).includes('"' + field + '"'), false);
  }
  applyAction(restored, secondId, 'card:mark', { index: 0, marked: false });
  assert.equal(publicRoom(restored, host, () => true).myCard?.marks[0], false);
  assert.equal(publicRoom(restored, other.id, () => true).players[0].markedCount, 0);
});
