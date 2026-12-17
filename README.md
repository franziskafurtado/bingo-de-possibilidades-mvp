# Bingo de Possibilidades

Jogo de bingo multiplayer pela internet, sem contas, com salas por código de fruta, cartelas individuais e confirmação de todos os jogadores antes de iniciar.

## Rodar localmente (Node.js 22+ e Docker)

1. Copie `.env.example` para `.env`.
2. Suba o banco: `docker compose up -d db`
3. Instale as dependências: `npm ci`
4. Rode frontend e API: `npm run dev`
5. Acesse **http://localhost:5173**. Compartilhe o link de uma sala com outro navegador ou dispositivo que tenha acesso ao servidor.

Se preferir subir tudo com Docker, execute `docker compose up --build -d` e acesse **http://localhost:3000**.

**Importante:** `localhost` só funciona no próprio computador. Para usar entre amigos fora da mesma rede, publique a aplicação em uma hospedagem acessível por HTTPS com suporte a WebSocket e PostgreSQL. Você pode colocar um proxy reverso (Caddy, Nginx etc.) na frente do container. O deploy público não está configurado nem realizado neste pacote.

## Verificações

- `npm run test`: testes das regras principais (sem banco).
- `npm run build`: verifica os tipos do frontend, cria os arquivos web e compila a API.

## Como jogar na versão 2

1. Entre em uma sala pelo convite ou pelo código, como `MANGA-ABC123`. A sala expira após 48 horas de inatividade por padrão.
2. No lobby, qualquer participante pode cadastrar ou importar frases de até 90 caracteres e excluir as que adicionou.
3. O anfitrião escolhe a cartela de **8 possibilidades (3 × 3)** ou **14 possibilidades (5 × 3)**, ambas com centro livre. A opção inicial é 8. O tamanho vale para todos e pode mudar no lobby da rodada seguinte.
4. O anfitrião prepara a partida quando a sala tem pelo menos a quantidade de frases exigida. Com a quantidade exata, as cartelas são montadas automaticamente. Com frases extras, o anfitrião escolhe entre **Cada jogador escolhe** (padrão) e **Sortear para todos**. No sorteio, cada pessoa recebe uma cartela aleatória e confirma que está pronta. O modo pode mudar entre rodadas. Quem chega durante a preparação ou a partida aguarda a rodada seguinte.
5. Todos os integrantes da rodada confirmam **Estou pronto** antes de o anfitrião iniciar. Durante a preparação, qualquer participante pode retirar daquela rodada um jogador ainda não confirmado e desconectado pelo período de tolerância (60 segundos por padrão).
6. Cada jogador marca ou desmarca sua cartela. O placar exibe apenas a contagem de cada participante, como `3/8`. Marque todas as possibilidades para anunciar BINGO. O primeiro BINGO válido encerra a rodada.
7. Qualquer participante pode abrir a rodada seguinte e escolher se mantém ou limpa as frases. A primeira escolha vale para a sala.

### Importar possibilidades

Escolha um arquivo CSV UTF-8 de até 64 KiB, com uma frase por registro e uma coluna. O cabeçalho `frase` ou `possibilidade` é opcional. Use aspas duplas nas frases que contêm vírgula, ponto e vírgula ou quebra de linha, e dobre as aspas internas.

```csv
possibilidade
Alguém vai pedir café
"Vai chover, mas logo passa"
```

A importação informa quantas frases foram adicionadas e quantas duplicatas foram ignoradas. A comparação normaliza Unicode, maiúsculas e espaços. Se algum registro for inválido, corrija o erro informado e envie o arquivo novamente.

### Continuar no computador ou no celular

Na sessão já aberta, use **Usar meu perfil em outro dispositivo** para gerar um código pessoal. Abra o convite no segundo dispositivo, selecione **Recuperar meu perfil** e cole o código pessoal. Ele expira em cinco minutos e só pode ser usado uma vez. Cada dispositivo recebe sua própria credencial para o mesmo perfil e as alterações da cartela são sincronizadas em tempo real.

Guarde o código de recuperação para uso pessoal durante a transferência. Sem acesso a nenhuma sessão autenticada ou código válido, o perfil antigo não pode ser recuperado pelo apelido.

## Arquitetura

- **web/**: Vue 3, TypeScript, Vite, Socket.IO Client, CSS responsivo e manifesto PWA (instalável na tela inicial quando hospedado em HTTPS).
- **server/**: Express, Socket.IO, regras de domínio testáveis e PostgreSQL (pg).
- Persistência: uma linha JSONB por sala, incluindo participantes, rodadas, frases e cartelas. Cada alteração de partida ocorre numa transação `SELECT ... FOR UPDATE` para impedir condições de corrida. O banco guarda apenas os hashes dos segredos. Cada cliente recebe a própria cartela e as contagens públicas do placar. Salas antigas mantêm suas cartelas e interpretam o primeiro jogador como anfitrião e o tamanho ausente como 8, sem migração de esquema.
- A comunicação com o servidor usa o próprio domínio: `/api` e `/socket.io`.

## Limitações conhecidas e próximos incrementos

- PWA instalável não significa bingo offline: o modo multiplayer exige conexão com o servidor.
- Sala aberta por código: quem recebe o link pode participar; não existe convite privado nem moderação. Evite inserir informações sensíveis nas frases.
- Dados da sala expiram após 48 horas sem ações, conforme configurado.
- O estado é persistido no PostgreSQL, mas o indicador de presença está em memória de um único processo. Para hospedar várias instâncias, é necessário adaptar presença e Socket.IO com Redis Adapter, além de considerar autorização e rate limiting.
- Não há validação externa de acontecimentos, proteção anti-spam/rate limiting, moderação, métricas nem testes end-to-end.
- Fontes do Google Fonts são opcionais e usam fallback local. Nenhum código ou dado do jogo é enviado às fontes, mas o navegador pode requisitar arquivos de fonte ao Google; remova o `@import` do CSS para utilização sem fontes externas.
