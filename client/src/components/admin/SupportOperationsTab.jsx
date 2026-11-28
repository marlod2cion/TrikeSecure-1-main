import { useEffect, useState } from 'react';
import { getAdminSupportCases, getMapProviderStatus, resolveSupportCase } from '../../services/api';

const outcomeLabels = {
  success: 'Successful',
  noRoute: 'No route found',
  failure: 'Failed',
  timeout: 'Timed out',
  rateLimited: 'Rate limited',
  unconfigured: 'Provider key missing',
};

function MapServices({ dm, panel, control }) {
  const [metrics, setMetrics] = useState(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getMapProviderStatus(controller.signal).then((result) => {
      if (!controller.signal.aborted) setMetrics(result.providers ? result : false);
    }).catch(() => {
      if (!controller.signal.aborted) setMetrics(false);
    });
    return () => controller.abort();
  }, [refresh]);

  return (
    <section aria-labelledby="map-services-heading" className={'rounded-2xl border p-4 sm:p-6 ' + panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="map-services-heading" className="text-lg font-bold">Map provider activity</h2>
        <button type="button" className={control} onClick={() => setRefresh((value) => value + 1)}>Refresh map activity</button>
      </div>
      {metrics === null && <p role="status" className="mt-3 text-sm">Loading map activity…</p>}
      {metrics === false && <p role="alert" className="mt-3 text-sm">Could not load map activity. Try refreshing.</p>}
      {metrics && (
        <>
          <p className={'mb-4 mt-1 text-sm ' + (dm ? 'text-slate-300' : 'text-slate-700')}>
            Requests handled by this server since {new Date(metrics.since).toLocaleString()}.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {metrics.providers.map(({ provider, counts, last }) => (
              <div key={provider} className={'rounded-xl border p-3 ' + panel}>
                <h3 className="font-bold">{provider === 'geoapify' ? 'Geoapify location search' : 'OSRM road routing'}</h3>
                <p className="mt-1 text-sm">
                  {last ? 'Last request · ' + outcomeLabels[last.outcome] + ' · ' + last.durationMs + ' ms · ' + new Date(last.at).toLocaleTimeString() : 'No requests yet'}
                </p>
                {last?.upstreamStatus && <p className="mt-1 text-xs">Provider HTTP {last.upstreamStatus}</p>}
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-3">
                  {Object.entries(counts).filter(([outcome]) => provider === 'geoapify' ? outcome !== 'noRoute' : outcome !== 'unconfigured').map(([outcome, count]) => (
                    <div key={outcome}><dt>{outcomeLabels[outcome]}</dt><dd className="font-bold tabular-nums">{count}</dd></div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export default function SupportOperationsTab({ dm }) {
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [reference, setReference] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [response, setResponse] = useState(null);
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState(null);
  const requestKey = [status, reference, refresh].join('|');
  const cases = response?.key === requestKey ? response.cases : null;

  useEffect(() => {
    const controller = new AbortController();
    getAdminSupportCases({ status, reference, signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setResponse({ key: requestKey, cases: Array.isArray(result.cases) ? result.cases : false });
    }).catch(() => {
      if (!controller.signal.aborted) setResponse({ key: requestKey, cases: false });
    });
    return () => controller.abort();
  }, [status, reference, requestKey]);

  async function resolve(ref) {
    if (pending) return;
    setPending(ref);
    setNotice(null);
    try {
      const result = await resolveSupportCase(ref);
      if (!result.resolved) throw new Error(result.message);
      setNotice({ message: ref + ' resolved.' });
      setRefresh((value) => value + 1);
    } catch {
      setNotice({ error: true, message: 'Could not resolve ' + ref + '. Try again.' });
    } finally {
      setPending('');
    }
  }

  const panel = dm ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900';
  const control = 'min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-blue-500 ' + panel;

  return (
    <div className="space-y-5">
      <section aria-labelledby="case-queue-heading" className={'rounded-2xl border p-4 sm:p-6 ' + panel}>
        <h2 id="case-queue-heading" className="mb-3 text-lg font-bold">Support case queue</h2>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            Case status
            <select value={status} onChange={(event) => { setStatus(event.target.value); setReference(''); setSearch(''); }} className={control}>
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            setReference(search.trim().toUpperCase());
            setRefresh((value) => value + 1);
          }}>
            <label className="grid gap-1 text-sm font-semibold">
              Case reference
              <input value={search} onChange={(event) => setSearch(event.target.value)} pattern="[Tt][Ss]\x2D[A-Fa-f0-9]{12}" maxLength={15} className={control + ' w-full sm:w-52'} />
            </label>
            <button type="submit" className={control}>Find case</button>
            {reference && <button type="button" className={control} onClick={() => { setReference(''); setSearch(''); }}>Clear search</button>}
          </form>
          <button type="button" className={control} onClick={() => setRefresh((value) => value + 1)}>Refresh cases</button>
        </div>
        {notice && <p className="mb-3 text-sm font-semibold" role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
        {cases === null && <p role="status">Loading support cases…</p>}
        {cases === false && <p role="alert">Could not load support cases. Try refreshing.</p>}
        {cases?.length === 0 && <p>No matching support cases.</p>}
        {cases?.length > 0 && (
          <ul className="space-y-3">
            {cases.map((item) => (
              <li key={item.reference} className={'rounded-xl border p-3 sm:p-4 ' + panel}>
                <div className="flex flex-wrap justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words font-bold">{item.subject}</h3>
                    <p className="text-xs font-semibold">{item.reference} · {item.status === 'open' ? 'Open' : 'Resolved'}</p>
                    <p className="mt-1 break-words text-xs">{item.submittedBy} · <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></p>
                  </div>
                  {item.status === 'open' && (
                    <button type="button" onClick={() => resolve(item.reference)} disabled={!!pending} className={control + ' disabled:opacity-50'}>
                      {pending === item.reference ? 'Resolving…' : 'Mark resolved'}
                    </button>
                  )}
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm">{item.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <MapServices dm={dm} panel={panel} control={control} />
    </div>
  );
}
