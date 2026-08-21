(function () {
  var PALETTE = ['#2E6E62', '#C98A2E', '#4A3AA7', '#C1442D', '#1BAF7A', '#2A78D6', '#E87BA4', '#008300'];
  var API_BASE = './api';

  var state = {
    query: {
      city: 'Fortaleza',
      district: '',
      type: '',
      q: ''
    },
    units: [],
    selectedUnitIds: [],
    compare: [],
    periodFilter: 'all',
    series: {},
    loading: {
      units: false,
      series: false
    },
    lastMeta: null,
    error: ''
  };

  var ui = {
    toast: '',
    detailsToast: ''
  };

  var chart = null;
  var map = null;
  var markerLayer = null;
  var root = document.getElementById('app-root');

  function isValidMonth(month) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''));
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function colorForId(id) {
    var idx = state.selectedUnitIds.indexOf(id);
    return PALETTE[idx >= 0 ? idx % PALETTE.length : 0];
  }

  function getAvailableYears() {
    var years = {};
    state.compare.forEach(function (id) {
      (state.series[id] || []).forEach(function (row) {
        if (isValidMonth(row.month)) years[row.month.slice(0, 4)] = true;
      });
    });
    return Object.keys(years).sort();
  }

  function getFilteredMonths() {
    var monthSet = {};
    state.compare.forEach(function (id) {
      (state.series[id] || []).forEach(function (row) {
        if (isValidMonth(row.month)) monthSet[row.month] = true;
      });
    });

    var months = Object.keys(monthSet).sort();
    if (state.periodFilter === 'all') return months;
    if (state.periodFilter === 'last12') return months.slice(-12);
    if (/^\d{4}$/.test(state.periodFilter)) {
      return months.filter(function (month) { return month.slice(0, 4) === state.periodFilter; });
    }
    return months;
  }

  function toMonthMap(rows) {
    return rows.reduce(function (acc, row) {
      acc[row.month] = row;
      return acc;
    }, {});
  }

  function totalResp(rows, months) {
    var map = toMonthMap(rows);
    return months.reduce(function (acc, month) {
      var item = map[month];
      return acc + (item ? item.respiratoryCases : 0);
    }, 0);
  }

  function totalCases(rows, months) {
    var map = toMonthMap(rows);
    return months.reduce(function (acc, month) {
      var item = map[month];
      return acc + (item ? item.totalCases : 0);
    }, 0);
  }

  function trend(rows, months) {
    var map = toMonthMap(rows);
    var points = months
      .map(function (month) { return map[month] ? map[month].respiratoryCases : null; })
      .filter(function (value) { return value !== null; });

    if (points.length < 2) return 'insuficiente';
    var diff = points[points.length - 1] - points[0];
    if (Math.abs(diff) <= 1) return 'estável';
    return diff > 0 ? 'alta' : 'queda';
  }

  function monthVariation(rows, months) {
    var map = toMonthMap(rows);
    var points = months
      .map(function (month) { return map[month] ? map[month].respiratoryCases : null; })
      .filter(function (value) { return value !== null; });

    if (points.length < 2) return '—';
    var diff = points[points.length - 1] - points[points.length - 2];
    return (diff > 0 ? '+' : '') + diff;
  }

  function queryString(params) {
    var usp = new URLSearchParams();
    Object.keys(params).forEach(function (key) {
      var val = params[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') usp.set(key, String(val).trim());
    });
    return usp.toString();
  }

  function fetchJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          throw new Error(body.error || ('Falha HTTP ' + res.status));
        });
      }
      return res.json();
    });
  }

  function loadUnits() {
    state.loading.units = true;
    state.error = '';
    render();

    var url = API_BASE + '/units?' + queryString(state.query);
    fetchJson(url)
      .then(function (payload) {
        state.units = payload.items || [];
        state.lastMeta = payload.meta || null;

        state.selectedUnitIds = state.selectedUnitIds.filter(function (id) {
          return state.units.some(function (unit) { return unit.id === id; });
        });
        state.compare = state.compare.filter(function (id) {
          return state.selectedUnitIds.indexOf(id) !== -1;
        });

        ui.toast = state.units.length + ' unidade(s) encontrada(s).';
        if (!state.units.length) {
          state.series = {};
          state.selectedUnitIds = [];
          state.compare = [];
        }
      })
      .catch(function (err) {
        state.error = err.message || 'Erro ao buscar unidades.';
      })
      .finally(function () {
        state.loading.units = false;
        render();
      });
  }

  function loadSeriesForUnits(unitIds) {
    var unique = unitIds.filter(function (id, idx) { return unitIds.indexOf(id) === idx; });
    if (!unique.length) {
      render();
      return;
    }

    state.loading.series = true;
    state.error = '';
    render();

    Promise.all(unique.map(function (unitId) {
      return fetchJson(API_BASE + '/series?' + queryString({ unitId: unitId }))
        .then(function (payload) {
          var rows = Array.isArray(payload.rows) ? payload.rows : [];
          var dedup = {};

          rows.forEach(function (row) {
            if (!isValidMonth(row.month)) return;
            var prev = dedup[row.month];
            if (!prev || String(prev.updatedAt || '') < String(row.updatedAt || '')) {
              dedup[row.month] = {
                month: row.month,
                respiratoryCases: Number(row.respiratoryCases) || 0,
                totalCases: Number(row.totalCases) || 0,
                source: String(row.source || ''),
                updatedAt: String(row.updatedAt || '')
              };
            }
          });

          state.series[unitId] = Object.keys(dedup).sort().map(function (month) { return dedup[month]; });
        });
    }))
      .catch(function (err) {
        state.error = err.message || 'Erro ao carregar séries mensais.';
      })
      .finally(function () {
        state.loading.series = false;
        render();
      });
  }

  function selectedUnits() {
    return state.units.filter(function (unit) {
      return state.selectedUnitIds.indexOf(unit.id) !== -1;
    });
  }

  function renderSearchTable() {
    if (!state.units.length) {
      return '<div class="empty">Nenhuma unidade encontrada para o filtro atual.</div>';
    }

    var rows = state.units.map(function (unit) {
      var selected = state.selectedUnitIds.indexOf(unit.id) !== -1;
      return '<tr>' +
        '<td><b>' + escapeHtml(unit.name) + '</b><br><span class="small-muted">CNES: ' + escapeHtml(unit.cnes) + '</span></td>' +
        '<td>' + escapeHtml(unit.type) + '</td>' +
        '<td>' + escapeHtml(unit.city) + ' / ' + escapeHtml(unit.district) + '</td>' +
        '<td>' + escapeHtml(unit.address || '—') + '</td>' +
        '<td>' +
          '<button class="small ' + (selected ? 'danger' : '') + '" data-action="toggle-select-unit" data-id="' + unit.id + '">' +
            (selected ? 'Remover' : 'Selecionar') +
          '</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '<table><thead><tr><th>Unidade</th><th>Tipo</th><th>Região</th><th>Endereço</th><th>Ação</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderSelectedCards() {
    var units = selectedUnits();
    if (!units.length) {
      return '<div class="empty">Selecione unidades para carregar automaticamente os dados mensais.</div>';
    }

    return '<div class="unit-grid">' + units.map(function (unit) {
      var checked = state.compare.indexOf(unit.id) !== -1 ? ' checked' : '';
      var rows = state.series[unit.id] || [];
      var last = rows.length ? rows[rows.length - 1].month : 'sem dados';
      return '<div class="unit-card" style="--card-color:' + colorForId(unit.id) + '">' +
        '<p class="name">' + escapeHtml(unit.name) + '</p>' +
        '<p class="bairro">' + escapeHtml(unit.city) + ' / ' + escapeHtml(unit.district) + '</p>' +
        '<span class="badge">' + escapeHtml(unit.type) + '</span>' +
        '<p class="unit-stats">Séries mensais: <b>' + rows.length + '</b> · Última competência: <b>' + escapeHtml(last) + '</b></p>' +
        '<label class="check-item"><input type="checkbox" data-action="toggle-compare" data-id="' + unit.id + '"' + checked + '>Comparar no gráfico</label>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderMetricsAndChart() {
    if (state.compare.length < 2) {
      return '<div class="empty">Marque pelo menos <b>duas unidades</b> para comparar.</div>';
    }

    var months = getFilteredMonths();
    if (!months.length) {
      return '<div class="empty">Não há dados mensais no período selecionado.</div>';
    }

    var cards = state.compare.map(function (id) {
      var unit = state.units.find(function (item) { return item.id === id; });
      if (!unit) return '';
      var rows = state.series[id] || [];
      var totalRespValue = totalResp(rows, months);
      var totalCasesValue = totalCases(rows, months);
      var rate = totalCasesValue > 0 ? ((totalRespValue / totalCasesValue) * 100).toFixed(1) + '%' : '—';
      return '<div class="metric-card" style="--card-color:' + colorForId(id) + '">' +
        '<p class="m-label">' + escapeHtml(unit.name) + '</p>' +
        '<p class="m-value">' + totalRespValue + '</p>' +
        '<p class="m-label">taxa respiratória: ' + rate + '</p>' +
        '<p class="m-label">variação mensal: ' + monthVariation(rows, months) + '</p>' +
        '<p class="m-label">tendência: ' + trend(rows, months) + '</p>' +
      '</div>';
    }).join('');

    var years = getAvailableYears();
    var options = '<option value="all"' + (state.periodFilter === 'all' ? ' selected' : '') + '>Todos os meses</option>' +
      '<option value="last12"' + (state.periodFilter === 'last12' ? ' selected' : '') + '>Últimos 12 meses</option>' +
      years.map(function (year) {
        return '<option value="' + year + '"' + (state.periodFilter === year ? ' selected' : '') + '>Ano ' + year + '</option>';
      }).join('');

    return '<div class="period-filter-wrap"><label for="period-filter">Período</label><select id="period-filter">' + options + '</select></div>' +
      '<div class="metric-row">' + cards + '</div>' +
      '<div id="chart-fallback" class="toast" role="status" aria-live="polite"></div>' +
      '<div style="position:relative;height:320px;"><canvas id="chart-compare" role="img" aria-label="Gráfico comparativo mensal de doenças respiratórias"></canvas></div>';
  }

  function renderSeriesTables() {
    if (!state.selectedUnitIds.length) return '<div class="empty">Sem unidades selecionadas.</div>';

    var months = getFilteredMonths();
    var cards = state.selectedUnitIds.map(function (unitId) {
      var unit = state.units.find(function (item) { return item.id === unitId; });
      if (!unit) return '';

      var rows = (state.series[unitId] || []).filter(function (row) {
        return !months.length || months.indexOf(row.month) !== -1;
      });

      var tableRows = rows.length ? rows.map(function (row) {
        return '<tr>' +
          '<td>' + row.month + '</td>' +
          '<td>' + row.respiratoryCases + '</td>' +
          '<td>' + row.totalCases + '</td>' +
          '<td>' + escapeHtml(row.source || '—') + '</td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="4">Sem dados no período.</td></tr>';

      return '<article class="series-card">' +
        '<h3>' + escapeHtml(unit.name) + '</h3>' +
        '<table><thead><tr><th>Mês</th><th>Resp.</th><th>Total</th><th>Fonte</th></tr></thead><tbody>' + tableRows + '</tbody></table>' +
      '</article>';
    }).join('');

    return '<div class="series-grid">' + cards + '</div>';
  }

  function render() {
    var statusText = '';
    if (state.loading.units || state.loading.series) statusText = 'Carregando dados automáticos...';
    else if (state.error) statusText = state.error;
    else statusText = ui.toast;

    var updatedAt = state.lastMeta && state.lastMeta.loadedAt ? new Date(state.lastMeta.loadedAt).toLocaleString('pt-BR') : '—';

    root.innerHTML =
      '<div class="masthead">' +
        '<p class="eyebrow">Vigilância em saúde &mdash; integração automática</p>' +
        '<h1>Internações e atendimentos respiratórios por unidade</h1>' +
        '<div class="meta-row">' +
          '<span>FONTE UNIDADES: CNES (via API intermediária)</span>' +
          '<span>FONTE PRODUÇÃO: SIH/SUS e SISAB (normalizado por competência)</span>' +
          '<span>ÚLTIMA ATUALIZAÇÃO: ' + escapeHtml(updatedAt) + '</span>' +
        '</div>' +
      '</div>' +

      '<section>' +
        '<h2>Busca automática de unidades</h2>' +
        '<p class="section-sub">Filtre por cidade, bairro, tipo ou nome. As unidades retornadas já vêm geolocalizadas.</p>' +
        '<form id="search-form" class="inline-form">' +
          '<div><label for="q-city">Cidade</label><input id="q-city" value="' + escapeHtml(state.query.city) + '" placeholder="Fortaleza"></div>' +
          '<div><label for="q-district">Bairro</label><input id="q-district" value="' + escapeHtml(state.query.district) + '" placeholder="Papicu"></div>' +
          '<div><label for="q-type">Tipo</label><select id="q-type">' +
            '<option value="">Todos</option>' +
            '<option' + (state.query.type === 'UPA' ? ' selected' : '') + '>UPA</option>' +
            '<option' + (state.query.type === 'Posto de saúde / UBS' ? ' selected' : '') + '>Posto de saúde / UBS</option>' +
            '<option' + (state.query.type === 'Hospital de referência' ? ' selected' : '') + '>Hospital de referência</option>' +
          '</select></div>' +
          '<div><label for="q-text">Busca livre</label><input id="q-text" value="' + escapeHtml(state.query.q) + '" placeholder="nome, CNES ou endereço"></div>' +
          '<div><button class="primary" type="submit">Buscar unidades</button></div>' +
        '</form>' +
        '<div class="toast" role="status" aria-live="polite">' + escapeHtml(statusText) + '</div>' +
        renderSearchTable() +
      '</section>' +

      '<section>' +
        '<h2>Unidades selecionadas</h2>' +
        '<p class="section-sub">Selecione unidades para carregar mensalmente os dados respiratórios automaticamente via API.</p>' +
        renderSelectedCards() +
      '</section>' +

      '<section>' +
        '<h2>Comparativo (tabela e gráfico)</h2>' +
        '<p class="section-sub">Os dados da tabela e do gráfico usam exatamente a mesma série filtrada.</p>' +
        renderMetricsAndChart() +
      '</section>' +

      '<section>' +
        '<h2>Tabelas mensais por unidade</h2>' +
        '<p class="section-sub">Competência mensal, internações/atendimentos respiratórios e totais por unidade selecionada.</p>' +
        renderSeriesTables() +
      '</section>' +

      '<section>' +
        '<h2>Mapa geolocalizado</h2>' +
        '<p class="section-sub">Mapa com marcadores das unidades selecionadas e acesso rápido aos indicadores.</p>' +
        '<div id="map-fallback" class="toast"></div>' +
        '<div id="map" class="map-wrap" role="img" aria-label="Mapa com unidades de saúde selecionadas"></div>' +
      '</section>';

    attachHandlers();
    drawChart();
    drawMap();
  }

  function drawChart() {
    if (chart) {
      chart.destroy();
      chart = null;
    }

    var canvas = document.getElementById('chart-compare');
    if (!canvas) return;

    if (typeof window.Chart === 'undefined') {
      document.getElementById('chart-fallback').textContent = 'Chart.js indisponível.';
      return;
    }

    if (state.compare.length < 2) return;

    var months = getFilteredMonths();
    if (!months.length) return;

    var datasets = state.compare.map(function (id) {
      var unit = state.units.find(function (item) { return item.id === id; });
      var map = toMonthMap(state.series[id] || []);
      return {
        label: unit ? unit.name : id,
        data: months.map(function (month) {
          return map[month] ? map[month].respiratoryCases : null;
        }),
        borderColor: colorForId(id),
        backgroundColor: colorForId(id),
        spanGaps: true,
        tension: 0.2,
        pointRadius: 3
      };
    });

    chart = new window.Chart(canvas, {
      type: 'line',
      data: {
        labels: months,
        datasets: datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, ticks: { precision: 0 } }
        },
        plugins: {
          legend: { display: true, position: 'top', labels: { boxWidth: 10, font: { size: 11 } } }
        }
      }
    });
  }

  function drawMap() {
    var fallback = document.getElementById('map-fallback');
    var mapEl = document.getElementById('map');
    if (!mapEl) return;

    if (typeof window.L === 'undefined') {
      fallback.textContent = 'Leaflet indisponível para renderizar mapa.';
      return;
    }

    fallback.textContent = '';

    if (!map) {
      map = window.L.map('map').setView([-3.731862, -38.526669], 11);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);
      markerLayer = window.L.layerGroup().addTo(map);
    }

    markerLayer.clearLayers();
    var units = selectedUnits();
    if (!units.length) return;

    var points = [];
    units.forEach(function (unit) {
      if (!Number.isFinite(unit.lat) || !Number.isFinite(unit.lng)) return;
      var rows = state.series[unit.id] || [];
      var latest = rows.length ? rows[rows.length - 1] : null;
      var marker = window.L.circleMarker([unit.lat, unit.lng], {
        radius: 7,
        color: colorForId(unit.id),
        fillColor: colorForId(unit.id),
        fillOpacity: 0.9
      });
      marker.bindPopup('<b>' + escapeHtml(unit.name) + '</b><br>' +
        escapeHtml(unit.type) + '<br>' +
        escapeHtml(unit.district) + ' - ' + escapeHtml(unit.city) + '<br>' +
        'Última competência: ' + escapeHtml(latest ? latest.month : '—') + '<br>' +
        'Resp.: ' + (latest ? latest.respiratoryCases : '—'));
      marker.addTo(markerLayer);
      points.push([unit.lat, unit.lng]);
    });

    if (points.length === 1) {
      map.setView(points[0], 13);
    } else if (points.length > 1) {
      map.fitBounds(points, { padding: [20, 20] });
    }
  }

  function attachHandlers() {
    var form = document.getElementById('search-form');
    if (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        state.query.city = document.getElementById('q-city').value.trim();
        state.query.district = document.getElementById('q-district').value.trim();
        state.query.type = document.getElementById('q-type').value.trim();
        state.query.q = document.getElementById('q-text').value.trim();
        loadUnits();
      });
    }

    root.querySelectorAll('[data-action="toggle-select-unit"]').forEach(function (button) {
      button.addEventListener('click', function () {
        var unitId = button.getAttribute('data-id');
        var idx = state.selectedUnitIds.indexOf(unitId);
        if (idx === -1) {
          state.selectedUnitIds.push(unitId);
          if (state.compare.indexOf(unitId) === -1) state.compare.push(unitId);
          loadSeriesForUnits([unitId]);
        } else {
          state.selectedUnitIds.splice(idx, 1);
          state.compare = state.compare.filter(function (id) { return id !== unitId; });
          delete state.series[unitId];
          render();
        }
      });
    });

    root.querySelectorAll('[data-action="toggle-compare"]').forEach(function (input) {
      input.addEventListener('change', function () {
        var unitId = input.getAttribute('data-id');
        if (input.checked) {
          if (state.compare.indexOf(unitId) === -1) state.compare.push(unitId);
        } else {
          state.compare = state.compare.filter(function (id) { return id !== unitId; });
        }
        render();
      });
    });

    var periodFilter = document.getElementById('period-filter');
    if (periodFilter) {
      periodFilter.addEventListener('change', function () {
        state.periodFilter = periodFilter.value;
        render();
      });
    }
  }

  loadUnits();
  render();
})();
