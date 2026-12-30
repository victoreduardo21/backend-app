const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const Cliente = require('../models/Cliente');

const router = express.Router();

const DEFAULT_EMPRESA_ID = process.env.GTS_EMPRESA_ID || 'emp_6a3b2a1cb00cb256dd7edf82';

function getJwtSecret() {
  const secret =
    process.env.JWT_SECRET ||
    process.env.APP_JWT_SECRET ||
    'gts_conect_secret_key_2026';
  return String(secret).trim();
}

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT || 465),
  secure: process.env.SMTP_SECURE !== 'false',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const hashValor = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const normalizarEmail = (v = '') => String(v).trim().toLowerCase();
const limparDigitos = (v = '') => String(v).replace(/\D/g, '');
const escaparRegex = (v = '') => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function montarFiltroDocumento(docLimpo) {
  if (!docLimpo) return [];
  const padraoMascara = docLimpo.split('').map(escaparRegex).join('\\D*');
  return [
    { cpf: docLimpo },
    { cnpj: docLimpo },
    { cpf: { $regex: padraoMascara, $options: 'i' } },
    { cnpj: { $regex: padraoMascara, $options: 'i' } },
  ];
}

// POST /api/app/v1/auth/cadastro
router.post('/cadastro', async (req, res) => {
  try {
    const { nome, telefone, cpf, email, nomeEmpresa, cnpj, senha, empresaId } = req.body || {};

    const nomeLimpo = String(nome || '').trim();
    const emailLimpo = normalizarEmail(email);
    const telDigitos = limparDigitos(telefone);
    const cpfDigitos = limparDigitos(cpf);
    const cnpjDigitos = cnpj ? limparDigitos(cnpj) : '';

    if (!nomeLimpo || telDigitos.length < 10 || cpfDigitos.length !== 11 || !emailLimpo.includes('@') || !senha) {
      return res.status(400).json({ erro: 'Preencha nome, telefone, CPF, e-mail e senha.' });
    }
    if (cnpjDigitos && cnpjDigitos.length !== 14) {
      return res.status(400).json({ erro: 'CNPJ inválido. Informe 14 dígitos ou deixe em branco.' });
    }
    if (String(senha).length < 6) {
      return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
    }

    const existe = await Cliente.findOne({
      $or: [{ email: emailLimpo }, ...montarFiltroDocumento(cpfDigitos)],
    });
    if (existe) {
      return res.status(409).json({ erro: 'Já existe um cliente com este e-mail ou CPF.' });
    }

    const senhaHash = await bcrypt.hash(String(senha), 10);

    const cliente = await Cliente.create({
      empresaId: String(empresaId || DEFAULT_EMPRESA_ID),
      nome: nomeLimpo,
      telefone: String(telefone || '').trim(),
      email: emailLimpo,
      cpf: cpfDigitos,
      nomeEmpresa: nomeEmpresa ? String(nomeEmpresa).trim() : null,
      cnpj: cnpjDigitos || null,
      senhaHash,
      origemCadastro: 'app',
      ativoApp: true,
    });

    return res.status(201).json({
      ok: true,
      cliente: {
        _id: cliente._id,
        empresaId: cliente.empresaId,
        nome: cliente.nome,
        email: cliente.email,
        nomeEmpresa: cliente.nomeEmpresa,
      },
    });
  } catch (err) {
    console.error('[CADASTRO APP]:', err);
    return res.status(500).json({ erro: 'Erro interno ao criar conta.' });
  }
});

// POST /api/app/v1/auth/login
router.post('/login', async (req, res) => {
  try {
    const idRaw = String(req.body?.email || req.body?.identificador || '').trim();
    const senha = String(req.body?.senha || '');

    if (!idRaw || !senha) {
      return res.status(400).json({ erro: 'Informe e-mail (ou CPF/CNPJ) e senha.' });
    }

    const emailLimpo = normalizarEmail(idRaw);
    const docLimpo = limparDigitos(idRaw);
    const filtros = [{ email: emailLimpo }];

    if (docLimpo.length === 11 || docLimpo.length === 14) {
      filtros.push(...montarFiltroDocumento(docLimpo));
    }

    const cliente = await Cliente.findOne({ $or: filtros });
    if (!cliente) {
      return res.status(404).json({
        erro: 'Cliente não encontrado. Solicite seu cadastro no sistema da GTS.',
        codigo: 'CLIENTE_NAO_ENCONTRADO',
      });
    }

    if (cliente.ativoApp === false) {
      return res.status(403).json({
        erro: 'Seu acesso ao aplicativo ainda não foi liberado pela GTS.',
        codigo: 'ACESSO_BLOQUEADO',
      });
    }

    if (!cliente.senhaHash) {
      return res.status(428).json({
        erro: 'Primeiro acesso: defina sua senha em "Esqueci minha senha".',
        codigo: 'PRIMEIRO_ACESSO_SEM_SENHA',
        email: cliente.email,
      });
    }

    const senhaOk = await bcrypt.compare(senha, cliente.senhaHash);
    if (!senhaOk) {
      return res.status(401).json({ erro: 'Credenciais inválidas.', codigo: 'SENHA_INVALIDA' });
    }

    const token = jwt.sign(
      { clienteId: cliente._id, empresaId: cliente.empresaId, tipo: 'cliente_app' },
      getJwtSecret(),
      { expiresIn: '30d' }
    );

    return res.json({
      ok: true,
      token,
      cliente: {
        _id: cliente._id,
        empresaId: cliente.empresaId,
        nome: cliente.nome,
        email: cliente.email,
        telefone: cliente.telefone,
        cpf: cliente.cpf,
        nomeEmpresa: cliente.nomeEmpresa,
        cnpj: cliente.cnpj,
      },
    });
  } catch (err) {
    console.error('[LOGIN APP]:', err);
    return res.status(500).json({ erro: 'Erro interno ao autenticar.' });
  }
});

// POST /api/app/v1/auth/recuperar-senha/solicitar
router.post('/recuperar-senha/solicitar', async (req, res) => {
  try {
    const emailLimpo = normalizarEmail(req.body?.email);
    if (!emailLimpo || !emailLimpo.includes('@')) {
      return res.status(400).json({ erro: 'Informe um e-mail válido.' });
    }

    const cliente = await Cliente.findOne({ email: emailLimpo });
    if (!cliente) {
      return res.status(404).json({ erro: 'Este e-mail não está cadastrado no sistema.' });
    }

    const codigo = String(crypto.randomInt(100000, 999999));
    cliente.resetCodigoHash = hashValor(codigo);
    cliente.resetCodigoExpiraEm = new Date(Date.now() + 10 * 60 * 1000);
    cliente.resetTentativas = 0;
    cliente.resetTokenHash = null;
    cliente.resetTokenExpiraEm = null;
    await cliente.save();

    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: cliente.email,
      subject: 'Código de recuperação de senha — GTS Cliente',
      text: `Olá, ${cliente.nome}! Seu código é ${codigo} (expira em 10 minutos).`,
    });

    return res.json({ ok: true, mensagem: 'Código enviado para o e-mail.' });
  } catch (err) {
    console.error('[REC_SOLICITAR]:', err);
    return res.status(500).json({ erro: 'Erro ao enviar código de recuperação.' });
  }
});

// POST /api/app/v1/auth/recuperar-senha/validar
router.post('/recuperar-senha/validar', async (req, res) => {
  try {
    const emailLimpo = normalizarEmail(req.body?.email);
    const codigo = String(req.body?.codigo || '').trim();
    const cliente = await Cliente.findOne({ email: emailLimpo });

    if (
      !cliente ||
      !cliente.resetCodigoHash ||
      !cliente.resetCodigoExpiraEm ||
      Date.now() > new Date(cliente.resetCodigoExpiraEm).getTime()
    ) {
      return res.status(400).json({ erro: 'Código expirado ou inexistente.' });
    }
    if ((cliente.resetTentativas || 0) >= 5) {
      return res.status(429).json({ erro: 'Muitas tentativas. Solicite um novo código.' });
    }
    if (hashValor(codigo) !== cliente.resetCodigoHash) {
      cliente.resetTentativas = (cliente.resetTentativas || 0) + 1;
      await cliente.save();
      return res.status(400).json({ erro: 'Código incorreto.' });
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    cliente.resetTokenHash = hashValor(resetToken);
    cliente.resetTokenExpiraEm = new Date(Date.now() + 10 * 60 * 1000);
    await cliente.save();

    return res.json({ ok: true, resetToken });
  } catch (err) {
    console.error('[REC_VALIDAR]:', err);
    return res.status(500).json({ erro: 'Erro ao validar código.' });
  }
});

// POST /api/app/v1/auth/recuperar-senha/redefinir
router.post('/recuperar-senha/redefinir', async (req, res) => {
  try {
    const emailLimpo = normalizarEmail(req.body?.email);
    const { resetToken, novaSenha } = req.body || {};

    if (!emailLimpo || !resetToken || typeof novaSenha !== 'string' || novaSenha.length < 6) {
      return res.status(400).json({ erro: 'Dados inválidos para redefinição.' });
    }

    const cliente = await Cliente.findOne({ email: emailLimpo });
    if (
      !cliente ||
      !cliente.resetTokenHash ||
      !cliente.resetTokenExpiraEm ||
      Date.now() > new Date(cliente.resetTokenExpiraEm).getTime() ||
      hashValor(resetToken) !== cliente.resetTokenHash
    ) {
      return res.status(401).json({ erro: 'Sessão inválida ou expirada.' });
    }

    cliente.senhaHash = await bcrypt.hash(novaSenha, 10);
    cliente.resetCodigoHash = null;
    cliente.resetCodigoExpiraEm = null;
    cliente.resetTentativas = 0;
    cliente.resetTokenHash = null;
    cliente.resetTokenExpiraEm = null;
    cliente.ativoApp = true;
    await cliente.save();

    return res.json({ ok: true, mensagem: 'Senha atualizada com sucesso.' });
  } catch (err) {
    console.error('[REC_REDEFINIR]:', err);
    return res.status(500).json({ erro: 'Erro ao atualizar senha.' });
  }
});

module.exports = router;