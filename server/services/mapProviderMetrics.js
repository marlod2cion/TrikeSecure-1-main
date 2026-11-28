function createMapProviderMetrics() {
  const since = new Date().toISOString();
  const providers = ['geoapify', 'osrm'].map((provider) => ({
    provider,
    counts: { success: 0, noRoute: 0, failure: 0, timeout: 0, rateLimited: 0, unconfigured: 0 },
    last: null,
  }));

  return {
    record(provider, outcome, startedAt, upstreamStatus) {
      const entry = providers.find((item) => item.provider === provider);
      entry.counts[outcome] += 1;
      entry.last = {
        outcome,
        at: new Date().toISOString(),
        durationMs: Math.round(performance.now() - startedAt),
        ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
      };
    },
    snapshot() {
      return { since, providers: structuredClone(providers) };
    },
  };
}

module.exports = { createMapProviderMetrics, mapProviderMetrics: createMapProviderMetrics() };
