# DigiBarber

**Agenda inteligente para barbearias: agendamento online e atendimento pelo WhatsApp.**

O DigiBarber está começando como uma prévia de interface. A meta do produto é reunir a agenda da barbearia em um só lugar, para que o cliente consiga marcar pelo site ou conversar com uma IA no WhatsApp.

## Prévia publicada

O GitHub Pages publica uma demonstração estática com dados de exemplo. No desenvolvimento local, `/demo` consulta catálogo e disponibilidade no Supabase e grava reservas de teste por uma API acessível somente em localhost. Nome e telefone ficam no banco de desenvolvimento; nenhuma mensagem de WhatsApp é enviada.

## Escopo do produto

- Página pública de agendamento por barbearia.
- Serviços, equipe, expediente, folgas e bloqueios de agenda.
- Painel para gerenciar horários e clientes.
- IA no WhatsApp para responder dúvidas, consultar disponibilidade e conduzir reservas.
- Confirmação imediata e lembrete pelo WhatsApp uma hora antes.
- A mesma agenda para o site, WhatsApp e painel.

## Tecnologias previstas

- Next.js, React e TypeScript.
- Supabase PostgreSQL para o banco de desenvolvimento.
- API Node.js e TypeScript para as regras de negócio futuras.
- Firebase Authentication para os usuários da equipe.
- Conectores de IA reaproveitados do DigiBusca.
- API oficial do WhatsApp Business Cloud.
- Docker Compose para desenvolvimento local; hospedagem do backend em produção ainda será escolhida.

O levantamento detalhado está em [`REQUISITOS-MVP.md`](./REQUISITOS-MVP.md).

## Rodar a prévia localmente

Requer Node.js 24.12 ou superior. A API local usa `DATABASE_URL`, uma credencial dedicada guardada no `.env` ignorado pelo Git. Ela pode ler somente o catálogo e executar duas funções SQL fechadas para consultar horários e criar reservas; não pode ler dados de clientes nem escrever diretamente em tabelas. O valor nunca é passado ao Next.js nem ao navegador. O `.env.example` mostra o formato sem conter a senha real.

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env.local
npm --prefix frontend ci
npm --prefix backend ci
```

Rode cada serviço em um terminal:

```bash
npm --prefix backend run dev
npm --prefix frontend run dev -- --port 3002
```

Abra `http://localhost:3002`. A API exige a senha da role local no `DATABASE_URL`; use a mesma senha configurada no Supabase. Não copie essa senha para `frontend/.env.local`.

O formulário local cria reservas de teste no Supabase. Use dados fictícios enquanto a política de retenção e o autoatendimento de cancelamento ainda não foram implementados. O envio pelo WhatsApp permanece desligado.

## Ambiente local com Docker

O Compose inicia o Next.js e uma API local. A API recebe `DATABASE_URL`; o contêiner do frontend recebe apenas a URL pública da API. Os dois serviços publicam portas somente em `127.0.0.1`. Não há um banco PostgreSQL local duplicado.

```bash
cp .env.example .env
docker compose up --build
```

Abra `http://localhost:3000`. A API fica em `http://127.0.0.1:3004`; para parar os serviços, use `docker compose down`.

As migrations em `supabase/migrations/` criam o catálogo, as reservas de teste e a role restrita. A senha da role não fica em migration: defina uma senha forte no SQL Editor do Supabase e guarde a mesma apenas em `DATABASE_URL` dentro do `.env`.

## Deploy

Cada push na branch `main` gera o site estático a partir de `frontend/` e publica a prévia no GitHub Pages. Esse deploy não hospeda a API nem configura reservas ou webhooks do WhatsApp; a demonstração publicada usa o catálogo de exemplo embutido. A senha do banco não entra no build público.

## Status

- [x] Identidade e prévia responsiva.
- [x] Fluxo demonstrativo de agendamento.
- [x] Requisitos do MVP.
- [x] Publicação automática da prévia pelo GitHub Actions.
- [x] Banco Supabase de desenvolvimento com RLS e role Postgres de privilégios limitados.
- [x] API local de catálogo e disponibilidade, sem credenciais no navegador.
- [x] Reservas de teste persistidas no Supabase com proteção contra horários sobrepostos.
- [ ] Autenticação da equipe.
- [ ] Cadastro de equipe, expediente configurável e painel de agenda.
- [ ] Consulta, remarcação e cancelamento de reservas por token.
- [ ] Integração oficial e onboarding dos números do WhatsApp.
- [ ] Lembretes persistentes de uma hora antes.

## Licença

Ainda não foi definida uma licença para reutilização do código.
