import React, { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090B0E] text-slate-100 flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-xl font-bold text-white mb-2">TruckWay ha detectado un fallo inesperado</h1>
          <p className="text-sm text-slate-400 mb-4 max-w-md">
            Recarga la vista para restablecer el mapa y el copiloto.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[46px] px-5 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm"
          >
            Recargar aplicación
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
