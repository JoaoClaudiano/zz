(function () {
  var STORE_KEY = 'painel-respiratorio-state';
  var PALETTE = ['#2E6E62', '#C98A2E', '#4A3AA7', '#C1442D', '#1BAF7A', '#2A78D6', '#E87BA4', '#008300'];

  var state = {
    units: [],
    data: {},
    compare: [],
    selectedUnit: null,
    periodFilter: 'all'
  };
  var ui = {
    dataToast: '',
    csvErrors: [],
    backupToast: ''
  };
  var chart = null;
  var root = document.getElementById('app-root');

  function uid() {
    return 'u' + Math.random().toString(36).slice(2, 9);
  }

  function nextColor() {
    var used = state.units.map(function (u) { return u.color; });
    for (var i = 0; i < PALETTE.length; i++) {
      if (used.indexOf(PALETTE[i]) === -1) return PALETTE[i];
    }
    return PALETTE[state.units.length % PALETTE.length];
  }

  function normalizeNumber(v) {
    if (v === undefined || v === null || v === '') return undefined;
    var n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }

  function isValidMonth(mes) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes || ''));
  }

  function validateRow(mes, resp, total) {
    var errors = [];
    if (!isValidMonth(mes)) errors.push('mês inválido (use AAAA-MM)');

    var nResp = normalizeNumber(resp);
    if (!Number.isFinite(nResp) || nResp < 0 || !Number.isInteger(nResp)) {
      errors.push('casos respiratórios deve ser inteiro >= 0');
    }

    var nTotal = normalizeNumber(total);
    if (nTotal !== undefined && (!Number.isFinite(nTotal) || nTotal < 0 || !Number.isInteger(nTotal))) {
      errors.push('total de casos deve ser inteiro >= 0');
    }

    if (Number.isFinite(nResp) && Number.isFinite(nTotal) && nTotal < nResp) {
      errors.push('total de casos não pode ser menor que respiratórios');
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      row: {
        mes: String(mes),
        resp: Number(nResp),
        total: nTotal === undefined ? undefined : Number(nTotal)
      }
    };
  }

  function totalResp(unitId, months) {
    var monthSet = months ? months.reduce(function (acc, m) { acc[m] = true; return acc; }, {}) : null;
    return (state.data[unitId] || []).reduce(function (acc, r) {
      if (monthSet && !monthSet[r.mes]) return acc;
      return acc + (Number(r.resp) || 0);
    }, 0);
  }

  function getAllMonths(unitIds) {
    var set = {};
    unitIds.forEach(function (id) {
      (state.data[id] || []).forEach(function (row) { set[row.mes] = true; });
    });
    return Object.keys(set).filter(isValidMonth).sort();
  }

  function getFilteredMonths(unitIds) {
    var months = getAllMonths(unitIds);
    if (state.periodFilter === 'all') return months;
    if (state.periodFilter === 'last12') return months.slice(-12);
    if (/^\d{4}$/.test(state.periodFilter)) {
      return months.filter(function (m) { return m.slice(0, 4) === state.periodFilter; });
    }
    return months;
  }

  function getAvailableYears() {
    var set = {};
    state.units.forEach(function (u) {
      (state.data[u.id] || []).forEach(function (row) {
        if (isValidMonth(row.mes)) set[row.mes.slice(0, 4)] = true;
      });
    });
    return Object.keys(set).sort();
  }

  function getTrend(rowsByMonth, months) {
    var points = months
      .map(function (m) { return { mes: m, v: rowsByMonth[m] }; })
      .filter(function (x) { return x.v !== undefined && x.v !== null; });

    if (points.length < 2) return 'insuficiente';
    var first = points[0].v;
    var last = points[points.length - 1].v;
    var diff = last - first;
    if (Math.abs(diff) <= 1) return 'estável';
    return diff > 0 ? 'alta' : 'queda';
  }

  function getVariation(rowsByMonth, months) {
    var points = months
      .map(function (m) { return rowsByMonth[m]; })
      .filter(function (v) { return v !== undefined && v !== null; });

    if (points.length < 2) return '—';
    var prev = points[points.length - 2];
    var curr = points[points.length - 1];
    var diff = curr - prev;
    var sign = diff > 0 ? '+' : '';
    return sign + diff;
  }

  function ensureStateShape(rawState) {
    var candidate = rawState && typeof rawState === 'object' ? rawState : {};
    var next = {
      units: Array.isArray(candidate.units) ? candidate.units : [],
      data: candidate.data && typeof candidate.data === 'object' ? candidate.data : {},
      compare: Array.isArray(candidate.compare) ? candidate.compare : [],
      selectedUnit: candidate.selectedUnit || null,
      periodFilter: candidate.periodFilter || 'all'
    };

    next.units = next.units
      .filter(function (u) { return u && u.id && u.name; })
      .map(function (u, idx) {
        return {
          id: String(u.id),
          name: String(u.name),
          bairro: String(u.bairro || ''),
          tipo: String(u.tipo || 'Outro'),
          color: /^#[0-9A-Fa-f]{6}$/.test(String(u.color || '')) ? u.color : PALETTE[idx % PALETTE.length]
        };
      });

    var validIds = next.units.reduce(function (acc, u) { acc[u.id] = true; return acc; }, {});
    var cleanedData = {};

    Object.keys(next.data).forEach(function (unitId) {
      if (!validIds[unitId] || !Array.isArray(next.data[unitId])) return;
      var rows = [];
      next.data[unitId].forEach(function (r) {
        var check = validateRow(r.mes, r.resp, r.total);
        if (check.ok) rows.push(check.row);
      });
      cleanedData[unitId] = rows;
    });

    next.data = cleanedData;
    next.compare = next.compare.filter(function (id) { return validIds[id]; });
    if (!next.selectedUnit || !validIds[next.selectedUnit]) {
      next.selectedUnit = next.units[0] ? next.units[0].id : null;
    }
    if (next.periodFilter !== 'all' && next.periodFilter !== 'last12' && !/^\d{4}$/.test(next.periodFilter)) {
      next.periodFilter = 'all';
    }
    return next;
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Falha ao salvar', e);
    }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        state = ensureStateShape(parsed);
      }
    } catch (e) {
      state = ensureStateShape({});
    }
  }

  function render() {
    var html = '';

    html += '<div class="masthead">' +
      '<p class="eyebrow">Vigilância em saúde &mdash; painel comparativo</p>' +
      '<h1>Internações e atendimentos por causas respiratórias</h1>' +
      '<div class="meta-row">' +
        '<span>UNIDADES CADASTRADAS: ' + state.units.length + '</span>' +
        '<span>FONTE DOS DADOS: informada manualmente pelo usuário (TabNet/SIH, SISAB ou CNES)</span>' +
        '<span>CID-10: capítulo J (J00&ndash;J99)</span>' +
      '</div>' +
    '</div>';

    html += '<section id="sec-units">' +
      '<h2>Unidades</h2>' +
      '<p class="section-sub">Cadastre os postos, UPAs ou hospitais de referência de cada região que você quer comparar.</p>';

    if (state.units.length === 0) {
      html += '<div class="empty">Nenhuma unidade cadastrada ainda.<br><b>Adicione a primeira unidade abaixo</b> &mdash; ex: "UPA Papicu" ou "HGF (ref. Papicu)".</div>';
    } else {
      html += '<div class="unit-grid">';
      state.units.forEach(function (u) {
        var tot = totalResp(u.id);
        html += '<div class="unit-card" style="--card-color:' + u.color + '">' +
          '<p class="name">' + escapeHtml(u.name) + '</p>' +
          '<p class="bairro">' + escapeHtml(u.bairro || 'bairro não informado') + '</p>' +
          '<span class="badge">' + escapeHtml(u.tipo) + '</span>' +
          '<p class="unit-stats">Casos respiratórios (total): <b>' + tot + '</b></p>' +
          '<div class="unit-actions">' +
            '<button class="small" aria-label="Selecionar unidade ' + escapeHtml(u.name) + ' para lançar dados" data-action="select-unit" data-id="' + u.id + '">Lançar dados</button>' +
            '<button class="small danger" aria-label="Remover unidade ' + escapeHtml(u.name) + '" data-action="delete-unit" data-id="' + u.id + '">Remover</button>' +
          '</div>' +
        '</div>';
      });
      html += '</div>';
    }

    html += '<form id="form-add-unit" class="inline-form">' +
      '<div><label for="f-name">Nome da unidade</label><input id="f-name" placeholder="UPA Itaperi" required></div>' +
      '<div><label for="f-bairro">Bairro / região</label><input id="f-bairro" placeholder="Itaperi"></div>' +
      '<div><label for="f-tipo">Tipo</label><select id="f-tipo">' +
        '<option>UPA</option><option>Posto de saúde / UBS</option><option>Hospital de referência</option><option>Outro</option>' +
      '</select></div>' +
      '<div><button type="submit" class="primary">Adicionar unidade</button></div>' +
    '</form>' +
    '</section>';

    html += '<section id="sec-data">' +
      '<h2>Lançar dados</h2>' +
      '<p class="section-sub">Digite os números que você tirou do TabNet/SIH (internações) ou do SISAB (atendimentos), mês a mês. Ou importe um CSV.</p>';

    if (state.units.length === 0) {
      html += '<div class="empty">Cadastre uma unidade primeiro para poder lançar dados.</div>';
    } else {
      html += '<div style="margin-bottom:10px;"><label for="sel-unit">Unidade</label><select id="sel-unit" style="max-width:280px;">';
      state.units.forEach(function (u) {
        html += '<option value="' + u.id + '"' + (u.id === state.selectedUnit ? ' selected' : '') + '>' + escapeHtml(u.name) + '</option>';
      });
      html += '</select></div>';

      html += '<form id="form-add-row" class="inline-form">' +
        '<div><label for="r-mes">Mês</label><input id="r-mes" type="month" required></div>' +
        '<div><label for="r-resp">Casos respiratórios</label><input id="r-resp" type="number" min="0" step="1" required></div>' +
        '<div><label for="r-total">Total de casos (opcional)</label><input id="r-total" type="number" min="0" step="1"></div>' +
        '<div><button type="submit" class="primary">Adicionar</button></div>' +
      '</form>';

      html += '<details><summary>Importar CSV em vez de digitar linha por linha</summary>' +
        '<div class="csv-help">Formato esperado, uma linha por mês:<br>ano-mes,casos_respiratorios,casos_totais(opcional)<br>2024-01,34,210<br>2024-02,41,198</div>' +
        '<textarea id="csv-input" placeholder="2024-01,34,210&#10;2024-02,41,198"></textarea>' +
        '<div style="margin-top:8px;"><button id="btn-import-csv">Importar para a unidade selecionada</button></div>' +
      '</details>';

      var rows = (state.data[state.selectedUnit] || []).slice().sort(function (a, b) { return a.mes < b.mes ? -1 : 1; });
      if (rows.length) {
        html += '<table><thead><tr><th>Mês</th><th>Resp.</th><th>Total</th><th></th></tr></thead><tbody>';
        rows.forEach(function (r) {
          html += '<tr><td>' + r.mes + '</td><td>' + r.resp + '</td><td>' + (r.total !== undefined ? r.total : '&mdash;') + '</td>' +
            '<td><button class="small danger" aria-label="Remover registro do mês ' + r.mes + '" data-action="delete-row" data-unit="' + state.selectedUnit + '" data-mes="' + r.mes + '">remover</button></td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '<div id="toast-data" class="toast" role="status" aria-live="polite"></div>';
      if (ui.csvErrors.length) {
        html += '<div id="csv-errors" class="error-list"><b>Erros encontrados no CSV:</b><ul>' + ui.csvErrors.map(function (msg) {
          return '<li>' + escapeHtml(msg) + '</li>';
        }).join('') + '</ul></div>';
      } else {
        html += '<div id="csv-errors"></div>';
      }
    }
    html += '</section>';

    html += '<section id="sec-compare">' +
      '<h2>Comparar regiões</h2>' +
      '<p class="section-sub">Selecione 2 ou mais unidades para comparar a incidência respiratória ao longo do tempo.</p>';

    if (state.units.length < 2) {
      html += '<div class="empty">Cadastre pelo menos <b>duas unidades</b> com dados lançados para comparar.</div>';
    } else {
      html += '<div class="checks">';
      state.units.forEach(function (u) {
        var checked = state.compare.indexOf(u.id) !== -1 ? ' checked' : '';
        html += '<label class="check-item"><input type="checkbox" aria-label="Comparar unidade ' + escapeHtml(u.name) + '" data-action="toggle-compare" data-id="' + u.id + '"' + checked + '>' +
          '<span class="swatch" style="background:' + u.color + '"></span>' + escapeHtml(u.name) + '</label>';
      });
      html += '</div>';

      var years = getAvailableYears();
      html += '<div class="period-filter-wrap"><label for="period-filter">Período</label><select id="period-filter">' +
        '<option value="all"' + (state.periodFilter === 'all' ? ' selected' : '') + '>Todos os meses</option>' +
        '<option value="last12"' + (state.periodFilter === 'last12' ? ' selected' : '') + '>Últimos 12 meses</option>';
      years.forEach(function (y) {
        html += '<option value="' + y + '"' + (state.periodFilter === y ? ' selected' : '') + '>Ano ' + y + '</option>';
      });
      html += '</select></div>';

      var sel = state.compare.filter(function (id) { return state.units.some(function (u) { return u.id === id; }); });
      if (sel.length >= 2) {
        var months = getFilteredMonths(sel);
        html += '<div class="metric-row">';
        sel.forEach(function (id) {
          var u = state.units.find(function (x) { return x.id === id; });
          var byMonthResp = {};
          var byMonthTotal = {};
          (state.data[id] || []).forEach(function (r) {
            byMonthResp[r.mes] = r.resp;
            byMonthTotal[r.mes] = r.total;
          });
          var tot = totalResp(id, months);
          var totalGeral = months.reduce(function (acc, m) {
            return Number.isFinite(byMonthTotal[m]) ? acc + byMonthTotal[m] : acc;
          }, 0);
          var taxa = totalGeral > 0 ? ((tot / totalGeral) * 100).toFixed(1) + '%' : '—';
          var variacao = getVariation(byMonthResp, months);
          var tendencia = getTrend(byMonthResp, months);
          html += '<div class="metric-card" style="--card-color:' + u.color + '">' +
            '<p class="m-label">' + escapeHtml(u.name) + '</p>' +
            '<p class="m-value">' + tot + '</p>' +
            '<p class="m-label">taxa respiratória: ' + taxa + '</p>' +
            '<p class="m-label">variação mensal: ' + variacao + '</p>' +
            '<p class="m-label">tendência: ' + tendencia + '</p>' +
          '</div>';
        });
        html += '</div>';
        html += '<div id="chart-fallback" class="toast" role="status" aria-live="polite"></div>';
        html += '<div style="position:relative; height:300px;"><canvas id="chart-compare" role="img" aria-label="Gráfico de linha comparando casos respiratórios mensais entre as unidades selecionadas"></canvas></div>';
      } else {
        html += '<div class="empty">Marque pelo menos <b>duas unidades</b> para ver o gráfico.</div>';
      }
    }
    html += '</section>';

    html += '<section id="sec-backup">' +
      '<h2>Backup dos dados</h2>' +
      '<p class="section-sub">Exporte um arquivo JSON completo para guardar os dados fora do navegador e importe quando precisar restaurar.</p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">' +
        '<button id="btn-export-backup" class="primary">Exportar backup JSON</button>' +
        '<label for="backup-file" class="sr-only">Selecionar arquivo de backup</label>' +
        '<input id="backup-file" type="file" accept="application/json" aria-label="Selecionar arquivo JSON de backup" style="max-width:260px;">' +
        '<button id="btn-import-backup">Importar backup JSON</button>' +
      '</div>' +
      '<div id="toast-backup" class="toast" role="status" aria-live="polite"></div>' +
    '</section>';

    root.innerHTML = html;
    var dataToast = document.getElementById('toast-data');
    if (dataToast) dataToast.textContent = ui.dataToast;
    var backupToast = document.getElementById('toast-backup');
    if (backupToast) backupToast.textContent = ui.backupToast;
    attachHandlers();
    drawChart();
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function attachHandlers() {
    var formUnit = document.getElementById('form-add-unit');
    if (formUnit) {
      formUnit.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = document.getElementById('f-name').value.trim();
        if (!name) return;
        var unit = {
          id: uid(),
          name: name,
          bairro: document.getElementById('f-bairro').value.trim(),
          tipo: document.getElementById('f-tipo').value,
          color: nextColor()
        };
        state.units.push(unit);
        state.data[unit.id] = [];
        state.selectedUnit = unit.id;
        ui.dataToast = '';
        ui.csvErrors = [];
        save();
        render();
      });
    }

    root.querySelectorAll('[data-action="delete-unit"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var unit = state.units.find(function (u) { return u.id === id; });
        if (!window.confirm('Tem certeza que deseja remover a unidade "' + (unit ? unit.name : id) + '"? Esta ação não pode ser desfeita.')) {
          return;
        }
        state.units = state.units.filter(function (u) { return u.id !== id; });
        delete state.data[id];
        state.compare = state.compare.filter(function (x) { return x !== id; });
        if (state.selectedUnit === id) state.selectedUnit = state.units[0] ? state.units[0].id : null;
        ui.dataToast = '';
        ui.csvErrors = [];
        save();
        render();
      });
    });

    root.querySelectorAll('[data-action="select-unit"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedUnit = btn.getAttribute('data-id');
        save();
        render();
        var el = document.getElementById('sec-data');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    var selUnit = document.getElementById('sel-unit');
    if (selUnit) {
      selUnit.addEventListener('change', function () {
        state.selectedUnit = selUnit.value;
        save();
        render();
      });
    }

    var formRow = document.getElementById('form-add-row');
    if (formRow) {
      formRow.addEventListener('submit', function (e) {
        e.preventDefault();
        var mes = document.getElementById('r-mes').value;
        var resp = document.getElementById('r-resp').value;
        var total = document.getElementById('r-total').value;
        var check = validateRow(mes, resp, total);

        if (!check.ok) {
          ui.dataToast = check.errors.join('. ') + '.';
          return;
        }

        var arr = state.data[state.selectedUnit] || (state.data[state.selectedUnit] = []);
        var existing = arr.find(function (r) { return r.mes === check.row.mes; });
        if (existing) {
          existing.resp = check.row.resp;
          existing.total = check.row.total;
        } else {
          arr.push(check.row);
        }
        ui.dataToast = 'Registro salvo com sucesso.';
        ui.csvErrors = [];
        save();
        render();
      });
    }

    root.querySelectorAll('[data-action="delete-row"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var unitId = btn.getAttribute('data-unit');
        var mes = btn.getAttribute('data-mes');
        if (!window.confirm('Tem certeza que deseja remover o registro do mês ' + mes + '?')) {
          return;
        }
        state.data[unitId] = (state.data[unitId] || []).filter(function (r) { return r.mes !== mes; });
        ui.dataToast = '';
        ui.csvErrors = [];
        save();
        render();
      });
    });

    var btnCsv = document.getElementById('btn-import-csv');
    if (btnCsv) {
      btnCsv.addEventListener('click', function (e) {
        e.preventDefault();
        var raw = document.getElementById('csv-input').value.trim();
        if (!raw) return;

        var lines = raw.split(/\r?\n/);
        var arr = state.data[state.selectedUnit] || (state.data[state.selectedUnit] = []);
        var count = 0;
        var errors = [];

        lines.forEach(function (line, idx) {
          if (!line.trim()) return;
          var parts = line.split(',').map(function (p) { return p.trim(); });
          if (parts.length < 2 || parts.length > 3) {
            errors.push('Linha ' + (idx + 1) + ': formato inválido, use "AAAA-MM,resp[,total]"');
            return;
          }

          var check = validateRow(parts[0], parts[1], parts[2]);
          if (!check.ok) {
            errors.push('Linha ' + (idx + 1) + ': ' + check.errors.join('; '));
            return;
          }

          var existing = arr.find(function (r) { return r.mes === check.row.mes; });
          if (existing) {
            existing.resp = check.row.resp;
            existing.total = check.row.total;
          } else {
            arr.push(check.row);
          }
          count++;
        });

        ui.dataToast = count
          ? (count + ' linha(s) importada(s) com sucesso.')
          : 'Nenhuma linha válida importada.';
        ui.csvErrors = errors;
        save();
        render();
      });
    }

    root.querySelectorAll('[data-action="toggle-compare"]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        var id = chk.getAttribute('data-id');
        if (chk.checked) {
          if (state.compare.indexOf(id) === -1) state.compare.push(id);
        } else {
          state.compare = state.compare.filter(function (x) { return x !== id; });
        }
        save();
        render();
      });
    });

    var periodFilter = document.getElementById('period-filter');
    if (periodFilter) {
      periodFilter.addEventListener('change', function () {
        state.periodFilter = periodFilter.value;
        save();
        render();
      });
    }

    var btnExport = document.getElementById('btn-export-backup');
    if (btnExport) {
      btnExport.addEventListener('click', function () {
        var payload = {
          exportedAt: new Date().toISOString(),
          state: state
        };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'painel-respiratorio-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        ui.backupToast = 'Backup exportado com sucesso.';
        render();
      });
    }

    var btnImport = document.getElementById('btn-import-backup');
    if (btnImport) {
      btnImport.addEventListener('click', function () {
        var input = document.getElementById('backup-file');
        if (!input || !input.files || !input.files[0]) {
          ui.backupToast = 'Selecione um arquivo JSON para importar.';
          render();
          return;
        }

        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(reader.result);
            var candidate = parsed && parsed.state ? parsed.state : parsed;
            state = ensureStateShape(candidate);
            ui.dataToast = '';
            ui.csvErrors = [];
            save();
            ui.backupToast = 'Backup importado com sucesso.';
            render();
          } catch (err) {
            ui.backupToast = 'Falha ao importar backup: JSON inválido.';
            render();
          }
        };
        reader.onerror = function () {
          ui.backupToast = 'Falha ao ler o arquivo de backup.';
          render();
        };
        reader.readAsText(input.files[0]);
      });
    }
  }

  function drawChart() {
    if (chart) {
      chart.destroy();
      chart = null;
    }

    var canvas = document.getElementById('chart-compare');
    if (!canvas) return;

    var sel = state.compare.filter(function (id) {
      return state.units.some(function (u) { return u.id === id; });
    });

    if (sel.length < 2) return;

    var months = getFilteredMonths(sel);
    var fallback = document.getElementById('chart-fallback');

    if (typeof window.Chart === 'undefined') {
      if (fallback) fallback.textContent = 'Não foi possível carregar o gráfico (Chart.js indisponível). Recarregue a página ou verifique sua conexão.';
      return;
    }

    if (fallback) fallback.textContent = '';

    var datasets = sel.map(function (id) {
      var u = state.units.find(function (x) { return x.id === id; });
      var byMonth = {};
      (state.data[id] || []).forEach(function (r) { byMonth[r.mes] = r.resp; });
      return {
        label: u.name,
        data: months.map(function (m) { return byMonth[m] !== undefined ? byMonth[m] : null; }),
        borderColor: u.color,
        backgroundColor: u.color,
        spanGaps: true,
        tension: 0.15,
        pointRadius: 3
      };
    });

    chart = new window.Chart(canvas, {
      type: 'line',
      data: { labels: months, datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
        plugins: {
          legend: { display: true, position: 'top', labels: { boxWidth: 10, font: { size: 11 } } }
        }
      }
    });
  }

  load();
  render();
})();
