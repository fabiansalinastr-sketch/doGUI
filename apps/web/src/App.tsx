import { Route, Routes } from 'react-router-dom';
import { ConnectionBanner } from './components/ConnectionBanner';
import { InicioPage } from './pages/InicioPage';
import { NoEncontradoPage } from './pages/NoEncontradoPage';

export function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <ConnectionBanner />
      <Routes>
        <Route path="/" element={<InicioPage />} />
        <Route path="*" element={<NoEncontradoPage />} />
      </Routes>
    </div>
  );
}
