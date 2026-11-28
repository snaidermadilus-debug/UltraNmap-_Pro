import { useEffect, useState, useCallback, useRef } from 'react';
import { Activity, StopCircle, ChevronRight, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { formatDuration, formatSeconds } from '../utils/format';
import type { ScanJob } from '../types/scan';

interface ExecutionsProps {
  onSelect: (id: string) => void;
}

function Timer({ startTime, status }: { startTime: string | null; status: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (status !== 'running' || !startTime) return;

    const rawStart = new Date(startTime).getTime();
    const start = Number.isNaN(rawStart) ? Date.now() : rawStart;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startTime, status]);

  if (status !== 'running' || !startTime) return null;

  return (
    <span className="font-mono text-emerald-400 font-bold">
      {formatSeconds(elapsed)}
    </span>
  );
}

export default function Executions({ onSelect }: ExecutionsProps) {
  const [jobs, setJobs] = useState<ScanJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const fetchJobs = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await apiFetch<ScanJob[]>('/api/history');
      if (res.aborted) return;

      if (res.success && Array.isArray(res.data)) {
        setJobs(res.data);
        setError(null);
      } else {
        setError(res.error || 'Não foi possível listar as auditorias.');
      }
      setLoading(false);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(fetchJobs, 2500);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  const handleCancel = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await apiFetch(`/api/scans/${id}/cancel`, { method: 'POST' });
    if (res.success) {
      fetchJobs();
    } else {
      setError(res.error || 'Não foi possível cancelar o scan.');
    }
  };

  return (
    <div className="p-4 space-y-3 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
        <h2 className="text-base font-black tracking-widest text-emerald-400 uppercase flex items-center gap-1.5">
          <Activity size={16} /> AUDITORIAS & FILA
        </h2>

        <button
          onClick={fetchJobs}
          className="p-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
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

      {loading && jobs.length === 0 ? (
        <div className="bg-zinc-950 p-6 rounded-xl border border-zinc-800 text-center text-emerald-400 text-xs">
          [ CARREGANDO AUDITORIAS... ]
        </div>
      ) : jobs.length === 0 ? (
        <div className="bg-zinc-950 p-6 rounded-xl border border-zinc-800 text-center text-zinc-600 text-xs">
          NENHUMA AUDITORIA REGISTRADA EM MEMÓRIA
        </div>
      ) : (
        <div className="grid gap-1.5 text-xs">
          {jobs.map((job) => {
            const isRunning = job.status === 'running';
            const isCompleted = job.status === 'completed';
            const isQueued = job.status === 'queued';
            const durationStr = formatDuration(job.start_time, job.end_time);

            return (
              <div
                key={job.id}
                onClick={() => onSelect(job.id)}
                className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                  isRunning
                    ? 'bg-zinc-950 border-emerald-500/50 shadow-md shadow-emerald-950/40'
                    : isQueued
                    ? 'bg-zinc-950 border-amber-500/40'
                    : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-emerald-400 animate-pulse' : isCompleted ? 'bg-emerald-500' : isQueued ? 'bg-amber-400 animate-ping' : 'bg-rose-500'}`} />
                    <span className="font-bold text-white truncate">{job.target}</span>
                    <span className="text-[10px] text-emerald-400 font-bold uppercase">{job.type}</span>
                  </div>

                  <div className="flex items-center gap-2 text-[10px] text-zinc-500">
                    <span className="uppercase font-bold">{job.status}</span>
                    {isRunning && (
                      <Timer startTime={job.start_time} status={job.status} />
                    )}
                    {durationStr && !isRunning && (
                      <span>({durationStr})</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(isRunning || isQueued) && (
                    <button
                      onClick={(e) => handleCancel(job.id, e)}
                      title="Cancelar Auditoria"
                      className="p-1.5 bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                    >
                      <StopCircle size={14} />
                    </button>
                  )}
                  <ChevronRight size={14} className="text-zinc-600" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
