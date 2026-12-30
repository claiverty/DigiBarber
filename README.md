# DigiBarber

**Agenda inteligente para barbearias: agendamento online e atendimento pelo WhatsApp.**

O DigiBarber está começando como uma prévia de interface com catálogo, reservas de desenvolvimento e painel de equipe. A meta do produto é reunir a agenda da barbearia em um só lugar, para que o cliente consiga marcar pelo site ou conversar com uma IA no WhatsApp.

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
- Evolution API com sessão de WhatsApp via QR no desenvolvimento local.
- Docker Compose para desenvolvimento local; hospedagem do backend em produção ainda será escolhida.

O levantamento detalhado está em [`REQUISITOS-MVP.md`](./REQUISITOS-MVP.md).

## Rodar a prévia localmente

Requer Node.js 24.12 ou superior. A API local usa `DATABASE_URL`, uma credencial dedicada guardada no `.env` ignorado pelo Git. Ela lê o catálogo e executa funções SQL fechadas para disponibilidade, reservas e painel de equipe; o acesso aos dados de clientes é filtrado no banco pela associação e pelo papel Firebase da pessoa autenticada. A role não tem escrita direta nas tabelas. O valor nunca é passado ao Next.js nem ao navegador. O `.env.example` mostra o formato sem conter a senha real.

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

O formulário local cria reservas de teste no Supabase. A página permite escolher datas até o limite configurado no painel. Proprietário e gerência também podem fechar a barbearia por até 14 dias, com validação de conflitos no banco. Reservas confirmadas recebem um link privado para consulta, remarcação ou cancelamento; pedidos pendentes podem ser consultados ou cancelados pelo link até o horário começar. O token aleatório de 256 bits aparece apenas nesse link; o banco guarda somente seu hash SHA-256. Quem tiver o link consegue gerenciar a reserva, então não o compartilhe. O aceite para confirmação e lembrete pelo WhatsApp é opcional; recusar não impede o agendamento. O formulário conectado explica quais dados salva, o acesso pelo link privado e que nenhuma mensagem sai pelo WhatsApp neste ambiente; use dados fictícios até definirmos o aviso de privacidade para produção. As migrations `20261230090000_demo_reminder_queue.sql` e `20261230100000_demo_booking_notifications.sql` mantêm a fila privada de confirmações e lembretes. A migration `20261230110000_demo_schedule_blocks.sql` permite bloquear períodos. A migration `20261230120000_demo_team_booking_edits.sql` permite editar dados do cliente e reagendar pelo painel; `20261230130000_demo_team_customers.sql` adiciona busca de clientes e histórico filtrados pelo papel da equipe; `20261230140000_demo_team_services.sql` habilita a edição segura do catálogo por proprietário e gerência; `20261230150000_demo_team_staff_and_services.sql` cadastra profissionais e limita os serviços que cada profissional atende; `20261230151000_demo_public_barbers.sql` publica essa associação de forma segura para o catálogo da agenda; `20261230160000_demo_booking_policy.sql` habilita a configuração de antecedência, janela de agendamento e prazos de cancelamento e remarcação; `20261230170000_demo_shop_profile.sql` habilita a edição segura dos dados públicos da barbearia; `20261230180000_demo_public_booking_horizon.sql` fornece ao catálogo público apenas o limite de datas configurado; `20261230190000_demo_shop_closure.sql` permite fechar toda a barbearia em feriados e datas especiais; `20261230200000_demo_service_descriptions.sql` habilita descrições editáveis de serviço no painel e no catálogo público; `20261230210000_demo_team_booking_audit.sql` registra criações, edições e cancelamentos feitos pela equipe sem armazenar dados do cliente; `20261230220000_demo_customer_data_deletion.sql` permite ao proprietário ou à gerência remover permanentemente os dados e horários de um cliente; `20261230230000_demo_customer_retention.sql` permite configurar a limpeza automática de reservas encerradas e dados vinculados; `20261231000000_demo_manual_booking_confirmation.sql` permite exigir aprovação de novos pedidos, mantendo o horário reservado até a decisão da equipe; `20261231010000_optional_whatsapp_booking_consent.sql` separa o agendamento da autorização de mensagens e mantém os envios limitados a quem aceitou.

O worker de envio aceita mensagens transacionais pela Evolution API, com até cinco tentativas escalonadas quando a API responde explicitamente com limite temporário. Falhas com resultado incerto ficam para revisão manual, para evitar reenvio duplicado. O worker fica pausado por padrão (`WHATSAPP_NOTIFICATIONS_ENABLED=false`) e só processa a fila com a instância conectada. Marcar como enviado significa que a Evolution aceitou a solicitação. No Compose, a instância configura um webhook autenticado `MESSAGES_UPDATE`, que guarda o ID e o estado de entrega (aceita, entregue, lida ou falha), sem armazenar o conteúdo da mensagem. O webhook só recebe eventos depois que a instância está conectada.

O webhook usa um segredo exclusivo em `EVOLUTION_WEBHOOK_SECRET`, guardado no `.env` ignorado pelo Git. A API local valida o segredo antes de ler o evento; os estados repetidos ou atrasados não regridem a entrega já registrada.

## Provedor de IA da barbearia

No painel `/equipe/`, somente o proprietário escolhe o provedor e o modelo da própria barbearia. Estão disponíveis OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, xAI, Mistral, Groq e APIs compatíveis com OpenAI. A chave fica cifrada com AES-256-GCM no backend; `AI_CREDENTIAL_ENCRYPTION_KEY` deve ser um segredo hexadecimal de 64 caracteres, exclusivo e persistente no ambiente do backend. A migration `20261231060000_barbershop_ai_provider_settings.sql` guarda as configurações por `barbershop_id`, sem liberar leitura direta da tabela. O botão de teste consulta o endpoint de modelos e não gera uma resposta paga. No simulador, as regras locais conduzem as escolhas de serviço, profissional, data e horário; quando há chave salva, o modelo responde às perguntas que não forem reconhecidas. A conversa continua sem criar reservas ou enviar WhatsApp, e a interface informa quando o texto será enviado ao provedor.

O painel da equipe fica em `http://localhost:3002/equipe/`. A equipe pode criar e editar reservas, ver agenda por dia e semana, bloquear períodos, cancelar horários, ajustar expedientes e consultar clientes com seu histórico de horários. Proprietário e gerência podem editar nome, localização, endereço, telefone e instruções públicas da barbearia; a página de agendamento apresenta esses dados. Também podem criar, editar e desativar profissionais, associar serviços a cada profissional e conceder acesso ao painel por e-mail Google verificado; desativar alguém oculta novos horários e suspende o acesso sem apagar reservas existentes. Podem criar, editar e desativar serviços e escrever uma descrição de até 280 caracteres que aparece para o cliente no catálogo; desativar um serviço o tira do catálogo e mantém as reservas existentes. Também podem configurar antecedência mínima, horizonte de agendamento e prazos para o cliente cancelar ou remarcar. A retenção de dados pode ser definida entre 1 e 3650 dias e fica desativada até alguém escolher um prazo; quando ativada, a API limpa reservas encerradas e dados vinculados a cada hora. Proprietário e gerência veem a equipe inteira; cada profissional vê apenas os clientes vinculados às próprias reservas. O proprietário e a gerência também veem as últimas 30 criações, edições e cancelamentos da equipe, com o autor e o horário, sem nome ou telefone do cliente. Proprietário e gerência podem baixar em JSON o resumo de um cliente, incluindo até 100 horários e uma indicação se o histórico completo não coube no arquivo, ou remover permanentemente os dados e horários do cliente após confirmar o telefone. A exclusão remove os registros de reserva e links de gestão e cancela filas pendentes; mensagens já enviadas não podem ser recolhidas. Ao salvar uma reserva, o painel consulta disponibilidade no backend; o banco valida conflitos, expediente, bloqueios, associação entre profissional e serviço e janela de agendamento novamente. O código privado de gestão aparece uma vez ao criar uma reserva manual para a equipe compartilhar com o cliente. No painel do WhatsApp, o proprietário pode abrir uma prévia fictícia da confirmação e do lembrete; isso não envia mensagens. O frontend usa apenas a configuração pública do app Firebase em `frontend/.env.local`; o backend valida o token Firebase com o Admin SDK e Application Default Credentials. Defina `FIREBASE_PROJECT_ID` e `TEAM_OWNER_EMAIL` no `.env` do backend. A primeira sessão Google verificada com esse e-mail cria a associação de proprietário. As migrations de acesso e agenda precisam estar aplicadas pelo Supabase antes de entrar.

## Ambiente local com Docker

O Compose inicia o Next.js e uma API local. A API recebe `DATABASE_URL`; o contêiner do frontend recebe apenas a URL pública da API. Os dois serviços publicam portas somente em `127.0.0.1`. Não há um banco PostgreSQL local duplicado.

```bash
cp .env.example .env
docker compose up --build
```

Abra `http://localhost:3000`. A API fica em `http://127.0.0.1:3004`; para parar os serviços, use `docker compose down`.

## Evolution API local

O Compose também prepara a Evolution API v2.4.0, com PostgreSQL e Redis separados do Supabase. A API e o Manager só aceitam conexões locais em `127.0.0.1:8080`; o banco e o Redis ficam em uma rede Docker interna. O container guarda a configuração da instância e a sessão do WhatsApp, mas não arquiva mensagens, contatos nem conversas.

O painel `/equipe/` mostra a conexão no cartão “WhatsApp pela Evolution API”. Só a conta proprietária pode gerar o QR. No celular, use WhatsApp → Dispositivos conectados → Conectar dispositivo. A tela não envia mensagens de teste.

A versão v2.4.0 exige ativação antes de liberar as rotas. Se `EVOLUTION_OPERATOR_EMAIL` já estiver registrado na Evolution Foundation, o serviço tenta ativar a instância ao iniciar; caso contrário, abra `http://127.0.0.1:8080/manager/login`, use `EVOLUTION_API_KEY` do `.env` como chave global e conclua o registro. Depois, atualize a página da equipe e gere o QR. As chaves ficam no `.env`, ignorado pelo Git. O QR é temporário e só aparece para a sessão autenticada do proprietário.

Este projeto usa a integração `WHATSAPP-BAILEYS` da Evolution API. Ela vincula uma sessão do WhatsApp Web por QR e tem limitações diferentes da WhatsApp Business Cloud API. Para produção, ainda será necessário escolher a hospedagem, planejar disponibilidade contínua e revisar os termos e requisitos aplicáveis ao número conectado.

Ativar a Evolution e preparar o QR não habilita disparos. Depois que o número comercial do piloto estiver conectado e os envios forem autorizados, defina `WHATSAPP_NOTIFICATIONS_ENABLED=true` no ambiente da API. O painel mostra falhas e oferece reenvio manual ao proprietário; confira se uma mensagem de resultado incerto já chegou antes de repetir.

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
- [x] Painel de equipe com login Firebase, agenda diária e semanal, reservas manuais, edição e reagendamento, bloqueios, cancelamento e edição de expediente.
- [x] Evolution API local ativa e integrada ao painel; o pareamento do número comercial fica para o piloto.
- [x] Agendamento persistente de lembrete no banco, ligado à reserva e cancelado ou reagendado junto com ela.
- [x] Fila durável de confirmações e lembretes, envio pela Evolution, retentativas seguras e reenvio manual por proprietário.
- [x] Webhook autenticado atualiza o estado de entrega da Evolution sem guardar o conteúdo das mensagens.
- [x] Busca de clientes e histórico de horários limitado pelo papel da equipe.
- [x] Proprietário e gerência podem criar, editar e desativar serviços do catálogo.
- [x] Proprietário e gerência podem gerenciar profissionais, definir os serviços que cada um atende e habilitar acesso ao painel por e-mail Google verificado.
- [x] Proprietário e gerência podem descrever serviços para o cliente no catálogo de agendamento.
- [x] Proprietário e gerência consultam a trilha recente de criações, edições e cancelamentos feitos pela equipe.
- [x] Proprietário e gerência podem baixar o resumo dos dados de um cliente, com indicação de histórico incompleto.
- [x] Proprietário e gerência podem remover permanentemente os dados e horários de um cliente com confirmação adicional.
- [x] Proprietário e gerência podem definir uma retenção automática; a limpeza permanece desativada por padrão.
- [x] Cliente vê um aviso contextual sobre os dados da reserva, o link privado e o envio de mensagens no ambiente de desenvolvimento.
- [x] Cliente pode recusar confirmação e lembretes pelo WhatsApp sem perder a opção de agendar.
- [x] Cliente pode conceder ou retirar o aceite de WhatsApp pelo link privado da reserva; a fila é atualizada no banco.
- [x] A agenda da equipe mostra se cada reserva ativa autorizou mensagens de WhatsApp.
- [x] Simulador conversacional consulta catálogo e disponibilidade, mantém as regras de agendamento e usa o provedor escolhido quando a barbearia salva uma chave.
- [x] Proprietário pode escolher provedor e modelo de IA por barbearia, guardar a chave cifrada e testar o acesso à lista de modelos.
- [x] O painel administrativo tem navegação lateral recolhível, áreas separadas e itens limitados pelo papel de cada pessoa.
- [x] Proprietário e gerência podem exigir confirmação manual dos novos pedidos; o modo automático continua como padrão.
- [x] Proprietário e gerência podem configurar antecedência mínima, horizonte de agendamento e prazos de cancelamento e remarcação.
- [x] Proprietário e gerência podem editar os dados públicos da barbearia exibidos no agendamento.
- [x] Cliente pode escolher qualquer data dentro da janela de agendamento configurada.
- [x] Proprietário e gerência podem fechar a barbearia inteira em feriados e datas especiais.
- [ ] Conectar o número comercial do piloto e liberar os envios automáticos.

## Licença

Ainda não foi definida uma licença para reutilização do código.
