import { Component, ReactNode, Suspense } from 'react';
import { Loader2 } from 'lucide-react';

interface ViewBoundaryProps {
  viewKey: string;
  children: ReactNode;
}

export class ViewBoundary extends Component<ViewBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: ViewBoundaryProps) {
    if (this.state.failed && prev.viewKey !== this.props.viewKey) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4">
          <p className="text-sm text-zinc-300">This page could not be loaded</p>
          <button
            onClick={() => window.location.reload()}
            className="glass-pill h-9 rounded-xl px-4 text-xs font-medium text-zinc-200 hover:text-white"
          >
            Reload
          </button>
        </div>
      );
    }

    return (
      <Suspense
        fallback={
          <div className="flex min-h-[60vh] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-zinc-500" aria-label="Loading" />
          </div>
        }
      >
        <div key={this.props.viewKey} className="view-enter">
          {this.props.children}
        </div>
      </Suspense>
    );
  }
}
