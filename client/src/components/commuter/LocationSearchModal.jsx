import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Building2, Landmark, Loader2, MapPin, Search, TreePine, X } from 'lucide-react';
import Fuse from 'fuse.js';
import { nasugbuPlaces } from '../../data/nasugbuPlaces';
import { searchPlaces } from '../../services/locations';
import { distanceKm } from '../../utils/rideMetrics';

const localSearch = new Fuse(nasugbuPlaces, {
  keys: [{ name: 'name', weight: 2 }, { name: 'aliases', weight: 1 }],
  threshold: 0.35,
  ignoreLocation: true,
  minMatchCharLength: 2,
});

function normalizedName(value) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\d]+/gu, ' ').trim();
}

function mergePlaces(local, online) {
  const places = [...local];
  for (const candidate of online) {
    const name = normalizedName(candidate.name);
    const duplicate = places.some((place) => (
      place.id === candidate.id
      || [place.name, ...(place.aliases || [])].some((alias) => normalizedName(alias) === name)
        && distanceKm(place, candidate) <= 0.15
    ));
    if (!duplicate) places.push(candidate);
  }
  return places;
}

function PlaceIcon({ type, category }) {
  if (['school', 'university', 'government'].includes(type) || category.startsWith('education')) return <Landmark size={17} />;
  if (['market', 'shop'].includes(type) || category.startsWith('commercial')) return <Building2 size={17} />;
  if (['park', 'beach'].includes(type) || category.startsWith('leisure')) return <TreePine size={17} />;
  return <MapPin size={17} />;
}

function PlaceDetails({ place, darkMode }) {
  return (
    <>
      <span className={'shrink-0 rounded-xl p-2.5 ' + (darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600')}>
        <PlaceIcon type={place.type} category={place.category || ''} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-bold">{place.name}</span>
        <span className={'mt-0.5 block break-words text-xs ' + (darkMode ? 'text-slate-300' : 'text-slate-600')}>{place.detail}</span>
      </span>
    </>
  );
}

export default function LocationSearchModal({ mode, onClose, onSelect, onChooseMap, mapRef, lang, darkMode, t }) {
  const [request, setRequest] = useState({ text: '' });
  const [response, setResponse] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef(null);
  const dialog = useId();
  const list = useId();
  const query = request.text.trim();
  const hasQuery = query.length >= 2;
  const currentResponse = response?.request === request && response.lang === lang ? response : null;
  const loading = hasQuery && !currentResponse;
  const local = useMemo(() => hasQuery ? localSearch.search(query, { limit: 6 }).map(({ item }) => item) : [], [query, hasQuery]);
  const options = useMemo(() => mergePlaces(local, currentResponse?.places || []), [local, currentResponse]);
  const unavailable = currentResponse?.status === 'unavailable';

  useEffect(() => {
    if (!hasQuery) return;
    const controller = new AbortController();
    let disposed = false;
    const debounce = setTimeout(async () => {
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const places = await searchPlaces(query, { lang, signal: controller.signal });
        if (!disposed) setResponse({ request, lang, places, status: 'ready' });
      } catch {
        if (!disposed) setResponse({ request, lang, status: 'unavailable' });
      } finally {
        clearTimeout(timeout);
      }
    }, 300);
    return () => {
      disposed = true;
      clearTimeout(debounce);
      controller.abort();
    };
  }, [request, query, hasQuery, lang]);

  const open = useCallback((node) => {
    if (!node) return;
    if (!node.open) node.showModal();
    inputRef.current?.focus();
    return () => node.close();
  }, []);

  function changeQuery(text) {
    setRequest({ text });
    setActiveIndex(-1);
  }

  function selectPlace({ lat, lng, label, name, detail }) {
    mapRef.current?.flyTo([lat, lng], 16, { duration: 1.2 });
    onSelect({ lat, lng, label: label || [name, detail].filter(Boolean).join(', ') });
    onClose();
  }

  function navigateOptions(event) {
    if (!options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const nextIndex = event.key === 'ArrowDown'
        ? Math.min(activeIndex + 1, options.length - 1)
        : activeIndex < 0 ? options.length - 1 : Math.max(activeIndex - 1, 0);
      setActiveIndex(nextIndex);
      document.getElementById(list + '-' + nextIndex)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && options[activeIndex]) {
      event.preventDefault();
      selectPlace(options[activeIndex]);
    }
  }

  const title = mode === 'from' ? t('commuter-set-pickup') : t('commuter-going-to');
  const surface = darkMode ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-950';
  const muted = darkMode ? 'text-slate-300' : 'text-slate-600';
  const border = darkMode ? 'border-slate-700' : 'border-slate-200';
  const active = darkMode ? 'bg-slate-800' : 'bg-slate-100';
  const hover = darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100';
  const action = darkMode ? 'text-blue-300' : 'text-blue-700';
  const buttonClass = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-500 ' + hover;

  return (
    <dialog
      ref={open}
      aria-labelledby={dialog}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className={'fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none border-0 p-0 ' + surface}
    >
      <div className="mx-auto flex h-full max-w-2xl flex-col">
        <div className={'flex items-center gap-3 border-b p-4 ' + border}>
          <button type="button" aria-label={t('commuter-search-back')} onClick={onClose} className={'grid h-11 w-11 shrink-0 place-items-center rounded-full ' + active}>
            <ArrowLeft size={20} />
          </button>
          <h2 id={dialog} className="text-lg font-bold">{title}</h2>
        </div>

        <div className="space-y-2 px-4 pb-2 pt-4">
          <div className={'flex min-h-14 items-center gap-3 rounded-xl border px-3.5 focus-within:ring-2 focus-within:ring-blue-500 ' + border}>
            {loading ? <Loader2 size={18} className="shrink-0 animate-spin" /> : <Search size={18} className="shrink-0" />}
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-label={t('commuter-search-locations')}
              aria-autocomplete="list"
              aria-expanded={options.length > 0}
              aria-controls={options.length ? list : undefined}
              aria-activedescendant={options[activeIndex] ? list + '-' + activeIndex : undefined}
              value={request.text}
              maxLength={160}
              onChange={(event) => changeQuery(event.target.value)}
              onKeyDown={navigateOptions}
              placeholder={t('commuter-search-locations')}
              className="min-w-0 flex-1 bg-transparent py-3 text-base font-semibold outline-none"
              autoComplete="off"
              spellCheck="false"
            />
            {request.text && (
              <button type="button" aria-label={t('commuter-search-clear')} className={'grid h-9 w-9 shrink-0 place-items-center rounded-full ' + hover}
                onClick={() => { changeQuery(''); inputRef.current?.focus(); }}>
                <X size={17} />
              </button>
            )}
          </div>

          <button type="button" onClick={onChooseMap} className={buttonClass + ' font-bold ' + action}>
            <MapPin size={18} />
            {t('commuter-search-choose-map')}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          {!hasQuery && (
            <>
              <h3 className={'px-3 pb-1 pt-3 text-sm font-semibold ' + muted}>{t('commuter-search-nasugbu')}</h3>
              <ul>
                {nasugbuPlaces.slice(0, 4).map((place) => (
                  <li key={place.id}>
                    <button type="button" className={buttonClass} onClick={() => selectPlace(place)}>
                      <PlaceDetails place={place} darkMode={darkMode} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div aria-live="polite" className={'px-3 text-sm ' + muted}>
            {loading && options.length === 0 && <p className="py-3">{t('commuter-search-loading')}</p>}
            {unavailable && (
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <p>{t('commuter-search-unavailable')}</p>
                <button type="button" className={'font-bold ' + action} onClick={() => changeQuery(request.text)}>
                  {t('commuter-search-retry')}
                </button>
              </div>
            )}
            {hasQuery && currentResponse?.status === 'ready' && options.length === 0 && <p className="py-3">{t('commuter-search-no-results')}</p>}
          </div>
          {!!options.length && (
            <ul role="listbox" id={list} aria-label={t('commuter-search-locations')}>
              {options.map((place, index) => (
                <li key={place.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    tabIndex={-1}
                    id={list + '-' + index}
                    aria-selected={activeIndex === index}
                    className={buttonClass + (activeIndex === index ? ' ' + active : '')}
                    onClick={() => selectPlace(place)}
                  >
                    <PlaceDetails place={place} darkMode={darkMode} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className={'px-3 pt-4 text-xs ' + muted}>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">© OpenStreetMap contributors</a>
            {' · '}
            <a href="https://cms-cdn.e.gov.ph/DICT/pdf/Bid-Document_PIALEOS.pdf" target="_blank" rel="noreferrer" className="underline">DICT</a>
          </p>
        </div>
      </div>
    </dialog>
  );
}
