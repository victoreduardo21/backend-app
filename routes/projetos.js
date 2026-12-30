const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const router = express.Router();

function getJwtSecrets() {
  return Array.from(
    new Set(
      [
        process.env.JWT_SECRET,
        process.env.APP_JWT_SECRET,
        'gts_conect_secret_key_2026',
        'gts_app_secret',
      ]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
    )
  );
}

function autenticarClienteApp(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({ erro: 'Token não informado.' });
  }

  const secrets = getJwtSecrets();
  let payload = null;
  for (const secret of secrets) {
    try {
      payload = jwt.verify(token, secret);
      break;
    } catch {
      // tenta o próximo segredo
    }
  }

  const clienteObj = payload?.cliente && typeof payload.cliente === 'object' ? payload.cliente : payload;
  const clienteId = clienteObj?.clienteId || clienteObj?._id || clienteObj?.id || payload?.sub;

  if (!payload || !clienteId) {
    return res.status(403).json({ erro: 'Sessão inválida para o app do cliente.' });
  }

  req.clienteAuth = {
    ...payload,
    clienteId: String(clienteId),
    empresaId: clienteObj?.empresaId || payload?.empresaId || '',
    nome: clienteObj?.nome || payload?.nome || '',
  };
  next();
}

function escaparRegex(texto) {
  return String(texto || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatarDataEntrega(valor) {
  if (!valor) return 'A definir';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return String(valor);
  return data.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function montarFiltroCliente(clienteIdStr) {
  const condicoes = [{ clienteId: clienteIdStr }];
  if (mongoose.Types.ObjectId.isValid(clienteIdStr)) {
    condicoes.push({ clienteId: new mongoose.Types.ObjectId(clienteIdStr) });
  }
  return { $or: condicoes };
}

router.use(autenticarClienteApp);

// GET /api/app/v1/projetos
router.get('/', async (req, res) => {
  try {
    const { clienteId, empresaId, nome } = req.clienteAuth;
    const db = mongoose.connection.db;

    const empresaIdStr = String(empresaId || '').trim();
    const clienteIdStr = String(clienteId || '').trim();
    const filtroCliente = montarFiltroCliente(clienteIdStr);

    const colecoes = await db.listCollections().toArray();
    const nomes = colecoes.map((c) => c.name);
    const nomeColecao = nomes.includes('projetos')
      ? 'projetos'
      : nomes.includes('pipelines')
        ? 'pipelines'
        : 'projetos';

    const sortSpec = { dataAtualizacao: -1, dataCriacao: -1, _id: -1 };
    const colProjetos = db.collection(nomeColecao);

    let docs = await colProjetos
      .find({ empresaId: empresaIdStr, ...filtroCliente })
      .sort(sortSpec)
      .toArray();

    let modoBusca = 'empresaId+clienteId';

    if (docs.length === 0) {
      docs = await colProjetos.find(filtroCliente).sort(sortSpec).toArray();
      if (docs.length > 0) modoBusca = 'clienteId_fallback';
    }

    let nomeReferencia = nome ? String(nome).trim() : '';
    if (docs.length === 0 && !nomeReferencia && nomes.includes('clientes')) {
      const filtroDocCliente = mongoose.Types.ObjectId.isValid(clienteIdStr)
        ? { _id: new mongoose.Types.ObjectId(clienteIdStr) }
        : { _id: clienteIdStr };
      const clienteDoc = await db.collection('clientes').findOne(filtroDocCliente);
      if (clienteDoc?.nome) {
        nomeReferencia = String(clienteDoc.nome).trim();
      }
    }

    if (docs.length === 0 && nomeReferencia) {
      const nomeEscapado = escaparRegex(nomeReferencia);
      docs = await colProjetos
        .find({ clienteNome: new RegExp(`^${nomeEscapado}$`, 'i') })
        .sort(sortSpec)
        .toArray();
      if (docs.length > 0) modoBusca = 'clienteNome_fallback';
    }

    console.log('[PROJETOS APP DEBUG]', {
      empresaIdToken: empresaIdStr,
      clienteIdToken: clienteIdStr,
      nomeColecao,
      modoBusca,
      encontrados: docs.length,
    });

    const projetos = docs.map((doc) => ({
      _id: String(doc._id),
      title: doc.nomeProjeto || doc.titulo || doc.nome || doc.title || 'Projeto GTS',
      seg: doc.categoria || doc.segmento || doc.seg || 'Acompanhamento GTS',
      status: doc.status || 'Em andamento',
      stage: doc.etapaAtual || doc.etapa || doc.stage || doc.status || 'em execução',
      pct: Number.isFinite(Number(doc.progresso ?? doc.pct))
        ? Math.max(0, Math.min(100, Number(doc.progresso ?? doc.pct)))
        : 0,
      delivery: formatarDataEntrega(doc.dataFim || doc.previsaoEntrega || doc.entrega || doc.delivery),
    }));

    return res.json({ ok: true, projetos });
  } catch (err) {
    console.error('[PROJETOS APP]:', err);
    return res.status(500).json({ erro: 'Erro ao buscar projetos do cliente.' });
  }
});

module.exports = router;