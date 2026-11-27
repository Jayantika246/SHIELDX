import React from 'react';

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMsg: error.message || 'Unexpected rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050B18] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0B1530] border border-rose-500/40 rounded-lg p-6 space-y-3">
            <h1 className="text-lg font-display font-semibold text-white">SHIELD-X Interface Error</h1>
            <p className="text-xs text-slate-300 leading-relaxed">{this.state.errorMsg}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium bg-[#168BFF] text-white rounded cursor-pointer"
            >
              Reload Console
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
