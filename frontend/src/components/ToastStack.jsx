import { useCallback, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export function useToasts() {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (message, type = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((items) => [...items.slice(-4), { id, message, type }]);
      window.setTimeout(() => {
        setToasts((items) => items.filter((item) => item.id !== id));
      }, 4000);
    },
    []
  );

  return { toasts, show, dismiss };
}

function ToastIcon({ type }) {
  if (type === 'error') return <XCircle size={17} style={{ color: '#f87171', flexShrink: 0 }} />;
  if (type === 'warning') return <AlertTriangle size={17} style={{ color: '#fbbf24', flexShrink: 0 }} />;
  if (type === 'info') return <Info size={17} style={{ color: '#38bdf8', flexShrink: 0 }} />;
  return <CheckCircle2 size={17} style={{ color: '#4ade80', flexShrink: 0 }} />;
}

export default function ToastStack({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`} role="status">
          <ToastIcon type={toast.type} />
          <span className="toast-text">{toast.message}</span>
          {onDismiss && (
            <button
              type="button"
              className="toast-close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
