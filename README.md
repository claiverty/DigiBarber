# DigiBarber

**Agenda inteligente para barbearias: agendamento online e atendimento pelo WhatsApp.**

O DigiBarber está começando como uma prévia de interface. A meta do produto é reunir a agenda da barbearia em um só lugar, para que o cliente consiga marcar pelo site ou conversar com uma IA no WhatsApp.

## Prévia publicada

O GitHub Pages publica a interface demonstrativa do projeto. No desenvolvimento local, `/demo` lê o catálogo fictício de serviços do Supabase. A reserva continua simulada: nenhum dado pessoal é gravado e nenhuma mensagem é enviada. O site público usa os dados de exemplo incluídos na interface.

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

Requer Node.js 24.12 ou superior. Copie o exemplo e substitua os placeholders pela URL do projeto e pela chave publicável em Supabase → Project Settings → API Keys. A chave publicável só tem leitura nas tabelas demonstrativas por causa das políticas RLS.

```bash
cp .env.example frontend/.env.local
npm --prefix frontend ci
npm --prefix frontend run dev
```

Abra `http://localhost:3000`.

## Ambiente local com Docker

O Compose inicia somente o Next.js em modo de desenvolvimento. Os dados de catálogo vêm do projeto de desenvolvimento no Supabase; não há um banco PostgreSQL local duplicado. Configure o `.env` com a URL e a chave publicável antes de iniciar.

```bash
cp .env.example .env
docker compose up --build
```

Abra `http://localhost:3000`. Para parar o serviço, use `docker compose down`.

## Deploy

Cada push na branch `main` gera o site estático a partir de `frontend/` e publica a prévia no GitHub Pages. Esse deploy não hospeda o backend nem configura reservas ou webhooks do WhatsApp; a demonstração publicada usa o catálogo de exemplo embutido.

## Status

- [x] Identidade e prévia responsiva.
- [x] Fluxo demonstrativo de agendamento.
- [x] Requisitos do MVP.
- [x] Publicação automática da prévia pelo GitHub Actions.
- [x] Banco Supabase de desenvolvimento com RLS e catálogo de exemplo somente para leitura.
- [x] Demonstração local conectada ao catálogo do Supabase.
- [ ] Autenticação da equipe.
- [ ] Agenda persistente e proteção contra horários duplicados.
- [ ] Integração oficial e onboarding dos números do WhatsApp.
- [ ] Lembretes persistentes de uma hora antes.

## Licença

Ainda não foi definida uma licença para reutilização do código.
