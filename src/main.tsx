import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { createAudioPort } from './lib/adapters/createAudioPort';
import { AppProviders } from './providers/AppProviders';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

const audio = createAudioPort();

createRoot(rootEl).render(
  <StrictMode>
    <AppProviders audio={audio}>
      <App />
    </AppProviders>
  </StrictMode>,
);
