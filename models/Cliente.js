const mongoose = require('mongoose');

const ClienteSchema = new mongoose.Schema(
  {
    empresaId: { type: String, required: true, index: true },
    nome: { type: String, required: true, trim: true },
    telefone: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    cpf: { type: String, required: true, trim: true },
    nomeEmpresa: { type: String, default: null, trim: true },
    cnpj: { type: String, default: null, trim: true },
    senhaHash: { type: String, default: null },
    origemCadastro: { type: String, enum: ['sistema', 'app'], default: 'sistema' },
    ativoApp: { type: Boolean, default: true },
    expoPushToken: { type: String, default: null },
    resetCodigoHash: { type: String, default: null },
    resetCodigoExpiraEm: { type: Date, default: null },
    resetTentativas: { type: Number, default: 0 },
    resetTokenHash: { type: String, default: null },
    resetTokenExpiraEm: { type: Date, default: null },
    dataCriacao: { type: Date, default: Date.now },
  },
  { collection: 'clientes' }
);

module.exports = mongoose.models.Cliente || mongoose.model('Cliente', ClienteSchema);