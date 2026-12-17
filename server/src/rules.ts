import { createHash, randomBytes, randomUUID } from 'node:crypto';

export type Phase = 'lobby' | 'preparing' | 'playing' | 'finished';
export type Player = {
  id: string; name: string; avatar: string; sessionHash: string;
  deviceHashes?: string[]; pairing?: { hash: string; expiresAt: number };
  joinedAt: number; lastSeen: number; ready: boolean;
};
export type Possibility = { id: string; text: string; authorId: string; createdAt: number };
export type Card = { slots: (string | null)[]; marks: boolean[] };
export type CardSize = 8 | 14;
export type Room = {
  id: string; code: string; fruit: string; phase: Phase; round: number;
  hostId?: string; cardSize?: CardSize; cardMode?: 'manual' | 'random'; revision?: number;
  players: Player[]; possibilities: Possibility[]; roundPlayers: string[];
  cards: Record<string, Card>; winnerId: string | null; finishedAt: number | null;
};
export type RoomAction =
  | 'round:mode'
  | 'possibility:import' | 'round:size' | 'possibility:add' | 'possibility:delete' | 'round:prepare' | 'card:choose'
  | 'player:ready' | 'round:start' | 'card:mark' | 'round:bingo'
  | 'round:next' | 'round:removeInactive';

export class GameError extends Error {
  constructor(message: string, public status = 400) { super(message); this.name = 'GameError'; }
}
const fail = (message: string): never => { throw new GameError(message); };
const requireThat = (condition: unknown, message: string): void => { if (!condition) fail(message); };
const slotPositions = (size: CardSize) =>
  Array.from({ length: size + 1 }, (_, i) => i).filter(i => i !== size / 2);
const hostId = (room: Room) => room.hostId ?? room.players[0]?.id;
const cardSize = (room: Room) => room.cardSize ?? 8;
const requireHost = (room: Room, id: string) => {
  if (hostId(room) !== id) throw new GameError('Somente o anfitrião pode realizar esta ação.', 403);
};
const MAX_TEXT = 90;

export const makeToken = () => randomBytes(32).toString('hex');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const normalizeCode = (s: string) => s.trim().toUpperCase();
export const fruits = ['MANGA', 'MORANGO', 'BANANA', 'CEREJA', 'LIMAO', 'PESSEGO', 'AMORA', 'ABACAXI', 'MELANCIA', 'KIWI', 'UVA', 'PERA'];
export function makeCode() {
  const fruit = fruits[Math.floor(Math.random() * fruits.length)];
  return { fruit, code: `${fruit}-${randomBytes(3).toString('hex').toUpperCase()}` };
}
export function newPlayer(nameInput: unknown, avatarInput: unknown, token: string): Player {
  const name = String(nameInput ?? '').trim().replace(/\s+/g, ' ');
  requireThat(name.length >= 1 && name.length <= 24, 'O apelido deve ter de 1 a 24 caracteres.');
  const avatars = ['🦊','🐱','🐸','🐼','🦄','🐰','🐻','🐝','🐧','🐢','🐙','🦋'];
  const avatar = String(avatarInput ?? '🐱');
  requireThat(avatars.includes(avatar), 'Avatar inválido.');
  return { id: randomUUID(), name, avatar, sessionHash: hashToken(token), joinedAt: Date.now(), lastSeen: Date.now(), ready: false };
}
export function newRoom(name: unknown, avatar: unknown, token: string): Room {
  const { fruit, code } = makeCode();
  const host = newPlayer(name, avatar, token);
  return {
    hostId: host.id, cardSize: 8, cardMode: 'manual',
    id: randomUUID(), code, fruit, phase: 'lobby', round: 0,
    players: [host], possibilities: [],
    roundPlayers: [], cards: {}, winnerId: null, finishedAt: null
  };
}
export function findPlayer(room: Room, token: unknown): Player | undefined {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return undefined;
  const hash = hashToken(token);
  return room.players.find(p => p.sessionHash === hash || p.deviceHashes?.includes(hash));
}
const PAIRING_MS = 5 * 60 * 1000;
export function createPairing(room: Room, token: unknown, now = Date.now()): string {
  const player = findPlayer(room, token);
  if (!player) throw new GameError('Sess\u00e3o inv\u00e1lida.', 401);
  const code = makeToken();
  player.pairing = { hash: hashToken(code), expiresAt: now + PAIRING_MS };
  return code;
}
export function redeemPairing(room: Room, code: unknown, now = Date.now()): string {
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) {
    throw new GameError('C\u00f3digo de recupera\u00e7\u00e3o inv\u00e1lido ou expirado.', 401);
  }
  const hash = hashToken(code);
  const player = room.players.find(p => p.pairing?.hash === hash && p.pairing.expiresAt > now);
  if (!player) throw new GameError('C\u00f3digo de recupera\u00e7\u00e3o inv\u00e1lido ou expirado.', 401);
  const token = makeToken();
  (player.deviceHashes ??= []).push(hashToken(token));
  delete player.pairing;
  return token;
}

const normalizePhrase = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ');
const phraseKey = (value: string) => normalizePhrase(value).toLocaleLowerCase('pt-BR');

function parseCsv(input: unknown): string[] {
  requireThat(typeof input === 'string' && Buffer.byteLength(input, 'utf8') <= 65536,
    'Envie um CSV UTF-8 de at\u00e9 64 KiB.');
  const csv = (input as string).replace(/^\uFEFF/, '');
  requireThat(!/[\u0000\uFFFD]/u.test(csv), 'O CSV cont\u00e9m caracteres inv\u00e1lidos. Salve o arquivo em UTF-8.');
  const record = /(?:"((?:[^"]|"")*)"|([^",;\r\n]*))(?:\r\n|\r|\n|$)/y;
  const entries: string[] = [];
  let row = 1;
  let first = true;
  while (record.lastIndex < csv.length) {
    const match = record.exec(csv);
    if (!match) return fail(`Registro ${row} inv\u00e1lido. Use uma coluna por registro e aspas para frases com separadores.`);
    const text = normalizePhrase(match[1]?.replace(/""/g, '"') ?? match[2]);
    if (text && !(first && /^(frase|possibilidade)$/i.test(text))) {
      requireThat(text.length <= MAX_TEXT, `Registro ${row}: a frase deve ter at\u00e9 ${MAX_TEXT} caracteres.`);
      entries.push(text);
    }
    if (text) first = false;
    row++;
  }
  requireThat(entries.length > 0, 'O CSV n\u00e3o cont\u00e9m possibilidades.');
  return entries;
}

const shuffle = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const makeCard = (ids: string[], size: CardSize): Card => {
  const slots: (string | null)[] = Array(size + 1).fill(null);
  const marks = Array(size + 1).fill(false);
  const positions = slotPositions(size);
  const drawn = shuffle(ids).slice(0, size);
  for (const [index, id] of drawn.entries()) slots[positions[index]] = id;
  marks[size / 2] = true;
  return { slots, marks };
};
export function canClaimBingo(card?: Card, size: CardSize = 8): boolean {
  return !!card && card.slots.length === size + 1 && slotPositions(size).every(i => !!card.slots[i] && card.marks[i] === true);
}
export function allReady(room: Room): boolean {
  return room.roundPlayers.length > 0 && room.roundPlayers.every(id => room.players.some(p => p.id === id && p.ready && room.cards[id]));
}
export function applyAction(room: Room, actorId: string, action: RoomAction, data: any = {}, isOnline: (id: string) => boolean = () => false, graceMs = 60000) {
  const actor = room.players.find(p => p.id === actorId);
  requireThat(actor, 'Você não participa desta sala.');
  if (!actor) return;
  const size = cardSize(room);
  const participating = room.roundPlayers.includes(actorId);
  const lobby = () => requireThat(room.phase === 'lobby', 'Esta ação só está disponível antes da preparação.');
  const preparing = () => requireThat(room.phase === 'preparing', 'Esta ação só está disponível durante a preparação.');

  switch (action) {
    case 'possibility:add': {
      lobby();
      const value = normalizePhrase(String(data?.text ?? ''));
      requireThat(value.length >= 1 && value.length <= MAX_TEXT, `A frase deve ter de 1 a ${MAX_TEXT} caracteres.`);
      requireThat(!room.possibilities.some(p => phraseKey(p.text) === phraseKey(value)), 'Essa possibilidade já foi cadastrada.');
      room.possibilities.unshift({ id: randomUUID(), text: value, authorId: actorId, createdAt: Date.now() });
      break;
    }
    case 'possibility:import': {
      lobby();
      const entries = parseCsv(data?.csv);
      const seen = new Set(room.possibilities.map(p => phraseKey(p.text)));
      const newPossibilities: Possibility[] = [];
      for (const text of entries) {
        const key = phraseKey(text);
        if (seen.has(key)) continue;
        seen.add(key);
        newPossibilities.push({ id: randomUUID(), text, authorId: actorId, createdAt: Date.now() });
      }
      room.possibilities.unshift(...newPossibilities.reverse());
      return { imported: newPossibilities.length, duplicates: entries.length - newPossibilities.length };
    }
    case 'round:mode': {
      requireHost(room, actorId);
      lobby();
      requireThat(data?.mode === 'manual' || data?.mode === 'random', 'Modo de cartela inválido.');
      room.cardMode = data.mode;
      break;
    }
    case 'round:size': {
      requireHost(room, actorId);
      lobby();
      requireThat(data?.size === 8 || data?.size === 14, 'Escolha uma cartela de 8 ou 14 possibilidades.');
      room.cardSize = data.size;
      break;
    }
    case 'possibility:delete': {
      lobby();
      const p = room.possibilities.find(p => p.id === data?.id);
      requireThat(p, 'Possibilidade não encontrada.');
      requireThat(p?.authorId === actorId, 'Você só pode remover suas próprias possibilidades.');
      room.possibilities = room.possibilities.filter(p => p.id !== data?.id);
      break;
    }
    case 'round:prepare': {
      requireHost(room, actorId);
      lobby();
      requireThat(room.possibilities.length >= size, `Cadastre pelo menos ${size} possibilidades antes de iniciar.`);
      room.phase = 'preparing';
      room.round += 1;
      room.roundPlayers = room.players.map(p => p.id);
      room.cards = {};
      room.winnerId = null;
      room.finishedAt = null;
      for (const player of room.players) player.ready = false;
      if (room.cardMode === 'random' || room.possibilities.length === size) {
        const ids = room.possibilities.map(p => p.id);
        for (const id of room.roundPlayers) room.cards[id] = makeCard(ids, size);
      }
      break;
    }
    case 'card:choose': {
      preparing();
      requireThat(room.cardMode !== 'random', 'As cartelas desta rodada são sorteadas.');
      requireThat(participating, 'Você entrou após o início da preparação. Aguarde a próxima rodada.');
      requireThat(!actor.ready, 'Você já confirmou sua cartela.');
      const ids: unknown = data?.ids;
      requireThat(Array.isArray(ids) && ids.length === size && ids.every(id => typeof id === 'string'), `Escolha exatamente ${size} possibilidades.`);
      const selected = ids as string[];
      requireThat(new Set(selected).size === size, `Escolha ${size} possibilidades diferentes.`);
      requireThat(selected.every(id => room.possibilities.some(p => p.id === id)), 'Há possibilidades inválidas na seleção.');
      room.cards[actorId] = makeCard(selected, size);
      break;
    }
    case 'player:ready': {
      preparing();
      requireThat(participating, 'Você deve aguardar a próxima rodada.');
      requireThat(room.cards[actorId], `Escolha ${size} possibilidades antes de confirmar.`);
      actor.ready = true;
      break;
    }
    case 'round:start': {
      requireHost(room, actorId);
      preparing();
      requireThat(allReady(room), 'Todos os participantes da rodada precisam confirmar que estão prontos.');
      room.phase = 'playing';
      break;
    }
    case 'card:mark': {
      requireThat(room.phase === 'playing', 'Não é possível marcar a cartela fora da partida.');
      requireThat(participating, 'Você não participa desta rodada.');
      const index = data?.index;
      requireThat(Number.isInteger(index) && index >= 0 && index <= size && index !== size / 2, 'Quadrado inválido.');
      requireThat(typeof data?.marked === 'boolean', 'Informe se o quadrado está marcado.');
      const card = room.cards[actorId];
      requireThat(card?.slots[index], 'Quadrado não disponível.');
      card.marks[index] = data.marked;
      break;
    }
    case 'round:bingo': {
      requireThat(room.phase === 'playing', 'Esta partida já terminou ou ainda não começou.');
      requireThat(participating, 'Você não participa desta rodada.');
      requireThat(canClaimBingo(room.cards[actorId], size), `Marque as ${size} possibilidades para anunciar BINGO.`);
      room.winnerId = actorId;
      room.phase = 'finished';
      room.finishedAt = Date.now();
      break;
    }
    case 'round:next': {
      requireThat(room.phase === 'finished', 'A rodada atual ainda não terminou.');
      requireThat(typeof data?.keepPossibilities === 'boolean', 'Escolha se deseja manter ou limpar as possibilidades.');
      if (!data.keepPossibilities) room.possibilities = [];
      room.phase = 'lobby';
      room.cards = {};
      room.roundPlayers = [];
      room.winnerId = null;
      room.finishedAt = null;
      for (const player of room.players) player.ready = false;
      break;
    }
    case 'round:removeInactive': {
      preparing();
      const target = room.players.find(p => p.id === data?.playerId);
      requireThat(target && room.roundPlayers.includes(target.id), 'Participante não encontrado nesta rodada.');
      if (!target) return;
      requireThat(!target.ready, 'Não é permitido retirar um jogador que já confirmou estar pronto.');
      requireThat(!isOnline(target.id) && Date.now() - target.lastSeen >= graceMs, 'O jogador precisa estar desconectado por mais tempo para ser retirado.');
      room.roundPlayers = room.roundPlayers.filter(id => id !== target.id);
      delete room.cards[target.id];
      break;
    }
    default: fail('Ação desconhecida.');
  }
}
export function publicRoom(room: Room, actorId: string, isOnline: (id: string) => boolean) {
  const selfCard = room.cards[actorId] ?? null;
  const players = room.players.map(({ id, name, avatar, ready, lastSeen }) => ({
    id, name, avatar, ready, online: isOnline(id), lastSeen, inRound: room.roundPlayers.includes(id),
    markedCount: room.cards[id]?.slots.filter((slot, index) => slot !== null && room.cards[id].marks[index]).length ?? 0
  }));
  players.sort((a, b) =>
    Number(b.inRound) - Number(a.inRound) ||
    Number(b.online) - Number(a.online) ||
    b.markedCount - a.markedCount
  );
  return {
    hostId: hostId(room), cardSize: cardSize(room), cardMode: room.cardMode ?? 'manual', revision: room.revision ?? 0,
    code: room.code, fruit: room.fruit, phase: room.phase, round: room.round,
    players,
    possibilities: room.possibilities,
    roundPlayers: room.roundPlayers,
    readyCount: room.roundPlayers.filter(id => room.players.some(p => p.id === id && p.ready)).length,
    allReady: allReady(room),
    winnerId: room.winnerId,
    myId: actorId,
    myCard: selfCard,
    maxPhraseLength: MAX_TEXT
  };
}
