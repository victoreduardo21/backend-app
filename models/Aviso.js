const mongoose = require('mongoose');

const AvisoSchema = new mongoose.Schema(
  {
    titulo: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    mensagem: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    tipo: {
      type: String,
      enum: ['novidade', 'promocao', 'manutencao', 'geral'],
      default: 'novidade',
    },
    imagemUrl: {
      type: String,
      default: null,
      trim: true,
    },
    linkUrl: {
      type: String,
      default: null,
      trim: true,
    },
    linkTexto: {
      type: String,
      default: 'Saiba mais',
      trim: true,
      maxlength: 60,
    },
    ativo: {
      type: Boolean,
      default: true,
      index: true,
    },
    criadoPor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

AvisoSchema.index({ ativo: 1, createdAt: -1 });

module.exports = mongoose.model('Aviso', AvisoSchema);