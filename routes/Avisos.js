const express = require('express');
const mongoose = require('mongoose');
const Aviso = require('../models/Aviso');

const router = express.Router();
const TIPOS_VALIDOS = new Set(['novidade', 'promocao', 'manutencao', 'geral']);

function normalizarUrl(valor) {
  if (!valor) return null;
  const texto = String(valor).trim();
  return /^https?:\/\//i.test(texto) ? texto : null;
}

// GET /api/avisos
router.get('/', async (req, res) => {
  try {
    const filtro = {};
    if (req.query.tipo && TIPOS_VALIDOS.has(String(req.query.tipo))) {
      filtro.tipo = String(req.query.tipo);
    }
    if (req.query.ativo === 'true') filtro.ativo = true;
    if (req.query.ativo === 'false') filtro.ativo = false;

    const avisos = await Aviso.find(filtro).sort({ createdAt: -1 }).lean();
    return res.json({ avisos });
  } catch (err) {
    console.error('[AVISOS] Erro ao listar:', err);
    return res.status(500).json({ erro: 'Erro ao carregar as novidades.' });
  }
});

// POST /api/avisos
router.post('/', async (req, res) => {
  try {
    const titulo = String(req.body?.titulo || '').trim();
    const mensagem = String(req.body?.mensagem || '').trim();
    const tipoRaw = String(req.body?.tipo || 'novidade').trim();
    const tipo = TIPOS_VALIDOS.has(tipoRaw) ? tipoRaw : 'novidade';

    if (!titulo || !mensagem) {
      return res.status(400).json({ erro: 'Título e mensagem são obrigatórios.' });
    }

    const aviso = await Aviso.create({
      titulo,
      mensagem,
      tipo,
      imagemUrl: normalizarUrl(req.body?.imagemUrl),
      linkUrl: normalizarUrl(req.body?.linkUrl),
      linkTexto: String(req.body?.linkTexto || 'Saiba mais').trim() || 'Saiba mais',
      ativo: req.body?.ativo !== false,
      criadoPor: req.usuario?._id || req.user?.id || null,
    });

    return res.status(201).json({ aviso });
  } catch (err) {
    console.error('[AVISOS] Erro ao criar:', err);
    return res.status(500).json({ erro: 'Erro ao publicar novidade.' });
  }
});

// PUT /api/avisos/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ erro: 'ID de publicação inválido.' });
    }

    const atual = await Aviso.findById(id);
    if (!atual) {
      return res.status(404).json({ erro: 'Publicação não encontrada.' });
    }

    if (req.body?.titulo !== undefined) {
      const titulo = String(req.body.titulo).trim();
      if (!titulo) return res.status(400).json({ erro: 'Título não pode ficar vazio.' });
      atual.titulo = titulo;
    }
    if (req.body?.mensagem !== undefined) {
      const mensagem = String(req.body.mensagem).trim();
      if (!mensagem) return res.status(400).json({ erro: 'Mensagem não pode ficar vazia.' });
      atual.mensagem = mensagem;
    }
    if (req.body?.tipo !== undefined && TIPOS_VALIDOS.has(String(req.body.tipo))) {
      atual.tipo = String(req.body.tipo);
    }
    if (req.body?.imagemUrl !== undefined) atual.imagemUrl = normalizarUrl(req.body.imagemUrl);
    if (req.body?.linkUrl !== undefined) atual.linkUrl = normalizarUrl(req.body.linkUrl);
    if (req.body?.linkTexto !== undefined) {
      atual.linkTexto = String(req.body.linkTexto || 'Saiba mais').trim() || 'Saiba mais';
    }
    if (req.body?.ativo !== undefined) atual.ativo = Boolean(req.body.ativo);

    await atual.save();
    return res.json({ aviso: atual });
  } catch (err) {
    console.error('[AVISOS] Erro ao atualizar:', err);
    return res.status(500).json({ erro: 'Erro ao atualizar publicação.' });
  }
});

// DELETE /api/avisos/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ erro: 'ID de publicação inválido.' });
    }

    const removido = await Aviso.findByIdAndDelete(id);
    if (!removido) {
      return res.status(404).json({ erro: 'Publicação não encontrada.' });
    }

    return res.json({ ok: true, id });
  } catch (err) {
    console.error('[AVISOS] Erro ao excluir:', err);
    return res.status(500).json({ erro: 'Erro ao excluir publicação.' });
  }
});

module.exports = router;