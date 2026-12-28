import { Component, ReactNode, Suspense } from 'react';
import { LoadingScreen } from './LoadingScreen';

interface ViewBoundaryProps {
  viewKey: string;
  /** What the page is about is still on its way. */
  isLoading: boolean;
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
        <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center gap-4">
          <p className="text-sm text-zinc-300">This page could not be loaded</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="glass-pill pointer-events-auto h-9 rounded-xl px-4 text-xs font-medium text-zinc-200 hover:text-white"
          >
            Reload
          </button>
        </div>
      );
    }

    // Outside of the page, which fades in and would carry the spinner along
    if (this.props.isLoading) return <LoadingScreen />;

    return (
      <Suspense fallback={<LoadingScreen />}>
        <div key={this.props.viewKey} className="view-enter">
          {this.props.children}
        </div>
      </Suspense>
    );
  }
}
