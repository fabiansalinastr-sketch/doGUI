import { Link } from 'react-router-dom';

export function NoEncontradoPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 text-center">
      <h1 className="text-3xl font-bold">Página no encontrada</h1>
      <Link to="/" className="btn-primary">
        Volver al inicio
      </Link>
    </main>
  );
}
