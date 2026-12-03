import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { UpdateBanner } from './components/UpdateBanner';
import './index.css';
import { applySavedAppTheme } from './lib/appTheme';
import { startPwaUpdates } from './lib/pwaUpdate';

applySavedAppTheme();
startPwaUpdates();

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el elemento #root');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
      <UpdateBanner />
    </BrowserRouter>
  </StrictMode>,
);
