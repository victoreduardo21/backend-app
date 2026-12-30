const mongoose = require('mongoose');

const TarefaSchema = new mongoose.Schema(
  {
    empresaId: { type: String, index: true, default: '' },
    usuarioId: { type: String, index: true, default: '' },
    usuarioEmail: { type: String, trim: true, lowercase: true, index: true, default: '' },
    escopo: { type: String, enum: ['interna', 'cliente'], default: 'interna', index: true },
    clienteId: { type: String, index: true, default: '' },
    clienteNome: { type: String, default: '', trim: true },
    projetoNome: { type: String, default: '', trim: true },
    responsavel: { type: String, enum: ['voce', 'gts'], default: 'voce' },
    titulo: { type: String, required: true, trim: true },
    descricao: { type: String, default: '', trim: true },
    data: { type: String, required: true },
    horario: { type: String, default: '' },
    prioridade: { type: String, enum: ['baixa', 'media', 'alta'], default: 'media' },
    categoria: { type: String, default: 'Geral', trim: true },
    status: { type: String, enum: ['a_fazer', 'em_andamento', 'concluida'], default: 'a_fazer' },
    concluida: { type: Boolean, default: false },
    concluidaEm: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.Tarefa || mongoose.model('Tarefa', TarefaSchema, 'tarefas');