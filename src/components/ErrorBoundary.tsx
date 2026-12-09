import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  sectionLabel?: string;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function parseFriendlyError(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Cloud sync permission notice (${parsed.operationType || 'access'} on ${parsed.path || 'workspace'}). Please sign in with your verified Google account or continue in offline mode.`;
      }
      return parsed.error;
    }
  } catch {
    // not JSON
  }
  return raw || 'An unexpected rendering issue occurred inside this view.';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: parseFriendlyError(error.message),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SAMAY View ErrorBoundary caught:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-full w-full flex items-center justify-center p-6">
        <div className="max-w-md w-full samay-glass rounded-2xl p-6 space-y-4 border border-amber-400/35">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                {this.props.sectionLabel
                  ? `${this.props.sectionLabel} paused safely`
                  : 'Workspace view paused safely'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                {this.state.message}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[44px] md:min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload View</span>
            </button>

            {this.props.onGoHome && (
              <button
                type="button"
                onClick={() => {
                  this.handleReset();
                  this.props.onGoHome?.();
                }}
                className="min-h-[44px] md:min-h-[36px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold samay-card text-slate-700 dark:text-emerald-100 cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Return Home</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
