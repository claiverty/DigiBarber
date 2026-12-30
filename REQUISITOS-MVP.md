# DigiBarber — requisitos e arquitetura inicial

**Data:** 29/12/2026

**Status:** MVP em implementação; catálogo, perfil público da barbearia, gestão de profissionais e serviços, regras de agenda, reservas, autoatendimento, aprovação manual opcional, agenda diária/semanal, bloqueios, gestão e histórico de clientes com escopo por papel, privacidade configurável e fila durável de confirmações/lembretes estão implementados. O dispatcher fica pausado até o número comercial do piloto ser conectado.

**Escopo:** MVP de agenda online e atendimento por WhatsApp para barbearias.

## Objetivo

Permitir que uma barbearia configure serviços, barbeiros e horários e que seus clientes marquem, consultem, remarquem ou cancelem horários pelo site ou pelo WhatsApp. Os dois canais devem consultar e atualizar a mesma agenda.

O sistema nasce como SaaS multiempresa: cada barbearia tem seus próprios dados, usuários, agenda, clientes, configurações de IA e conexão de WhatsApp.

## Requisitos funcionais do MVP

### Conta e configuração da barbearia

- Criar uma barbearia com nome, endereço, telefone, fuso horário e identificador público para o link de agendamento.
- Permitir que proprietário e gerência atualizem os dados públicos da barbearia usados no agendamento.
- Cadastrar serviços com nome, duração, preço e disponibilidade.
- Cadastrar barbeiros e associar cada um aos serviços que realiza.
- Permitir que proprietário e gerência criem, editem e desativem profissionais sem apagar reservas existentes.
- Permitir acesso do profissional ao painel por uma conta Google verificada associada ao e-mail cadastrado.
- Permitir que proprietário e gerência baixem um resumo dos dados de um cliente, respeitando a limitação do histórico exibido no painel.
- Exibir no agendamento o que está incluído em cada serviço, com descrição editável pela gerência.
- Configurar expediente, intervalos, folgas, feriados, antecedência mínima e limites de cancelamento/remarcação.
- Permitir que proprietário e gerência definam antecedência mínima, quantos dias no futuro a agenda aceita reservas e até quando clientes podem cancelar ou remarcar.
- Convidar usuários e definir papéis de proprietário, gerente e barbeiro.
- Permitir que a barbearia pause a IA e continue atendendo manualmente.

### Agendamento pelo site

- Abrir uma página pública por barbearia, sem exigir conta do cliente.
- Permitir escolher serviço, barbeiro opcional, data e horário realmente disponíveis.
- Coletar nome e telefone do cliente e mostrar um resumo para confirmação.
- Oferecer consentimento opcional para receber confirmação e lembrete pelo WhatsApp; a recusa não bloqueia a reserva.
- Criar, consultar, remarcar e cancelar agendamentos por links de acesso com token curto e difícil de adivinhar.
- Mostrar confirmação clara, localização e instruções da barbearia.

### Agendamento pelo WhatsApp com IA

- Responder perguntas sobre serviços, preços, duração, endereço e expediente usando os dados configurados pela barbearia.
- Perguntar o que falta para marcar: serviço, barbeiro (se desejado), data/horário, nome e telefone.
- Consultar horários por uma função do backend e apresentar opções existentes.
- Pedir confirmação explícita antes de criar ou alterar uma reserva.
- Enviar confirmação após a reserva e programar um lembrete pelo WhatsApp para 1 hora antes do horário.
- Permitir consultar, remarcar e cancelar agendamentos com verificação suficiente da identidade do cliente.
- Oferecer transferência clara para uma pessoa e interromper a automação quando a conversa for assumida manualmente.
- Registrar mensagens e estados da conversa por barbearia, sem misturar clientes entre empresas.
- Se o agendamento for remarcado, atualizar o lembrete; se for cancelado, impedir o envio pendente. Se a reserva acontecer com menos de uma hora de antecedência, enviar apenas a confirmação imediata.

### Painel da barbearia

- Ver agenda por dia e semana.
- Criar, editar, confirmar e cancelar reservas manualmente.
- Bloquear períodos para folga, atraso, reunião ou manutenção; proprietário e gerência podem fechar a barbearia inteira por até 14 dias para feriados e datas especiais.
- Criar, editar e desativar serviços do catálogo, preservando reservas feitas.
- Gerenciar profissionais e selecionar quais serviços cada um pode atender; filtrar a disponibilidade e validar essa regra no banco ao salvar a reserva.
- Configurar a antecedência mínima, o horizonte de agendamento e os prazos de autoatendimento para cancelar e remarcar.
- Editar o nome, a localização, o endereço, o telefone e as instruções públicas que aparecem na página de agendamento.
- Buscar clientes por nome ou telefone e ver histórico de reservas dentro do escopo permitido para cada papel.
- Acompanhar o estado da conexão do WhatsApp e ativar/desativar a IA.
- Ver avisos de falha no envio e permitir reenvio manual.

## Regras importantes de agenda

- PostgreSQL é a fonte oficial de disponibilidade e agendamentos; site, WhatsApp e painel usam o mesmo backend.
- A duração do serviço e o expediente do barbeiro determinam os horários oferecidos.
- A criação da reserva ocorre em transação no banco. Uma corrida entre dois clientes não pode confirmar o mesmo barbeiro no mesmo período.
- A IA não inventa nem decide horários, preço ou duração. Ela pede dados e chama funções tipadas do backend; o backend valida e grava.
- Horários são armazenados com fuso e exibidos no fuso da barbearia. O padrão inicial é `America/Sao_Paulo`.
- Por padrão, a reserva é confirmada automaticamente quando o horário ainda está livre. Proprietário e gerência podem exigir aprovação manual; pedidos pendentes ocupam o horário até confirmação ou cancelamento.

## Fora do primeiro MVP

- Cobrança, sinal ou pagamento dentro da reserva.
- Sincronização bidirecional com Google Calendar.
- Aplicativos nativos para iOS e Android.
- Campanhas em massa, prospecção ou mensagens de marketing.
- Franquias, múltiplas unidades na mesma conta e domínio personalizado.

Google Calendar pode entrar depois como espelho opcional. Não será a fonte da verdade, porque a disponibilidade precisa ser idêntica nos dois canais e protegida contra reservas simultâneas.

## Stack recomendada

| Camada | Escolha proposta | Motivo |
| --- | --- | --- |
| Interface | Next.js, React e TypeScript | Mesma linguagem e base já usadas no DigiBusca. |
| API e regras | Node.js e TypeScript | Reaproveita organização de rotas, validações e serviços do DigiBusca. |
| Banco de desenvolvimento | Supabase PostgreSQL | Mantém PostgreSQL gerenciado; políticas RLS controlam o acesso ao catálogo demonstrativo. |
| API de desenvolvimento | API Node local com `pg` | A API lê o catálogo e pode executar somente funções SQL fechadas para disponibilidade e reserva; não tem escrita direta e o navegador nunca recebe a senha do banco. |
| Login da equipe | Firebase Authentication | Reaproveita a tecnologia existente; idealmente em projeto Firebase separado do DigiBusca. |
| IA | Adaptador e provedores já usados no DigiBusca | Não precisamos criar um novo motor de IA; precisamos adicionar ferramentas de agenda e regras determinísticas. |
| WhatsApp | Evolution API v2 com `WHATSAPP-BAILEYS` no desenvolvimento local | Vincular o WhatsApp do piloto por QR e integrar envio e recebimento com o backend. |
| Interface visual | Tailwind CSS, se mantivermos a base atual | Reaproveita o fluxo de desenvolvimento do DigiBusca. |
| Implantação | Em aberto | Escolher a hospedagem de produção após comparar custo, capacidade, backups e operação. O Compose atual é somente para desenvolvimento local. |
| Tarefas em segundo plano | Fila durável baseada em PostgreSQL | Confirmações, lembretes e tentativas de envio podem sobreviver a reinícios do app. |

### Banco e hospedagem

**Desenvolvimento:** o DigiBarber usa o projeto Supabase DigiBarber-dev, na região de São Paulo. A API local conecta pelo Session Pooler com o role digibarber_catalog_reader. Esse role pode consultar as tabelas do catálogo e executar funções fechadas de agenda, reservas, autoatendimento por token e painel de equipe. Não tem leitura direta da tabela de reservas nem escrita direta em tabelas; funções de clientes verificam a associação ativa e limitam resultados ao profissional autenticado ou à equipe inteira para proprietário e gerência. A associação profissional-serviço e as regras de agendamento têm RLS e nenhum acesso direto para o role da API; funções fechadas retornam o catálogo público e fazem a gestão somente após validar proprietário/gerência. O banco valida novamente associação, antecedência mínima e horizonte ao consultar disponibilidade e ao gravar reservas. Os prazos para cliente cancelar e remarcar são verificados por funções privadas de token; a equipe pode ajustar a agenda pelo painel. O padrão é 30 minutos de antecedência, reservas até 60 dias e cancelamento/remarcação até o início do horário. A tabela de reservas tem RLS habilitada e não expõe políticas a anon ou authenticated. A senha fica em DATABASE_URL no .env local ignorado pelo Git; Compose passa essa variável apenas ao serviço da API. O navegador não recebe senha, chave secreta nem chave de banco.

**Reservas de desenvolvimento:** a demonstração local salva reservas de teste no Supabase e o PostgreSQL serializa tentativas para impedir horários sobrepostos para o mesmo profissional. A operação está limitada à barbearia fictícia, à equipe cadastrada e aos expedientes armazenados no banco, servidos pela API local. Nome, localização, endereço, telefone e instruções públicas podem ser editados por proprietário e gerência e aparecem na página de agendamento. O proprietário e a gerência podem fechar a barbearia inteira por até 14 dias; o banco impede esse fechamento quando cruza reservas confirmadas. Cada reserva pode ser consultada, remarcada ou cancelada com um token aleatório de 256 bits. O servidor guarda somente o hash SHA-256 do token; o token é entregue uma vez no fragmento de um link privado e não aparece em logs HTTP. O painel autentica usuários pelo Firebase e permite consultar agenda, editar e cancelar reservas, ajustar expedientes, configurar prazos de agendamento, gerenciar serviços e profissionais por proprietário/gerência e pesquisar clientes com histórico limitado pelo papel da equipe. Proprietário e gerência consultam as últimas 30 criações, edições e cancelamentos feitos pela equipe; o log guarda o membro responsável, a referência da reserva e horários, sem copiar nome ou telefone do cliente. Desativar um serviço o remove do catálogo futuro sem apagar reservas existentes; desativar um profissional oculta novos horários e suspende seu acesso sem apagar reservas. Um profissional só aparece para serviços associados, e a regra é aplicada tanto na consulta de disponibilidade quanto na gravação da reserva. Os limites de antecedência, horizonte e autoatendimento são validados de novo no banco; os padrões preservam a antecedência de 30 minutos, a janela de 60 dias e o cancelamento/remarcação até o início. A confirmação automática é o padrão; a confirmação manual pode ser ativada por proprietário ou gerência, e pedidos pendentes mantêm o horário ocupado até aprovação ou cancelamento. A autorização para mensagens de confirmação e lembrete é opcional, fica registrada e não é requisito para marcar. Para cada reserva autorizada, uma fila privada cria a confirmação e agenda o lembrete uma hora antes; cancelamentos, alterações de contato e remarcações atualizam a fila. O worker envia apenas quando `WHATSAPP_NOTIFICATIONS_ENABLED=true` e a instância está conectada. Ele repete somente respostas explícitas de limite temporário, até cinco tentativas, e deixa resultados de entrega incertos para revisão manual. Continue usando dados fictícios até definir retenção e privacidade para produção.

**Lançamento público:** reservas públicas ainda não são aceitas. Antes de publicar uma API, será necessário implementar autenticação, validação de abuso, permissões por barbearia, horários configuráveis e segurança operacional adequada.

**Produção:** o banco e a hospedagem de produção seguem em aberto. Antes de guardar dados reais, revisar plano, backups, recuperação, custos e monitoramento do projeto Supabase.

**Desenvolvimento local:** o Compose executa Next.js e a API. O banco fica no Supabase, sem um PostgreSQL local duplicado; a API aceita conexão do host apenas por `127.0.0.1`.

**Possibilidade futura de auto-hospedagem:** a VPS do DigiBusca pode ser avaliada se houver interesse em compartilhá-la com o DigiBarber. Não existe VPS própria do DigiBarber, e essa opção não está decidida. Antes de considerar o compartilhamento, será necessário conferir RAM, CPU, disco, backups, custos e impacto nos serviços existentes.

## Reuso do DigiBusca

No DigiBusca já existem Next.js/React/TypeScript, API Node, PostgreSQL por `pg`, Firebase Authentication, adaptadores de provedores de IA e uma interface para provedores de WhatsApp. A proposta é reaproveitar padrões e conectores úteis, mantendo DigiBarber como produto e banco separados.

Partes a adaptar:

- Adaptador de IA para `listar_servicos`, `consultar_disponibilidade`, `criar_agendamento`, `remarcar`, `cancelar` e `transferir_para_pessoa`.
- Adaptador da Evolution API e processamento seguro de webhooks.
- Autenticação da equipe e configuração segura de integrações.
- Padrões de UI e containerização da plataforma existente, se úteis. A hospedagem de produção do DigiBarber será decidida separadamente.

Não reaproveitar regras de prospecção, leads, cobranças ou dados de clientes do DigiBusca no domínio da barbearia.

## Requisitos de WhatsApp e IA

- No webhook, validar a origem, deduplicar IDs de mensagens e responder rapidamente. Processamento de IA e envio podem seguir em fila com tentativas controladas.
- Respeitar o consentimento e enviar somente mensagens transacionais relacionadas à reserva. Não fazer campanhas, prospecção ou mensagens em massa.
- O lembrete de 1 hora é um trabalho agendado e persistente: deve sobreviver a reinícios e ser enviado no máximo uma vez. A integração Baileys não usa templates da Cloud API; a política de mensagens do WhatsApp continua valendo.
- Mostrar uma rota clara para atendimento humano.
- Guardar segredos no servidor, nunca no navegador.
- O assistente serve somente a operação daquela barbearia. Não usar conversas dos clientes para treinar ou melhorar modelos compartilhados.
- A conexão de desenvolvimento usa a instância `WHATSAPP-BAILEYS` da Evolution API. Cada barbearia precisará de instância isolada, sessão própria, limites e políticas de retenção antes de qualquer lançamento SaaS.
- Evolution API v2.4.0 exige ativação inicial pelo Manager. A v2.4.0 também coleta telemetria técnica descrita pela Evolution Foundation; essa ativação não deve ser contornada por pin em uma versão antiga.
- Antes de produção, revisar os termos vigentes da Evolution Foundation e do WhatsApp, a estabilidade da sessão Baileys, a hospedagem contínua e um caminho oficial de contingência, como Cloud API.

## Segurança e operação

- Cada registro de negócio deve pertencer a uma barbearia; toda consulta e mutação valida o vínculo do usuário com essa barbearia no servidor.
- O navegador nunca acessa credenciais do banco diretamente.
- Aplicar validação de entrada, limite de tentativas, proteção de webhook e logs sem tokens ou conteúdo sensível desnecessário.
- Persistir eventos de reserva para permitir auditoria e evitar duplicação quando webhooks forem reenviados.
- Atualizar o estado de entrega das mensagens transacionais por webhook autenticado, sem armazenar o conteúdo enviado.
- Definir aviso de privacidade para produção; no painel, proprietário e gerência podem configurar a retenção de 1 a 3650 dias (desativada por padrão), exportar o resumo disponível ou remover permanentemente os dados e horários de um cliente após confirmação.
- Ter backup e ensaio de restauração antes de considerar reservas reais críticas. Em banco gerenciado, planejar exportação periódica; em auto-hospedagem futura, configurar backup fora do volume principal do servidor escolhido.
- Controlar consumo de IA por barbearia. Reutilizar uma chave existente ainda pode gerar cobrança por tokens.

## Critérios de aceite do MVP

1. Uma reserva feita pelo site aparece imediatamente no painel e não pode ser oferecida novamente no WhatsApp.
2. Uma reserva feita pelo WhatsApp aparece imediatamente no site e no painel.
3. Duas tentativas concorrentes não confirmam horários sobrepostos para o mesmo barbeiro.
4. A IA só confirma disponibilidade após validação do backend e confirmação do cliente.
5. Uma barbearia não consegue consultar ou alterar os dados de outra.
6. O dono consegue configurar serviços, equipe, expediente e bloqueios sem intervenção técnica.
7. O cliente consegue pedir atendimento humano, remarcar e cancelar de forma verificável.
8. Webhooks repetidos não criam respostas ou agendamentos duplicados.
9. Cada reserva válida agenda exatamente um lembrete para 1 hora antes; cancelamento remove o envio e remarcação ajusta o horário.

## Pressupostos e decisões em aberto

- Começar com uma barbearia piloto e estrutura multiempresa desde o início.
- Cada barbearia conecta seu próprio número comercial; começar com um número de teste separado na instância local de desenvolvimento.
- Não cobrar nem solicitar sinal na primeira versão.
- Confirmar com o primeiro piloto: confirmação automática ou aprovação do barbeiro; prazo de cancelamento; se haverá um segundo lembrete (por exemplo, 24 horas antes); quais barbeiros atendem quais serviços; qual número será conectado à instância Evolution.
- Definir a hospedagem de produção depois de comparar provedores, custos, capacidade e operação. A VPS do DigiBusca é apenas uma possibilidade futura, sujeita a medição e decisão; o Compose atual é somente local.

## Referências oficiais

- [Prisma Postgres — planos e limites](https://www.prisma.io/pricing?view=full)
- [Prisma Postgres — conexão com clientes PostgreSQL](https://www.prisma.io/docs/postgres)
- [Supabase — planos](https://supabase.com/pricing)
- [Evolution API — Docker](https://github.com/evolution-foundation/docs-evolution/blob/main/v2/en/install/docker.mdx)
- [Evolution API — ativação v2.4.0 e changelog](https://github.com/evolution-foundation/evolution-api/blob/main/CHANGELOG.md)
- [Evolution API — licença](https://github.com/evolution-foundation/evolution-api/blob/main/LICENSE)
- [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/)
