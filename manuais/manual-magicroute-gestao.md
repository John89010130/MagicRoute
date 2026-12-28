# Manual de Gestão e Cadastros — MagicRoute

**Tag:** Manual de Operação • Setor Administrativo
**Perfil:** Administrador / Responsável pela implantação e gestão
**Versão:** 2.0 (Rev. 2.0)
**Data:** 28/12/2026
**Responsável pela revisão:** John Eric

---

## 1. Visão geral

O **MagicRoute** é a plataforma de gestão, roteirização e acompanhamento de entregas em tempo real da StartApp. Antes de a expedição montar as rotas do dia e de os motoristas saírem para as entregas, o responsável administrativo precisa deixar cadastrada a estrutura básica da empresa: **locais de saída e retorno**, **veículos da frota**, **usuários e motoristas** e os **parâmetros globais de operação**.

O caminho padrão de implantação segue esta ordem: cadastrar primeiro o **Local / Unidade** (depósito de onde os caminhões saem), depois os **Veículos**, em seguida os **Usuários e Motoristas**, e por fim revisar as **Configurações Globais**. A partir daí, a gestão acompanha os indicadores diários no **Dashboard** e nos alertas de **Notificações**.

---

## 2. Quando usar

| Situação | O que usar | O que acontece |
| --- | --- | --- |
| Implantar a empresa ou abrir nova filial/depósito | **Locais / Unidades** | Cria o ponto oficial de saída e retorno usado no cálculo das rotas e distâncias. |
| Entrar um caminhão ou utilitário novo na frota | **Veículos** | Deixa o veículo disponível para ser vinculado às rotas e impresso no romaneio. |
| Contratar motorista ou liberar acesso à expedição | **Usuários / Motoristas** | Gera código, senha, perfil de acesso (A, M ou A/M), **jornada individual opcional** e **endereço de residência (Casa)**. |
| Ajustar tempo médio de parada, jornada padrão ou permissão do motorista | **Configurações** | Define o tempo padrão por parada, a **grade semanal padrão de jornada** (início, almoço, fim e fuso horário) e a permissão de roteirização. |
| Acompanhar entregas do dia, do mês e motoristas na rua | **Dashboard** | Exibe indicadores consolidados, rotas em andamento (mesmo de outros dias) e atalho **Ver ao vivo** no mapa. |
| Gerenciar assinatura, renovar plano ou vincular filiais | **Planos** | Mostra consumo do plano atual, renovação online via **PIX ou Cartão (InfinitePay)** e vínculo de **CNPJs do Grupo Econômico**. |
| Verificar avisos de entregas, rotas ou ocorrências | **Notifications** | Abre o painel lateral com os eventos recentes da operação. |

### Regras importantes da plataforma

- **Ponto de saída obrigatório:** Toda rota precisa de um **Local / Unidade** ativo com coordenadas de GPS preenchidas para que a roteirização calcule corretamente a distância e o horário previsto de chegada.
- **Perfis de acesso bem definidos:** Quem trabalha no escritório (expedição/gestão) usa perfil **Administrador (A)**; quem entrega na rua pelo celular usa perfil **Motorista (M)**; quem precisa acessar os dois ambientes usa **Ambos (A/M)**.
- **Roteirização controlada pela expedição:** No padrão recomendado de operação, a opção **Habilitar Roteirização para Motoristas** fica **desmarcada** em Configurações, garantindo que a ordem das entregas seja definida apenas pela expedição.

---

## 3. Antes de começar

Tenha em mãos antes de iniciar os cadastros:

- **CNPJ da empresa** e dados de acesso do primeiro **Administrador** (código e senha entregues pela equipe StartApp).
- **Endereço completo** do depósito principal (e de filiais, se houver), com CEP.
- **Lista de veículos** da frota (descrição/modelo, placa e tipo de combustível).
- **Relação da equipe** (nome completo, perfil de acesso e, para motoristas, CPF e CNH se a empresa desejar controlar a validade).

---

## 4. Como acessar

**Caminho:** Navegador do computador → `https://magicroute.startapp.net.br` → Tela de **Login**

1. Abra o endereço da plataforma no navegador (recomendado Google Chrome ou Microsoft Edge).
2. No primeiro campo, deixe selecionado o perfil **Administrador**.
3. Digite o **CNPJ** da empresa (somente números ou formatado).
4. Informe seu **Código** de usuário e sua **Senha**.
5. Marque **Mantenha-me Conectado** se estiver usando um computador próprio do escritório.
6. Clique em **Entrar**.

![Tela de Login Web da plataforma MagicRoute com seleção de perfil Administrador](prints/01-login-web.png)

---

## 5. Passo a passo

### 5.1. Acompanhar indicadores no Dashboard (Overview)

**Caminho:** Menu lateral → **Dashboard**

Logo após o login, o sistema abre o painel **Overview** com o resumo geral da operação:

1. Confira nos cartões superiores os números de **Entregas no Mês**, **Entregas em Abertas**, **Rotas no Mês** e **Rotas em Abertas**.
2. Observe os dois cartões circulares à esquerda com o percentual concluído de **Entregas do Dia** e **Rotas do Dia**.
3. No quadro **Entregas em andamento por motorista**, acompanhe quem está na rua — rotas ativas aparecem mesmo quando a data da carga não é hoje. Clique em **Ver ao vivo** para abrir o mapa já focado no motorista, ou em **Ir para Rotas do dia!** para abrir a gestão de rotas.
4. Sempre que quiser atualizar os números na tela, clique em **Atualizar** no canto superior direito.
5. No rodapé do menu lateral, você pode alternar entre **Light Mode** e **Dark Mode**, trocar entre os perfis **Administrador** e **Motorista** (quando seu usuário possuir perfil **A/M**), consultar a política de privacidade ou clicar em **Sair da Conta**.

![Tela Dashboard Overview exibindo cartões de entregas, rotas do mês e andamento por motorista](prints/02-dashboard.png)

:::pagebreak

### 5.2. Cadastrar Locais / Unidades (Depósitos de Saída e Retorno)

**Caminho:** Menu lateral → **Locais / Unidades** → **+ Novo Local**

1. Acesse **Locais / Unidades** no menu lateral para visualizar os depósitos já cadastrados e conferir nos cartões quantos estão **Ativos** e **Com GPS**.
2. Clique no botão roxo **+ Novo Local** no canto superior direito.
3. Preencha o **Nome do Local** (obrigatório, ex.: `Matriz — Depósito Central`) e escolha o **Tipo** (Empresa, Depósito ou Filial).
4. Informe o **CEP**, **Endereço**, **Bairro**, **Cidade** e **UF**.
5. Clique no botão **Buscar pelo Endereço** ao lado de **Coordenadas GPS** para preencher automaticamente a **Latitude** e a **Longitude** (você também pode colar as coordenadas manualmente se o depósito ficar em rodovia ou zona rural).
6. Adicione **Observações** se necessário, mantenha marcada a opção **Local ativo** e clique em **Adicionar Local**.

:::shots
![Tela Locais e Unidades com lista de depósitos cadastrados e status de GPS](prints/03a-locais-lista.png)
![Tela modal Novo Local com preenchimento de endereço e botão Buscar pelo Endereço](prints/03b-locais-modal.png)
:::

> **Dica prática:** Para corrigir o endereço ou desativar um local antigo, clique em **Editar** na linha correspondente. Só use **Excluir** se o local nunca tiver sido utilizado em rotas.

---

:::pagebreak

### 5.3. Cadastrar Veículos da Frota

**Caminho:** Menu lateral → **Veículos** → **+ Novo Veículo**

1. Acesse **Veículos** no menu lateral para consultar o resumo da frota por combustível e a tabela de veículos cadastrados.
2. Clique em **+ Novo Veículo** no canto superior direito.
3. Informe a **Descrição do Veículo** (obrigatório, ex.: `Caminhão 3/4 Baú` ou `Fiorino Branca`).
4. Digite a **Placa de Entrega** e selecione o tipo de **Combustível** (`Flex`, `Diesel`, `Gasolina`, `Etanol`, etc.).
5. Se desejar, adicione uma **Foto do Veículo** colando o link da imagem ou escolhendo um arquivo do computador.
6. Clique em **Salvar Veículo**.

:::shots
![Tela Veículos cadastrados com resumo da frota e lista de placas](prints/04a-veiculos-lista.png)
![Tela modal Cadastrar Novo Veículo com campos de descrição, placa e combustível](prints/04b-veiculos-modal.png)
:::

---

### 5.4. Cadastrar Usuários e Motoristas

**Caminho:** Menu lateral → **Usuários / Motoristas** → **+ Novo Usuário**

1. Acesse **Usuários / Motoristas** no menu lateral. Nos cartões superiores você acompanha o total de **Administradores (A)**, **Motoristas (M)** e usuários com perfil **Ambos (A/M)**.
2. Clique em **+ Novo Usuário**.
3. No bloco **Credenciais**, informe:
   - **Código:** pode deixar em branco (`Auto`) para o sistema gerar automaticamente, ou digitar o mesmo código do motorista no seu sistema de gestão (ERP) para facilitar a importação por Excel.
   - **Nome Completo** (obrigatório).
   - **Senha** (obrigatório — evite espaços; anote para repassar ao colaborador).
4. No bloco **Perfil e Situação**, escolha o **Tipo de Pessoa (Acesso)**:
   - **M - Motorista:** acessa apenas o aplicativo móvel para realizar entregas.
   - **A - Administrador:** acessa o painel Web para gerenciar cadastros, rotas e acompanhamento.
   - **A/M - Ambos:** acessa tanto o painel Web quanto o aplicativo de entregas.
5. Mantenha **Situação** como **Ativo** (quando um colaborador sair da empresa, altere para **Inativo** em vez de excluir, preservando o histórico de entregas).
6. Opcionalmente, preencha a **Documentação Adicional** (**CPF**, **RG**, **Número CNH**, **Validade CNH** e **Categoria**) e adicione uma foto.
7. Para usuários com perfil **Motorista (M)** ou **Ambos (A/M)**, configure também os recursos de **Controle de Jornada (Rev. 2.0)**:
   - **Endereço de Residência (Casa):** informe o endereço residencial do motorista (o sistema geocodifica automaticamente ao salvar). Esse campo habilita a opção **Ir para Casa** no encerramento do expediente no aplicativo; se ficar vazio, a opção aparece desabilitada em cinza para o motorista.
   - **Jornada de Trabalho:** deixe marcado **Usar jornada padrão da empresa** para herdar os horários das Configurações Globais, ou desmarque para definir horários específicos por dia da semana apenas para este motorista.
8. Clique em **Salvar**.

:::shots
![Tela Usuários e Motoristas com listagem de perfis e senhas ocultáveis](prints/05a-usuarios-lista.png)
![Tela modal Cadastrar Novo Usuário com credenciais, perfil e documentação](prints/05b-usuarios-modal.png)
:::

> **Atenção para integração com Excel:** Se a sua empresa importa cargas exportadas do sistema de gestão (ERP), cadastre o **Código** do motorista no MagicRoute igual ao código dele no ERP (ou confira se o nome é igual). Assim, o sistema vincula o motorista automaticamente na importação!

:::pagebreak

### 5.5. Ajustar Configurações Globais

**Caminho:** Menu lateral → **Configurações**

1. Acesse **Configurações** no menu lateral (bloco *Settings*).
2. Em **Tempo Médio de Atendimento (minutos)**, informe quantos minutos, em média, o motorista leva estacionando, descarregando e colhendo assinatura em cada parada (ex.: `10` minutos). Esse valor é somado a cada entrega para calcular o horário previsto de chegada (**ETA**) de toda a rota e pode ser ajustado individualmente dentro de cada carga quando necessário.
3. Em **Habilitar Roteirização para Motoristas**:
   - **Desmarcado (padrão recomendado):** somente a expedição organiza e otimiza a ordem das paradas; o motorista apenas segue a sequência recebida no celular.
   - **Marcado:** libera o botão *Roteirizar* no aplicativo do motorista para recalcular a ordem em campo.
4. No bloco **Jornada Padrão dos Motoristas (Rev. 2.0)**:
   - Selecione o **Fuso Horário** da operação (padrão `America/Sao_Paulo` — usado pelo relógio oficial do servidor para validar todas as regras de início, almoço e fim de expediente).
   - Na grade semanal (**Segunda a Domingo**), marque quais dias são trabalhados e informe **Início**, **Início Almoço**, **Fim Almoço** e **Fim de Expediente**.
   - Use o atalho **Aplicar Segunda para Seg–Sex** para preencher rapidamente os dias úteis e ajuste **Sábado** ou **Domingo** separadamente conforme a escala da empresa.
5. Clique em **Salvar Configurações**.

![Tela Configurações Globais com tempo médio de atendimento e controle de roteirização para motoristas](prints/06-configuracoes.png)

---

### 5.6. Consultar Notificações da Operação

**Caminho:** Menu lateral → **Notifications**

1. Clique em **Notifications** no menu lateral sempre que quiser conferir os alertas recentes da operação (como início ou conclusão de entregas e eventos de rota).
2. Um painel lateral se abre à direita listando as atualizações mais recentes.
3. Ao terminar a leitura, clique no **X** no canto superior direito do painel para voltar à tela anterior.

![Tela painel lateral de Notificações aberto sobre a plataforma](prints/07-notificacoes.png)

---

### 5.7. Gerenciar Planos, Renovação Online e Grupo Econômico (Rev. 2.0)

**Caminho:** Menu lateral → **Planos**

1. No topo da tela, consulte o resumo da assinatura atual da empresa: **Plano ativo**, **Status**, **Data de Vencimento** e o consumo atual frente aos limites do plano (**Motoristas ativos**, **Administradores**, **Veículos** e **Rotas no mês**).
2. Confira os 5 planos mensais disponíveis (**Essencial**, **Bronze**, **Prata**, **Ouro** e **Diamante**):
   - **App do Motorista e Importação via Excel:** liberados a partir do plano **Prata**.
   - **Integração via API e Grupo Econômico (Multi-CNPJ):** liberados a partir do plano **Ouro** (até **+2 CNPJs** no Ouro e **+5 CNPJs** no Diamante).
3. Para renovar seu plano atual, clique em **Renovar (+30 dias)** — ou selecione outro plano para alterar sua faixa. O pagamento é processado com segurança pela **InfinitePay (PIX com aprovação instantânea ou Cartão de Crédito)** e validado automaticamente no servidor, somando **+30 dias** na assinatura e registrando o comprovante no **Histórico de Pagamentos**.
4. **Grupo Econômico (Multi-CNPJ):** em empresas nos planos **Ouro** ou **Diamante**, utilize o quadro **CNPJs Adicionais do Grupo** para solicitar a inclusão de filiais/empresas do mesmo grupo anexando os documentos comprobatórios (PDF ou imagem). Após aprovação, a filial utiliza o plano da empresa titular sem cobrança individual.

---

## 6. Exemplo completo

:::card Implantação inicial da Distribuidora Exemplo Ltda.
1. O gerente de logística acessa `https://magicroute.startapp.net.br`, entra como **Administrador** usando o CNPJ da empresa e o código `1`.
2. Em **Locais / Unidades**, cadastra `Matriz — Depósito Central`, preenche o endereço completo, clica em **Buscar pelo Endereço** para validar latitude/longitude e salva.
3. Em **Veículos**, cadastra os 3 caminhões da frota (`Caminhão 3/4 Baú — ABC-1D23`, `VUC Branco — DEF-4G56`, `Fiorino — HIJ-7K89`), todos com combustível preenchido.
4. Em **Usuários / Motoristas**, cadastra o responsável pela expedição com perfil **A - Administrador** e os 3 motoristas com perfil **M - Motorista**, usando os mesmos códigos que eles possuem no ERP da empresa.
5. Em **Configurações**, define **Tempo Médio de Atendimento** em `10` minutos, deixa **Habilitar Roteirização para Motoristas** desmarcado, configura a **Jornada Padrão** (Seg–Sex `08:00–18:00`, almoço `12:00–13:00`, Sáb/Dom desmarcados) e clica em **Salvar Configurações**.
6. Se algum motorista fizer rota em horário diferenciado ou puder dormir em casa ao fim do expediente, abre o cadastro dele em **Usuários / Motoristas**, preenche o **Endereço de Residência** e personaliza a jornada individual.
7. A estrutura fica 100% pronta: a equipe de expedição já pode importar e liberar as rotas do dia, e os motoristas já conseguem entrar no aplicativo com seus códigos e senhas.
:::

---

## 7. Dúvidas frequentes

1. **Um motorista saiu da empresa. Devo excluir o cadastro dele?**
   Não. Abra o cadastro do motorista em **Usuários / Motoristas**, clique em editar e mude a **Situação** para **Inativo**. Assim ele perde o acesso imediatamente sem apagar o histórico das entregas antigas.

2. **Posso cadastrar mais de um depósito ou filial?**
   Sim. Cadastre quantos locais precisar em **Locais / Unidades**. Na hora de importar ou criar uma rota, a expedição escolhe de qual unidade o caminhão sai e para qual unidade ele retorna.

3. **Qual a diferença entre os perfis Administrador (A), Motorista (M) e Ambos (A/M)?**
   O **Administrador (A)** acessa apenas o painel no computador. O **Motorista (M)** acessa apenas o aplicativo de entregas. O perfil **Ambos (A/M)** permite entrar nos dois ambientes com o mesmo código e senha.

4. **O que significa o Tempo Médio de Atendimento em Configurações?**
   É o tempo estimado que o veículo fica parado em cada cliente (estacionamento, descarga e conferência). Ele é usado no cálculo da previsão de chegada (**ETA**) de cada parada da rota.

5. **Como descubro ou altero a senha de um motorista que esqueceu?**
   Em **Usuários / Motoristas**, clique no ícone de lápis (**Editar**), defina uma nova senha (armazenada com criptografia segura) e clique em **Salvar**.

6. **Como funciona a renovação do plano e o vínculo de filiais (Multi-CNPJ)?**
   Acesse **Planos** no menu lateral e clique em **Renovar (+30 dias)** para pagar via PIX ou Cartão (InfinitePay). Assim que confirmado, a assinatura recebe +30 dias automaticamente. Nos planos Ouro e Diamante, você também pode solicitar na mesma tela o vínculo de outros CNPJs do mesmo grupo econômico.

---

## 8. Quando algo não sai como esperado

- **Não consigo entrar na tela de Login:** confirme se selecionou **Administrador** no primeiro campo, se digitou o CNPJ corretamente e se o código e a senha não têm espaços extras.
- **Botão "Buscar pelo Endereço" não preencheu as coordenadas do Local:** confira se o CEP, o endereço e a cidade estão corretos; se for uma rodovia ou área sem número, abra o Google Maps, clique com o botão direito sobre o portão do depósito para copiar latitude/longitude e cole nos campos **Coordenadas GPS**.
- **Motorista não consegue logar no celular:** verifique em **Usuários / Motoristas** se o cadastro está com **Situação: Ativo** e perfil **M - Motorista** (ou **A/M - Ambos**).
- **Dashboard mostra números desatualizados:** clique no botão **Atualizar** no canto superior direito da tela.

Se nada disso resolver, procure o responsável pela expedição/sistema na sua empresa. Se ele não conseguir resolver, ele aciona o suporte da StartApp / MagicRoute.

---

## Pendências para validação

- Nenhuma.
