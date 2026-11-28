import { useState, useEffect } from 'react';
import { Clock, XCircle, CheckCircle2, AlertCircle, StopCircle, Zap, Terminal, Shield } from 'lucide-react';
import { formatSeconds } from '../utils/format';
import type { ScanJob } from '../types/scan';

interface ScanProgressProps {
  job: ScanJob;
  onCancel: () => void;
  onViewDetails: () => void;
  cancelling?: boolean;
}

const statusMessages = [
  'Preparando ambiente de auditoria...',
  'Disparando sondas de rede...',
  'Executando varredura Nmap...',
  'Analisando portas e respostas TCP...',
  'Identificando serviços e assinaturas...',
  'Processando diagnóstico técnico...'
];

export default function ScanProgress({ job, onCancel, onViewDetails, cancelling = false }: ScanProgressProps) {
  const [msgIndex, setMsgIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  const status = String(job?.status || 'queued').toLowerCase();
  const isQueued = status === 'queued';
  const isRunning = status === 'running';
  const isCompleted = status === 'completed';
  const isFailed = status === 'failed';
  const isCancelled = status === 'cancelled';

  useEffect(() => {
    if (isRunning || isQueued) {
      const interval = setInterval(() => {
        setMsgIndex((prev) => (prev + 1) % statusMessages.length);
      }, 2500);
      return () => clearInterval(interval);
    }
  }, [isRunning, isQueued]);

  useEffect(() => {
    const isFinished = isCompleted || isFailed || isCancelled;
    if (isFinished) {
      const startRef = job?.start_time || job?.queued_at;
      if (startRef && job?.end_time) {
        const start = new Date(startRef).getTime();
        const end = new Date(job.end_time).getTime();
        if (!Number.isNaN(start) && !Number.isNaN(end)) {
          setElapsed(Math.max(0, Math.floor((end - start) / 1000)));
        }
      }
      return;
    }

    const rawStart = job?.start_time
      ? new Date(job.start_time).getTime()
      : (job?.queued_at ? new Date(job.queued_at).getTime() : Date.now());
    const startTimestamp = Number.isNaN(rawStart) ? Date.now() : rawStart;

    const updateTimer = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - startTimestamp) / 1000)));
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [isRunning, isQueued, isCompleted, isFailed, isCancelled, job?.start_time, job?.end_time, job?.queued_at]);

  const getStatusText = () => {
    if (isQueued) return 'Aguardando início do scan na fila...';
    if (isRunning) return statusMessages[msgIndex] || 'Executando varredura Nmap...';
    if (isCompleted) return 'Auditoria concluída com sucesso!';
    if (isFailed) return job?.stderr ? 'Auditoria finalizada com erro técnico.' : 'Não foi possível concluir a auditoria.';
    if (isCancelled) return 'Scan cancelado pelo usuário.';
    return 'Processando...';
  };

  const parsedHosts = Array.isArray(job?.parsedData) ? job.parsedData.filter((h) => Boolean(h && typeof h === 'object')) : [];
  const host = parsedHosts.length > 0 ? parsedHosts[0] : null;
  const isHostUp = Boolean(host && host.status === 'up');
  const portsList = Array.isArray(host?.ports) ? host.ports.filter((p) => Boolean(p && typeof p === 'object')) : [];
  const openPortsCount = portsList.filter((p) => p.state === 'open').length;
  const servicesCount = new Set(
    portsList
      .filter((p) => p.state === 'open' && p.service)
      .map((p) => p.service)
  ).size;
  const webServersCount = Array.isArray(job?.webResults) ? job.webResults.length : 0;

  return (
    <div className="w-full max-w-md mx-auto p-4 space-y-4 font-mono text-zinc-100">
      {/* Main Terminal Radar Status Card */}
      <div className="bg-zinc-950 border border-emerald-500/30 rounded-3xl overflow-hidden shadow-2xl shadow-emerald-950/20 relative">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#052e16_1px,transparent_1px),linear-gradient(to_bottom,#052e16_1px,transparent_1px)] bg-[size:24px_24px] opacity-25 pointer-events-none" />

        {(isRunning || isQueued) && (
          <div className="absolute inset-0 pointer-events-none opacity-20">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[460px] h-[460px] bg-gradient-to-tr from-emerald-500/30 via-emerald-500/5 to-transparent rounded-full animate-radar-sweep" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full flex items-center justify-center">
              <div className="w-44 h-44 border border-emerald-500/40 rounded-full animate-pulse" />
              <div className="absolute w-72 h-72 border border-emerald-500/15 rounded-full" />
            </div>
          </div>
        )}

        <div className="p-6 relative z-10 flex flex-col items-center text-center space-y-5">
          {/* Header Status Badge */}
          <div className="flex flex-col items-center">
            {isQueued ? (
              <div className="w-14 h-14 bg-amber-500/10 rounded-2xl flex items-center justify-center mb-3 border border-amber-500/30 relative">
                <Clock className="text-amber-400 relative z-10 animate-pulse" size={24} />
              </div>
            ) : isRunning ? (
              <div className="w-14 h-14 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-3 border border-emerald-500/40 relative">
                <div className="absolute inset-0 bg-emerald-500/15 rounded-2xl animate-ping-slow" />
                <Terminal className="text-emerald-400 relative z-10" size={24} />
              </div>
            ) : isCompleted ? (
              <div className="w-14 h-14 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-3 border border-emerald-500/40 shadow-lg shadow-emerald-500/20">
                <CheckCircle2 className="text-emerald-400" size={26} />
              </div>
            ) : isFailed ? (
              <div className="w-14 h-14 bg-rose-500/10 rounded-2xl flex items-center justify-center mb-3 border border-rose-500/40 shadow-lg shadow-rose-500/20">
                <XCircle className="text-rose-400" size={26} />
              </div>
            ) : (
              <div className="w-14 h-14 bg-zinc-800/40 rounded-2xl flex items-center justify-center mb-3 border border-zinc-700">
                <StopCircle className="text-zinc-400" size={24} />
              </div>
            )}

            <h3 className={`text-base font-black tracking-widest uppercase ${
              isQueued ? 'text-amber-400' :
              isRunning ? 'text-emerald-400' :
              isCompleted ? 'text-emerald-400' :
              isFailed ? 'text-rose-400' : 'text-zinc-400'
            }`}>
              {isQueued ? '[ PREPARANDO AUDITORIA ]' :
               isRunning ? '[ SCANNER ATIVO ]' :
               isCompleted ? '[ AUDITORIA CONCLUÍDA ]' :
               isFailed ? '[ AUDITORIA FINALIZADA ]' : '[ SCAN CANCELADO ]'}
            </h3>
            <p className="text-xs text-zinc-300 font-medium mt-1 leading-relaxed">{getStatusText()}</p>
          </div>

          {/* Radar Sweep Visualizer */}
          {(isRunning || isQueued) && (
            <div className="relative w-36 h-36 flex items-center justify-center my-2">
              <div className="absolute inset-0 border border-emerald-500/35 rounded-full" />
              <div className="absolute inset-4 border border-emerald-500/25 rounded-full" />
              <div className="absolute inset-8 border border-emerald-500/15 rounded-full" />
              <div className="absolute inset-12 border border-emerald-500/10 rounded-full" />

              <div className="absolute w-full h-[1px] bg-emerald-500/20" />
              <div className="absolute h-full w-[1px] bg-emerald-500/20" />

              <div className="absolute inset-0 animate-radar-sweep">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-0.5 h-1/2 bg-gradient-to-t from-emerald-400 to-transparent origin-bottom shadow-[0_0_10px_#34d399]" />
                <div className="absolute top-0 right-1/2 w-1/2 h-1/2 bg-gradient-to-bl from-emerald-500/25 via-emerald-500/5 to-transparent rounded-tl-full origin-bottom-right" />
              </div>

              <div className="w-10 h-10 bg-emerald-500/20 rounded-full animate-ping-slow absolute" />
              <Zap size={18} className="text-emerald-400 relative z-10 animate-pulse" />
            </div>
          )}

          {/* Info Parameter Grid */}
          <div className="w-full grid grid-cols-2 gap-3 text-left border-t border-b border-zinc-800/80 py-3.5 text-xs">
            <div className="space-y-0.5">
              <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest block">ALVO (TARGET)</span>
              <p className="font-bold text-zinc-100 truncate">{String(job?.target || 'N/A')}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest block">PERFIL (PROFILE)</span>
              <p className="font-bold text-emerald-400 uppercase">{String(job?.type || 'FAST')}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest block">TEMPO DE SCAN</span>
              <p className="font-bold text-cyan-300 font-mono">{formatSeconds(elapsed)}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest block">STATUS REAL</span>
              <p className={`font-bold uppercase ${
                isRunning ? 'text-emerald-400' :
                isCompleted ? 'text-emerald-400' :
                isFailed ? 'text-rose-400' :
                isQueued ? 'text-amber-400' : 'text-zinc-400'
              }`}>
                {isQueued ? 'QUEUED (NA FILA)' : isRunning ? 'RUNNING (EXECUTANDO)' : String(job?.status || 'UNKNOWN').toUpperCase()}
              </p>
            </div>
          </div>

          {/* Completed Audit Summary */}
          {isCompleted && (
            <div className="w-full bg-zinc-900/60 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-zinc-800">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">[ RESULTADOS ]</span>
                <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                  isHostUp ? 'bg-emerald-950 text-emerald-400 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'
                }`}>
                  {isHostUp ? '[ 🟢 HOST ONLINE ]' : '[ 🟡 RESPOSTA PARCIAL ]'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <span className="text-lg font-bold text-emerald-400 font-mono">{openPortsCount}</span>
                  <span className="text-[8px] text-zinc-500 block uppercase font-bold">PORTAS ABERTAS</span>
                </div>
                <div className="border-x border-zinc-800">
                  <span className="text-lg font-bold text-cyan-400 font-mono">{servicesCount}</span>
                  <span className="text-[8px] text-zinc-500 block uppercase font-bold">SERVIÇOS</span>
                </div>
                <div>
                  <span className="text-lg font-bold text-purple-400 font-mono">{webServersCount}</span>
                  <span className="text-[8px] text-zinc-500 block uppercase font-bold">SERVIDORES WEB</span>
                </div>
              </div>
              {job?.webProbePending && (
                <p className="text-[10px] text-purple-300 animate-pulse pt-1">
                  Verificando cabeçalhos HTTP/HTTPS nas portas abertas...
                </p>
              )}
            </div>
          )}

          {/* Failure Alert Box */}
          {isFailed && (
            <div className="w-full p-3.5 bg-rose-950/40 border border-rose-900 rounded-2xl text-left space-y-2">
              <div className="flex items-center gap-2 text-rose-300 font-bold text-xs uppercase">
                <AlertCircle size={15} className="shrink-0 text-rose-400" />
                <span>MENSAGEM DE ERRO DO SCAN</span>
              </div>
              {job?.stderr ? (
                <pre className="text-[10px] text-rose-200 bg-black/60 p-2.5 rounded-xl border border-rose-900/60 font-mono whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {typeof job.stderr === 'string' ? job.stderr : JSON.stringify(job.stderr, null, 2)}
                </pre>
              ) : (
                <p className="text-xs text-rose-300 font-medium">
                  Não foi possível concluir a auditoria técnica. Verifique se o endereço é válido e se a rede está acessível.
                </p>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="w-full pt-1">
            {(isRunning || isQueued) && (
              <button
                onClick={onCancel}
                disabled={cancelling}
                className="w-full bg-rose-950/80 hover:bg-rose-900 disabled:opacity-50 text-rose-300 border border-rose-800 p-3.5 rounded-2xl font-bold text-xs tracking-widest flex items-center justify-center gap-2 transition-all active:scale-95 uppercase cursor-pointer"
              >
                <StopCircle size={16} /> {cancelling ? '[ CANCELANDO... ]' : '[ CANCELAR SCAN ]'}
              </button>
            )}

            {(isCompleted || isFailed || isCancelled) && (
              <button
                onClick={onViewDetails}
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-black p-3.5 rounded-2xl font-bold text-xs tracking-widest flex items-center justify-center gap-2 transition-all active:scale-95 shadow-lg shadow-emerald-950/50 uppercase cursor-pointer"
              >
                <Shield size={16} /> [ VER DIAGNÓSTICO DETALHADO ]
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
