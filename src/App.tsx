import { useState } from 'react';
import Navigation from './components/Navigation';
import Dashboard from './components/Dashboard';
import Scanner from './components/Scanner';
import NetworkDiscovery from './components/NetworkDiscovery';
import Executions from './components/Executions';
import History from './components/History';
import Logs from './components/Logs';
import ScanDetails from './components/ScanDetails';
import ErrorBoundary from './components/ErrorBoundary';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [prefilledTarget, setPrefilledTarget] = useState<string>('');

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
        <main>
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
              <ScanDetails id={selectedJob} onBack={() => setActiveTab('scanner')} />
            ) : (
              <div className="p-8 text-center text-zinc-400 font-mono space-y-3 my-12">
                <p className="font-bold text-amber-400">[ NENHUMA AUDITORIA SELECIONADA ]</p>
                <p className="text-xs text-zinc-500">Selecione uma auditoria no histórico ou inicie um novo scan.</p>
                <div className="pt-2">
                  <button 
                    onClick={() => setActiveTab('scanner')} 
                    className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs rounded-xl transition-colors uppercase tracking-wider"
                  >
                    NOVO SCAN
                  </button>
                </div>
              </div>
            )
          )}
        </main>
      </ErrorBoundary>

      <Navigation activeTab={activeTab} setActiveTab={setActiveTab} />
    </div>
  );
}
