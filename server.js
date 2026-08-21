const fs = require('fs/promises');
const http = require('http');
const path = require('path');
const { URL } = require('url');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);
const REFRESH_MS = Number(process.env.DATA_REFRESH_MS || 1000 * 60 * 60);
const BASE_DIR = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

const cache = {
  units: [],
  seriesByUnit: {},
  loadedAt: null,
  sourceStamp: null
};

function isValidMonth(month) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''));
}

function cleanText(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizeUnit(raw) {
  if (!raw || !raw.unit_id || !raw.name) return null;
  return {
    id: String(raw.unit_id),
    cnes: String(raw.cnes || ''),
    name: String(raw.name),
    type: String(raw.type || 'Outro'),
    city: String(raw.city || ''),
    district: String(raw.district || ''),
    address: String(raw.address || ''),
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    source: String(raw.source || 'CNES')
  };
}

function normalizeRow(raw) {
  if (!raw || !raw.unit_id || !isValidMonth(raw.competencia)) return null;
  const resp = Number(raw.resp_cases);
  const total = Number(raw.total_cases);
  if (!Number.isInteger(resp) || resp < 0) return null;
  if (!Number.isInteger(total) || total < resp) return null;
  return {
    unitId: String(raw.unit_id),
    month: raw.competencia,
    respiratoryCases: resp,
    totalCases: total,
    source: String(raw.source || 'SIH/SUS'),
    updatedAt: String(raw.updated_at || new Date().toISOString())
  };
}

function dedupeRowsByMonth(rows) {
  const map = {};
  rows.forEach((row) => {
    const prev = map[row.month];
    if (!prev) {
      map[row.month] = row;
      return;
    }
    map[row.month] = prev.updatedAt >= row.updatedAt ? prev : row;
  });
  return Object.values(map).sort((a, b) => (a.month < b.month ? -1 : 1));
}

async function loadSources() {
  const [unitsRaw, seriesRaw] = await Promise.all([
    fs.readFile(path.join(BASE_DIR, 'data', 'cnes_units.json'), 'utf8'),
    fs.readFile(path.join(BASE_DIR, 'data', 'respiratory_monthly.json'), 'utf8')
  ]);

  const units = JSON.parse(unitsRaw).map(normalizeUnit).filter(Boolean);
  const rows = JSON.parse(seriesRaw).map(normalizeRow).filter(Boolean);

  const validUnitIds = units.reduce((acc, unit) => {
    acc[unit.id] = true;
    return acc;
  }, {});

  const grouped = {};
  rows.forEach((row) => {
    if (!validUnitIds[row.unitId]) return;
    grouped[row.unitId] = grouped[row.unitId] || [];
    grouped[row.unitId].push(row);
  });

  Object.keys(grouped).forEach((unitId) => {
    grouped[unitId] = dedupeRowsByMonth(grouped[unitId]);
  });

  const latestUpdate = rows
    .map((row) => row.updatedAt)
    .sort()
    .slice(-1)[0] || new Date().toISOString();

  cache.units = units;
  cache.seriesByUnit = grouped;
  cache.loadedAt = new Date().toISOString();
  cache.sourceStamp = latestUpdate;
}

async function ensureCache() {
  if (!cache.loadedAt) await loadSources();
}

function filterUnits(query) {
  const q = cleanText(query.q);
  const city = cleanText(query.city);
  const district = cleanText(query.district);
  const type = cleanText(query.type);

  return cache.units.filter((unit) => {
    if (city && cleanText(unit.city) !== city) return false;
    if (district && cleanText(unit.district) !== district) return false;
    if (type && cleanText(unit.type) !== type) return false;
    if (!q) return true;
    const haystack = [unit.name, unit.cnes, unit.city, unit.district, unit.address, unit.type]
      .map(cleanText)
      .join(' ');
    return haystack.includes(q);
  });
}

function getSeries(unitId, from, to) {
  const rows = (cache.seriesByUnit[unitId] || []).filter((row) => {
    if (from && row.month < from) return false;
    if (to && row.month > to) return false;
    return true;
  });
  return rows;
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

async function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.join(BASE_DIR, safePath);
  if (!resolved.startsWith(BASE_DIR)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const content = await fs.readFile(resolved);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch (err) {
    res.writeHead(404);
    res.end('not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    await ensureCache();
    const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsed.pathname;

    if (pathname === '/api/health') {
      sendJson(res, 200, {
        status: 'ok',
        loadedAt: cache.loadedAt,
        sourceLastUpdatedAt: cache.sourceStamp
      });
      return;
    }

    if (pathname === '/api/units') {
      const items = filterUnits(Object.fromEntries(parsed.searchParams.entries()));
      sendJson(res, 200, {
        items,
        meta: {
          source: 'CNES',
          loadedAt: cache.loadedAt,
          total: items.length
        }
      });
      return;
    }

    if (pathname === '/api/series') {
      const unitId = String(parsed.searchParams.get('unitId') || '');
      const from = parsed.searchParams.get('from') || '';
      const to = parsed.searchParams.get('to') || '';

      if (!unitId) {
        sendJson(res, 400, { error: 'unitId é obrigatório' });
        return;
      }
      if (from && !isValidMonth(from)) {
        sendJson(res, 400, { error: 'from inválido (use AAAA-MM)' });
        return;
      }
      if (to && !isValidMonth(to)) {
        sendJson(res, 400, { error: 'to inválido (use AAAA-MM)' });
        return;
      }
      if (from && to && from > to) {
        sendJson(res, 400, { error: 'from não pode ser maior que to' });
        return;
      }

      const unit = cache.units.find((item) => item.id === unitId);
      if (!unit) {
        sendJson(res, 404, { error: 'unidade não encontrada' });
        return;
      }

      const rows = getSeries(unitId, from, to);
      sendJson(res, 200, {
        unit,
        rows,
        meta: {
          respiratoryRule: 'CID-10 capítulo J (J00-J99)',
          loadedAt: cache.loadedAt,
          sourceLastUpdatedAt: cache.sourceStamp
        }
      });
      return;
    }

    await serveStatic(req, res, pathname);
  } catch (err) {
    sendJson(res, 500, { error: 'erro interno', details: err.message });
  }
});

setInterval(() => {
  loadSources().catch((err) => {
    console.error('Falha ao atualizar cache de dados:', err.message);
  });
}, REFRESH_MS).unref();

server.listen(PORT, HOST, () => {
  console.log(`Servidor em http://${HOST}:${PORT}`);
});
