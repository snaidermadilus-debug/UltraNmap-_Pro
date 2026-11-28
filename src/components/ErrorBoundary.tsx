import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, Search } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTab?: (tab: string) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[REACT ERROR BOUNDARY CAUGHT ERROR]', error, errorInfo);
    this.setState({ error, errorInfo });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.fallbackTab) {
      this.props.fallbackTab('dashboard');
    }
  };

  private handleGoScanner = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.fallbackTab) {
      this.props.fallbackTab('scanner');
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          className="p-6 max-w-lg mx-auto text-zinc-100 font-mono space-y-4 my-8"
          style={{ backgroundColor: '#09090b', color: '#f4f4f5', minHeight: '100vh' }}
        >
          <div
            className="bg-zinc-950 border border-rose-800/80 rounded-2xl p-5 shadow-2xl space-y-4"
            style={{ backgroundColor: '#09090b', borderColor: '#9f1239' }}
          >
            <div className="flex items-center gap-3 border-b border-rose-900/60 pb-3">
              <div className="p-2.5 bg-rose-950/80 rounded-xl border border-rose-800 text-rose-400">
                <AlertTriangle size={20} />
              </div>
              <div>
                <span className="text-[10px] text-rose-400 font-bold uppercase tracking-widest block">
                  [ INTERRUPÇÃO NA INTERFACE ]
                </span>
                <h3 className="text-sm font-bold text-white">Falha na renderização de tela</h3>
              </div>
            </div>

            <p className="text-xs text-zinc-300 font-sans leading-relaxed">
              Ocorreu um erro inesperado ao exibir este componente. O servidor e seus scans continuam ativos em segundo plano.
            </p>

            {this.state.error && (
              <div className="bg-black/80 p-3 rounded-xl border border-zinc-800 space-y-1">
                <span className="text-[10px] text-zinc-500 uppercase font-bold block">Mensagem técnica:</span>
                <p className="text-[11px] text-rose-300 break-words font-mono">
                  {this.state.error.message || String(this.state.error)}
                </p>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] font-bold">
              <button
                onClick={this.handleReset}
                className="p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-400 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw size={13} /> REINICIAR
              </button>

              <button
                onClick={this.handleGoScanner}
                className="p-2.5 bg-emerald-500 hover:bg-emerald-400 text-black rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Search size={13} /> SCANNER
              </button>

              <button
                onClick={this.handleGoHome}
                className="p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Home size={13} /> INÍCIO
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
