const express = require('express');
const Aviso = require('../models/Aviso');

const router = express.Router();

const TIPOS_VALIDOS = new Set(['novidade', 'promocao', 'manutencao', 'geral']);

// GET /api/app/v1/avisos?tipo=novidade&limit=50
router.get('/', async (req, res) => {
  try {
    const filtro = { ativo: true };

    if (req.query.tipo && TIPOS_VALIDOS.has(String(req.query.tipo))) {
      filtro.tipo = String(req.query.tipo);
    }

    const limiteRaw = Number.parseInt(String(req.query.limit || '50'), 10);
    const limite = Number.isFinite(limiteRaw)
      ? Math.min(Math.max(limiteRaw, 1), 100)
      : 50;

    const avisos = await Aviso.find(filtro)
      .sort({ createdAt: -1 })
      .limit(limite)
      .select('titulo mensagem tipo imagemUrl linkUrl linkTexto ativo createdAt')
      .lean();

    return res.json({ avisos });
  } catch (err) {
    console.error('[APP AVISOS] Erro ao buscar novidades no MongoDB:', err);
    return res.status(500).json({ erro: 'Erro ao carregar novidades.' });
  }
});

module.exports = router;