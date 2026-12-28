# Manual de Expedição e Logística — MagicRoute

**Tag:** Manual de Operação • Setor de Expedição
**Perfil:** Equipe de Expedição, Faturamento e Logística
**Versão:** 2.0 (Rev. 2.0)
**Data:** 28/12/2026
**Responsável pela revisão:** John Eric

---

## 1. Visão geral

Este manual orienta a rotina diária da expedição no **MagicRoute**: trazer as cargas do dia para a plataforma, calcular a melhor sequência de paradas, ajustar endereços ou janelas de horário quando necessário, imprimir o romaneio de viagem, acompanhar o caminhão ao vivo no mapa e dar baixa no lote ao final da operação.

O **caminho padrão** do dia a dia é **Importar Excel** (trazendo uma ou várias cargas prontas de uma só vez a partir do sistema de gestão ou de uma planilha montada no modelo oficial). Para situações pontuais — como uma entrega avulsa ou emergência — a expedição também pode usar o botão **Nova Rota** manualmente.

---

## 2. Quando usar

| Situação | O que usar | O que acontece |
| --- | --- | --- |
| Lançar cargas do dia vindas do ERP ou planilha | **Rotas → Importar Excel** *(padrão)* | Cria novas cargas ou atualiza cargas existentes sem duplicar pedidos já entregues. |
| Criar uma rota avulsa rapidamente | **Rotas → Nova Rota** | Abre um lote vazio escolhendo motorista, veículo e local de saída/volta. |
| Organizar a melhor ordem de entregas e simular almoço/expediente | **Entregas do Lote → Roteirizar Lote** | Calcula o menor trajeto, distância, **ETA**, insere a **Pausa Almoço** e simula a **virada de expediente** quando necessário. |
| Ajustar regras de jornada da carga ou mover o horário de almoço | **Entregas do Lote → Barra de Jornada / Setas no Almoço** | Libera exceções pontuais (iniciar antes, encerrar almoço antes, pós-expediente) e move o almoço sem alterar km/trajeto. |
| Disponibilizar a carga conferida para o celular do motorista | **Entregas do Lote → Liberar Rota p/ Iniciar** | Torna o lote visível no aplicativo do motorista (pode ser ocultado novamente em **Desabilitar rota do Inicio**). |
| Ajustar horário de saída, motorista ou dados de um pedido | **Entregas do Lote → Editar** | Atualiza endereço, valor, forma de pagamento, janela de recebimento ou responsável pelo lote. |
| Entregar a folha de conferência ao motorista | **Entregas do Lote → Imprimir Lote** | Gera o romaneio em folha A4 paisagem com sequência, **paradas teóricas (almoço, fim de expediente e retorno)**, valores e resumo por pagamento. |
| Acompanhar onde o motorista está, pausas e trajeto percorrido | **Entregas do Lote → Ver no Mapa** | Mostra o traçado planejado, os pinos numerados, pausas registradas e a posição GPS do motorista ao vivo. |
| Auditar horários de início, entrega ou alterações | **Entregas do Lote → Histórico de Logs** | Lista a linha do tempo completa de todas as ações feitas na carga. |
| Encerrar o ciclo da carga após o retorno | **Entregas do Lote → Dar Baixa no Lote** | Move o lote para o filtro de rotas baixadas/concluídas (pode ser reaberto se necessário). |

### Regras importantes da expedição

- **Atualização inteligente na reimportação:** Se um pedido novo entrou na carga no seu ERP depois que você já importou, basta exportar o Excel novamente e importar no MagicRoute. O sistema mantém intactas as entregas que já foram concluídas ou iniciadas pelo motorista e apenas inclui/atualiza as pendentes.
- **Liberação explícita para o motorista (Rev. 2.0):** Todo lote novo nasce **oculto** para o aplicativo do motorista. Somente após a expedição conferir, roteirizar e clicar em **Liberar Rota p/ Iniciar** a carga aparece na tela inicial do motorista.
- **Horário previsto (ETA), almoço e virada de expediente (Rev. 2.0):** A roteirização usa automaticamente o horário de início de expediente do motorista, inclui a **Pausa Almoço** no cronograma e, quando a carga ultrapassa o fim do expediente (com *Pós-expediente = Não*), projeta automaticamente as paradas restantes para o próximo dia útil (+20 min de deslocamento inicial).
- **Status "Não Entregue" separado de "Entregue":** Ocorrências de insucesso (*Não Entregue*, *Recusada*, *Devolvida*) nunca são contabilizadas como entregas concluídas.
- **Atenção ao filtro de datas:** A tela **Rotas** abre filtrada por período (ex.: *Hoje* ou *Este Mês*) e por status *Não Baixadas*. Rotas atualmente **Em Andamento** aparecem automaticamente no topo mesmo quando a data da carga não é hoje.

---

## 3. Antes de começar

- Depósito de saída, veículos e motoristas já cadastrados (conforme o *Manual de Gestão e Cadastros*).
- Acesso ao MagicRoute com perfil **Administrador (A)** ou **Ambos (A/M)**.
- Planilha Excel da(s) carga(s) exportada do sistema de gestão (ou preenchida no modelo padrão do MagicRoute).

---

## 4. Como acessar

**Caminho:** Painel Web (`https://magicroute.startapp.net.br`) → Menu lateral → **Rotas**

1. Faça login como **Administrador**.
2. No menu lateral esquerdo, clique em **Rotas**.
3. Na parte superior você verá os cartões de resumo (**Total de Rotas**, **Rotas Ativas**, **Rotas Concluídas**, **Rotas em Andamento**), a barra de filtros, os botões **Importar Excel** e **Nova Rota**, e logo abaixo a **Lista de Rotas**.

![Tela Rotas exibindo indicadores, filtros de período, botão Importar Excel, Nova Rota e lista de cargas](prints/08-rotas-lista.png)

---

## 5. Passo a passo

### 5.1. Como montar a planilha Excel para importação

Se a sua empresa já exporta o Excel direto do sistema de gestão (ERP), basta usar esse arquivo diretamente na etapa 5.2 — o MagicRoute reconhece o cabeçalho automaticamente mesmo quando há linhas de título no topo da planilha.

Caso você precise montar a planilha manualmente ou adaptar uma exportação de outro sistema, siga estes passos:

1. Na tela **Rotas**, clique em **Importar Excel** e depois clique no botão **Baixar Modelo**.
2. O sistema baixa o arquivo pronto `modelo_importacao_rotas_magicroute.xlsx` com uma linha de exemplo e todas as colunas padronizadas.
3. Preencha **uma linha por pedido/entrega**. Você pode colocar **várias cargas diferentes na mesma planilha** — basta informar o respectivo `NumeroCarga` em cada linha que o sistema agrupa os pedidos automaticamente em suas rotas.

#### Colunas obrigatórias (mínimo para importar)

| Nome da coluna | O que preencher | Exemplo |
| --- | --- | --- |
| `NumeroCarga` | Número identificador da carga / lote (somente números). | `1042` |
| `NumeroPedido` | Número do pedido de venda. | `40112` |
| `NomeCliente` | Razão social ou nome do destinatário. | `COMERCIAL NOVA ERA LTDA` |
| `EnderecoEntrega` | Rua/avenida e número (obrigatório se não informar Latitude e Longitude). | `AV. BRASIL, 1250` |

#### Colunas recomendadas e opcionais (para rota completa e romaneio rico)

| Grupo | Colunas aceitas | Para que serve |
| --- | --- | --- |
| **Dados da Carga** | `DataCarga`, `DescricaoCarga`, `HoraSaidaPrevista`, `CodigoLocalSaida`, `CodigoLocalChegada` | Define a data da rota, o nome/região (ex.: `ROTA ZONA SUL`), horário de saída e depósito de partida/retorno. |
| **Motorista e Veículo** | `CodigoMotorista`, `NomeMotorista`, `CodigoVeiculo`, `NomeVeiculo`, `PlacaVeiculo` | Vincula automaticamente motorista e caminhão à carga. |
| **Endereço completo** | `Bairro`, `Cidade`, `UFEntrega`, `CEP`, `LatitudeEntrega`, `LongitudeEntrega` | Melhora drasticamente a precisão do pino no mapa e do cálculo de distância. |
| **Pedido e Financeiro** | `NrNotaFiscal`, `SequenciaOriginal`, `DataPedido`, `DataEntrega`, `TipoPagamento`, `ValorRecebido` | Exibe nota fiscal, valor a cobrar e forma de pagamento no romaneio impresso e no controle da expedição. |
| **Contato e Restrições** | `NomeRecebimento`, `TelefoneContato`, `Observacoes`, `HoraRecebimentoInicio1`, `HoraRecebimentoFim1`, `HoraRecebimentoInicio2`, `HoraRecebimentoFim2` | Mostra quem recebe, observações de descarga e janelas de horário (manhã/tarde) no romaneio e na roteirização. |

> **Dica:** A planilha pode ser salva em `.xlsx`, `.xls` ou `.csv`. Valores monetários são aceitos tanto no formato brasileiro (`1.250,50`) quanto com ponto decimal (`1250.50`).

---

### 5.2. Importar cargas via Excel (caminho padrão)

**Caminho:** Menu lateral → **Rotas** → **Importar Excel**

1. Na tela **Rotas**, clique no botão **Importar Excel**.
2. Clique na área pontilhada **Clique para selecionar o Excel (.xlsx / .xls / .csv)** e escolha o arquivo no seu computador.
3. Confira na prévia que aparece na tela a lista de cargas lidas, a quantidade de pedidos, o motorista, o veículo e a data da rota. Se precisar, ajuste a data, o horário de saída ou o local de saída diretamente na prévia antes de confirmar.
4. Caso esteja reimportando uma carga que teve pedidos retirados no ERP, marque a opção de remover pedidos ausentes apenas se desejar retirar da rota os pedidos pendentes que não estão mais na planilha.
5. Clique em **Confirmar Importação**. Ao finalizar, o sistema mostra o resumo de cargas criadas/atualizadas e abre a rota na lista.

![Tela modal Importar Rotas via Excel com área de seleção do arquivo e botão Baixar Modelo](prints/09-importar-excel-modal.png)

---

### 5.3. Criar uma Nova Rota manualmente (alternativa)

**Caminho:** Menu lateral → **Rotas** → **Nova Rota**

Use este caminho quando precisar montar uma entrega avulsa sem planilha:

1. Na tela **Rotas**, clique no botão roxo **Nova Rota**.
2. Selecione o **Motorista** e o **Veículo**.
3. Escolha o **Local de Saída** e o **Local de Volta** (por padrão, o retorno vem igual ao local de saída; altere apenas se o caminhão terminar a viagem em outra unidade).
4. Clique em **Confirmar Rota**. Em seguida, abra o lote clicando em **Entregas** e use **+ Adicionar Entrega** para lançar os pedidos um a um.

![Tela modal Nova Rota / Lote para criação manual escolhendo motorista, veículo e locais](prints/10-nova-rota-modal.png)

---

### 5.4. Conferir, roteirizar e ajustar as Entregas do Lote

**Caminho:** **Rotas** → linha da carga → botão **Entregas**

1. Na lista de rotas, localize a carga desejada e clique em **Entregas**.
2. Confira no cabeçalho da carga os controles rápidos:
   - **Data Entrega:** data em que o motorista verá a carga no aplicativo.
   - **Motorista:** permite trocar o motorista responsável pela carga a qualquer momento.
   - **Saída (opcional):** horário previsto de partida do depósito (ex.: `09:00`).
   - **Tempo/Parada (min):** usa o padrão das Configurações Globais ou permite definir um tempo específico só para esta carga.
3. Clique em **Roteirizar Lote**. O sistema calcula a sequência otimizada de todas as paradas respeitando o **início do expediente do motorista**, atualiza a coluna **SEQ**, estima **VIAGEM**, **CHEGADA** e o **Retorno ao Depósito** (exibindo `DD/MM/AAAA - HH:MM` sempre que o retorno ocorrer em data diferente da saída).
4. **Regras de Jornada da Carga e Almoço Movível (Rev. 2.0):**
   - Logo abaixo dos botões de ação há uma **barra compacta de Jornada** exibindo o expediente do motorista e **3 switches rápidos** (todos com padrão **Não**):
     - **Iniciar antes:** libera o motorista a iniciar a carga antes do horário de início de expediente.
     - **Encerrar almoço antes:** permite retomar da pausa de almoço antes de cumprir o tempo total configurado.
     - **Pós-expediente:** permite continuar iniciando entregas no mesmo dia após o horário de fim de expediente.
   - **Pausa Almoço na lista:** quando o horário de almoço cai durante o trajeto ou atendimento de uma entrega `N`, aparece uma linha amarela sutil **`N.1 Pausa Almoço`**. Use as setas **↑** / **↓** (ou arraste a linha) para antecipar ou adiar o almoço para outra posição — **mover o almoço não altera o trajeto nem a quilometragem**, recalculando apenas os horários mantendo a duração fixa do almoço (clique em **Auto** para restaurar a posição automática).
   - **Virada de expediente:** com *Pós-expediente* desligado, caso a carga ultrapasse o fim do expediente, uma linha divisória discreta marca o **Fim de expediente** e projeta as entregas seguintes a partir do próximo dia útil da escala do motorista (**início do expediente + 20 min de deslocamento**).
5. **Liberar a rota para o motorista (Rev. 2.0):** depois de roteirizar e conferir tudo, clique no botão azul **Liberar Rota p/ Iniciar** para que a carga fique visível no aplicativo do motorista. Se precisar segurar ou corrigir a carga antes da saída, clique em **Desabilitar rota do Inicio**.
6. Se precisar forçar uma entrega para ir antes ou depois (por exemplo, um cliente prioritário), clique nas setinhas **↑** ou **↓** ao lado do número da sequência para reordenar manualmente.
7. Para incluir uma entrega extra nesta carga, clique em **+ Adicionar Entrega** (ou **Importar Planilha** para subir pedidos diretamente dentro deste lote).

![Tela Entregas do Lote exibindo botões de ação, controles de data e motorista, e tabela sequenciada](prints/11-entregas-lote.png)

---

### 5.5. Editar dados ou janelas de uma entrega

**Caminho:** **Entregas do Lote** → linha do pedido → botão **Editar**

1. Na linha do pedido que precisa de ajuste, clique no botão **Editar**.
2. Atualize os campos desejados:
   - **Dados do Pedido e Status:** consulte número do pedido/NF ou ajuste o status manualmente se necessário.
   - **Destinatário e Recebimento:** nome do cliente, nome do recebedor e documento (CPF/RG).
   - **Endereço de Entrega:** digite o **CEP** (o sistema preenche o endereço automaticamente ao sair do campo), confira rua, número, bairro, cidade e UF.
   - **Valores e Prazo de Entrega:** valor a receber, tipo de pagamento, data de entrega, data/hora exigida, janelas de recebimento e observações.
3. Salve as alterações. Se você alterou o endereço ou uma janela de horário, clique novamente em **Roteirizar Lote** para recalcular o trajeto e as previsões.

![Tela modal Editar Entrega com dados do pedido, destinatário, endereço com busca CEP e valores](prints/12-editar-entrega-modal.png)

---

### 5.6. Imprimir o Romaneio da Carga (A4 Paisagem)

**Caminho:** **Entregas do Lote** → botão **Imprimir Lote**

1. Após roteirizar e conferir a ordem das entregas, clique em **Imprimir Lote** no topo esquerdo da tela.
2. O sistema abre a visualização do romaneio formatado em **A4 Paisagem**, contendo:
   - Cabeçalho com empresa, número da carga, data, motorista, veículo/placa, totais da carga e campos para anotação de **KM e Hora de Saída/Retorno**.
   - Tabela sequenciada com número da parada (e sequência original quando alterada pela roteirização), pedido/NF, cliente, janela de recebimento, endereço, observações, previsão de chegada (com dia `DD/MM` quando multi-dia), valor/forma de pagamento e área de conferência/recebedor.
   - **Paradas teóricas da jornada (Rev. 2.0):** linhas sutis indicando **Pausa Almoço** (`{N}.1` ou parada programada, com campos `Início / Retorno` para anotação), **Fim de Expediente / Retomada** (com caixinhas `☐ Dormir próx.  ☐ Base  ☐ Casa`) e a linha final de **Retorno ao Depósito** (`DD/MM/AAAA - HH:MM` quando multi-dia).
   - **Resumo Financeiro por Forma de Pagamento** consolidado ao final, espaço para ocorrências da viagem e linhas de assinatura (Motorista, Expedição e Financeiro).
3. Na janela de impressão do navegador, mantenha a orientação em **Paisagem** e clique em **Imprimir** (ou escolha **Salvar como PDF** para enviar digitalmente).

![Tela prévia do Romaneio de Entregas A4 Paisagem gerado pelo botão Imprimir Lote](prints/13-romaneio-impresso.png)

---

### 5.7. Acompanhar o motorista ao vivo no Mapa

**Caminho:** **Entregas do Lote** → botão **Ver no Mapa** *(ou em **Rotas** → botão **Ver Rota**)*

1. Clique em **Ver no Mapa** para abrir o **Painel de Roteamento ao Vivo**.
2. Na coluna esquerda (**Sequência de Paradas**), passe o mouse sobre qualquer parada para destacar o trecho correspondente no mapa, ou clique em um pino numerado para ver o pedido e o endereço.
3. No mapa, a **linha roxa contínua** mostra o trajeto planejado e a **linha azul tracejada** mostra o trajeto real percorrido pelo caminhão (use o botão **Ocultar/Mostrar Trajeto Real** no topo se quiser limpar a visualização).
4. No cartão flutuante **Rastreamento ao Vivo**, acompanhe o horário do último sinal GPS e qual entrega o motorista está atendendo; clique em **Focar Motorista** para centralizar o mapa exatamente onde o veículo está.
5. Para voltar à tabela de pedidos, clique em **Ver Lista** no canto superior direito.

:::shots
![Tela Painel de Roteamento ao Vivo mostrando lista de paradas e cartão Rastreamento ao Vivo](prints/14a-mapa-topo.png)
![Tela do Mapa ampliada exibindo o traçado roxo numerado e os detalhes da parada](prints/14b-mapa-rota.png)
:::

---

### 5.8. Acompanhar Pausas, Histórico de Logs e Dar Baixa no Lote

**Caminho:** **Entregas do Lote** → tabela de pausas / aba **Histórico de Logs** / botão **Dar Baixa no Lote**

1. **Pausas do motorista em tempo real (Rev. 2.0):** sempre que o motorista iniciar uma pausa no aplicativo (*Alimentação/Almoço*, *Descanso*, *Abastecimento*, *Manutenção* ou *Outro*), um alerta amarelo aparece no topo da tela da carga com o cronômetro ao vivo. Ao final da tabela de entregas, todas as pausas ficam registradas com horário, duração, **destino de descanso** (*Dormir próximo*, *Ir para Base* ou *Ir para Casa*) e link direto para o ponto no mapa.
2. Clique na aba **Histórico de Logs** para ver, em ordem cronológica, cada evento da carga: roteirização, alteração de regras de jornada, liberação da rota, início/fim de pausas, entregas realizadas, insucessos (*Não Entregue*), retorno à base e finalização.
3. Quando o motorista concluir o retorno à base no aplicativo (ou após toda a conferência de entregas/canhotos na expedição), o lote é encerrado — você também pode finalizar manualmente pelo botão verde **Dar Baixa no Lote**.
4. Se precisar ajustar algo em um lote já baixado, filtre em **Rotas** por **Baixadas** (ou **Todas**), abra o lote e clique em **Reabrir Lote**.

![Tela aba Histórico de Logs exibindo a linha do tempo de atividades e horários do lote](prints/15-logs-lote.png)

---

## 6. Exemplo completo

:::card Rotina de saída da Carga #1042 na Expedição
1. Às `07:30`, a expedição exporta do ERP a planilha Excel da Carga `#1042` com 5 pedidos da região Centro/Zona Sul.
2. No MagicRoute, acessa **Rotas**, clica em **Importar Excel**, seleciona o arquivo, confere motorista (`Carlos Alberto`), veículo (`Caminhão 3/4 Baú`) e data do dia, e clica em **Confirmar Importação**.
3. Abre a Carga `#1042` em **Entregas** e clica em **Roteirizar Lote**. O sistema usa automaticamente o início de expediente do motorista (`08:00`), reorganiza a sequência para economizar quilometragem, posiciona a **Pausa Almoço** caso o trajeto cruze o horário de almoço e calcula o retorno previsto ao depósito.
4. A expedição confere a barra de regras de jornada (deixando os 3 switches no padrão *Não*), clica em **Liberar Rota p/ Iniciar** para liberar no celular do motorista e clica em **Imprimir Lote** para entregar o romaneio A4 paisagem (já com as paradas teóricas) junto às notas fiscais.
5. Durante o dia, a equipe acompanha o caminhão pelo botão **Ver no Mapa** (ou pelo atalho **Ver ao vivo** no Dashboard) e visualiza qualquer pausa iniciada pelo motorista.
6. Ao final, com o motorista confirmando a chegada na base no aplicativo e conferência dos canhotos/valores, a carga é encerrada.
:::

---

## 7. Dúvidas frequentes

1. **Importei uma carga, mas o cliente adicionou mais 2 pedidos no ERP. Preciso excluir o lote e importar de novo?**
   Não. Basta exportar o novo Excel com a carga atualizada e usar **Importar Excel** novamente. O MagicRoute atualiza a mesma carga, inclui os 2 pedidos novos e preserva as entregas que o motorista já finalizou.

2. **Posso colocar várias cargas de motoristas diferentes no mesmo Excel?**
   Sim. Desde que cada linha tenha o seu `NumeroCarga` correto, o sistema separa automaticamente os pedidos por carga e cria ou atualiza todas de uma só vez.

3. **A carga foi importada com sucesso, mas não aparece na tela Rotas. Onde ela está?**
   Confira os filtros no topo da tela **Rotas** — principalmente o período de datas (ex.: mudar de *Hoje* para *Este Mês* ou ajustar as datas) e o filtro *Não Baixadas / Baixadas*.

4. **O pino de um cliente caiu no lugar errado no mapa. Como corrigir?**
   Clique em **Editar** na entrega dentro do lote, verifique se o **Endereço**, **Bairro**, **Cidade** e **CEP** estão corretos (sem abreviações confusas ou erros de digitação) e salve. Em seguida, clique novamente em **Roteirizar Lote**.

5. **Posso trocar o motorista de uma carga depois de já ter importado?**
   Sim. Abra o lote em **Entregas**, selecione o novo responsável no campo **Motorista:** no topo da tela. O sistema já ajusta automaticamente o horário previsto de saída conforme a jornada do novo motorista e libera a carga para ele assim que estiver com **Liberar Rota p/ Iniciar** ativo.

6. **Mover o bloco de almoço na tabela muda o caminho no mapa ou a quilometragem?**
   Não. Como os motoristas costumam almoçar na rua durante o trajeto, mover o bloco de almoço altera **somente os horários previstos (ETA)**, preservando integralmente a sequência de clientes, o trajeto e a quilometragem total da rota.

---

## 8. Quando algo não sai como esperado

- **Erro ao ler a planilha Excel:** verifique se existem as colunas obrigatórias (`NumeroCarga`, `NumeroPedido`, `NomeCliente` e `EnderecoEntrega`) e se nenhuma linha tem pedido ou endereço em branco. Em caso de dúvida, clique em **Baixar Modelo** e compare os nomes das colunas.
- **Botão "Roteirizar Lote" não melhora a rota ou acusa erro de endereço:** revise os endereços sem CEP ou sem cidade preenchida; também confira em **Locais / Unidades** se o depósito de saída tem coordenadas de GPS válidas.
- **Posição do motorista não atualiza no mapa ao vivo:** confira no **Histórico de Logs** se o motorista realmente tocou no botão de iniciar deslocamento no aplicativo e oriente-o a verificar se o GPS e a internet móvel do celular estão ligados.
- **Romaneio imprimiu cortado na lateral:** na janela de impressão do navegador, altere o layout de *Retrato* para **Paisagem** e deixe a escala em *Padrão / 100%*.

Se nada disso resolver, procure o responsável pela expedição/sistema na sua empresa. Se ele não conseguir resolver, ele aciona o suporte da StartApp / MagicRoute.

---

## Pendências para validação

- Nenhuma.
