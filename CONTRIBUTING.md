# Contribuindo com a Santa Avalia API

O Santa Avalia é mantido por uma equipe fechada e **não aceita contribuições externas** no momento.

O guia completo (branches, deploy, commits, padrões de código e segredos) é o mesmo para os três repositórios e fica no app principal: **[CONTRIBUTING.md do santa-avalia](https://github.com/NickMarques005/santa-avalia/blob/new-develop/CONTRIBUTING.md)**.

## Resumo para a API

- **Branch de produção:** `main`. Cada push publica no Railway (Dockerfile). O dia a dia acontece no `new-develop`, que entra no `main` por fast-forward depois de validado.
- **Mudanças que atravessam repositórios:** suba a API **antes** do front.
- **Antes de enviar:** `npm run lint`, `npm run build` e `npm test`, todos passando.
- **Camadas:** rota → controller → service → repository → model. O ESLint barra imports que pulam camadas.
- **Variáveis novas** entram no [`.env.example`](.env.example), com um comentário explicando o uso.
- **Migrações de dados** rodam primeiro em simulação (`--dry`) e só depois de verdade.
