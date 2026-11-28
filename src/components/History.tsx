import { useState, useEffect, useCallback } from 'react';
import { History as HistoryIcon, Trash2, Search, ChevronRight, AlertTriangle, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { formatCompactDate } from '../utils/format';
import type { ScanJob } from '../types/scan';

export default function History({ onSelect }: { onSelect: (id: string) => void }) {
  const [history, setHistory] = useState<ScanJob[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    type: 'single' | 'all';
    id?: string;
    title: string;
    message: string;
  } | null>(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<ScanJob[]>('/api/history');
    if (res.aborted) return;

    if (res.success && Array.isArray(res.data)) {
      setHistory(res.data);
    } else {
      setError(res.error || 'Falha ao recuperar histórico de auditorias.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const requestDeleteItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const item = history.find((h) => h.id === id);
    setConfirmModal({
      type: 'single',
      id,
      title: 'EXCLUIR AUDITORIA',
      message: `Deseja realmente remover os registros da auditoria no alvo ${item?.target || id.slice(0, 8)}?`,
    });
  };

  const requestClearHistory = () => {
    setConfirmModal({
      type: 'all',
      title: 'LIMPAR TODO O HISTÓRICO',
      message: 'Esta ação removerá todas as auditorias finalizadas do banco de dados local. Tarefas em execução serão mantidas.',
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmModal) return;

    if (confirmModal.type === 'single' && confirmModal.id) {
      const targetId = confirmModal.id;
      setConfirmModal(null);
      const res = await apiFetch(`/api/scans/${targetId}`, { method: 'DELETE' });
      if (res.success) {
        setHistory((prev) => prev.filter((item) => item.id !== targetId));
      } else {
        setError(res.error || 'Não foi possível excluir esta auditoria.');
      }
    } else if (confirmModal.type === 'all') {
      setConfirmModal(null);
      const res = await apiFetch('/api/history', { method: 'DELETE' });
      if (res.success) {
        fetchHistory();
      } else {
        setError(res.error || 'Não foi possível limpar o histórico.');
      }
    }
  };

  const filtered = history.filter((h) => {
    const matchesSearch = (h?.target || '').toLowerCase().includes(search.trim().toLowerCase());
    if (filter === 'all') return matchesSearch;
    if (filter === 'completed') return matchesSearch && h.status === 'completed';
    if (filter === 'failed') return matchesSearch && h.status === 'failed';
    if (filter === 'cancelled') return matchesSearch && h.status === 'cancelled';
    return matchesSearch;
  });

  return (
    <div className="p-4 space-y-3 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
        <h2 className="text-base font-black tracking-widest text-emerald-400 uppercase flex items-center gap-1.5">
          <HistoryIcon size={16} /> HISTÓRICO DE SCANS
        </h2>

        {history.length > 0 && (
          <button
            onClick={requestClearHistory}
            className="bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-800 px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all uppercase cursor-pointer"
          >
            <Trash2 size={12} /> LIMPAR
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-2.5 bg-rose-950/70 border border-rose-800 text-rose-300 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-zinc-400 hover:text-white px-1 cursor-pointer">✕</button>
        </div>
      )}

      {/* Search Input */}
      <div className="relative">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="PESQUISAR POR IP OU HOSTNAME..."
          className="w-full bg-zinc-950 border border-zinc-800 p-2.5 rounded-lg text-xs text-emerald-400 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 font-mono pl-8"
        />
        <Search size={12} className="absolute left-2.5 top-3.5 text-zinc-600" />
      </div>

      {/* Filter Chips */}
      <div className="flex gap-1 overflow-x-auto text-[10px] font-bold pb-1">
        {[
          { id: 'all', label: 'TODOS' },
          { id: 'completed', label: 'CONCLUÍDOS' },
          { id: 'failed', label: 'FALHAS' },
          { id: 'cancelled', label: 'CANCELADOS' },
        ].map((c) => (
          <button
            key={c.id}
            onClick={() => setFilter(c.id)}
            className={`px-3 py-1 rounded-lg border uppercase transition-colors shrink-0 cursor-pointer ${
              filter === c.id
                ? 'bg-emerald-400 text-black border-emerald-400 font-black'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Audit Log Entries List */}
      {loading ? (
        <div className="text-xs text-center text-zinc-500 py-6">[ CARREGANDO HISTÓRICO ]</div>
      ) : filtered.length === 0 ? (
        <div className="bg-zinc-950 p-6 rounded-xl border border-zinc-800 text-center text-zinc-600 text-xs">
          NENHUM REGISTRO ENCONTRADO
        </div>
      ) : (
        <div className="grid gap-1.5 text-xs">
          {filtered.map((h) => {
            const isRunning = h.status === 'running';
            const isQueued = h.status === 'queued';
            const canDelete = !isRunning && !isQueued;
            const isCompleted = h.status === 'completed';

            return (
              <div
                key={h.id}
                onClick={() => onSelect(h.id)}
                className="bg-zinc-950 hover:bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 hover:border-emerald-500/40 flex justify-between items-center cursor-pointer transition-colors"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 text-[10px] text-zinc-500">
                    <span>{formatCompactDate(h.start_time || h.queued_at)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white truncate">{h.target}</span>
                    <span className="text-[10px] text-emerald-400 uppercase font-bold">
                      {h.type} {isCompleted ? '✓' : ''}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <ChevronRight size={14} className="text-zinc-600" />
                  {canDelete && (
                    <button
                      onClick={(e) => requestDeleteItem(h.id, e)}
                      className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-rose-950/60 rounded-lg transition-colors cursor-pointer"
                      title="Excluir auditoria"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* In-app Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-rose-800/80 w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-xs uppercase tracking-wider">
                <AlertTriangle size={16} />
                <span>{confirmModal.title}</span>
              </div>
              <button
                onClick={() => setConfirmModal(null)}
                className="p-1 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed font-sans">
              {confirmModal.message}
            </p>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setConfirmModal(null)}
                className="py-2.5 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-xs font-bold text-zinc-300 cursor-pointer uppercase transition-colors"
              >
                CANCELAR
              </button>
              <button
                onClick={executeConfirmedAction}
                className="py-2.5 px-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold cursor-pointer uppercase transition-colors"
              >
                CONFIRMAR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
