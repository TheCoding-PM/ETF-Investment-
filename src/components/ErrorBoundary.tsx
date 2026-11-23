import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  details: string | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected application error occurred.';
    let details: string | null = null;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object' && 'operationType' in parsed) {
        message = `Firestore ${String(parsed.operationType).toUpperCase()} error on ${String(parsed.path ?? 'database')}: ${String(parsed.error)}`;
        details = JSON.stringify(parsed, null, 2);
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message, details };
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '', details: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-xl w-full bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">
                  Workspace Error
                </h2>
                <p className="mt-1.5 text-sm text-slate-700 leading-relaxed break-words">
                  {this.state.message}
                </p>
                {this.state.details && (
                  <pre className="mt-4 p-3 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-700 overflow-x-auto max-h-60">
                    {this.state.details}
                  </pre>
                )}
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reload Workspace
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
