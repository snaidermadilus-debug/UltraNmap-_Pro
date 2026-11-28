import { useEffect, useState, useCallback, useRef } from 'react';
import { Wifi, Search, RefreshCw, ArrowRight, Zap, Server, Globe, Cpu, X, AlertTriangle, StopCircle } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { LocalNetworkInfo, ScanJob, ScanProfileId } from '../types/scan';

interface NetworkDiscoveryProps {
  onSelectTarget: (target: string) => void;
  onSelectJob?: (id: string) => void;
}

export default function NetworkDiscovery({ onSelectTarget, onSelectJob }: NetworkDiscoveryProps) {
  const [netInfo, setNetInfo] = useState<LocalNetworkInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanJob | null>(null);
  const [selectedHostModal, setSelectedHostModal] = useState<string | null>(null);
  const [quickScanLoading, setQuickScanLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const pollInFlightRef = useRef(false);

  const fetchNetwork = useCallback(async () => {
    setLoading(true);
    setScanError(null);
    try {
      const res = await apiFetch<LocalNetworkInfo>('/api/network');
      if (res.success && res.data) {
        setNetInfo(res.data);
      } else if (!res.aborted) {
        setScanError(res.error || 'Falha ao detectar parâmetros da rede local.');
      }
    } catch (e: any) {
      setScanError(e?.message || 'Erro de conexão ao consultar rede.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNetwork();
  }, [fetchNetwork]);

  useEffect(() => {
    if (!activeJobId) return;

    let isSubscribed = true;
    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await apiFetch<ScanJob>(`/api/scans/${activeJobId}`);
        if (!isSubscribed || res.aborted) return;

        if (res.status === 404 || res.status === 400 || res.status === 401) {
          setScanError(
            res.status === 404
              ? 'A auditoria de descoberta não foi encontrada (pode ter sido cancelada ou excluída).'
              : (res.error || 'Falha ao consultar varredura de rede no servidor.')
          );
          setScanning(false);
          setActiveJobId(null);
          return;
        }

        if (res.success && res.data && typeof res.data === 'object' && !Array.isArray(res.data) && typeof res.data.id === 'string') {
          const job = res.data;
          if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
            setScanResult(job);
            setScanning(false);
            setActiveJobId(null);
            if (job.status === 'failed') {
              setScanError(job.stderr || 'A varredura da rede falhou.');
            } else if (job.status === 'cancelled') {
              setScanError('A varredura da rede foi cancelada.');
            }
          }
        } else {
          setScanError(res.error || 'Falha ao acompanhar varredura de rede no servidor.');
        }
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const interval = setInterval(poll, 2000);
    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeJobId]);

  const cancelNetworkScan = async () => {
    if (!activeJobId) return;
    const res = await apiFetch(`/api/scans/${activeJobId}/cancel`, { method: 'POST' });
    if (res.success) {
      setScanning(false);
      setActiveJobId(null);
      setScanError('Varredura de rede cancelada pelo usuário.');
    } else {
      setScanError(res.error || 'Não foi possível cancelar a varredura de rede.');
    }
  };

  const startNetworkScan = async () => {
    if (!netInfo?.cidr || netInfo.cidr === 'não detectado') {
      setScanError('Nenhum CIDR detectado. Verifique se o servidor possui conectividade de rede.');
      return;
    }
    setScanning(true);
    setScanResult(null);
    setScanError(null);

    const res = await apiFetch<{ id: string; target: string }>('/api/network/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cidr: netInfo.cidr }),
    });

    if (res.success && res.data?.id) {
      setActiveJobId(res.data.id);
    } else {
      setScanError(res.error || 'Não foi possível iniciar a varredura da rede.');
      setScanning(false);
    }
  };

  const handleQuickScan = async (profile: ScanProfileId) => {
    if (!selectedHostModal) return;
    setQuickScanLoading(true);
    setScanError(null);

    const res = await apiFetch<{ id: string }>('/api/scans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: selectedHostModal, type: profile }),
    });

    if (res.success && res.data?.id) {
      setSelectedHostModal(null);
      if (onSelectJob) {
        onSelectJob(res.data.id);
      } else {
        onSelectTarget(selectedHostModal);
      }
    } else {
      setScanError(res.error || 'Erro ao disparar scan rápido.');
    }
    setQuickScanLoading(false);
  };

  const hosts = scanResult?.parsedData || [];
  const activeHosts = hosts.filter((h) => h && h.status === 'up');

  return (
    <div className="p-4 space-y-4 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
        <div>
          <h2 className="text-base font-black tracking-widest text-emerald-400 uppercase flex items-center gap-1.5">
            <Wifi size={16} /> DESCOBERTA DE REDE
          </h2>
          <p className="text-[10px] text-zinc-400 uppercase">
            {netInfo?.cidr && netInfo.cidr !== 'não detectado'
              ? `REDES CONECTADAS: ${netInfo.cidr}`
              : 'ANALISANDO ROTEAMENTO LOCAL...'}
          </p>
        </div>

        <button
          onClick={fetchNetwork}
          className="p-2 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white rounded-lg flex items-center gap-1 text-[10px] font-bold uppercase transition-colors cursor-pointer"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> ATUALIZAR
        </button>
      </div>

      {/* Network Interface Information */}
      <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 space-y-3">
        {loading ? (
          <div className="text-xs text-emerald-400 py-3 text-center">
            [ DETECTANDO TABELA DE ROTAS E INTERFACE DE REDE... ]
          </div>
        ) : netInfo && netInfo.cidr && netInfo.cidr !== 'não detectado' ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
              <span className="text-zinc-500 block uppercase font-bold">IP LOCAL</span>
              <span className="font-bold text-emerald-400 truncate block">{netInfo.ip}</span>
            </div>
            <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
              <span className="text-zinc-500 block uppercase font-bold">CIDR</span>
              <span className="font-bold text-cyan-400 truncate block">{netInfo.cidr}</span>
            </div>
            <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
              <span className="text-zinc-500 block uppercase font-bold">GATEWAY</span>
              <span className="font-bold text-zinc-200 truncate block">{netInfo.gateway || 'N/A'}</span>
            </div>
            <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
              <span className="text-zinc-500 block uppercase font-bold">INTERFACE</span>
              <span className="font-bold text-purple-400 truncate block">{netInfo.interface || 'N/A'}</span>
            </div>
          </div>
        ) : (
          <div className="text-xs text-amber-300 p-2.5 bg-amber-950/40 rounded-lg border border-amber-900/60 flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-400 shrink-0" />
            <span>Nenhuma rede local detectada. O servidor pode estar em container isolado.</span>
          </div>
        )}

        <button
          onClick={startNetworkScan}
          disabled={scanning || !netInfo?.cidr || netInfo.cidr === 'não detectado'}
          className="w-full py-3.5 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 text-black rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/40 uppercase tracking-wider transition-all cursor-pointer"
        >
          {scanning ? (
            <>
              <RefreshCw className="animate-spin" size={16} /> [ VARRENDO REDE {netInfo?.cidr}... ]
            </>
          ) : (
            <>
              <Search size={16} /> [ ◉ VARRER DISPOSITIVOS NA REDE ]
            </>
          )}
        </button>
      </div>

      {scanError && (
        <div role="alert" className="bg-red-950/60 p-3 rounded-xl border border-red-900/60 text-xs text-red-300 flex items-center justify-between gap-2">
          <span>{scanError}</span>
          <button onClick={() => setScanError(null)} className="text-zinc-400 hover:text-white px-2 py-0.5 text-xs font-bold cursor-pointer">✕</button>
        </div>
      )}

      {/* Discovered Hosts Section */}
      {scanning && (
        <div className="bg-zinc-950 p-6 rounded-xl border border-emerald-900/40 text-center space-y-3">
          <div className="inline-block p-3 bg-emerald-950/60 rounded-full border border-emerald-700/40">
            <Search size={22} className="text-emerald-400 animate-pulse" />
          </div>
          <p className="font-bold text-xs text-emerald-400 uppercase">[ VARRENDO ALVOS ATIVOS VIA SONDA NMAP ]</p>
          <p className="text-[10px] text-zinc-400">
            AGUARDE RESPOSTAS EM <span className="text-cyan-400 font-bold">{netInfo?.cidr}</span>...
          </p>
          {activeJobId && (
            <button
              onClick={cancelNetworkScan}
              className="mx-auto px-4 py-2 bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300 rounded-xl text-[10px] font-bold flex items-center gap-1.5 uppercase cursor-pointer"
            >
              <StopCircle size={13} /> CANCELAR VARREDURA
            </button>
          )}
        </div>
      )}

      {scanResult && !scanning && (
        <div className="space-y-3">
          <div className="flex justify-between items-center text-xs">
            <span className="font-bold text-zinc-300 uppercase tracking-widest">
              [ DISPOSITIVOS DETECTADOS ({activeHosts.length}) ]
            </span>
            <span className="text-[10px] text-zinc-500 font-mono">ID: {scanResult.id.slice(0, 8)}</span>
          </div>

          {activeHosts.length === 0 ? (
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800 text-center text-zinc-500 text-xs">
              Nenhum dispositivo respondeu ao scan no alvo <span className="text-zinc-300">{scanResult.target}</span>.
            </div>
          ) : (
            <div className="grid gap-2">
              {activeHosts.map((host, idx) => {
                const isGateway = host.address === netInfo?.gateway;
                const isSelf = host.address === netInfo?.ip;

                return (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => setSelectedHostModal(host.address)}
                    className="w-full text-left bg-zinc-950 hover:bg-zinc-900 p-3 rounded-xl border border-zinc-800 hover:border-emerald-500/50 cursor-pointer transition-all flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-white truncate">{host.address}</span>
                          {isSelf && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 shrink-0">
                              ESTE DISPOSITIVO
                            </span>
                          )}
                          {isGateway && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-800 shrink-0">
                              ROTEADOR
                            </span>
                          )}
                        </div>
                        {host.vendor && (
                          <p className="text-[10px] text-zinc-400 truncate">
                            {host.vendor} {host.mac ? `(${host.mac})` : ''}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-[10px] text-emerald-400 font-bold shrink-0">
                      <span>AUDITAR</span>
                      <ArrowRight size={14} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quick Action Modal for Discovered Host */}
      {selectedHostModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-zinc-950 border border-emerald-500/40 w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <div>
                <span className="text-[9px] text-emerald-400 font-bold uppercase tracking-widest">[ AÇÃO RÁPIDA DE SCAN ]</span>
                <h3 className="text-base font-bold text-white font-mono">{selectedHostModal}</h3>
              </div>
              <button
                onClick={() => setSelectedHostModal(null)}
                className="p-1 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-zinc-400">
              Selecione o perfil de auditoria Nmap para disparar imediatamente contra este host autorizado:
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs font-bold font-mono">
              <button
                onClick={() => handleQuickScan('fast')}
                disabled={quickScanLoading}
                className="p-3 bg-zinc-900 hover:bg-emerald-400 hover:text-black border border-zinc-800 rounded-xl flex items-center justify-center gap-1.5 transition-all text-emerald-400 disabled:opacity-40 cursor-pointer"
              >
                <Zap size={14} /> [ RÁPIDO ]
              </button>

              <button
                onClick={() => handleQuickScan('top1000')}
                disabled={quickScanLoading}
                className="p-3 bg-zinc-900 hover:bg-emerald-400 hover:text-black border border-zinc-800 rounded-xl flex items-center justify-center gap-1.5 transition-all text-cyan-400 disabled:opacity-40 cursor-pointer"
              >
                <Server size={14} /> [ 1000 PORTAS ]
              </button>

              <button
                onClick={() => handleQuickScan('services')}
                disabled={quickScanLoading}
                className="p-3 bg-zinc-900 hover:bg-emerald-400 hover:text-black border border-zinc-800 rounded-xl flex items-center justify-center gap-1.5 transition-all text-purple-400 disabled:opacity-40 cursor-pointer"
              >
                <Cpu size={14} /> [ SERVIÇOS ]
              </button>

              <button
                onClick={() => handleQuickScan('web')}
                disabled={quickScanLoading}
                className="p-3 bg-zinc-900 hover:bg-emerald-400 hover:text-black border border-zinc-800 rounded-xl flex items-center justify-center gap-1.5 transition-all text-amber-400 disabled:opacity-40 cursor-pointer"
              >
                <Globe size={14} /> [ WEB ]
              </button>
            </div>

            <button
              onClick={() => {
                const target = selectedHostModal;
                setSelectedHostModal(null);
                onSelectTarget(target);
              }}
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-bold rounded-xl border border-zinc-700 text-center block cursor-pointer transition-colors"
            >
              [ PERSONALIZAR NO SCANNER ]
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
