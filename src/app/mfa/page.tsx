import MfaClientPage from './mfa-client';

type PageProps = {
  searchParams: Promise<{ stage?: string | string[] }>;
};

export default async function MfaPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const requested = Array.isArray(params.stage) ? params.stage[0] : params.stage;
  const initialStage = requested === 'setup' ? 'setup' : 'verify';
  return <MfaClientPage initialStage={initialStage} />;
}
