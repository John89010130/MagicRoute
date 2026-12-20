-- ============================================================================
-- SELECT PADRÃO — EXPORTAÇÃO DE CARGAS PARA EXCEL (ERP TID SCI -> MAGICROUTE)
-- ============================================================================
-- Como usar:
--   1. Informe @NrCarga para exportar uma carga específica (ex.: 1536),
--      OU deixe @NrCarga = NULL e filtre por período (@DataInicial / @DataFinal)
--      para exportar várias cargas no mesmo Excel de uma só vez.
--   2. Exporte o resultado diretamente para Excel (.xlsx ou .csv).
--   3. Importe o arquivo no MagicRoute (menu Rotas -> Importar Excel).
--      O sistema cria automaticamente a rota se a carga ainda não existir,
--      ou atualiza cabeçalho e pedidos se a carga já existir.
--
-- Obs.: Ajuste o nome do banco da empresa (TID_EMP04) conforme a filial/cliente.
-- ============================================================================

DECLARE @NrCarga     INT  = 1536;          -- Informe o nº da carga ou NULL para buscar por período
DECLARE @DataInicial DATE = NULL;          -- Ex.: '2026-12-01' (usado quando @NrCarga IS NULL)
DECLARE @DataFinal   DATE = NULL;          -- Ex.: '2026-12-31' (usado quando @NrCarga IS NULL)
DECLARE @LocalPadrao INT  = 1;             -- Código do Local de Saída/Chegada cadastrado no MagicRoute (1 = Loja)

SELECT
    -- ===================== DADOS DA CARGA / ROTA (Lotes) =====================
    c.NrLancto                                                                AS NumeroCarga,
    CONVERT(VARCHAR(10),
        CASE
            WHEN c.DataProgramadaSaida > 0 THEN DATEADD(DAY, c.DataProgramadaSaida, '1800-12-28')
            WHEN c.DataSaida > 0           THEN DATEADD(DAY, c.DataSaida, '1800-12-28')
            ELSE DATEADD(DAY, c.DataLancto, '1800-12-28')
        END, 103)                                                             AS DataCarga,
    LEFT(LTRIM(RTRIM(
        REPLACE(REPLACE(ISNULL(c.Descricao, ''), CHAR(13), ' '), CHAR(10), ' ')
    )), 255)                                                                  AS DescricaoCarga,
    ISNULL(c.CodigoMotorista, 0)                                              AS CodigoMotorista,
    LTRIM(RTRIM(ISNULL(mot.NOMEMOTORISTA, '')))                               AS NomeMotorista,
    COALESCE(NULLIF(c.CodigoVeiculo, 0), NULLIF(mot.CODIGOVEICULO, 0), 0)     AS CodigoVeiculo,
    LTRIM(RTRIM(ISNULL(vei.DESCRICAO, '')))                                   AS NomeVeiculo,
    LTRIM(RTRIM(ISNULL(vei.PLACA, '')))                                       AS PlacaVeiculo,
    '07:00'                                                                   AS HoraSaidaPrevista,
    @LocalPadrao                                                              AS CodigoLocalSaida,
    @LocalPadrao                                                              AS CodigoLocalChegada,

    -- =================== DADOS DO PEDIDO / ENTREGA (LotesEntregas) ===================
    CAST(cp.NrPedido AS VARCHAR(50))                                          AS NumeroPedido,
    CASE
        WHEN ISNULL(nfs.NRNFSAIDA, 0) IN (0, 999999)
            THEN CAST(cp.NrPedido AS VARCHAR(50))
        ELSE CAST(nfs.NRNFSAIDA AS VARCHAR(50))
    END                                                                       AS NrNotaFiscal,
    CASE
        WHEN ISNULL(cp.LongLivre1, 0) > 0 THEN cp.LongLivre1
        ELSE ROW_NUMBER() OVER (PARTITION BY cp.NrLanctoCarga ORDER BY cp.NrPedido)
    END                                                                       AS SequenciaOriginal,
    CONVERT(VARCHAR(10), DATEADD(DAY, nfs.DATAEMISSAO, '1800-12-28'), 103)    AS DataPedido,
    CONVERT(VARCHAR(10),
        CASE
            WHEN nfs.DATAENTREGA > 0       THEN DATEADD(DAY, nfs.DATAENTREGA, '1800-12-28')
            WHEN c.DataProgramadaSaida > 0 THEN DATEADD(DAY, c.DataProgramadaSaida, '1800-12-28')
            ELSE DATEADD(DAY, c.DataLancto, '1800-12-28')
        END, 103)                                                             AS DataEntrega,
    LEFT(LTRIM(RTRIM(
        REPLACE(REPLACE(ISNULL(cli.RAZAOSOCIAL, ''), CHAR(13), ' '), CHAR(10), ' ')
    )), 50)                                                                   AS NomeCliente,
    LEFT(LTRIM(RTRIM(ISNULL(co.NomeRecebedor, ''))), 50)                      AS NomeRecebimento,
    LEFT(LTRIM(RTRIM(
        COALESCE(
            NULLIF(LTRIM(RTRIM(co.TelefoneRecebedor)), ''),
            NULLIF(LTRIM(RTRIM(tel.TELEFCLIENTE)), ''),
            ''
        )
    )), 30)                                                                   AS TelefoneContato,
    LEFT(LTRIM(RTRIM(
        REPLACE(REPLACE(
            COALESCE(NULLIF(LTRIM(RTRIM(co.ENDERECO)), ''), cli.ENDERECO, ''),
        CHAR(13), ' '), CHAR(10), ' ')
    )), 255)                                                                  AS EnderecoEntrega,
    LEFT(LTRIM(RTRIM(
        COALESCE(NULLIF(LTRIM(RTRIM(co.BAIRRO)), ''), cli.BAIRRO, '')
    )), 50)                                                                   AS Bairro,
    LEFT(LTRIM(RTRIM(
        COALESCE(NULLIF(LTRIM(RTRIM(co.CIDADE)), ''), cli.CIDADE, '')
    )), 50)                                                                   AS Cidade,
    LEFT(LTRIM(RTRIM(
        COALESCE(NULLIF(LTRIM(RTRIM(co.CODIGOUF)), ''), cli.CODIGOUF, '')
    )), 10)                                                                   AS UFEntrega,
    LEFT(LTRIM(RTRIM(
        REPLACE(COALESCE(NULLIF(LTRIM(RTRIM(co.CEPCLIENTE)), ''), cli.CEPCLIENTE, ''), '-', '')
    )), 10)                                                                   AS CEP,
    LEFT(LTRIM(RTRIM(ISNULL(cond.DESCRICAOCONDICAOPAGTO, 'A Faturar'))), 50)  AS TipoPagamento,
    CAST(ISNULL(nfs.VALORTOTALNOTA, 0) AS DECIMAL(18, 2))                     AS ValorRecebido,
    ISNULL(LEFT(LTRIM(RTRIM(
        REPLACE(REPLACE(
            STUFF(
                CASE WHEN NULLIF(LTRIM(RTRIM(co.REFERENCIA)), '') IS NOT NULL
                          AND UPPER(LTRIM(RTRIM(co.REFERENCIA))) <> 'PRINCIPAL'
                     THEN ' | Ref: ' + LTRIM(RTRIM(co.REFERENCIA)) ELSE '' END +
                CASE WHEN NULLIF(LTRIM(RTRIM(co.ComplementoEndereco)), '') IS NOT NULL
                     THEN ' | Comp: ' + LTRIM(RTRIM(co.ComplementoEndereco)) ELSE '' END +
                CASE WHEN NULLIF(LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(co.TelefoneRecebedor)), ''), tel.TELEFCLIENTE))), '') IS NOT NULL
                     THEN ' | Tel: ' + LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(co.TelefoneRecebedor)), ''), tel.TELEFCLIENTE))) ELSE '' END +
                CASE WHEN NULLIF(LTRIM(RTRIM(co.OBSERVACAO)), '') IS NOT NULL
                     THEN ' | ObsObra: ' + LTRIM(RTRIM(co.OBSERVACAO)) ELSE '' END +
                CASE WHEN NULLIF(LTRIM(RTRIM(nfs.OBSERVACAO)), '') IS NOT NULL
                     THEN ' | ObsPed: ' + LTRIM(RTRIM(nfs.OBSERVACAO)) ELSE '' END,
            1, 3, ''),
        CHAR(13), ' '), CHAR(10), ' ')
    )), 255), '')                                                             AS Observacoes,

    -- =================== CAMPOS OPCIONAIS (PREENCHÍVEIS NO EXCEL) ===================
    CAST('' AS VARCHAR(30))                                                   AS LatitudeEntrega,
    CAST('' AS VARCHAR(30))                                                   AS LongitudeEntrega,
    CAST('' AS VARCHAR(10))                                                   AS HoraRecebimentoInicio1,
    CAST('' AS VARCHAR(10))                                                   AS HoraRecebimentoFim1,
    CAST('' AS VARCHAR(10))                                                   AS HoraRecebimentoInicio2,
    CAST('' AS VARCHAR(10))                                                   AS HoraRecebimentoFim2

FROM TID_EMP04..Carga c
INNER JOIN TID_EMP04..CargaPedidos cp
        ON cp.NrLanctoCarga = c.NrLancto
INNER JOIN TID_EMP04..NotaFiscalSaidas nfs
        ON nfs.NRPEDIDO = cp.NrPedido
LEFT JOIN TID_EXETPS..Motoristas mot
       ON mot.CODIGOMOTORISTA = c.CodigoMotorista
LEFT JOIN TID_EXETPS..Veiculos vei
       ON vei.CODIGOVEICULO = COALESCE(NULLIF(c.CodigoVeiculo, 0), NULLIF(mot.CODIGOVEICULO, 0), 0)
LEFT JOIN TID_EXETPS..Clientes cli
       ON cli.CODIGOCLIENTE = nfs.CODIGOCLIENTE
LEFT JOIN TID_EXETPS..ClientesObras co
       ON co.CODIGOCLIENTE = nfs.CODIGOCLIENTE
      AND co.ITEM = nfs.OBRA
LEFT JOIN TID_EXETPS..CondicaoPagto cond
       ON cond.CODIGO = nfs.CODIGOCONDPAGTO
OUTER APPLY (
    SELECT TOP 1 ct.TELEFCLIENTE
    FROM TID_EXETPS..ClientesTelefones ct
    WHERE ct.CODIGOCLIENTE = nfs.CODIGOCLIENTE
      AND NULLIF(LTRIM(RTRIM(ct.TELEFCLIENTE)), '') IS NOT NULL
    ORDER BY ct.SEQUENCIA ASC
) tel
WHERE
    (@NrCarga IS NOT NULL AND c.NrLancto = @NrCarga)
    OR (
        @NrCarga IS NULL
        AND (@DataInicial IS NULL OR DATEADD(DAY, c.DataLancto, '1800-12-28') >= @DataInicial)
        AND (@DataFinal   IS NULL OR DATEADD(DAY, c.DataLancto, '1800-12-28') <= @DataFinal)
    )
ORDER BY
    c.NrLancto ASC,
    CASE WHEN ISNULL(cp.LongLivre1, 0) > 0 THEN cp.LongLivre1 ELSE 999999 END ASC,
    cp.NrPedido ASC;
