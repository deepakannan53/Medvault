import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

function notifyGmpQuotaExceeded() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

const origAuthFailure = window.gm_authFailure;
window.gm_authFailure = () => {
  notifyGmpQuotaExceeded();
  origAuthFailure?.();
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : '')).join(' ');
  if (/OverQuotaMapError|QuotaExceededError|RESOURCE_EXHAUSTED/i.test(joined)) {
    notifyGmpQuotaExceeded();
  }
  origConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);

