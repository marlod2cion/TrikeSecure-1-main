/**
 * Returns the Leaflet tile layer key, URL template, and options for the active theme.
 * Defaults to OpenStreetMap raster tiles (no API key required) while still honoring
 * optional Stadia Maps or CARTO keys when configured in Vite environment variables.
 */
export function getMapTileConfig(darkMode, env = import.meta.env ?? {}) {
  const stadiaApiKey = (env.VITE_STADIA_API_KEY || '').trim();
  if (darkMode && stadiaApiKey) {
    return {
      key: 'alidade-smooth-dark',
      url: 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png?api_key=' + encodeURIComponent(stadiaApiKey),
      options: {
        minZoom: 3,
        maxZoom: 20,
        attribution: '&copy; Stadia Maps &copy; OpenMapTiles &copy; OpenStreetMap contributors',
      },
    };
  }

  const cartoApiKey = (env.VITE_CARTO_API_KEY || '').trim();
  if (cartoApiKey) {
    return {
      key: darkMode ? 'carto-dark' : 'carto-voyager',
      url: (darkMode
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png')
        + '?key=' + encodeURIComponent(cartoApiKey),
      options: {
        minZoom: 3,
        maxZoom: 20,
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      },
    };
  }

  return {
    key: darkMode ? 'osm-dark' : 'osm-light',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      minZoom: 3,
      maxNativeZoom: 19,
      maxZoom: 20,
      referrerPolicy: 'strict-origin-when-cross-origin',
      className: darkMode ? 'trike-map-tiles--dark' : 'trike-map-tiles--light',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  };
}

