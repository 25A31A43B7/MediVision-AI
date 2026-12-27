import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// When running inside an embedded preview iframe, Vite's HMR client may attempt
// a WebSocket handshake that is intentionally blocked by the preview proxy.
// Suppress only those specific Vite HMR WebSocket rejections so real app errors
// always surface normally.
if (typeof window !== 'undefined') {
  let isEmbedded = false;
  try {
    isEmbedded = window.self !== window.top;
  } catch {
    isEmbedded = true;
  }

  if (isEmbedded) {
    const isViteHmrWebSocketError = (reason: unknown): boolean => {
      if (!reason) return false;
      const msg =
        typeof reason === 'string'
          ? reason
          : reason instanceof Error
          ? `${reason.name} ${reason.message} ${reason.stack || ''}`
          : String((reason as { message?: unknown }).message ?? reason);
      const lower = msg.toLowerCase();

      const mentionsWebSocket =
        lower.includes('websocket closed without opened') ||
        lower.includes('failed to connect to websocket') ||
        lower.includes('websocket connection to') ||
        (lower.includes('websocket') && lower.includes('@vite/client')) ||
        (lower.includes('websocket') && lower.includes('vite-hmr'));

      return mentionsWebSocket && (lower.includes('vite') || lower.includes('websocket closed without opened') || lower.includes('failed to connect to websocket'));
    };

    window.addEventListener('unhandledrejection', (event) => {
      if (isViteHmrWebSocketError(event.reason)) {
        event.preventDefault();
      }
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
