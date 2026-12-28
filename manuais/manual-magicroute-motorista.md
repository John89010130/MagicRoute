# Manual do Motorista — Aplicativo MagicRoute (Android)

**Tag:** Manual de Operação • Motorista em Campo
**Perfil:** Motorista de Entrega (App Android)
**Versão:** 2.0 (Rev. 2.0)
**Data:** 28/12/2026
**Responsável pela revisão:** John Eric

---

## 1. Visão geral

O aplicativo **MagicRoute** no celular mostra as cargas separadas para você no dia, já na ordem certa definida pela expedição. Com ele, você abre o endereço de cada cliente diretamente no **Waze** ou **Google Maps**, mantém a empresa informada sobre sua localização em tempo real mesmo enquanto dirige com o mapa aberto, registra cada entrega concluída e aciona a rota de volta ao depósito ao finalizar o dia.

O caminho padrão em cada entrega é sempre o mesmo: **abrir a carga → tocar no avião roxo para navegar (Waze ou Maps) → realizar a entrega → tocar em Finalizar (ou no botão verde ✓)**.

---

## 2. Quando usar

| Situação | O que usar no aplicativo | O que acontece |
| --- | --- | --- |
| Início do expediente | **Tela de Login → Perfil Motorista** | Carrega apenas as cargas já **liberadas pela expedição**. |
| Conferir qual carga você vai sair | **Minhas Entregas → aba Em Aberto** | Lista os lotes abertos com entregas, veículo, depósito e previsão. |
| Sair em direção ao próximo cliente | **Botão roxo (avião)** na parada | Valida horário de expediente, marca como *Em Transporte*, liga o GPS e abre Waze ou Google Maps. |
| Fazer pausa (Almoço, Abastecimento, Descanso, Manutenção) | **Botão amarelo Pausar** (ou banner de Almoço) | Registra a pausa com cronômetro ao vivo mantendo o **GPS ativo**. |
| Encerrar o expediente com entregas pendentes | **Modal Fim de Expediente → Pausar para Descanso** | Permite escolher **Dormir em Lugar Próximo**, **Ir para Base** ou **Ir para Casa** (com navegação Waze/Maps quando aplicável). |
| Manter a telinha do app visível sobre o Waze/Maps | **Botão Flutuante** na barra inferior *Em Rota* | Minimiza o MagicRoute para uma janelinha compacta no canto da tela enquanto o GPS segue ativo. |
| Entregou a mercadoria (ou cliente ausente/recusa) | **Botão Finalizar** / **verde ✓** (ou **Não Entregue**) | Atualiza a tela na hora e já oferece iniciar a próxima parada pendente. |
| Finalizou uma parada por engano | **Botão Reabrir** no cartão da entrega | Volta a entrega para pendente sem precisar ligar para a expedição. |
| Terminou todas as entregas do dia | **Iniciar Retorno à Base → Cheguei na Base** | Guia de volta ao depósito e encerra a rota e o GPS ao confirmar a chegada. |

### Regras importantes na rua

- **Siga a sequência numerada (`Seq: 1`, `Seq: 2`, `Seq: 3`...):** A expedição já organizou a ordem para economizar quilometragem e respeitar os horários dos clientes. Só altere a ordem se combinar com a expedição.
- **Horários validados pelo servidor (Rev. 2.0):** Início do expediente (com folga de 2 min antes), duração mínima do almoço e fim do expediente seguem o relógio oficial do servidor — alterar o relógio do celular não burla as travas.
- **GPS contínuo durante toda a jornada (Rev. 2.0):** O envio de GPS permanece ativo inclusive durante pausas (Almoço, Descanso, Abastecimento) e só é desligado quando você confirma a chegada final na base ou encerra o aplicativo.
- **Não feche o aplicativo deslizando para cima enquanto estiver em rota:** Deixe o MagicRoute aberto em segundo plano ou no modo **Flutuante** até concluir a rota.

---

## 3. Antes de começar

Antes da primeira viagem com o aplicativo no celular Android, confira:

1. **Aplicativo instalado:** o ícone do **MagicRoute** já instalado no celular pela equipe da empresa.
2. **Dados de acesso em mãos:** **CNPJ** da empresa, seu **Código de Motorista** e sua **Senha** (fornecidos pela expedição/administração).
3. **Internet móvel (4G/5G) e GPS ligados** no aparelho.
4. **Waze ou Google Maps instalado** no celular para guiar o trajeto.
5. **Permissões do Android liberadas (muito importante):**
   - **Localização:** aceite a permissão quando o aplicativo solicitar (recomendado configurar nas opções do aparelho como *Permitir o tempo todo* para não falhar com a tela apagada).
   - **Bateria:** se o celular economizar bateria demais, vá em *Configurações do Android → Apps → MagicRoute → Bateria* e selecione **Sem restrições**.

---

## 4. Como acessar

**Caminho:** Celular Android → Ícone **MagicRoute** → Tela de **Login**

1. Abra o aplicativo **MagicRoute** no celular.
2. No primeiro campo, confira se está selecionado **Motorista**.
3. Digite o **CNPJ** da empresa.
4. Informe seu **Código** de motorista e sua **Senha** (toque no ícone de olho se quiser conferir o que digitou).
5. Deixe marcada a caixinha **Mantenha-me Conectado** para não precisar digitar a senha toda vez que abrir o app.
6. Toque em **Entrar**.

:::shots mobile
![Tela de Login no aplicativo Android com o perfil Motorista selecionado](prints/16-app-login.png)
![Tela Minhas Entregas na aba Em Aberto listando os lotes disponíveis](prints/17-app-minhas-entregas.png)
:::

---

## 5. Passo a passo

### 5.1. Escolher a carga do dia (Minhas Entregas)

**Caminho:** Tela **Minhas Entregas** → aba **Em Aberto**

1. Ao entrar, você verá a tela **Minhas Entregas** na aba **Em Aberto** com os cartões de cada carga atribuída a você.
2. Em cada cartão aparecem o número do lote, quantas entregas já foram feitas e quantas estão pendentes, a data, a previsão de saída/retorno, o veículo e o depósito de saída.
3. Se uma carga recém-liberada pela expedição ainda não aparecer, toque no botão de **atualizar (setas circulares)** no canto superior esquerdo.
4. Toque no **ícone de lista** (à direita do cartão do lote) para abrir as entregas daquela carga — ou no **ícone de mapa** logo abaixo se quiser ver todos os pontos no mapa primeiro.

---

### 5.2. Entender a lista de Entregas Pendentes

**Caminho:** **Minhas Entregas** → ícone de lista do lote → **Entregas Pendentes**

1. Na tela **Entregas Pendentes**, cada cartão mostra o número do **Pedido e NF**, a ordem da parada (**Seq: 1**, **Seq: 2**...), o **nome do cliente**, o **endereço** e o horário estimado de chegada.
2. À direita de cada cartão há **3 botões de ação**:
   - **Botão roxo (avião de papel):** inicia o deslocamento até esse cliente, ativa o GPS ao vivo e abre o navegador (Waze ou Google Maps).
   - **Botão verde (✓):** marca a entrega como concluída.
   - **Botão cinza (lista):** abre o mapa focado na localização daquela parada.

### 5.3. Iniciar o deslocamento e abrir o Waze ou Google Maps

1. Na primeira entrega da fila (**Seq: 1**), toque no **botão roxo (avião de papel)**.
2. Na primeira vez que usar o app, o Android vai perguntar se permite acesso à localização — toque em **DURANTE O USO DO APP**.
3. Na janela **Escolha o Navegador**, toque em **Waze** ou **Google Maps** (o que você preferir usar para dirigir).
4. O aplicativo de navegação abre automaticamente já apontando para o endereço do cliente. Toque em **Rotas / Iniciar** no navegador e siga o trajeto normalmente.

:::shots cols3 mobile
![Tela Entregas Pendentes com sequência numerada e botões de ação](prints/18-app-entregas-pendentes.png)
![Tela pedido de permissão de localização do Android no MagicRoute](prints/19-app-permissao-gps.png)
![Tela Escolha o Navegador para abrir a rota no Waze ou Google Maps](prints/20-app-escolher-navegador.png)
:::

> **Acompanhamento automático em segundo plano:** Enquanto você dirige com o Waze ou Google Maps aberto, o MagicRoute continua enviando sua posição para a expedição automaticamente — uma notificação discreta permanece na barra superior do Android avisando que o rastreamento está ativo.

---

### 5.4. Usar o navegador e o modo Flutuante durante a viagem

1. Com o **Google Maps** ou **Waze** aberto no destino, siga normalmente as orientações até chegar ao cliente.
2. Ao voltar ao MagicRoute enquanto a entrega ainda está em andamento, o pedido aparece marcado com o selo azul **Em Transporte**, o botão roxo vira um **X vermelho** (caso precise cancelar o deslocamento) e aparece na parte de baixo da tela a barra **EM ROTA**.
3. Na barra **EM ROTA**, você tem dois atalhos práticos:
   - **Flutuante:** coloca o MagicRoute em uma **janela flutuante** compacta no canto da tela (*Picture-in-Picture*), permitindo voltar rapidamente do Waze/Maps para o aplicativo com um toque.
   - **Finalizar:** conclui a entrega diretamente quando você chegar e entregar a mercadoria.

:::shots mobile
![Tela Google Maps aberto automaticamente no endereço do cliente](prints/21-app-maps-destino.png)
![Tela pedido Em Transporte com barra inferior Em Rota e botões Flutuante e Finalizar](prints/22-app-em-transporte.png)
:::

---

### 5.5. Finalizar entrega, registrar insucesso e avançar para a próxima

1. Ao chegar no cliente, confira os volumes, faça a descarga, colha a assinatura no canhoto/romaneio e confirme o recebimento do pagamento conforme indicado no romaneio.
2. No MagicRoute, toque em **Finalizar** na barra inferior (ou toque no **botão verde ✓** no cartão do pedido).
3. O cartão muda imediatamente para **Entrega Realizada** e, havendo próxima parada pendente dentro do expediente, o app pergunta na hora se você deseja **iniciar a próxima entrega** (abrindo direto o Waze/Google Maps).
4. Caso não seja possível entregar (cliente fechado, ausente ou recusa), registre a ocorrência como **Não Entregue** informando o motivo — ela fica destacada separadamente para a expedição.
5. **Clicou sem querer?** Toque em **Reabrir** no canto inferior direito do cartão da entrega — ela volta imediatamente para pendente.

---

### 5.6. Controle de Jornada, Almoço, Pausas e Fim de Expediente (Rev. 2.0)

O aplicativo acompanha automaticamente sua jornada de trabalho configurada pela empresa (horário oficial do servidor):

1. **Antes do início do expediente:** você consegue abrir e visualizar toda a carga normalmente, mas o botão de iniciar entrega fica bloqueado até o horário de início (com **folga de 2 minutos** antes), salvo se o gestor ativar a liberação na carga. Caso faça uma **2ª carga no mesmo dia** dentro do expediente, ela já fica liberada sem trava de início.
2. **Pausas na rota (botão flutuante amarelo Pausar):** a qualquer momento da rota, toque em **Pausar** e selecione o motivo (*Abastecimento*, *Alimentação*, *Descanso*, *Manutenção* ou *Outro* com descrição obrigatória). O botão fica verde mostrando **Retomar • MM:SS** com o tempo decorrido. **O GPS permanece ativo durante todas as pausas.**
3. **Horário de Almoço:** quando chegar a hora do almoço, um aviso amarelo discreto aparece no topo sugerindo tocar em **Iniciar Almoço** (1 clique) — esse aviso não bloqueia seguir caso você prefira almoçar um pouco depois. Assim que você **iniciar** a pausa de Almoço/Alimentação, se o gestor não tiver liberado encerrar antes, o botão **Retomar** mostra contagem regressiva e só destrava ao completar o tempo configurado do almoço (ex.: 60 min).
4. **Fim de Expediente e Descanso Pós-Expediente:**
   - Quando o relógio atingir o horário de encerramento do expediente (sem liberação pós-expediente), **não é possível iniciar novas entregas** — porém, se você já estiver em percurso para um cliente, pode **finalizar normalmente essa entrega**.
   - Em seguida, o app abre a tela **Pausar para Descanso** com 3 escolhas:
     - **Dormir em Lugar Próximo:** registra a pausa de descanso no local.
     - **Ir para Base:** registra a pausa de descanso e oferece botão para abrir a rota no **Waze ou Google Maps** até o depósito.
     - **Ir para Casa:** disponível quando o seu endereço de residência estiver cadastrado pela administração (abre rota no **Waze/Maps** até sua casa); se não houver endereço cadastrado, o botão aparece desabilitado em cinza.
   - **Continuação no dia seguinte:** se ainda restarem entregas na carga, ela permanece aberta e o botão **Retomar / Iniciar** destrava automaticamente no horário de início do expediente do próximo dia útil (com folga de 2 min).

---

### 5.7. Retorno à Base em 2 etapas e lotes finalizados

1. Depois de concluir todas as entregas da lista, o aplicativo exibe a confirmação convidando para **Iniciar Retorno à Base** (etapa 1) — escolha **Waze** ou **Google Maps** para ser guiado de volta ao depósito enquanto o GPS registra o retorno.
2. Durante o retorno, um banner azul aparece no topo da tela. Somente quando você chegar ao depósito, toque em **Cheguei na Base — Finalizar Rota** (etapa 2).
3. Ao confirmar a chegada na base, a carga é concluída, eventuais pausas abertas são encerradas e o GPS é desligado automaticamente. A carga passa a aparecer na aba **Finalizados** em **Minhas Entregas**.

:::shots cols3 mobile
![Tela Entrega Realizada com opção Reabrir em caso de clique acidental](prints/23-app-entrega-realizada.png)
![Tela Retorno ao Depósito com botão Iniciar Volta no final da lista](prints/24-app-retorno-deposito.png)
![Tela Minhas Entregas na aba Finalizados após encerramento da carga](prints/25-app-finalizados.png)
:::

> **Nota sobre o botão "Roteirizar" no rodapé:** No padrão operacional, apenas a expedição roteiriza as cargas. Esse botão só aparece no celular se o administrador da empresa ativar essa permissão nas Configurações Globais.

---

## 6. Exemplo completo

:::card Um dia de entregas do motorista Carlos Alberto (Carga #1042)
1. Às `07:50`, Carlos abre o **MagicRoute** no celular e vê a **Carga #1042** (já liberada pela expedição) na aba **Em Aberto**. Ele confere as 5 paradas; como seu expediente inicia às `08:00`, o botão de iniciar destrava automaticamente às `07:58` (folga de 2 min).
2. Às `08:00`, toca no **botão roxo (avião)** da **Seq: 1**, escolhe **Google Maps** e inicia o trajeto com GPS contínuo.
3. Ao concluir cada entrega, toca em **Finalizar** e já confirma iniciar a próxima parada pendente.
4. Ao meio-dia, vê a sugestão de almoço no topo, toca em **Iniciar Almoço**, almoça durante 1 hora (aguardando a contagem regressiva do botão **Retomar**) e segue para as entregas da tarde.
5. Concluída a última entrega, toca em **Iniciar Retorno à Base**, retorna ao depósito pelo navegador e confirma **Cheguei na Base — Finalizar Rota**.
:::

---

## 7. Dúvidas frequentes

1. **Se o sinal de internet (4G) cair no meio da estrada ou zona rural, perco o trajeto?**
   Não. O aplicativo guarda temporariamente os pontos de localização no celular e envia para a plataforma assim que o sinal de internet voltar.

2. **Posso escolher Waze em uma entrega e Google Maps na outra?**
   Sim. Toda vez que você toca no botão roxo (avião), o aplicativo pergunta novamente se deseja abrir no **Waze** ou no **Google Maps**.

3. **Marquei uma entrega como concluída sem querer. O que faço?**
   Basta tocar em **Reabrir** no próprio cartão da entrega (em vermelho) e ela volta para a fila de pendentes imediatamente.

4. **Preciso digitar CNPJ, código e senha todos os dias?**
   Não. Deixe marcada a opção **Mantenha-me Conectado** na tela de Login para entrar direto em **Minhas Entregas** nas próximas vezes.

5. **Minha carga nova não apareceu em "Minhas Entregas". O que fazer?**
   Toque no ícone de **atualizar (setas circulares)** no topo esquerdo da tela. Se continuar sem aparecer, confirme com a expedição se a carga está vinculada ao seu nome e se o administrador já clicou em **Liberar Rota p/ Iniciar**.

6. **Por que o botão "Ir para Casa" apareceu cinza/desabilitado no fim do expediente?**
   Essa opção só fica habilitada quando o seu endereço residencial está cadastrado pela administração em **Usuários / Motoristas**. Caso você tenha autorização para pernoitar em casa, solicite à administração para cadastrar seu endereço.

7. **O aplicativo avisa quando existe uma versão nova?**
   Sim. No aplicativo Android instalado diretamente (APK), um aviso automático aparece na abertura quando há atualização disponível. Você também pode consultar a **Política de Privacidade** diretamente pelo aplicativo.

---

## 8. Quando algo não sai como esperado

- **O aplicativo diz que usuário ou senha estão incorretos:** confira se no primeiro campo do Login está selecionado **Motorista** (e não *Administrador*), verifique o CNPJ e peça à expedição para conferir seu código e senha.
- **O Waze ou Google Maps não abre ao tocar no botão roxo:** verifique se o aplicativo escolhido está instalado e atualizado no celular, e tente escolher o outro navegador na janela *Escolha o Navegador*.
- **A expedição avisa que o GPS parou de atualizar enquanto você dirige:** confira se a localização (GPS) do celular está ligada, se a permissão de localização do MagicRoute está liberada (*Permitir o tempo todo*) e se a bateria do app está como *Sem restrições*. Depois, abra o MagicRoute rapidamente para retomar o envio.
- **O endereço aberto no mapa não bate com o local real do cliente:** confira o endereço escrito no romaneio impresso e avise a expedição para corrigir o cadastro da entrega.

Se nada disso resolver, procure o responsável pela expedição/sistema na sua empresa. Se ele não conseguir resolver, ele aciona o suporte da StartApp / MagicRoute.

---

## Pendências para validação

- Nenhuma.
