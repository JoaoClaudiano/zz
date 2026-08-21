# Painel comparativo de doenças respiratórias por unidade de saúde

Painel web para comparar a incidência de casos respiratórios (CID-10, capítulo J)
entre diferentes UPAs, postos de saúde ou hospitais de referência — por exemplo,
a região do Terminal do Papicu vs. Itaperi/Serrinha, em Fortaleza-CE.

## Como usar

1. Abra o site publicado (ou o `index.html` localmente).
2. Cadastre as unidades que quer comparar (nome, bairro, tipo).
3. Lance os dados mês a mês — os números vêm do TabNet/SIH-SUS, do SISAB
   ou de qualquer outra fonte que você tenha apurado manualmente.
4. Marque duas ou mais unidades na seção "Comparar" para ver os indicadores e o gráfico.

## Funcionalidades principais

- Cadastro de unidades de saúde e seleção para comparação.
- Lançamento manual de dados por mês (`AAAA-MM`) com validações de consistência.
- Importação de CSV com relatório de erros por linha.
- Comparação com filtro por período (todos os meses, últimos 12 meses e por ano).
- Métricas por unidade: total respiratório, taxa respiratória, variação mensal e tendência.
- Exportação e importação de backup completo em JSON.
- Confirmação antes de remover unidade ou registro.
- Fallback de mensagem quando o Chart.js não estiver disponível.

## Sobre os dados

Este painel **não busca dados automaticamente** do DATASUS — não existe API
pública de internações liberada para uso direto do navegador. A entrada de
dados é manual ou via importação de CSV simples (`ano-mes,casos_resp,total`).

Os dados ficam salvos no `localStorage` do navegador. Para manter cópia externa,
use o recurso de backup JSON.

## Publicando no GitHub Pages

1. Crie um repositório no GitHub e suba este conteúdo (veja instruções no chat).
2. Em **Settings > Pages**, em "Source", selecione a branch `main` e a pasta `/root`.
3. Salve — o GitHub publica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

## Licença

Uso livre para fins pessoais e educacionais.
