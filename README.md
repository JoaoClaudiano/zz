# Painel comparativo de doenças respiratórias por unidade de saúde

Painel web com backend intermediário para:

- Buscar automaticamente unidades de saúde (UPA, UBS, hospitais) por região;
- Consultar séries mensais de atendimentos/internações respiratórias;
- Exibir os dados em tabela, gráfico e mapa geolocalizado.

## Arquitetura

- **Frontend estático**: `index.html`, `styles.css`, `app.js`
- **Backend/API intermediária**: `server.js`
- **Fontes normalizadas locais (simulação ETL)**:
  - `data/cnes_units.json` (cadastro CNES de unidades)
  - `data/respiratory_monthly.json` (produção mensal SIH/SUS e SISAB)

O backend atua como proxy/camada de normalização, com cache em memória e atualização periódica.

## Endpoints

- `GET /api/health`  
  status da API e última atualização em cache.

- `GET /api/units?city=&district=&type=&q=`  
  busca automática de unidades por filtros de região/tipo/texto.

- `GET /api/series?unitId=<ID>&from=AAAA-MM&to=AAAA-MM`  
  série mensal respiratória da unidade (deduplicada por competência).

## Como executar

```bash
npm install
npm start
```

Acesse: `http://localhost:3000`

## Regras implementadas

- Competência mensal validada em formato `AAAA-MM`;
- Deduplicação por mês mantendo o registro mais recente;
- Consistência entre casos respiratórios e casos totais;
- Exibição de fonte e última atualização no painel.

## Observações

- O projeto está preparado para plugar conectores reais de CNES/SIH/SISAB no backend.
- No estado atual, os dados vêm dos arquivos em `data/` para garantir execução local estável.
