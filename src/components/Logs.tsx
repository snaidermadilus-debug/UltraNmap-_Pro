import { useState, useEffect, useCallback } from 'react';
import { Terminal, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { LogEntry } from '../types/scan';

export default function Logs() {
  const [logs, setLogs] = useState<(LogEntry | string)[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<(LogEntry | string)[]>('/api/logs');
    if (res.aborted) return;

    if (res.success && Array.isArray(res.data)) {
      setLogs(res.data);
    } else {
      setError(res.error || 'Não foi possível carregar os logs do sistema.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="p-4 space-y-3 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
        <h2 className="text-base font-black tracking-widest text-emerald-400 uppercase flex items-center gap-1.5">
          <Terminal size={16} /> LOGS DO SISTEMA
        </h2>

        <button
          onClick={fetchLogs}
          className="p-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
          title="Recarregar logs"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
        </button>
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

      {/* Terminal View */}
      <div className="bg-black border border-zinc-800 rounded-xl p-4 text-xs font-mono space-y-1.5 min-h-[300px] overflow-x-auto shadow-2xl">
        <div className="text-[10px] text-zinc-600 pb-2 border-b border-zinc-900 flex justify-between">
          <span>// ULTRA NMAP KERNEL AUDIT STREAM</span>
          <span>{logs.length} ENTRADAS</span>
        </div>

        {loading && logs.length === 0 ? (
          <div className="text-emerald-400 text-center py-12 flex flex-col items-center gap-2">
            <div className="w-6 h-6 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
            <span>[ LENDO REGISTROS DO BACKEND... ]</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="text-zinc-600 text-center py-12">
            Nenhum evento registrado no arquivo de logs.
          </div>
        ) : (
          [...logs].reverse().map((log, idx) => {
            const isObj = typeof log === 'object' && log !== null;
            const parsedTime = isObj && log.time ? new Date(log.time) : null;
            const timeStr = parsedTime && !Number.isNaN(parsedTime.getTime()) ? parsedTime.toLocaleTimeString() : '';
            const msg = isObj ? (log.message || JSON.stringify(log)) : String(log);
            const level = isObj && log.level ? log.level : 'INFO';
            const isWarn = level === 'WARN';
            const isErr = level === 'ERROR';

            return (
              <div key={idx} className="flex items-start gap-2 text-[11px] leading-relaxed">
                {timeStr && <span className="text-zinc-600 shrink-0">[{timeStr}]</span>}
                <span className={`shrink-0 font-bold ${isErr ? 'text-rose-400' : isWarn ? 'text-amber-400' : 'text-emerald-500'}`}>
                  [{level}]
                </span>
                <span className="text-zinc-300 break-all">{msg}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
