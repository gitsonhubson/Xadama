# Xadamagoshogi — multiplayer

Jogo de tabuleiro para 2 jogadores, jogado em tempo (quase) real pelo navegador,
hospedado inteiramente no plano gratuito da Vercel.

## Arquivos

- `index.html` — front-end inteiro (lobby, tabuleiro, tudo). Um único arquivo.
- `engine.js` — regras do jogo (puras, sem interface). Usado tanto pelo navegador
  quanto pela API, para garantir que os dois lados concordem sobre o que é um
  lance legal.
- `api/game.js` — a única função serverless da Vercel. É a **única pasta**
  necessária (`api/`) — a própria Vercel exige essa convenção para detectar
  funções serverless; não tem como evitá-la, mas é só isso, uma pasta com um
  arquivo dentro.
- `package.json` — declara a dependência `@vercel/kv`.

## Passo a passo do deploy

1. **Suba os 4 arquivos para um repositório no GitHub**, mantendo o arquivo
   `api/game.js` dentro de uma pasta chamada `api` (no site do GitHub, ao
   criar um arquivo novo, basta digitar `api/game.js` como nome — ele cria a
   pasta sozinho).

2. **Importe o repositório na Vercel** (vercel.com → Add New → Project →
   selecione o repositório). Pode aceitar todas as configurações padrão e
   clicar em Deploy.

3. **Depois do primeiro deploy**, vá até o projeto na Vercel → aba
   **Storage** → **Create Database** → escolha **KV** (Key-Value, gratuito no
   plano Hobby) → dê um nome → **Connect to Project** (conecte ao projeto que
   você acabou de criar). Isso injeta sozinho as variáveis de ambiente que o
   `@vercel/kv` precisa (`KV_REST_API_URL`, `KV_REST_API_TOKEN`, etc).

4. **Faça um redeploy** (aba Deployments → ⋯ → Redeploy) para que a função
   passe a enxergar essas variáveis de ambiente novas.

5. Pronto. Abra a URL do projeto — um jogador clica em **"Criar sala"** e
   manda o código (ou o link, tem botão de copiar) para o outro, que clica em
   **"Entrar com código"**.

## Limites do plano gratuito

- Vercel KV (Hobby) tem uma cota mensal de comandos (leituras/escritas). Cada
  jogador consultando o estado a cada 1,5s consome 1 leitura por consulta —
  suficiente para várias partidas casuais por mês. Se algum dia isso virar um
  gargalo, é só aumentar o intervalo de polling em `index.html`
  (`setInterval(pollState, 1500)`).
- Salas ficam guardadas por 24h sem uso e depois são apagadas sozinhas
  (`ROOM_TTL_SECONDS` em `api/game.js`).

## Sobre as regras implementadas

Ver o botão **"Regras"** dentro do próprio jogo para o resumo. A ideia central:
tabuleiro 8x8 onde o bloco 2x2 do meio vira uma "circunferência" de 4 casas
(N, L, S, O) só acessível pelas casas periféricas vizinhas, com um ciclo
N⇄L⇄S⇄O⇄N (nunca N-S nem L-O direto). Peças se movem uma casa por vez,
alternando entre movimento ortogonal e diagonal a cada lance nas casas normais.
Vitória por controlar as 4 casas centrais (com pelo menos 3 capturas feitas e
sem ameaça imediata do adversário), por insuficiência material do oponente, ou
empate se ambos ficarem com 3 peças ou menos.

Se alguma dessas interpretações não bater com o que você tinha em mente, é só
pedir o ajuste — as regras estão centralizadas em `engine.js`, então mudanças
ali refletem automaticamente tanto no navegador quanto na validação do
servidor.
