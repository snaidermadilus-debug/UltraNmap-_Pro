import { useEffect, useState, useCallback } from 'react';
import { Zap, Wifi, ChevronRight, RefreshCw, AlertTriangle, Terminal } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { ScanJob, SystemEnvironment, SystemStatus } from '../types/scan';

interface DashboardProps {
  setActiveTab: (tab: string) => void;
  onSelectJob: (id: string) => void;
}

interface DashboardState {
  total: number;
  running: number;
  totalOpenPorts: number;
  totalWebServers: number;
  env: Partial<SystemEnvironment>;
  statusData: Partial<SystemStatus>;
  recentJobs: ScanJob[];
}

export default function Dashboard({ setActiveTab, onSelectJob }: DashboardProps) {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showSysModal, setShowSysModal] = useState(false);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [historyRes, envRes, statusRes] = await Promise.all([
        apiFetch<ScanJob[]>('/api/history'),
        apiFetch<SystemEnvironment>('/api/system/environment'),
        apiFetch<SystemStatus>('/api/status'),
      ]);

      const errors: string[] = [];
      if (!historyRes.success && !historyRes.aborted) {
        errors.push(historyRes.error || 'Falha ao carregar histórico.');
      }
      if (!envRes.success && !envRes.aborted) {
        errors.push(envRes.error || 'Falha ao carregar ambiente.');
      }
      if (!statusRes.success && !statusRes.aborted) {
        errors.push(statusRes.error || 'Falha ao verificar status.');
      }

      if (errors.length === 3) {
        setError(errors[0]);
        setLoading(false);
        return;
      }

      if (errors.length > 0) {
        setError(errors[0]);
      }

      const jobs = Array.isArray(historyRes.data) ? historyRes.data : [];
      const env = envRes.data && typeof envRes.data === 'object' && !Array.isArray(envRes.data) ? envRes.data : {};
      const statusData = statusRes.data && typeof statusRes.data === 'object' && !Array.isArray(statusRes.data) ? statusRes.data : {};

      let totalOpenPorts = 0;
      let totalWebServers = 0;

      jobs.forEach((j) => {
        if (!j) return;
        if (Array.isArray(j.parsedData)) {
          j.parsedData.forEach((h) => {
            if (h && Array.isArray(h.ports)) {
              totalOpenPorts += h.ports.filter((p) => p && p.state === 'open').length;
            }
          });
        }
        if (Array.isArray(j.webResults)) {
          totalWebServers += j.webResults.length;
        }
      });

      setData({
        total: jobs.length,
        running: jobs.filter((j) => j && (j.status === 'running' || j.status === 'queued')).length,
        totalOpenPorts,
        totalWebServers,
        env,
        statusData,
        recentJobs: jobs.slice(0, 5),
      });
    } catch (e: any) {
      setError(e?.message || 'Erro inesperado ao carregar dados do dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-emerald-400 font-mono text-xs space-y-3 max-w-2xl mx-auto">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="tracking-widest uppercase">[ CARREGANDO TERMINAL ULTRA NMAP ]</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-6 max-w-2xl mx-auto font-mono space-y-4">
        <div role="alert" className="p-4 bg-rose-950/80 border border-rose-800 rounded-xl space-y-3 text-rose-200">
          <div className="flex items-center gap-2 font-bold text-xs uppercase text-rose-300">
            <AlertTriangle size={16} /> Falha de Comunicação com o Servidor
          </div>
          <p className="text-xs leading-relaxed">{error}</p>
          <button
            onClick={fetchDashboard}
            className="px-4 py-2 bg-rose-900 hover:bg-rose-800 text-white rounded-lg text-xs font-bold flex items-center gap-2 transition-all uppercase cursor-pointer"
          >
            <RefreshCw size={14} /> Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  const env = data?.env || {};
  const statusData = data?.statusData || {};
  const net = env.localNetwork || { ip: null, interface: null, cidr: null, gateway: null, netmask: null, isRoot: false };
  const hasDetectedCidr = Boolean(net.cidr && net.cidr !== 'não detectado' && net.cidr !== '127.0.0.1/32');
  const isServerOnline = statusData.server === 'online';
  const isNmapOnline = statusData.nmap === 'online' || env.nmapInstalled === true;

  return (
    <div className="p-4 space-y-4 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
        <div>
          <h1 className="text-base font-black text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
            ULTRA NMAP PRO
          </h1>
          <p className="text-[10px] text-zinc-500 uppercase">AUDITORIA E DIAGNÓSTICO DE REDES</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchDashboard}
            title="Atualizar dados"
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>

          <button 
            onClick={() => setShowSysModal(!showSysModal)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-950 border border-emerald-500/40 text-[10px] font-bold text-emerald-400 hover:bg-zinc-900 transition-colors cursor-pointer"
          >
            <span className={`w-2 h-2 rounded-full ${isServerOnline && isNmapOnline ? 'bg-emerald-400 animate-pulse' : isServerOnline ? 'bg-amber-400' : 'bg-rose-500'}`} />
            {isServerOnline ? '● ONLINE' : '○ OFFLINE'}
          </button>
        </div>
      </div>

      {/* Warning if Nmap is missing */}
      {isServerOnline && !isNmapOnline && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-800 rounded-xl flex items-start gap-2.5 text-xs text-rose-200 font-sans">
          <AlertTriangle size={16} className="text-rose-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold block text-rose-300">Nmap não encontrado no sistema</span>
            <span>O binário <code>nmap</code> não está instalado ou acessível no PATH do servidor. Instale o Nmap para executar varreduras.</span>
          </div>
        </div>
      )}

      {/* Non-blocking error notification if partial failure */}
      {error && (
        <div role="alert" className="p-2.5 bg-rose-950/60 border border-rose-800/80 rounded-xl flex items-center justify-between text-[11px] text-rose-300">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-zinc-400 hover:text-white text-xs px-2 cursor-pointer">✕</button>
        </div>
      )}

      {/* System Specs Modal */}
      {showSysModal && (
        <div className="p-3 bg-zinc-950 rounded-xl border border-emerald-500/40 space-y-2.5 text-[10px] text-zinc-300 shadow-2xl">
          <div className="flex justify-between items-center border-b border-zinc-800 pb-1.5 font-bold text-emerald-400">
            <span>[ ESPECIFICAÇÕES DO SISTEMA ]</span>
            <button onClick={() => setShowSysModal(false)} className="text-zinc-500 hover:text-white cursor-pointer">✕</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 break-words">NMAP: <span className={isNmapOnline ? 'text-white' : 'text-rose-400'}>{env.nmapVersion || statusData.nmapVersion || 'N/A'}</span></div>
            <div className="min-w-0 break-words">LOCAL IP: <span className="text-emerald-400">{net.ip || 'NÃO DETECTADO'}</span></div>
            <div className="min-w-0 break-words">INTERFACE: <span className="text-white">{net.interface || 'N/A'}</span></div>
            <div className="min-w-0 break-words">CIDR: <span className="text-cyan-300">{hasDetectedCidr ? net.cidr : 'NÃO DETECTADO'}</span></div>
            <div className="min-w-0 break-words">GATEWAY: <span className="text-zinc-400">{net.gateway || 'N/A'}</span></div>
            <div className="min-w-0 break-words">RAW SOCKETS: <span className={net.isRoot ? 'text-emerald-400' : 'text-amber-400'}>{net.isRoot ? 'SIM (PRIVILEGIADO)' : 'NÃO (CONNECT SCAN)'}</span></div>
          </div>
          <div className="pt-1 border-t border-zinc-800 flex justify-end">
            <button
              onClick={() => {
                setShowSysModal(false);
                setActiveTab('logs');
              }}
              className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg text-emerald-400 font-bold flex items-center gap-1 cursor-pointer"
            >
              <Terminal size={11} /> LOGS DO SISTEMA
            </button>
          </div>
        </div>
      )}

      {/* Big Metrics Grid */}
      <div className="grid grid-cols-4 gap-2 text-center">
        <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800">
          <span className="text-[9px] font-bold text-zinc-500 block uppercase">SCANS</span>
          <span className="text-xl font-black text-zinc-100">{data?.total || 0}</span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-xl border border-blue-500/30">
          <span className="text-[9px] font-bold text-blue-400 block uppercase">ATIVOS</span>
          <span className={`text-xl font-black ${(data?.running || 0) > 0 ? 'text-blue-400 animate-pulse' : 'text-zinc-500'}`}>
            {data?.running || 0}
          </span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-xl border border-emerald-500/30">
          <span className="text-[9px] font-bold text-emerald-400 block uppercase">PORTAS</span>
          <span className="text-xl font-black text-emerald-400">{data?.totalOpenPorts || 0}</span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-xl border border-purple-500/30">
          <span className="text-[9px] font-bold text-purple-400 block uppercase">WEB</span>
          <span className="text-xl font-black text-purple-300">{data?.totalWebServers || 0}</span>
        </div>
      </div>

      {/* Big Action Buttons */}
      <div className="grid grid-cols-2 gap-2 text-xs font-bold font-mono">
        <button
          onClick={() => setActiveTab('scanner')}
          className="p-3.5 bg-emerald-400 hover:bg-emerald-300 text-black rounded-xl font-black flex items-center justify-center gap-1.5 shadow-lg active:scale-95 uppercase tracking-wider transition-all cursor-pointer"
        >
          <Zap size={16} fill="currentColor" /> ▶ NOVO SCAN
        </button>

        <button
          onClick={() => setActiveTab('network')}
          className="p-3.5 bg-zinc-950 hover:bg-zinc-900 text-cyan-400 rounded-xl border border-cyan-500/40 font-black flex items-center justify-between px-3 active:scale-95 uppercase tracking-wider transition-all cursor-pointer"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Wifi size={16} className="shrink-0" />
            <div className="text-left min-w-0">
              <span className="block text-[10px] text-cyan-400 truncate">◉ MINHA REDE</span>
              <span className="block text-[9px] text-zinc-400 truncate font-normal">
                {hasDetectedCidr ? net.cidr : 'REDE LOCAL'}
              </span>
            </div>
          </div>
          <ChevronRight size={16} className="shrink-0 text-cyan-400" />
        </button>
      </div>

      {/* Recentes List */}
      <div className="space-y-2 pt-1">
        <div className="flex justify-between items-center text-xs font-bold text-zinc-400">
          <span>AUDITORIAS RECENTES</span>
          <button onClick={() => setActiveTab('history')} className="text-emerald-400 hover:underline text-[10px] uppercase cursor-pointer">
            VER TODAS →
          </button>
        </div>

        {!data?.recentJobs || data.recentJobs.length === 0 ? (
          <div className="bg-zinc-950 p-5 rounded-xl border border-zinc-800 text-center text-zinc-600 text-xs">
            Nenhuma auditoria realizada ainda. Clique em NOVO SCAN para começar.
          </div>
        ) : (
          <div className="grid gap-1.5">
            {data.recentJobs.map((job) => {
              const isCompleted = job.status === 'completed';
              const isRunning = job.status === 'running' || job.status === 'queued';

              return (
                <button
                  type="button"
                  key={job.id}
                  onClick={() => onSelectJob(job.id)}
                  className="w-full text-left bg-zinc-950 hover:bg-zinc-900 p-2.5 rounded-xl border border-zinc-800 hover:border-emerald-500/40 flex justify-between items-center cursor-pointer transition-colors text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isCompleted ? 'bg-emerald-400' : isRunning ? 'bg-blue-400 animate-pulse' : 'bg-rose-500'}`} />
                    <span className="font-bold text-zinc-200 truncate">{job.target}</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase">
                      {job.type} {isCompleted ? '✓' : ''}
                    </span>
                    <ChevronRight size={14} className="text-zinc-600" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
