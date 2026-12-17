# Especificação funcional — Bingo de Possibilidades

**Versão:** 2

**Público:** amigos participando de uma sala pela internet.  
**Plataforma:** site responsivo/PWA instalável, sem contas. O multiplayer exige internet.

## Regras da sala e da rodada

- A sala usa um código aleatório, como `MANGA-ABC123`. O limite padrão é de 10 salas ativas e o prazo padrão de inatividade é de 48 horas. Ambos são configuráveis.
- No lobby, qualquer participante pode adicionar frases ou importar um CSV. Apenas o autor pode excluir suas frases.
- Somente o criador escolhe o tamanho da cartela, prepara e inicia a partida. O servidor confere a identidade autenticada em cada ação. O tamanho é compartilhado, fica fixo durante a rodada e pode ser alterado no lobby seguinte.
- A cartela padrão tem 8 possibilidades (3 linhas × 3 colunas). A opção maior tem 14 (5 linhas × 3 colunas). O centro é livre nos dois formatos.
- Para preparar, a sala precisa ter ao menos o total de frases exigido pela cartela. Com a quantidade exata, o servidor monta as cartelas automaticamente. Com mais frases, cada jogador escolhe exatamente o total exigido no modo manual (padrão para salas novas e antigas). No modo sorteado, o servidor sorteia as frases independentemente para cada jogador, sem repetição dentro da cartela, e bloqueia a escolha manual. Somente o anfitrião altera o modo no lobby. A confirmação individual vale nos dois modos.
- A preparação congela a lista da rodada. Participantes que entram depois aguardam a próxima. A partida só começa quando todos da rodada têm cartela e confirmam que estão prontos.
- Durante a preparação, outra pessoa pode retirar daquela rodada um participante ainda não confirmado e offline pelo tempo de tolerância (60 segundos por padrão).
- A cartela é embaralhada por jogador. Para validar BINGO, o servidor exige que todas as possibilidades estejam preenchidas e marcadas. O primeiro BINGO válido encerra a rodada.
- O placar mostra as marcas sobre o total, sem contar o centro livre. Marcações e desmarcações são publicadas pelo Socket.IO. Cada jogador recebe apenas a própria cartela.
- Após a vitória, qualquer participante pode decidir se a próxima rodada mantém ou limpa as frases.

## Importação em lote

O servidor aceita CSV UTF-8 de até 64 KiB, com uma coluna e cabeçalho opcional `frase` ou `possibilidade`. Aceita BOM, registros entre aspas, aspas duplicadas e quebras de linha dentro de aspas. Registros vazios são ignorados. Frases têm até 90 caracteres após normalização. Duplicatas existentes e internas ao arquivo são ignoradas pela comparação Unicode NFC, sem diferença de caixa ou espaçamento. Um CSV inválido cancela o lote. Respostas informam o registro inválido quando aplicável ou os totais importado e ignorado.

## Acesso em mais de um dispositivo

Uma sessão autenticada pode gerar um código de recuperação aleatório de 256 bits, vinculado a um perfil e à sua sala. O segredo expira em cinco minutos, substitui qualquer código anterior do perfil e é consumido uma única vez sob bloqueio da sala no PostgreSQL. O resgate concede outra credencial para o mesmo jogador, preservando cartela, marcações e permissões. Os dispositivos permanecem conectados e recebem o estado atualizado pelo Socket.IO. O banco armazena hashes. Códigos, tokens e hashes ficam fora dos estados difundidos e dos convites.

## Compatibilidade

Salas anteriores preservam credenciais, frases, cartelas e rodada. Sem os campos novos, o primeiro jogador é interpretado como criador e o tamanho como 8. A mesma tabela JSONB atende as duas versões sem migração.

## Estados da sala

`lobby → preparing → playing → finished → lobby`

- `lobby`: cadastrar e remover frases, receber jogadores e iniciar preparação.
- `preparing`: selecionar cartela, confirmar pronto e aguardar unanimidade.
- `playing`: marcar quadrados, anunciar bingo e registrar vencedor.
- `finished`: notificar todos e escolher se mantém ou limpa as frases.

## Testes de aceitação prioritários

1. Importar texto acentuado e ignorar duplicatas. Rejeitar um lote inválido sem inserir frases.
2. Impedir alteração de tamanho, preparação ou início por quem não é anfitrião.
3. Exigir o mínimo e a seleção correspondentes ao tamanho. Garantir centro livre, permitir mudar o tamanho entre rodadas e validar BINGO com todas as marcas.
4. Exigir prontidão de todos os participantes da rodada.
5. Recuperar o mesmo jogador com credenciais distintas. Rejeitar segredo expirado, substituído ou reutilizado.
6. Atualizar a contagem ao marcar e desmarcar, preservando a privacidade das cartelas e dos segredos.
7. Usar os padrões corretos quando uma sala anterior é carregada.
8. Impedir a retirada de jogador online ou pronto e manter ou limpar frases na próxima rodada.

## Infraestrutura e observações

Frontend Vue 3 + TypeScript; API Express + Socket.IO; PostgreSQL. A persistência da versão inicial usa JSONB por sala e transações com bloqueio de linha para preservar a consistência. Para uso público e em larga escala, são melhorias recomendadas: limite de requisições, moderação, gestão de retenção de dados, observabilidade e adaptador distribuído do Socket.IO.
