'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type Stage = 'setup' | 'verify';

export default function MfaPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [stage, setStage] = useState<Stage>('verify');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [redirectTo, setRedirectTo] = useState('/admin');

  useEffect(() => {
    const requestedStage = searchParams.get('stage') === 'setup' ? 'setup' : 'verify';
    setStage(requestedStage);

    if (requestedStage === 'setup') {
      fetch('/api/auth/mfa/challenge/setup', { method: 'GET', cache: 'no-store' })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Não foi possível iniciar a configuração MFA.');
          setQrCode(data.qrCode);
          setSecret(data.secret);
        })
        .catch((cause) => setError(cause instanceof Error ? cause.message : 'Erro ao iniciar MFA.'))
        .finally(() => setInitializing(false));
    } else {
      setInitializing(false);
    }
  }, [searchParams]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await fetch('/api/auth/mfa/challenge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível validar o código.');

      if (data.user) {
        localStorage.setItem('user', JSON.stringify(data.user));
      }
      setRedirectTo(data.redirectTo || '/admin');
      if (Array.isArray(data.backupCodes) && data.backupCodes.length > 0) {
        setBackupCodes(data.backupCodes);
      } else {
        router.replace(data.redirectTo || '/admin');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Erro ao validar MFA.');
    } finally {
      setLoading(false);
    }
  }

  if (backupCodes) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-white">
        <section className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-8">
          <h1 className="text-2xl font-bold">Guarde os códigos de recuperação</h1>
          <p className="mt-3 text-sm text-slate-300">
            O MFA foi activado. Cada código só pode ser utilizado uma vez. Guarde-os num local seguro;
            não voltarão a ser apresentados.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2 rounded-lg bg-slate-950 p-4 font-mono text-sm">
            {backupCodes.map((item) => <code key={item}>{item}</code>)}
          </div>
          <button onClick={() => router.replace(redirectTo)} className="mt-6 w-full rounded-lg bg-indigo-600 px-4 py-3 font-semibold hover:bg-indigo-500">
            Continuar
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-white">
      <section className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-8">
        <h1 className="text-2xl font-bold">
          {stage === 'setup' ? 'Configurar autenticação de dois factores' : 'Confirmar autenticação'}
        </h1>
        <p className="mt-3 text-sm text-slate-300">
          {stage === 'setup'
            ? 'A conta administrativa exige MFA. Leia o QR Code com uma aplicação autenticadora e introduza o código de seis dígitos.'
            : 'Introduza o código da sua aplicação autenticadora. Também pode utilizar um código de recuperação.'}
        </p>

        {initializing ? (
          <p className="mt-6 text-sm text-slate-300">A preparar o desafio seguro…</p>
        ) : (
          <>
            {stage === 'setup' && qrCode && (
              <div className="mt-6 flex flex-col items-center gap-3 rounded-lg bg-white p-4 text-slate-900">
                {/* QR Code gerado no servidor a partir do segredo temporário */}
                <img src={qrCode} alt="QR Code para configurar MFA" width={220} height={220} />
                <p className="text-xs">Se necessário, introduza manualmente este segredo:</p>
                <code className="break-all text-center text-sm font-bold">{secret}</code>
              </div>
            )}

            <form onSubmit={submit} className="mt-6 space-y-4">
              <label htmlFor="mfa-code" className="block text-sm font-medium">
                {stage === 'setup' ? 'Código de confirmação' : 'Código MFA ou recuperação'}
              </label>
              <input
                id="mfa-code"
                autoComplete="one-time-code"
                inputMode="text"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\\s/g, ''))}
                maxLength={8}
                required
                className="w-full rounded-lg border border-slate-600 bg-slate-950 px-4 py-3 text-center font-mono text-lg tracking-widest text-white"
                placeholder={stage === 'setup' ? '000000' : 'Código'}
              />
              {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
              <button
                type="submit"
                disabled={loading || initializing || code.length < 6}
                className="w-full rounded-lg bg-indigo-600 px-4 py-3 font-semibold hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? 'A validar…' : stage === 'setup' ? 'Activar MFA e iniciar sessão' : 'Validar e iniciar sessão'}
              </button>
            </form>
          </>
        )}
        {error && initializing && <p role="alert" className="mt-4 text-sm text-red-400">{error}</p>}
      </section>
    </main>
  );
}
