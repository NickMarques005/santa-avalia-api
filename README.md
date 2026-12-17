# Santa Avalia API

> API REST e servidor de tempo real do Santa Avalia, a plataforma de avaliação de eventos acadêmicos.

![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![Testes](https://img.shields.io/badge/testes-Vitest-6E9F18?logo=vitest&logoColor=white)
![Licença](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-lightgrey)

Este repositório é o back-end do Santa Avalia. Ele atende o [app principal](https://github.com/NickMarques005/santa-avalia) e o [app de autenticação](https://github.com/NickMarques005/santa-avalia-auth).

## Sumário

- [Contexto](#contexto)
- [Funcionalidades](#funcionalidades)
- [Tecnologias](#tecnologias)
- [Pré-requisitos](#pré-requisitos)
- [Instalação](#instalação)
- [Uso](#uso)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Contribuição](#contribuição)
- [Licença](#licença)

## Contexto

O Santa Avalia organiza o ciclo inteiro de um evento acadêmico: criação, distribuição dos projetos entre avaliadores, avaliação por formulários, consolidação das notas, premiação e relatórios. A visão geral do produto está no [README do app principal](https://github.com/NickMarques005/santa-avalia#contexto).

A API concentra as regras de negócio desse ciclo: permissões por papel, ciclo de vida dos eventos, cálculo e consolidação das notas, premiação e geração de relatórios.

## Funcionalidades

- **REST em `/api`**, organizada por domínio: eventos, projetos, formulários, avaliações, apresentações, premiação, relatórios, notificações, administração e área pública.
- **Autenticação** via Firebase, com sessão em cookie compartilhada entre os apps e controle das sessões por dispositivo.
- **Tempo real:** Socket.IO (com adapter Redis) para o acompanhamento ao vivo e servidor Yjs para a edição colaborativa de formulários.
- **Jobs em segundo plano** com BullMQ: limpezas, expiração da lixeira, métricas do painel do admin e marcos dos eventos.
- **Arquivos** no Cloudflare R2, com URLs assinadas e antivírus ClamAV opcional.
- **Relatórios** em PDF, XLSX e Word.
- **E-mails transacionais** via Brevo.
- **Rate limiting** nas rotas sensíveis.

## Tecnologias

- **Node.js 22** + **TypeScript** + **Express 5**
- **MongoDB** (Mongoose) com replica set, e **Redis** (ioredis)
- **Socket.IO**, **Yjs** e **BullMQ**
- **Firebase Admin**, **Cloudflare R2** (SDK S3), **Brevo**
- **Zod** e **express-validator** (validação)
- **Vitest** (testes)

## Pré-requisitos

- [Node.js](https://nodejs.org/) **22** ou superior e npm
- [Docker](https://www.docker.com/) + Docker Compose (MongoDB e Redis locais)
- Credenciais do Firebase, do Cloudflare R2 (com um bucket `-dev`) e do ImageKit

## Instalação

```bash
git clone https://github.com/NickMarques005/santa-avalia-api.git
cd santa-avalia-api
npm install
cp .env.example .env
```

Preencha o `.env`: cada variável está explicada no [`.env.example`](.env.example). Depois crie o `.env.development`, que **sobrescreve** o `.env` fora de produção e aponta para os bancos locais:

```dotenv
MONGO_URI=mongodb://localhost:27017/santa_avalia_dev?directConnection=true
REDIS_URL=redis://localhost:6379
REDIS_MAX_MEMORY_MB=0
R2_BUCKET_NAME=<seu-bucket>-dev
R2_ACCESS_KEY_ID=<chave do bucket de dev>
R2_SECRET_ACCESS_KEY=<segredo do bucket de dev>
MAIL_DEV_ALLOWLIST=seu-email@exemplo.com
```

> **Trava de segurança:** fora de produção, a API se recusa a subir se o MongoDB ou o Redis não forem locais, ou se o bucket não terminar em `-dev`. Limpezas que apagam contas no Firebase rodam sempre em dry-run, e e-mails só saem para os endereços do `MAIL_DEV_ALLOWLIST`.

Para rodar com HTTPS e com os apps de front, veja o [guia do ambiente local completo](https://github.com/NickMarques005/santa-avalia/blob/new-develop/docs/instalacao.md) (hosts, certificados e os três repositórios).

## Uso

Suba os bancos e a API:

```bash
docker compose up -d mongo redis
npm run dev
```

Confira se está no ar:

```bash
curl https://api.santa-avalia.test:5000/
# Servidor Santa Avalia rodando...
```

Sem os certificados em `../../certs`, a API sobe em HTTP: `http://localhost:5000/`.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | API com recarga automática (nodemon) |
| `npm run build` | Compila o TypeScript para `dist/` |
| `npm start` | Roda o build compilado |
| `npm test` | Roda a suíte de testes (Vitest) |
| `npm run test:watch` | Testes em modo observação |
| `npm run test:coverage` | Testes com relatório de cobertura |
| `npm run lint` | ESLint, incluindo as regras de camadas |

Para testar a imagem de produção com MongoDB e Redis locais:

```bash
docker compose up --build
```

## Estrutura de pastas

```text
src/
├── domains/       # Um módulo por domínio (events, forms, evaluations, awards, reports...)
│   └── <domínio>/
│       ├── routes/ controllers/ services/ repositories/
│       └── models/ dtos/ validations/ helpers/ types/
├── resources/     # Infraestrutura: banco, Redis, filas, socket, Yjs, e-mail, storage
├── routes/        # Registro das rotas de todos os domínios em /api
├── middlewares/   # Autenticação, permissões, rate limit e tratamento de erros
├── config/        # Leitura e validação das variáveis de ambiente
└── server.ts      # Entrada: HTTP(S), Socket.IO, Yjs e workers
```

Dentro de um domínio, o fluxo é **rota → controller → service → repository → model**. O ESLint barra imports que pulam camadas.

## Contribuição

O projeto é mantido por uma equipe fechada e **não aceita contribuições externas** no momento. O fluxo interno (branches, commits e checagens) está no [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

© 2025–2026 Nicolas Marques. **Todos os direitos reservados.** O código está visível para consulta, mas usar, copiar, modificar ou redistribuir exige autorização por escrito. Veja [LICENSE](LICENSE).
