# Aprendizados e Regras do Projeto — MagicRoute

Este documento consolida todas as decisões técnicas, arquitetura, armadilhas resolvidas e regras de negócio aprendidas em produção no **MagicRoute** (Web, API e APK Android).

---

## 1. Arquitetura, Caminhos e Deploy
- **Repositório raiz:** `C:\Users\TID-ERIC\Desktop\VisualCode\MagicRoute` (`origin/main`: `https://github.com/John89010130/MagicRoute.git`).
- **Backend (`magicroute-api`):** Node.js + Express + TypeScript + SQL Server (`startapp_magicroute` em `184.107.160.127`).
- **Frontend + App Android (`magicroute-web`):** React + Vite + TypeScript + Capacitor Android (`magicroute-web/android`).
- **Produção:**
  - Web: `https://magicroute.startapp.net.br/`
  - API: `https://api.startapp.net.br/`
  - VPS: `vps10647` (AlmaLinux, 4 vCPU AMD EPYC, 6 GB RAM, 100 GB NVMe, R$ 34,90/mês) rodando via `pm2` em `/magicroute-api`.
- **Deploy na VPS (1 única linha, preservando `.env` e evitando `cp -i` do AlmaLinux):**
  - **Regra obrigatória:** sempre que subir alterações no Git (`git push origin main`), gerar e enviar automaticamente na resposta o comando pronto de atualização da VPS abaixo:
  ```bash
  git -C /opt/MagicRoute pull origin main && \cp -rf /opt/MagicRoute/magicroute-api/src /opt/MagicRoute/magicroute-api/package.json /opt/MagicRoute/magicroute-api/package-lock.json /opt/MagicRoute/magicroute-api/tsconfig.json /magicroute-api/ && cd /magicroute-api && npm install && npm run build && pm2 restart all && sleep 3 && curl -s http://localhost:3001/api/health && echo ""
  ```
- **Git Push no Windows:** tentar rodar `git push origin main` diretamente no terminal primeiro (com `GCM_INTERACTIVE=never`). Só pedir ao usuário se o Git Credential Manager bloquear por exigir janela interativa de autenticação.

---

## 2. Build do APK Android e Versionamento
- **Variáveis obrigatórias no PowerShell para compilar com Gradle no Windows:**
  ```powershell
  $env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
  $env:GRADLE_USER_HOME="C:\Users\TID-ERIC\.gradle-mr"
  .\gradlew.bat assembleDebug --project-cache-dir "C:\Users\TID-ERIC\.gradle-mr\proj-cache" --no-daemon
  ```
- Sempre copiar o APK gerado (`magicroute-web/android/app/build/outputs/apk/debug/app-debug.apk`) para a raiz `app-debug.apk`.
- Sempre atualizar os **3 arquivos de versão juntos** a cada release:
  1. `magicroute-web/android/app/build.gradle` (`versionCode` e `versionName`)
  2. `magicroute-web/src/components/AppUpdater.tsx` (`CURRENT_APP_VERSION` e `CURRENT_VERSION_CODE`)
  3. `version.json` na raiz do repositório
- O modal de atualização (`AppUpdater.tsx`) só deve aparecer no APK nativo Android (`Capacitor.isNativePlatform()`), lendo o `version.json` raw do GitHub.
- **Build Release para Google Play Store (`.aab` assinado):**
  - Chave de upload fica fora do Git em `C:\Users\TID-ERIC\MagicRoute-Keys\magicroute-upload.jks` e configurada via `magicroute-web/android/keystore.properties` (ignorado no `.gitignore`).
  - Compilar sempre com `$env:VITE_PLAY_STORE="true"` (desativa download de `.apk` externo no `AppUpdater.tsx`):
  ```powershell
  $env:VITE_PLAY_STORE="true"; $env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"; $env:GRADLE_USER_HOME="C:\Users\TID-ERIC\.gradle-mr"
  cd magicroute-web && npm run build && npx cap sync android && cd android && .\gradlew.bat bundleRelease --project-cache-dir "C:\Users\TID-ERIC\.gradle-mr\proj-cache" --no-daemon
  ```
  - Política de privacidade pública: `https://magicroute.startapp.net.br/privacidade.html` (e rota interna `/privacidade`).
- O ícone e splash do APK usam o logo oficial da MagicRoute.

---

## 3. Blindagem Anti-Cache e Atualização Instantânea de Tela (CRÍTICO)
- **Armadilha descoberta em produção:** `CapacitorHttp: { enabled: true }` (`capacitor.config.ts`) intercepta `window.fetch` usando `HttpURLConnection` nativo do Android e **ignora `fetchOptions.cache = 'no-store'`**. Sem proteção, chamadas `GET` logo após `POST`/`PATCH`/`DELETE` devolvem respostas velhas em cache até sair da tela e entrar novamente.
- **Regra obrigatória em 3 camadas:**
  1. **API (`magicroute-api/src/index.ts`):** manter `app.set('etag', false)` e middleware global com `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Surrogate-Control: no-store`.
  2. **Cliente HTTP (`magicroute-web/src/services/api.ts`):** injetar `_t: String(Date.now())` na query string de **toda** requisição `GET` (não adicionar headers novos que quebrem CORS preflight).
  3. **Service Worker (`magicroute-web/index.html` e `public/sw.js`):** nunca registrar `sw.js` dentro do APK nativo Capacitor — e quando `isCapacitorNative === true`, chamar `getRegistrations().forEach(r => r.unregister())` + limpar `caches` para remover SW antigo em upgrades por cima. No Web PWA, ignorar no `sw.js` qualquer requisição não-GET, de origem externa, de API ou que contenha `_t`.
- **Regra obrigatória nos botões de ação (React):**
  - Todo handler que muda situação (Pausar, Retomar, Iniciar/Finalizar/Cancelar/Reabrir Entrega, Finalizar Rota na Base, Dar Baixa/Reabrir Lote, Editar/Excluir) deve aplicar **atualização otimista imediata** no estado local (usando o registro retornado pelo `POST` quando existir) + controle de versão (`fetchVersionRef` / `pausasVersionRef`) para descartar respostas `GET` antigas em voo.
  - Em listas com abas (`Inicio.tsx`, `Rotas.tsx`), recarregar no `useEffect` usando `location.key` e no evento `visibilitychange` somente quando `document.visibilityState === 'visible'` com debounce (~300 ms).
  - Qualquer sinal temporário entre telas (como `loteFinalizadoId` em `Inicio.tsx`) deve ter TTL curto (ex.: 15 s) para nunca mascarar uma reabertura feita pelo Admin.

---

## 4. GPS em Segundo Plano e Picture-in-Picture (PiP) no Android
- Quando o motorista abre Waze ou Google Maps, o Android congela o `navigator.geolocation` da WebView após 3–4 envios.
- **Solução ativa:** serviço nativo Java `MagicGpsService` (Foreground Service) + `MagicPipPlugin` (Picture-in-Picture com `FLAG_ACTIVITY_NEW_TASK`). Não gera custo extra de API (envia coordenadas GPS nativas direto para a própria API).
- **GPS contínuo nas pausas (regra atual):** nenhuma pausa (Almoço, Descanso pós-expediente, Abastecimento, etc.) interrompe o envio de GPS — o rastreamento permanece ativo continuamente e só encerra ao finalizar a rota na base, cancelar/reabrir entrega ou encerrar a sessão.

---

## 5. Segurança, Multi-Tenant e Banco de Dados
- **Autenticação e isolamento:** `jwtAuthMiddleware` global + `enforceTenant` + `requireAdmin` nas rotas de gestão + senhas com hash `bcrypt`. Nunca confiar em `IdEmpresa` ou `CodigoMotorista` enviado pelo cliente quando contradizer o JWT.
- **SQL:** 100% parametrizado via `request.input(...)`.
- **CORS:** manter `maxAge: 86400` para reduzir rajadas de `OPTIONS` durante polling.
- **Tabela `LotesPausas` e coluna `Lotes.LiberadoInicio`:** criadas automaticamente no `startServer()` se não existirem (`LiberadoInicio BIT NOT NULL DEFAULT 0`, usando `EXEC(N'...')` para evitar erro de compilação do batch SQL Server).
- **Liberação de rota para o motorista (`Lotes.LiberadoInicio`):**
  - Todo lote novo nasce com `LiberadoInicio = 0` (oculto para o motorista).
  - Na tela de detalhes do lote (`Entregas.tsx`), entre **Adicionar Entrega** e **Dar Baixa no Lote**, o Admin alterna entre **"Liberar Rota p/ Iniciar"** (`1`) e **"Desabilitar rota do Inicio"** (`0`) via `PATCH /api/entregas/liberar-inicio`.
  - Consultas de motorista (`/BuscaEntregasData`, `/BuscaEntregasIDLote`, `/api/entregas/por-data`, `/api/entregas/por-lote`, `/api/entregas/lote-info/:idLote`) filtram automaticamente `ISNULL(lot.LiberadoInicio, 0) = 1`.
- **Stored Procedure `GravaDataEvento`:** após executá-la, reforçar com `UPDATE` explícito parametrizado em `LotesEntregas.StatusEntrega` (com checagem de ownership do motorista) para garantir persistência imediata do status.

---

## 6. Regras de Negócio — Fluxo do Motorista e Painel Admin
- **Normalização de status (`magicroute-web/src/utils/statusEntrega.ts`):**
  - `"Não Entregue"`, `"Não Realizada"`, `"Insucesso"`, `"Devolvida"`, `"Recusada"` **NUNCA** podem ser contadas como `"Entregue"`.
  - `"Em Progresso"`, `"Em Transporte"`, `"Em Rota"`, `"Em Andamento"` são todos tratados como status ativo/em andamento no Dashboard, Rotas e Mapa.
  - `isLoteConcluido` reconhece `concluido`, `concluído`, `finalizado`, `finalizada`, `entregue`.
- **Identificação de entregas:** usar `NumeroPedido` (+ `SequenciaOriginal`/`NrNotaFiscal`), não apenas `NrNotaFiscal`.
- **Retorno à Base em 2 etapas:**
  1. Ao concluir todas as entregas, exibir modal **"Parabéns!"** convidando a **Iniciar Retorno à Base** (sem encerrar o lote automaticamente).
  2. Durante o retorno (GPS com `NumeroPedido = 'RETORNO'`), exibir banner azul com botão **"Cheguei na Base — Finalizar Rota"** — somente ao confirmar a chegada na base o lote vira `Concluido` e eventuais pausas abertas são encerradas.
- **Próxima entrega:** ao clicar em **Entrega Realizada**, atualizar a tela na hora e perguntar imediatamente se deseja iniciar a próxima parada pendente.
- **Pausas na rota:** botão flutuante amarelo **Pausar** (motivos: Abastecimento, Alimentação, Descanso, Manutenção, Outro com descrição obrigatória) que vira verde **Retomar • MM:SS**; pausas ficam registradas na lista do motorista e no painel do Admin.
- **Acompanhamento ao vivo:** no Dashboard, rotas em andamento aparecem mesmo quando a `DataLote` não é hoje (`incluirEmAndamento=true`), com botão **"Ver ao vivo"** levando ao Mapa com `focarMotorista=true`.

---

## 7. Mapas, Roteirização e Geocodificação
- **Rotas com mais de 25 paradas:** dividir chamadas do Google Directions em blocos de até 23 waypoints (`CHUNK_SIZE = 23`), renderizar com `PolylineF` e cachear por assinatura de coordenadas (`lastRouteSigRef`) para não recalcular nem piscar no polling de 5s.
- **Geocodificação:** sempre usar a **UF real** do endereço (evitar viés fixo de SP) e manter cache de tentativas falhas (`GEOCODE_TTL_MS = 15 min`) para não queimar cota da API do Google.
- **Romaneio de lote:** layout A4 paisagem profissional e clean com todos os dados do lote, veículo, motorista, paradas e pausas teóricas (Almoço `{N}.1` / programado, Fim de Expediente/Retomada e Retorno ao Depósito).

---

## 9. Padrão Visual Clean e Controle de Jornada
- **Padrão Visual Clean ("sem cara de IA"):** manter telas, tabelas e impressões sempre limpas, sutis e objetivas — evitar blocos gigantes com caixas dentro de caixas, gradientes berrantes, pills redundantes e textos longos repetitivos; usar barras compactas, switches discretos e divisores sutis.
- **Controle de Jornada do Motorista (`jornada.service.ts` / `jornada.db.ts`):**
  - Grade semanal padrão da empresa (`Empresas.JornadaPadraoJson`) + personalização opcional e endereço de residência no cadastro do motorista (`Usuarios`).
  - 3 flags por carga (`PermiteIniciarAntes`, `PermiteFinalizarAlmocoAntes`, `PermiteEntregarPosExpediente`, todos padrão `0`/Não) e posição ajustável do almoço (`AlmocoPosicaoJson`) sem alterar trajeto/km.
  - Horários validados pelo relógio oficial do servidor (`America/Sao_Paulo`, folga de 2 min no início, 2ª carga dentro do expediente liberada, descanso pós-expediente com opções Dormir Próximo / Ir para Base / Ir para Casa).
  - Retorno ao Depósito exibido como `DD/MM/AAAA - HH:MM` sempre que a data de retorno diferir da data inicial (e apenas `HH:MM` no mesmo dia).

---

## 8. Integração ERP SCI / CADREL e Implantação Eletroaço (Cliente 737)
- **Banco ERP de referência:** `192.168.14.1\TIDSCI`; depósito de saída fica no cadastro da loja `Emp04` (tabela `empresas`).
- **Importação via Excel (sem API):** cargas exportadas pelo CADREL (`Carga.app > Mostra Rotas > Imprime Romaneio`) podem ser importadas diretamente pela tela de Rotas (cria ou atualiza lotes existentes). Atenção à passagem do parâmetro `@Carga` quando o relatório CADREL é chamado a partir do módulo `Carga.app`.
- **Comparativos de economia de rota:**
  - A ordem original do cliente no ERP fica em `CargaPedidos.LongLivre1`.
  - Sempre manter **uma linha única por carga** (sem duplicar registros) nos relatórios comparativos de km, tempo e economia de combustível.
- **Padrão visual de propostas/relatórios:** usar identidade Startapp + logo MagicRoute (`padrao-pdf-startapp/`), linguagem técnica e objetiva voltada a provar retorno real com números do cliente.
