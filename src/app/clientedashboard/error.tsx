'use client';

import { useEffect, useState } from 'react';

export default function ClienteDashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const [debugAllowed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return process.env.NODE_ENV === 'development' ||
      new URLSearchParams(window.location.search).get('debug') === '1';
  });

  useEffect(() => {
    console.error('[ClienteDashboardError]', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 p-4">
      <div className="max-w-xl w-full text-center space-y-4">
        <div className="text-6xl" aria-hidden="true">⚠️</div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Erro no painel de cliente
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Ocorreu um erro ao carregar o painel. Por favor tente novamente.
        </p>
        {error.digest && (
          <p className="text-xs text-gray-500 dark:text-gray-400 break-all" role="status">
            Referência do erro: <code>{error.digest}</code>
          </p>
        )}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button type="button" onClick={() => window.location.reload()} className="inline-flex items-center px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors">
            Recarregar página
          </button>
          <button type="button" onClick={reset} className="inline-flex items-center px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
            Tentar novamente
          </button>
        </div>
        {debugAllowed && (
          <div className="pt-2">
            <button type="button" onClick={() => setShowDetails((current) => !current)} aria-expanded={showDetails} className="text-sm text-indigo-600 dark:text-indigo-400 underline underline-offset-4">
              {showDetails ? 'Ocultar detalhes técnicos' : 'Ver detalhes técnicos'}
            </button>
            {showDetails && (
              <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-100 dark:bg-gray-800 p-4 text-left text-xs text-gray-800 dark:text-gray-200">
                {['message: ' + (error.message || '(sem mensagem)'), 'digest: ' + (error.digest || '(sem digest)'), 'stack: ' + (error.stack ? error.stack.slice(0, 4000) : '(sem stack)')].join('\n\n')}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
