import { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { contactSupport, getSupportCases } from '../services/api';

export default function SupportCases() {
  const { darkMode, t } = useApp();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [reference, setReference] = useState('');
  const [error, setError] = useState(false);
  const [history, setHistory] = useState(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getSupportCases(controller.signal).then((result) => {
      if (!controller.signal.aborted) setHistory(Array.isArray(result.cases) ? result.cases : false);
    }).catch(() => {
      if (!controller.signal.aborted) setHistory(false);
    });
    return () => controller.abort();
  }, [refresh]);

  async function submit(event) {
    event.preventDefault();
    if (sending || !subject.trim() || !message.trim()) return;
    setSending(true);
    setError(false);
    setReference('');
    try {
      const result = await contactSupport({ subject, message });
      if (!result.case) {
        setError(true);
        return;
      }
      setReference(result.case.reference);
      setSubject('');
      setMessage('');
      setRefresh((value) => value + 1);
    } catch {
      setError(true);
    } finally {
      setSending(false);
    }
  }

  const panel = darkMode ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900';
  const field = 'mt-1 w-full rounded-lg border px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-blue-500 ' + panel;
  const muted = darkMode ? 'text-slate-300' : 'text-slate-600';

  return (
    <section aria-label={t('support-send-title')} className={'my-4 space-y-5 rounded-xl border p-4 ' + panel}>
      <form onSubmit={submit} className="space-y-3">
        <h3 className="font-bold">{t('support-send-title')}</h3>
        <label className="block text-sm font-semibold">
          {t('support-subject')}
          <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={120} required disabled={sending} className={field} />
        </label>
        <label className="block text-sm font-semibold">
          {t('support-message')}
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={3} maxLength={2000} required disabled={sending} className={field} />
        </label>
        <button type="submit" disabled={sending || !subject.trim() || !message.trim()} className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50">
          {t(sending ? 'support-sending' : 'support-send')}
        </button>
        {error && <p role="alert" className={darkMode ? 'text-sm text-red-300' : 'text-sm text-red-700'}>{t('support-save-error')}</p>}
        {reference && <p role="status" data-testid="support-receipt" className="break-words text-sm font-semibold">{t('support-receipt')} <strong>{reference}</strong></p>}
      </form>

      <div className={'border-t pt-4 ' + (darkMode ? 'border-slate-700' : 'border-slate-200')}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">{t('support-history')}</h3>
          <button type="button" onClick={() => setRefresh((value) => value + 1)} className={'min-h-11 rounded-lg px-2 text-sm font-semibold underline ' + muted}>{t('support-refresh')}</button>
        </div>
        {history === null && <p role="status" className={muted}>{t('support-loading')}</p>}
        {history === false && <p role="alert" className={muted}>{t('support-load-error')}</p>}
        {history?.length === 0 && <p className={'text-sm ' + muted}>{t('support-empty')}</p>}
        {history?.length > 0 && (
          <ul className="space-y-2">
            {history.map((item) => (
              <li key={item.reference} className={'rounded-lg border p-3 ' + panel}>
                <p className="break-words text-sm font-bold">{item.subject}</p>
                <p className={'mt-1 text-xs ' + muted}>{item.reference} · {t('support-' + item.status)}</p>
                <time dateTime={item.createdAt} className={'text-xs ' + muted}>{new Date(item.createdAt).toLocaleDateString()}</time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
