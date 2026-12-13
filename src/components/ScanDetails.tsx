import { useEffect, useState, useCallback, useRef } from 'react';
import { Shield, ExternalLink, Terminal, CheckCircle2, XCircle, AlertCircle, Server, Globe, ChevronLeft, ChevronRight, Cpu, RefreshCw } from 'lucide-react';
import ScanProgress from './ScanProgress';
import { isVulnerableOutput } from '../utils/format';
import { apiFetch } from '../utils/api';
import type { ParsedPort, ScanJob } from '../types/scan';

interface ScanDetailsProps {
  id: string;
  onBack?: () => void;
}

function isSafeHttpUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

export default function ScanDetails({ id, onBack }: ScanDetailsProps) {
  const [job, setJob] = useState<ScanJob | null>(null);
  const [showTech, setShowTech] = useState(false);
  const [viewMode, setViewMode] = useState<'progress' | 'technical'>('progress');
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedHostIndex, setSelectedHostIndex] = useState<number>(0);
  const [expandedPortIndex, setExpandedPortIndex] = useState<number | null>(null);
  const [rawOutput, setRawOutput] = useState<string | null>(null);
  const [rawError, setRawError] = useState<string | null>(null);
  const [loadingRaw, setLoadingRaw] = useState(false);
  const [terminalError, setTerminalError] = useState(false);
  const inFlightRef = useRef(false);
  const hostInitializedRef = useRef(false);
  const mountedRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const fetchJob = useCallback(async () => {
    if (!id) {
      setFetchError('ID da auditoria não informado.');
      setTerminalError(true);
      setLoading(false);
      return;
    }
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await apiFetch<ScanJob>(`/api/scans/${id}`, { signal: controller.signal });
      if (!mountedRef.current || res.aborted) return;

      if (res.status === 404) {
        setFetchError('Auditoria não encontrada no servidor (pode ter sido excluída).');
        setJob(null);
        setTerminalError(true);
        setLoading(false);
        return;
      }

      if (res.status === 400 || res.status === 401) {
        setFetchError(res.error || 'Requisição inválida ou não autorizada para esta auditoria.');
        setTerminalError(true);
        setLoading(false);
        return;
      }

      if (res.success && res.data && typeof res.data === 'object' && !Array.isArray(res.data) && typeof res.data.id === 'string') {
        setJob(res.data);
        setFetchError(null);
        setTerminalError(false);
      } else if (res.success) {
        setFetchError('Resposta inválida recebida do servidor ao carregar auditoria.');
      } else {
        setFetchError(res.error || 'Não foi possível carregar os dados da auditoria.');
      }
      setLoading(false);
    } finally {
      inFlightRef.current = false;
    }
  }, [id]);

  // Initial fetch & smart polling: stop once job finishes and webProbePending clears, or on terminal error
  useEffect(() => {
    fetchJob();
  }, [fetchJob]);

  const isActivePolling = !terminalError && (!job || job.status === 'queued' || job.status === 'running' || Boolean(job.webProbePending));

  useEffect(() => {
    if (!isActivePolling) return;
    const interval = setInterval(() => {
      fetchJob();
    }, 2000);
    return () => clearInterval(interval);
  }, [fetchJob, isActivePolling]);

  // Set default selected host once when parsedData first arrives
  useEffect(() => {
    if (!hostInitializedRef.current && job?.parsedData && Array.isArray(job.parsedData) && job.parsedData.length > 0) {
      hostInitializedRef.current = true;
      const firstWithOpen = job.parsedData.findIndex((h) =>
        h && Array.isArray(h.ports) && h.ports.some((p) => p && p.state === 'open')
      );
      setSelectedHostIndex(firstWithOpen !== -1 ? firstWithOpen : 0);
    }
  }, [job?.parsedData]);

  const handleToggleRaw = async () => {
    if (!showTech) {
      setShowTech(true);
      if (!rawOutput && !loadingRaw) {
        setLoadingRaw(true);
        setRawError(null);
        const res = await apiFetch<string>(`/api/scans/${id}/raw`, { expectText: true });
        if (res.success && res.data) {
          setRawOutput(typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2));
        } else {
          setRawError(res.error || 'Arquivo XML bruto não disponível para esta auditoria.');
          if (job?.stdout) {
            setRawOutput(job.stdout);
          }
        }
        setLoadingRaw(false);
      }
    } else {
      setShowTech(false);
    }
  };

  const handleCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    setActionError(null);
    try {
      const res = await apiFetch(`/api/scans/${id}/cancel`, { method: 'POST' });
      if (res.success) {
        inFlightRef.current = false;
        await fetchJob();
      } else {
        setActionError(res.error || 'Não foi possível cancelar a auditoria.');
      }
    } finally {
      setCancelling(false);
    }
  };

  if (loading && !job) {
    return (
      <div className="p-8 text-center text-emerald-400 font-mono text-xs tracking-wider space-y-4 max-w-md mx-auto my-12">
        <div className="w-12 h-12 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="animate-pulse">[ CARREGANDO DADOS DA AUDITORIA... ]</p>
      </div>
    );
  }

  if (fetchError && !job) {
    return (
      <div className="p-8 text-center text-rose-400 font-mono space-y-3 max-w-md mx-auto my-8">
        <XCircle className="mx-auto text-rose-500" size={40} />
        <p className="font-bold text-sm">[ {fetchError} ]</p>
        <p className="text-zinc-500 text-xs">ID: {id}</p>
        <div className="flex gap-2 justify-center pt-2">
          {onBack && (
            <button
              onClick={onBack}
              className="p-2.5 bg-zinc-900 border border-zinc-800 text-emerald-400 rounded-xl text-xs font-bold hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              [ VOLTAR ]
            </button>
          )}
          <button
            onClick={() => { setLoading(true); setFetchError(null); setTerminalError(false); fetchJob(); }}
            className="p-2.5 bg-emerald-500 text-black rounded-xl text-xs font-bold hover:bg-emerald-400 transition-colors cursor-pointer"
          >
            [ TENTAR NOVAMENTE ]
          </button>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="p-8 text-center text-rose-400 font-mono space-y-3 max-w-md mx-auto my-8">
        <XCircle className="mx-auto" size={40} />
        <p className="font-bold">[ AUDITORIA NÃO ENCONTRADA ]</p>
        {onBack && (
          <button onClick={onBack} className="text-emerald-400 text-xs font-bold underline cursor-pointer">[ VOLTAR ]</button>
        )}
      </div>
    );
  }

  const { parsedData, stdout, stderr, nmapCommand, exit_code, webResults } = job;
  const status = String(job.status || 'queued').toLowerCase();
  const target = String(job.target || '');
  const type = String(job.type || 'fast');

  if (viewMode === 'progress') {
    return (
      <div className="pb-28 font-mono">
        <div className="p-4 flex items-center justify-between max-w-md mx-auto">
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                onClick={onBack}
                className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-400 hover:text-emerald-400 transition-colors cursor-pointer"
                title="Voltar"
              >
                <ChevronLeft size={18} />
              </button>
            )}
            <h2 className="text-sm font-bold text-emerald-400 uppercase tracking-widest">[ ANDAMENTO DA AUDITORIA ]</h2>
          </div>
          <button
            onClick={() => setViewMode('technical')}
            className="text-[10px] text-zinc-400 hover:text-white border border-zinc-800 px-2.5 py-1 rounded-lg bg-zinc-950 font-bold transition-colors cursor-pointer"
          >
            VER TÉCNICO →
          </button>
        </div>

        {(fetchError || actionError) && (
          <div role="alert" className="max-w-md mx-auto px-4 pb-2">
            <div className="p-3 bg-rose-950/80 border border-rose-800 text-rose-200 text-xs rounded-xl flex items-center justify-between gap-2">
              <span>{fetchError || actionError}</span>
              <button
                onClick={() => { setFetchError(null); setActionError(null); fetchJob(); }}
                className="p-1 text-rose-300 hover:text-white cursor-pointer"
                title="Recarregar"
              >
                <RefreshCw size={13} />
              </button>
            </div>
          </div>
        )}

        <ScanProgress
          job={job}
          onCancel={handleCancel}
          onViewDetails={() => setViewMode('technical')}
          cancelling={cancelling}
        />
      </div>
    );
  }

  const hostsList = Array.isArray(parsedData) ? parsedData.filter((h) => Boolean(h && typeof h === 'object')) : [];
  const activeHost = hostsList.length > 0 ? (hostsList[selectedHostIndex] || hostsList[0]) : null;
  const ports: ParsedPort[] = Array.isArray(activeHost?.ports)
    ? activeHost.ports.filter((p): p is ParsedPort => Boolean(p && typeof p === 'object'))
    : [];
  const openPorts = ports.filter((p) => p.state === 'open');
  const isHostUp = Boolean(activeHost && activeHost.status === 'up');
  const confirmedWebServers = Array.isArray(webResults)
    ? webResults.filter((w) => Boolean(w && typeof w === 'object'))
    : [];

  const osMatches = Array.isArray(activeHost?.osMatches)
    ? activeHost.osMatches.filter((m) => Boolean(m && typeof m === 'object'))
    : [];
  const hostScripts = Array.isArray(activeHost?.hostScripts)
    ? activeHost.hostScripts.filter((s) => Boolean(s && typeof s === 'object'))
    : [];

  const allScripts: { id: string; output: string; port?: string }[] = [];
  hostScripts.forEach((s) => {
    allScripts.push({ id: String(s.id || 'script'), output: String(s.output ?? '') });
  });
  ports.forEach((p) => {
    if (Array.isArray(p.scripts)) {
      p.scripts.forEach((s) => {
        if (s && typeof s === 'object') {
          allScripts.push({
            id: String(s.id || 'script'),
            output: String(s.output ?? ''),
            port: `${String(p.port || '?')}/${String(p.protocol || 'TCP').toUpperCase()}`
          });
        }
      });
    }
  });

  const getHumanDiagnosis = () => {
    if (status === 'failed') {
      return 'FALHA NA EXECUÇÃO DO NMAP: O processo terminou com erro. Verifique a saída técnica abaixo.';
    }
    if (status === 'running') {
      return 'A auditoria Nmap está em andamento. Aguarde enquanto os pacotes são transmitidos e as respostas analisadas.';
    }
    if (status === 'queued') {
      return 'A auditoria está na fila de processamento e será iniciada em instantes.';
    }
    if (status === 'cancelled') {
      return 'A auditoria foi interrompida pelo usuário antes da conclusão.';
    }

    if (type === 'discovery') {
      if (isHostUp) {
        return `O alvo ${activeHost?.address || target} respondeu aos pacotes de descoberta. O host está CONFIRMADO ONLINE.`;
      }
      return `O alvo ${activeHost?.address || target} NÃO respondeu aos pacotes de descoberta. O host pode estar offline ou bloqueando pings.`;
    }

    if (!isHostUp && openPorts.length === 0) {
      return `HOST NÃO ENCONTRADO / NÃO RESPONDEU. O Nmap não recebeu resposta do alvo ${activeHost?.address || target} para confirmar disponibilidade. Nenhuma porta aberta foi detectada.`;
    }

    if (openPorts.length === 0) {
      return `O alvo ${activeHost?.address || target} respondeu ao escaneamento, mas NENHUMA das portas analisadas foi confirmada como aberta.`;
    }

    const servicesList = openPorts.map((p) => String(p?.service || 'DESCONHECIDO').toUpperCase()).filter(Boolean);
    const uniqueServices = Array.from(new Set(servicesList));

    return `O alvo ${activeHost?.address || target} respondeu ao escaneamento. Foram analisadas ${ports.length} portas, sendo ${openPorts.length} confirmada(s) aberta(s). Serviços identificados: ${uniqueServices.join(', ')}.`;
  };

  const getPortExplanation = (p: ParsedPort) => {
    const svc = String(p?.service || '').toLowerCase();
    const state = String(p?.state || '').toLowerCase();

    if (state === 'open') {
      if (svc.includes('http') || svc.includes('web')) {
        return 'Esta porta está aceitando conexões TCP e o Nmap identificou um serviço HTTP. Existe um servidor web acessível nesse endereço.';
      }
      if (svc.includes('ssh')) {
        return 'Esta porta está aceitando conexões SSH. Um cliente SSH pode ser utilizado para acesso remoto seguro caso haja autenticação válida.';
      }
      if (svc.includes('domain') || svc.includes('dns')) {
        return 'Serviço DNS detectado. O host aceita consultas de resolução de nomes nesta porta.';
      }
      return `Esta porta está aceitando conexões TCP ativas e o Nmap confirmou a disponibilidade do serviço ${String(p?.service || 'desconhecido').toUpperCase()}.`;
    }

    if (state === 'filtered') {
      return 'A porta está sendo filtrada. O Nmap não recebeu resposta devido a um firewall ou regras de rede bloqueando pacotes.';
    }

    return 'O host respondeu enviando um pacote RST/rejeição, confirmando que não há serviço ativo nesta porta.';
  };

  return (
    <div className="p-4 space-y-5 text-zinc-100 pb-28 max-w-4xl mx-auto font-sans">
      {/* Header */}
      <div className="flex justify-between items-start border-b border-zinc-800 pb-4 font-mono">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setViewMode('progress')}
            className="p-2 bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-400 hover:text-emerald-400 transition-colors cursor-pointer"
            title="Voltar ao andamento"
          >
            <ChevronLeft size={18} />
          </button>
          <div>
            <span className="text-[10px] text-emerald-400 block uppercase font-bold tracking-widest">[ DIAGNÓSTICO TÉCNICO ]</span>
            <h2 className="text-xl font-bold text-white tracking-tight">{target || 'Alvo'}</h2>
            {hostsList.length > 0 && (
              <span className="text-[10px] text-zinc-400 block font-normal">
                {hostsList.length} {hostsList.length === 1 ? 'host encontrado' : 'hosts encontrados'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchJob}
            title="Atualizar diagnóstico"
            className="p-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
          >
            <RefreshCw size={12} />
          </button>
          <span
            className={`px-3 py-1 rounded-xl text-[9px] font-bold flex items-center gap-1.5 border uppercase ${
              status === 'completed'
                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                : status === 'running'
                ? 'bg-blue-950 text-blue-300 border-blue-800 animate-pulse'
                : status === 'queued'
                ? 'bg-amber-950 text-amber-300 border-amber-800'
                : 'bg-rose-950 text-rose-300 border-rose-800'
            }`}
          >
            {status === 'completed' && <CheckCircle2 size={12} />}
            {status === 'failed' && <XCircle size={12} />}
            {(status || 'QUEUED').toUpperCase()}
          </span>
        </div>
      </div>

      {(fetchError || actionError) && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-800 text-rose-200 text-xs rounded-xl flex items-center justify-between font-mono">
          <span>{fetchError || actionError}</span>
          <button onClick={() => { setFetchError(null); setActionError(null); }} className="text-zinc-400 hover:text-white px-2 cursor-pointer">✕</button>
        </div>
      )}

      {/* Multi-Host Selector Tabs */}
      {hostsList.length > 1 && (
        <div className="space-y-2 font-mono">
          <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block">
            [ SELECIONE O HOST ({hostsList.length}) ]
          </span>
          <div className="flex gap-2 overflow-x-auto pb-1 text-xs">
            {hostsList.map((h, idx) => {
              const openCount = Array.isArray(h?.ports) ? h.ports.filter((p) => p && p.state === 'open').length : 0;
              const isSelected = selectedHostIndex === idx;

              return (
                <button
                  key={idx}
                  onClick={() => {
                    setSelectedHostIndex(idx);
                    setExpandedPortIndex(null);
                  }}
                  className={`p-2.5 rounded-xl border text-left shrink-0 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-400 text-black border-emerald-400 font-bold shadow-md shadow-emerald-500/20'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <div className="font-mono font-bold text-xs">{String(h?.address || `Host ${idx + 1}`)}</div>
                  <div className={`text-[9px] ${isSelected ? 'text-zinc-950 font-bold' : 'text-zinc-500'}`}>
                    {h?.hostname ? `${String(h.hostname)} · ` : ''}{openCount} portas
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Top Indicators Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 font-mono">
        <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
          <span className="text-[9px] font-bold text-zinc-500 uppercase block mb-1">STATUS HOST</span>
          <span className={`text-xs font-bold ${isHostUp ? 'text-emerald-400' : 'text-rose-400'}`}>
            {isHostUp ? '[ 🟢 HOST ONLINE ]' : '[ 🔴 HOST OFFLINE ]'}
          </span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
          <span className="text-[9px] font-bold text-zinc-500 uppercase block mb-1">PORTAS ABERTAS</span>
          <span className="text-lg font-bold text-emerald-400 font-mono">{openPorts.length}</span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
          <span className="text-[9px] font-bold text-zinc-500 uppercase block mb-1">SERVIÇOS</span>
          <span className="text-lg font-bold text-cyan-400 font-mono">
            {new Set(openPorts.map((p) => p?.service).filter(Boolean)).size}
          </span>
        </div>

        <div className="bg-zinc-950 p-3 rounded-2xl border border-zinc-800 text-center">
          <span className="text-[9px] font-bold text-zinc-500 uppercase block mb-1">SERVIDORES WEB</span>
          <span className="text-lg font-bold text-purple-400 font-mono">{confirmedWebServers.length}</span>
        </div>
      </div>

      {/* Human Diagnosis Card */}
      <div className="bg-zinc-950 p-4 rounded-2xl border border-zinc-800 space-y-2">
        <h3 className="text-[10px] font-mono font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
          <Shield size={14} /> [ DIAGNÓSTICO DE AUDITORIA ]
        </h3>
        <p className="text-xs text-zinc-200 leading-relaxed bg-zinc-900/60 p-3.5 rounded-xl border border-zinc-800 font-sans">
          {getHumanDiagnosis()}
        </p>

        {activeHost?.mac && (
          <p className="text-[10px] text-zinc-500 font-mono pt-1">
            Endereço MAC: <span className="text-zinc-200">{String(activeHost.mac)}</span> {activeHost.vendor ? <span className="text-cyan-400">({String(activeHost.vendor)})</span> : ''}
          </p>
        )}
      </div>

      {/* OS Matches Section */}
      {osMatches.length > 0 && (
        <div className="bg-zinc-950 p-4 rounded-2xl border border-zinc-800 space-y-2 font-mono">
          <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
            <Cpu size={14} /> [ SISTEMA OPERACIONAL ]
          </h3>
          <div className="grid gap-1.5 text-xs">
            {osMatches.map((osItem, idx) => (
              <div key={idx} className="bg-zinc-900/80 p-2.5 rounded-xl border border-zinc-800 flex justify-between items-center">
                <span className="font-bold text-white">{String(osItem?.name || 'Desconhecido')}</span>
                <span className="text-[10px] text-emerald-400 bg-emerald-950 px-2 py-0.5 rounded border border-emerald-800">
                  Acurácia: {String(osItem?.accuracy ?? '0')}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* NSE Scripts Section */}
      {allScripts.length > 0 && (
        <div className="bg-zinc-950 p-4 rounded-2xl border border-zinc-800 space-y-2.5 font-mono">
          <h3 className="text-xs font-bold text-purple-300 uppercase tracking-widest flex items-center gap-1.5">
            <Terminal size={14} /> [ SCRIPTS NSE ({allScripts.length}) ]
          </h3>
          <div className="grid gap-2">
            {allScripts.map((s, idx) => {
              const isVuln = isVulnerableOutput(s.output);
              return (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border ${
                    isVuln
                      ? 'bg-rose-950/40 border-rose-800/80 text-rose-200'
                      : 'bg-zinc-900/80 border-zinc-800 text-zinc-300'
                  }`}
                >
                  <div className="flex justify-between items-center mb-1 text-[11px] font-bold">
                    <span className={isVuln ? 'text-rose-400' : 'text-purple-300'}>
                      SCRIPT: {s.id} {s.port ? `(Porta ${s.port})` : ''}
                    </span>
                    {isVuln && (
                      <span className="px-1.5 py-0.2 bg-rose-900 text-rose-200 text-[9px] rounded font-black border border-rose-700">
                        VULNERÁVEL
                      </span>
                    )}
                  </div>
                  <pre className="text-[10px] whitespace-pre-wrap break-words font-mono overflow-x-auto bg-black/60 p-2 rounded-lg border border-zinc-800/60">
                    {s.output}
                  </pre>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Failure Alert Box */}
      {status === 'failed' && (
        <div className="bg-rose-950/40 p-4 rounded-2xl border border-rose-800/80 text-rose-200 space-y-2 font-mono">
          <h4 className="font-bold text-xs text-rose-100 flex items-center gap-2 uppercase tracking-wider">
            <AlertCircle size={16} /> [ FALHA NA EXECUÇÃO DA AUDITORIA ]
          </h4>
          <div className="text-[11px] bg-black p-3 rounded-xl border border-rose-900/60 space-y-1">
            <p><span className="text-rose-400">Comando:</span> {String(nmapCommand || 'N/A')}</p>
            <p><span className="text-rose-400">Exit Code:</span> {exit_code !== undefined && exit_code !== null ? String(exit_code) : 'Desconhecido'}</p>
          </div>
          {stderr && (
            <pre className="text-[10px] p-3 bg-rose-950/60 rounded-xl border border-rose-900 overflow-x-auto text-rose-200 whitespace-pre-wrap font-mono">
              {typeof stderr === 'string' ? stderr : JSON.stringify(stderr, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* Confirmed Web Servers Section */}
      {confirmedWebServers.length > 0 && (
        <div className="space-y-2.5 font-mono">
          <h3 className="text-xs font-bold text-purple-300 uppercase tracking-widest flex items-center gap-1.5">
            <Globe size={14} /> [ SERVIDORES WEB CONFIRMADOS ({confirmedWebServers.length}) ]
          </h3>
          <div className="grid gap-2.5">
            {confirmedWebServers.map((web, idx) => {
              const webUrlStr = String(web?.url || '');
              return (
              <div key={idx} className="bg-zinc-950 p-4 rounded-2xl border border-purple-900/40 space-y-3">
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-sm text-purple-200 break-all">{webUrlStr || 'URL indisponível'}</span>
                    <p className="text-[11px] text-zinc-400 mt-0.5">Título: <span className="text-white font-medium">{String(web?.title || 'Sem título')}</span></p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800 shrink-0">
                    HTTP {String(web?.status || 200)}
                  </span>
                </div>

                <div className="text-[10px] text-zinc-400 space-y-0.5 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                  <p>Servidor HTTP: <span className="text-zinc-200">{String(web?.server || 'Desconhecido')}</span></p>
                  <p>Content-Type: <span className="text-zinc-200">{String(web?.contentType || 'N/A')}</span></p>
                </div>

                {isSafeHttpUrl(webUrlStr) && (
                  <a
                    href={webUrlStr}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs p-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-lg shadow-purple-950/40"
                  >
                    <ExternalLink size={14} /> [ ABRIR NO NAVEGADOR ]
                  </a>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Identified Ports Section */}
      {ports.length > 0 && (
        <div className="space-y-2.5 font-mono">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-zinc-300 uppercase tracking-widest flex items-center gap-1.5">
              <Server size={14} className="text-emerald-400" /> [ PORTAS ANALISADAS ({ports.length}) ]
            </h3>
            <span className="text-[10px] text-zinc-500">TOQUE PARA EXPANDIR</span>
          </div>

          <div className="grid gap-1.5">
            {ports.map((p, idx) => {
              const portNum = String(p?.port || '?');
              const isOpen = p?.state === 'open';
              const isFiltered = p?.state === 'filtered';
              const isExpanded = expandedPortIndex === idx;
              const svcName = String(p?.service || '').toLowerCase();
              const isWebSvc = isOpen && (svcName.includes('http') || svcName.includes('ssl') || svcName.includes('web'));
              const hostAddr = String(activeHost?.address || target || '');
              const formattedHost = hostAddr.includes(':') && !hostAddr.startsWith('[') ? `[${hostAddr}]` : hostAddr;
              const webUrl = isWebSvc && formattedHost ? `${svcName.includes('https') || svcName.includes('ssl') ? 'https' : 'http'}://${formattedHost}:${portNum}` : null;
              const protoStr = String(p?.protocol || 'TCP').toUpperCase();
              const stateStr = String(p?.state || 'closed').toUpperCase();

              return (
                <div
                  key={idx}
                  className={`rounded-xl border transition-all ${
                    isOpen
                      ? 'bg-zinc-950 border-emerald-900/60'
                      : isFiltered
                      ? 'bg-zinc-950 border-amber-900/40'
                      : 'bg-zinc-950/60 border-zinc-800 opacity-80'
                  }`}
                >
                  <div
                    onClick={() => setExpandedPortIndex(isExpanded ? null : idx)}
                    className="p-3 flex items-center justify-between cursor-pointer hover:bg-zinc-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 font-bold text-xs truncate">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isOpen ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50' : isFiltered ? 'bg-amber-500' : 'bg-zinc-600'}`} />
                      <span className="text-white w-20 font-mono">{portNum} / {protoStr}</span>
                      <span className="text-emerald-400 uppercase truncate">{String(p?.service || 'UNKNOWN')}</span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded text-[9px] font-bold ${
                          isOpen
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : isFiltered
                            ? 'bg-amber-950 text-amber-300 border border-amber-800'
                            : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                        }`}
                      >
                        {stateStr}
                      </span>
                      <ChevronRight size={14} className={`text-zinc-500 transition-transform ${isExpanded ? 'rotate-90 text-emerald-400' : ''}`} />
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-3 pb-3 pt-1 border-t border-zinc-800/80 space-y-2 text-xs">
                      {p?.product && (
                        <p className="text-zinc-300">
                          Versão/Produto: <span className="text-cyan-300 font-bold">{String(p.product)} {String(p.version || '')}</span>
                        </p>
                      )}

                      <p className="text-[11px] text-zinc-400 bg-zinc-900/80 p-2.5 rounded-xl border border-zinc-800 leading-relaxed font-sans">
                        {getPortExplanation(p)}
                      </p>

                      {Array.isArray(p?.scripts) && p.scripts.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[9px] font-bold text-purple-300 uppercase tracking-wider block">
                            Scripts NSE da porta ({p.scripts.length}):
                          </span>
                          {p.scripts.map((ps, sIdx) => {
                            const psVuln = isVulnerableOutput(ps.output);
                            return (
                              <div
                                key={sIdx}
                                className={`p-2 rounded-xl border ${
                                  psVuln
                                    ? 'bg-rose-950/40 border-rose-800/80 text-rose-200'
                                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-300'
                                }`}
                              >
                                <div className="flex justify-between items-center mb-1 text-[10px] font-bold">
                                  <span className={psVuln ? 'text-rose-400' : 'text-purple-300'}>{ps.id}</span>
                                  {psVuln && (
                                    <span className="px-1.5 py-0.5 bg-rose-900 text-rose-200 text-[8px] rounded font-black border border-rose-700">
                                      VULNERÁVEL
                                    </span>
                                  )}
                                </div>
                                <pre className="text-[10px] whitespace-pre-wrap break-words font-mono bg-black/50 p-2 rounded-lg border border-zinc-800/60">
                                  {ps.output}
                                </pre>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {webUrl && isSafeHttpUrl(webUrl) && (
                        <a
                          href={webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-bold text-xs p-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors uppercase mt-1"
                        >
                          <ExternalLink size={12} /> ABRIR NO NAVEGADOR ({webUrl})
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Technical Details */}
      <div className="pt-2 font-mono">
        <button
          onClick={handleToggleRaw}
          className="w-full py-3 px-4 bg-zinc-950 hover:bg-zinc-900 text-emerald-400 text-xs font-bold rounded-2xl border border-zinc-800 flex items-center justify-center gap-2 transition-colors uppercase tracking-wider cursor-pointer"
        >
          <Terminal size={14} /> {showTech ? '[ ESCONDER DADOS RAW/XML ]' : '[ MOSTRAR DADOS RAW/XML ]'}
        </button>

        {showTech && (
          <div className="mt-3 bg-black p-4 rounded-2xl border border-zinc-800 space-y-3">
            <div className="space-y-1">
              <span className="text-[9px] font-bold text-zinc-500 uppercase">Comando Executado:</span>
              <p className="text-xs text-emerald-400 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800 overflow-x-auto">
                {String(nmapCommand || 'nmap -oX -')}
              </p>
            </div>

            <div className="space-y-1">
              <span className="text-[9px] font-bold text-zinc-500 uppercase">Exit Code:</span>
              <p className="text-xs text-zinc-300">{exit_code !== undefined && exit_code !== null ? String(exit_code) : 'Indeterminado'}</p>
            </div>

            {rawError && (
              <div role="alert" className="p-2.5 bg-amber-950/60 border border-amber-800 text-amber-200 text-xs rounded-xl">
                {rawError}
              </div>
            )}

            <div className="space-y-1">
              <span className="text-[9px] font-bold text-zinc-500 uppercase">Saída Stdout (XML / Text):</span>
              {loadingRaw ? (
                <p className="text-xs text-emerald-400 font-mono py-2">[ Carregando saída bruta... ]</p>
              ) : (
                <pre className="bg-zinc-950 p-3 rounded-xl text-[10px] text-emerald-400 overflow-x-auto max-h-64 border border-zinc-800">
                  {String(rawOutput || stdout || 'Sem saída em stdout')}
                </pre>
              )}
            </div>

            {stderr && (
              <div className="space-y-1">
                <span className="text-[9px] font-bold text-rose-400 uppercase">Saída Stderr:</span>
                <pre className="bg-rose-950/40 p-3 rounded-xl text-[10px] text-rose-200 overflow-x-auto max-h-48 border border-rose-900">
                  {typeof stderr === 'string' ? stderr : JSON.stringify(stderr, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
