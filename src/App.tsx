import { useState, useEffect } from 'react';
import { Lock, X } from 'lucide-react';
import Navigation from './components/Navigation';
import Dashboard from './components/Dashboard';
import Scanner from './components/Scanner';
import NetworkDiscovery from './components/NetworkDiscovery';
import Executions from './components/Executions';
import History from './components/History';
import Logs from './components/Logs';
import ScanDetails from './components/ScanDetails';
import ErrorBoundary from './components/ErrorBoundary';
import { onUnauthorized, setApiToken } from './utils/api';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [prefilledTarget, setPrefilledTarget] = useState<string>('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authVersion, setAuthVersion] = useState(0);

  useEffect(() => {
    return onUnauthorized(() => {
      setAuthModalOpen(true);
    });
  }, []);

  const handleApplyToken = (e: React.FormEvent) => {
    e.preventDefault();
    setApiToken(tokenInput);
    setAuthModalOpen(false);
    setAuthVersion((v) => v + 1);
  };

  const handleSelectJob = (id: string) => {
    if (!id || typeof id !== 'string') {
      console.error('[NAVIGATION] Tentativa de navegar com job id inválido:', id);
      return;
    }
    setSelectedJob(id);
    setActiveTab('details');
  };

  const handleSelectTargetFromNetwork = (target: string) => {
    setPrefilledTarget(target);
    setActiveTab('scanner');
  };

  return (
    <div className="bg-zinc-950 text-zinc-100 min-h-screen font-sans selection:bg-emerald-500 selection:text-black">
      <ErrorBoundary fallbackTab={setActiveTab}>
        <main key={authVersion}>
          {activeTab === 'dashboard' && (
            <Dashboard setActiveTab={setActiveTab} onSelectJob={handleSelectJob} />
          )}

          {activeTab === 'scanner' && (
            <Scanner
              setActiveTab={setActiveTab}
              onSelectJob={handleSelectJob}
              initialTarget={prefilledTarget}
            />
          )}

          {activeTab === 'network' && (
            <NetworkDiscovery
              onSelectTarget={handleSelectTargetFromNetwork}
              onSelectJob={handleSelectJob}
            />
          )}

          {activeTab === 'executions' && (
            <Executions onSelect={handleSelectJob} />
          )}

          {activeTab === 'history' && (
            <History onSelect={handleSelectJob} />
          )}

          {activeTab === 'logs' && <Logs />}

          {activeTab === 'details' && (
            selectedJob ? (
              <ScanDetails key={selectedJob} id={selectedJob} onBack={() => setActiveTab('scanner')} />
            ) : (
              <div className="p-8 text-center text-zinc-400 font-mono space-y-3 my-12">
                <p className="font-bold text-amber-400">[ NENHUMA AUDITORIA SELECIONADA ]</p>
                <p className="text-xs text-zinc-500">Selecione uma auditoria no histórico ou inicie um novo scan.</p>
                <div className="pt-2">
                  <button
                    onClick={() => setActiveTab('scanner')}
                    className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs rounded-xl transition-colors uppercase tracking-wider cursor-pointer"
                  >
                    NOVO SCAN
                  </button>
                </div>
              </div>
            )
          )}
        </main>

        {authModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 font-mono">
            <form onSubmit={handleApplyToken} className="bg-zinc-950 border border-amber-500/40 w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl">
              <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-wider">
                  <Lock size={16} />
                  <span>AUTENTICAÇÃO DA API</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Fechar modal de autenticação"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="text-xs text-zinc-300 font-sans leading-relaxed">
                O servidor exigiu um token de acesso (<code>ULTRA_API_TOKEN</code>). O token permanece apenas em memória nesta sessão.
              </p>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Cole o ULTRA_API_TOKEN..."
                className="w-full bg-zinc-900 p-3 rounded-xl border border-zinc-700 text-emerald-400 text-xs focus:border-emerald-500 focus:outline-none"
                autoFocus
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="py-2.5 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-xs font-bold text-zinc-300 cursor-pointer uppercase"
                >
                  FECHAR
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-3 bg-emerald-400 hover:bg-emerald-300 text-black rounded-xl text-xs font-black cursor-pointer uppercase"
                >
                  DESBLOQUEAR
                </button>
              </div>
            </form>
          </div>
        )}

        <Navigation activeTab={activeTab} setActiveTab={setActiveTab} />
      </ErrorBoundary>
    </div>
  );
}
