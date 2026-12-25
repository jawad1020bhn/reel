import { Component, type ErrorInfo, type ReactNode } from 'react'

/** A screen that throws must not leave a black rectangle: the error names the
    component and the message, and offers a way back to the cinema. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[saves] screen failed', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-[60vh] place-items-center px-4">
        <div className="glass w-full max-w-lg rounded-3xl p-6">
          <p className="label">Something failed</p>
          <p className="display mt-2 text-3xl text-ink">This screen stopped</p>
          <p className="mt-2 font-mono text-[11.5px] leading-relaxed break-words text-warn">
            {this.state.error.message || String(this.state.error)}
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="h-10 rounded-full border border-white/12 bg-white/[0.05] px-4 text-[12.5px] text-ink"
            >
              Try again
            </button>
            <a
              href="#/watch"
              onClick={() => this.setState({ error: null })}
              className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-[12.5px] font-semibold text-white"
            >
              Back to Watch
            </a>
          </div>
        </div>
      </div>
    )
  }
}
