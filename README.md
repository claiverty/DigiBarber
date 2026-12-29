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

Requer Node.js 24.12 ou superior. A API local usa `DATABASE_URL`, uma credencial dedicada guardada no `.env` ignorado pelo Git. Ela pode ler somente o catálogo e executar funções SQL fechadas para consultar horários, criar reservas e gerenciar uma reserva pelo token; não pode ler dados de clientes nem escrever diretamente em tabelas. O valor nunca é passado ao Next.js nem ao navegador. O `.env.example` mostra o formato sem conter a senha real.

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

O formulário local cria reservas de teste no Supabase. Cada reserva conectada recebe um link privado para consulta, remarcação ou cancelamento até o horário começar. O token aleatório de 256 bits aparece apenas nesse link; o banco guarda somente seu hash SHA-256. Quem tiver o link consegue gerenciar a reserva, então não o compartilhe. Use dados fictícios até definirmos retenção e privacidade para o produto. O envio pelo WhatsApp permanece desligado. A migration `20261230090000_demo_reminder_queue.sql` agenda no banco um lembrete para uma hora antes e atualiza ou cancela esse agendamento quando a reserva muda; ela ainda não envia mensagens.

O painel da equipe fica em `http://localhost:3002/equipe/`. O frontend usa apenas a configuração pública do app Firebase em `frontend/.env.local`; o backend valida o token Firebase com o Admin SDK e Application Default Credentials. Defina `FIREBASE_PROJECT_ID` e `TEAM_OWNER_EMAIL` no `.env` do backend. A primeira sessão Google verificada com esse e-mail cria a associação de proprietário. A migration `20261229200000_team_access_and_schedule.sql` cria as funções e tabelas privadas de equipe; aplique as migrations pelo Supabase antes de tentar entrar.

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
- [x] Consulta, remarcação e cancelamento por link privado de acesso.
- [x] Escolha de profissional e disponibilidade individual, usando expediente inicial cadastrado no Supabase.
- [x] Painel de equipe com login Firebase, agenda diária, cancelamento e edição de expediente.
- [ ] Integração oficial e onboarding dos números do WhatsApp.
- [x] Agendamento persistente de lembrete no banco, ligado à reserva e cancelado ou reagendado junto com ela.
- [ ] Envio e retentativas de lembrete pelo WhatsApp, após configurar a integração oficial.

## Licença

Ainda não foi definida uma licença para reutilização do código.
