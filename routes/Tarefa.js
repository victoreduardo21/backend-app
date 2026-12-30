const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Tarefa = require('../models/Tarefa');

let Reuniao = null;
try {
  Reuniao = require('../models/Reuniao');
} catch {
  Reuniao = null;
}

let Cliente = null;
try {
  Cliente = require('../models/Cliente');
} catch {
  Cliente = null;
}

function autenticarAppCliente(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader) {
      return res.status(401).json({ erro: 'Token do cliente não fornecido.' });
    }

    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    const segredo = process.env.JWT_SECRET || 'gts_conect_secret_key_2026';

    let payload;
    try {
      payload = jwt.verify(token, segredo);
    } catch {
      return res.status(401).json({ erro: 'Token do cliente inválido ou expirado.' });
    }

    const clienteId = String(
      payload?.clienteId || payload?.id || payload?._id || payload?.sub || ''
    ).trim();
    const empresaId = String(payload?.empresaId || '').trim();

    if (!clienteId) {
      return res.status(401).json({ erro: 'Identificador do cliente ausente no token.' });
    }

    req.clienteAuth = { clienteId, empresaId };
    next();
  } catch (err) {
    console.error('Erro ao autenticar app cliente:', err.message);
    return res.status(403).json({ erro: 'Falha na autenticação do app.' });
  }
}

router.use(autenticarAppCliente);

function criarVariantesId(id) {
  const idStr = String(id || '').trim();
  const variantes = [idStr];
  if (mongoose.Types.ObjectId.isValid(idStr)) {
    variantes.push(new mongoose.Types.ObjectId(idStr));
  }
  return variantes;
}

function montarFiltroCliente({ clienteId }) {
  return {
    $and: [
      { escopo: 'cliente' },
      { clienteId: { $in: criarVariantesId(clienteId) } },
    ],
  };
}

function montarFiltroReuniao({ clienteId }, reuniaoId = null) {
  const condicoes = [{ clienteId: { $in: criarVariantesId(clienteId) } }];

  if (reuniaoId && reuniaoId !== 'atual') {
    if (!mongoose.Types.ObjectId.isValid(reuniaoId)) {
      return null;
    }
    condicoes.push({ _id: new mongoose.Types.ObjectId(reuniaoId) });
  }

  return { $and: condicoes };
}

// GET /api/app/v1/tarefas
router.get('/tarefas', async (req, res) => {
  try {
    const filtro = montarFiltroCliente(req.clienteAuth);

    const tarefas = await Tarefa.find(filtro).sort({
      concluida: 1,
      data: 1,
      horario: 1,
      createdAt: -1,
    });

    console.log('[APP TAREFAS]', {
      clienteAuth: req.clienteAuth,
      totalEncontradas: tarefas.length,
    });

    let reuniao = null;
    if (Reuniao) {
      const filtroReuniao = montarFiltroReuniao(req.clienteAuth);
      const encontrada = await Reuniao.findOne(filtroReuniao).sort({ data: 1, createdAt: -1 });
      if (encontrada) {
        reuniao = {
          _id: encontrada._id,
          titulo: encontrada.titulo || 'Reunião de alinhamento',
          descricao:
            encontrada.descricao ||
            `${encontrada.data || ''}${encontrada.horario ? ` às ${encontrada.horario}` : ''} · confirme sua presença`.trim(),
          confirmada: Boolean(encontrada.confirmada),
        };
      }
    }

    return res.json({ tarefas, reuniao });
  } catch (err) {
    console.error('Erro ao listar tarefas do app:', err);
    return res.status(500).json({ erro: 'Erro ao carregar tarefas do cliente.' });
  }
});

// PATCH /api/app/v1/tarefas/:id/concluir
router.patch('/tarefas/:id/concluir', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ erro: 'Tarefa não encontrada para este cliente.' });
    }

    const filtro = montarFiltroCliente(req.clienteAuth);
    filtro.$and.push({ _id: new mongoose.Types.ObjectId(req.params.id) });

    const atual = await Tarefa.findOne(filtro);
    if (!atual) {
      return res.status(404).json({ erro: 'Tarefa não encontrada para este cliente.' });
    }

    const concluida =
      typeof req.body?.concluida === 'boolean' ? req.body.concluida : !atual.concluida;

    atual.concluida = concluida;
    atual.status = concluida ? 'concluida' : 'a_fazer';
    atual.concluidaEm = concluida ? new Date() : null;

    await atual.save();
    return res.json({ tarefa: atual });
  } catch (err) {
    console.error('Erro ao atualizar conclusão da tarefa:', err);
    return res.status(500).json({ erro: 'Erro ao atualizar tarefa.' });
  }
});

// POST /api/app/v1/reunioes/:id/confirmar
router.post('/reunioes/:id/confirmar', async (req, res) => {
  try {
    if (!Reuniao) {
      return res.json({ ok: true, confirmada: true });
    }

    const query = montarFiltroReuniao(req.clienteAuth, req.params.id);
    if (!query) {
      return res.status(404).json({ erro: 'Reunião não encontrada.' });
    }

    const reuniao = await Reuniao.findOneAndUpdate(
      query,
      { confirmada: true, confirmadaEm: new Date() },
      { new: true, sort: { data: 1, createdAt: -1 } }
    );

    if (!reuniao) {
      return res.status(404).json({ erro: 'Reunião não encontrada.' });
    }

    return res.json({ ok: true, reuniao });
  } catch (err) {
    console.error('Erro ao confirmar reunião:', err);
    return res.status(500).json({ erro: 'Erro ao confirmar presença.' });
  }
});

// POST /api/app/v1/dispositivos/push-token
router.post('/dispositivos/push-token', async (req, res) => {
  try {
    const expoPushToken = String(req.body?.expoPushToken || '').trim();
    const plataforma = String(req.body?.plataforma || '').trim();
    if (!expoPushToken) {
      return res.status(400).json({ erro: 'expoPushToken é obrigatório.' });
    }

    if (Cliente && mongoose.Types.ObjectId.isValid(req.clienteAuth.clienteId)) {
      await Cliente.findByIdAndUpdate(
        req.clienteAuth.clienteId,
        {
          $set: {
            expoPushToken,
            pushPlataforma: plataforma,
            pushAtualizadoEm: new Date(),
          },
        },
        { strict: false }
      );
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao registar push token:', err);
    return res.status(500).json({ erro: 'Erro ao registar dispositivo.' });
  }
});

module.exports = router;