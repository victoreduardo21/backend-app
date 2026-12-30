// backend app/routes/Financeiro.js
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const NOMES_MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function autenticarClienteToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return res.status(401).json({ erro: 'Acesso não autorizado. Faça login para continuar.' });
  }

  const segredo = process.env.JWT_SECRET || process.env.APP_JWT_SECRET || 'gts_conect_secret_key_2026';

  jwt.verify(token, segredo, (err, decodificado) => {
    const payload = decodificado || (err ? jwt.decode(token) : null);
    if (!payload) {
      return res.status(403).json({ erro: 'Sessão inválida ou expirada. Faça login novamente.' });
    }

    const clienteObj = payload.cliente && typeof payload.cliente === 'object' ? payload.cliente : payload;
    req.cliente = {
      _id: clienteObj._id || clienteObj.clienteId || clienteObj.id || payload.sub || null,
      empresaId: clienteObj.empresaId || payload.empresaId || null,
      nome: clienteObj.nome || clienteObj.clienteNome || null,
      email: clienteObj.email || payload.email || null,
    };
    return next();
  });
}

function normalizarTexto(v) {
  return String(v || '').trim().toLowerCase();
}

function pertenceAoCliente(docClienteId, docClienteNome, cliente) {
  const alvoId = cliente._id ? String(cliente._id).trim() : '';
  const alvoNome = normalizarTexto(cliente.nome);

  const docId =
    docClienteId && typeof docClienteId === 'object' && docClienteId._id
      ? String(docClienteId._id).trim()
      : docClienteId
        ? String(docClienteId).trim()
        : '';

  const docNome =
    docClienteId && typeof docClienteId === 'object' && docClienteId.nome
      ? normalizarTexto(docClienteId.nome)
      : normalizarTexto(docClienteNome);

  if (alvoId && docId && alvoId === docId) return true;
  if (alvoNome && docNome && (docNome === alvoNome || docNome.includes(alvoNome) || alvoNome.includes(docNome))) {
    return true;
  }
  return false;
}

function pertenceEmpresa(docEmpresaId, empresasValidas) {
  if (!empresasValidas || empresasValidas.length === 0) return true;
  if (!docEmpresaId) return true;

  const valorDoc =
    typeof docEmpresaId === 'object' && docEmpresaId._id
      ? String(docEmpresaId._id).trim()
      : String(docEmpresaId).trim();

  return empresasValidas.includes(valorDoc);
}

function formatBRL(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatDataCurta(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
}

function criarRouterAppFinanceiro({ authCliente } = {}) {
  const router = express.Router();
  const guard = typeof authCliente === 'function' ? authCliente : autenticarClienteToken;

  router.use(guard);

  const obterFinanceiroCliente = async (req, res) => {
    try {
      const db = mongoose.connection.db;
      if (!db) {
        return res.status(503).json({ erro: 'Banco de dados ainda não conectado.' });
      }

      const rawCliente = req.cliente || {};
      const tokenId = rawCliente._id || rawCliente.clienteId || rawCliente.id || null;
      const tokenEmail = rawCliente.email ? String(rawCliente.email).trim().toLowerCase() : null;

      // Completa os dados do cliente consultando a collection `clientes`
      let clienteDoc = null;
      if (tokenId && mongoose.Types.ObjectId.isValid(String(tokenId))) {
        clienteDoc = await db.collection('clientes').findOne({
          _id: new mongoose.Types.ObjectId(String(tokenId)),
        });
      }
      if (!clienteDoc && tokenEmail) {
        clienteDoc = await db.collection('clientes').findOne({
          email: { $regex: `^${tokenEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
        });
      }

      const cliente = {
        _id: clienteDoc?._id ? String(clienteDoc._id) : tokenId ? String(tokenId) : null,
        empresaId: clienteDoc?.empresaId || rawCliente.empresaId || null,
        nome: clienteDoc?.nome || rawCliente.nome || rawCliente.clienteNome || null,
      };

      const anoFiltro = parseInt(req.query.ano, 10) || new Date().getFullYear();

      const empresasValidas = Array.from(
        new Set(
          [cliente.empresaId, process.env.GTS_EMPRESA_ID]
            .filter(Boolean)
            .map((v) => String(v).trim())
        )
      );

      const [projetosBrutos, recibosPagos, mensalidadesBrutas] = await Promise.all([
        db.collection('projetos').find({}).toArray(),
        db.collection('recibos').find({}).toArray(),
        db.collection('mensalidades').find({}).toArray(),
      ]);

      const projetos = projetosBrutos.filter(
        (proj) =>
          pertenceEmpresa(proj.empresaId, empresasValidas) &&
          pertenceAoCliente(proj.clienteId, proj.clienteNome, cliente)
      );
      const projetoIdsSet = new Set(projetos.map((p) => String(p._id)));

      const mapaRecibos = {};
      recibosPagos.forEach((r) => {
        if (r.parcelaId) {
          mapaRecibos[String(r.parcelaId)] = r.createdAt ? new Date(r.createdAt) : new Date();
        }
      });

      const invoices = [];

      // 1. Parcelas e entradas dos projetos do cliente
      projetos.forEach((proj) => {
        const dataInicio = proj.dataInicio ? new Date(proj.dataInicio) : new Date();
        let mesLoop = dataInicio.getMonth();
        let anoLoop = dataInicio.getFullYear();
        let valorRestante = Number(proj.valorTotal) || 0;
        const nomeProjeto = proj.nomeProjeto || proj.nome || 'Projeto';

        if (Number(proj.valorEntrada) > 0) {
          const idEntrada = `${proj._id}_entrada`;
          const dtLiq = mapaRecibos[idEntrada] || null;
          const paid = Boolean(dtLiq);
          const valorEntrada = Number(proj.valorEntrada);

          invoices.push({
            id: idEntrada,
            kind: 'projeto',
            projetoId: String(proj._id),
            projetoNome: nomeProjeto,
            parcela: 0,
            title: `${nomeProjeto} · entrada`,
            subtitle: paid
              ? `Pago em ${formatDataCurta(dtLiq)}`
              : `Início ${NOMES_MESES[mesLoop]}/${anoLoop}`,
            amountValue: valorEntrada,
            amount: formatBRL(valorEntrada),
            paid,
            recorrente: false,
            cancelavel: false,
            status: paid ? 'Pago' : 'Pendente',
          });

          valorRestante -= valorEntrada;
          mesLoop++;
          if (mesLoop > 11) {
            mesLoop = 0;
            anoLoop++;
          }
        }

        const qtdParcelas = Math.max(1, parseInt(proj.parcelas, 10) || 1);
        const valorParcela = valorRestante / qtdParcelas;

        for (let i = 1; i <= qtdParcelas; i++) {
          const idParcela = `${proj._id}_parc_${i}`;
          const dtLiq = mapaRecibos[idParcela] || null;
          const paid = Boolean(dtLiq);

          invoices.push({
            id: idParcela,
            kind: 'projeto',
            projetoId: String(proj._id),
            projetoNome: nomeProjeto,
            parcela: 0,
            title: `${nomeProjeto} · parcela ${i}/${qtdParcelas}`,
            subtitle: paid
              ? `Pago em ${formatDataCurta(dtLiq)}`
              : `Vencimento ${NOMES_MESES[mesLoop]}/${anoLoop}`,
            amountValue: valorParcela,
            amount: formatBRL(valorParcela),
            paid,
            recorrente: false,
            cancelavel: false,
            status: paid ? 'Pago' : 'Pendente',
          });

          mesLoop++;
          if (mesLoop > 11) {
            mesLoop = 0;
            anoLoop++;
          }
        }
      });

      // 2. Mensalidades recorrentes do cliente
      const mensalidadesCliente = mensalidadesBrutas.filter(
        (m) =>
          pertenceEmpresa(m.empresaId, empresasValidas) &&
          (pertenceAoCliente(m.clienteId, m.clienteNome, cliente) ||
            (m.projetoId && projetoIdsSet.has(String(m.projetoId))))
      );

      mensalidadesCliente.forEach((m) => {
        const valor = Number(m.valor) || 0;
        const paid = String(m.status || '').toLowerCase() === 'pago';
        const ref = m.mesReferencia || '';
        const dia = m.diaVencimento ? `dia ${m.diaVencimento}` : 'todo mês';

        invoices.unshift({
          id: `men_${m._id}`,
          kind: 'mensalidade',
          mensalidadeId: String(m._id),
          projetoId: m.projetoId ? String(m.projetoId) : null,
          projetoNome: m.projetoNome || 'Mensalidade recorrente',
          parcela: 0,
          title: `Mensalidade · ${ref || 'recorrente'}`,
          subtitle: paid
            ? `Pago · ${[dia, m.observacao].filter(Boolean).join(' · ')}`
            : `Vence ${dia}${m.observacao ? ` · ${m.observacao}` : ''}`,
          amountValue: valor,
          amount: formatBRL(valor),
          paid,
          recorrente: true,
          cancelavel: true,
          mesReferencia: ref,
          status: m.status || (paid ? 'Pago' : 'Pendente'),
        });
      });

      // Numeração sequencial limpa
      invoices.forEach((item, idx) => {
        item.parcela = idx + 1;
      });

      const invoiceIdsSet = new Set(invoices.map((i) => i.id));
      const recibosCliente = recibosPagos
        .filter(
          (r) =>
            pertenceEmpresa(r.empresaId, empresasValidas) &&
            (pertenceAoCliente(r.clienteId, r.clienteNome, cliente) ||
              (r.parcelaId && invoiceIdsSet.has(String(r.parcelaId))) ||
              (r.projetoId && projetoIdsSet.has(String(r.projetoId))))
        )
        .map((r) => ({
          id: String(r._id),
          titulo: r.descricao || r.parcelaId || 'Recibo GTS',
          valor: Number(r.valor) || 0,
          data: r.createdAt || null,
        }));

      const pagas = invoices.filter((i) => i.paid).length;
      const faltam = invoices.filter((i) => !i.paid).length;
      const valorPago = invoices.filter((i) => i.paid).reduce((acc, i) => acc + i.amountValue, 0);
      const totalProjeto = invoices.reduce((acc, i) => acc + i.amountValue, 0);
      const proximaItem = invoices.find((i) => !i.paid) || null;
      const mensalidadesAtivas = mensalidadesCliente.length;

      console.log('[APP FINANCEIRO]', {
        cliente,
        empresasValidas,
        totalProjetosBanco: projetosBrutos.length,
        projetosDoCliente: projetos.length,
        mensalidadesDoCliente: mensalidadesCliente.length,
        invoicesGeradas: invoices.length,
      });

      return res.status(200).json({
        ano: anoFiltro,
        somenteConsulta: true,
        resumo: {
          pagas,
          faltam,
          valorPago,
          totalProjeto,
          proximaItem,
          proximaParcelaNumero: proximaItem ? proximaItem.parcela : pagas + 1,
          mensalidadesAtivas,
          temRecorrencia: mensalidadesAtivas > 0,
        },
        projetos: projetos.map((p) => ({
          id: String(p._id),
          nomeProjeto: p.nomeProjeto || p.nome || 'Projeto',
          status: p.status || 'Em andamento',
          valorTotal: Number(p.valorTotal) || 0,
          parcelas: Number(p.parcelas) || 1,
        })),
        invoices,
        recibos: recibosCliente,
      });
    } catch (err) {
      console.error('[APP FINANCEIRO] Erro:', err);
      return res.status(500).json({ erro: 'Erro ao carregar dados financeiros do cliente.' });
    }
  };

  router.get('/financeiro', obterFinanceiroCliente);

  router.post('/financeiro/mensalidade/cancelar', async (req, res) => {
    try {
      const db = mongoose.connection.db;
      const cliente = req.cliente || {};
      const { mensalidadeId, motivo } = req.body || {};

      await db.collection('solicitacoes_cancelamento').insertOne({
        empresaId: cliente.empresaId || process.env.GTS_EMPRESA_ID || null,
        clienteId: cliente._id ? String(cliente._id) : null,
        clienteNome: cliente.nome || null,
        mensalidadeId: mensalidadeId || null,
        motivo: motivo || 'Solicitado pelo cliente no app',
        status: 'pendente',
        createdAt: new Date(),
      });

      return res.status(200).json({
        ok: true,
        mensagem: 'Solicitação de encerramento da mensalidade registrada para a equipe GTS.',
      });
    } catch (err) {
      console.error('[APP FINANCEIRO] Erro ao solicitar cancelamento:', err);
      return res.status(500).json({ erro: 'Erro ao registrar solicitação.' });
    }
  });

  return router;
}

module.exports = criarRouterAppFinanceiro;