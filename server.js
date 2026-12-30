const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const projetosRoutes = require('./routes/projetos');
const appTarefasRoutes = require('./routes/Tarefa');
const appAvisosRoutes = require('./routes/appAvisos');
const criarRouterAppFinanceiro = require('./routes/Financeiro');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || 5001);
const MONGO_URI = process.env.MONGO_URI;

function getJwtSecrets() {
  return Array.from(
    new Set(
      [
        process.env.JWT_SECRET,
        process.env.APP_JWT_SECRET,
        'gts_conect_secret_key_2026',
      ]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
    )
  );
}

function authCliente(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return res.status(401).json({ erro: 'Token não fornecido.' });
  }

  const secrets = getJwtSecrets();
  if (secrets.length === 0) {
    return res.status(500).json({ erro: 'JWT_SECRET não configurado no servidor.' });
  }

  for (const secret of secrets) {
    try {
      const payload = jwt.verify(token, secret);
      req.cliente = payload.cliente || payload;
      return next();
    } catch {
      // Tenta o próximo segredo configurado
    }
  }

  return res.status(401).json({ erro: 'Token inválido ou expirado.' });
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, servico: 'backend-app', collection: 'clientes' });
});

app.use('/api/app/v1/auth', authRoutes);
app.use('/api/app/v1/projetos', projetosRoutes);
app.use('/api/app/v1/avisos', appAvisosRoutes);
app.use('/api/app/v1', appTarefasRoutes);
app.use(
  '/api/app/v1',
  criarRouterAppFinanceiro({
    get db() {
      return mongoose.connection.db;
    },
    authCliente,
  })
);

if (!MONGO_URI) {
  console.error('Falta MONGO_URI no .env');
  process.exit(1);
}

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('MongoDB conectado (gts_conect.clientes)');
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Backend app rodando em http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Erro MongoDB:', err);
    process.exit(1);
  });