import { act, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import mapboxgl from 'mapbox-gl';

import Map, { getSafeWebUrl } from './map';
import companiesReducer from 'modules/companies/reducer';
import mapReducer from 'modules/map/reducer';
import { CompaniesAction } from 'modules/companies/actions';
import { MapAction } from 'modules/map/actions';
import { COMPANIES_MODULE } from 'models/companies';
import { MAP_MODULE } from 'models/map';
import { COMPANIES } from 'resources/companies';

type MockMapInstance = {
  on: jest.Mock;
  fitBounds: jest.Mock;
  addSource: jest.Mock;
  getSource: jest.Mock;
  addLayer: jest.Mock;
  getLayer: jest.Mock;
  setLayoutProperty: jest.Mock;
  remove: jest.Mock;
  _emit: (event: string, arg1?: any, arg2?: any) => void;
  _sources: Record<string, { data: any; setData: jest.Mock }>;
  _layers: Record<string, { id: string; layout: Record<string, any> }>;
};

const mockMapInstances: MockMapInstance[] = [];

const createMockMapInstance = (): MockMapInstance => {
  const listeners: Record<string, Array<(...args: any[]) => void>> = {};
  const sources: Record<string, { data: any; setData: jest.Mock }> = {};
  const layers: Record<string, { id: string; layout: Record<string, any> }> = {};

  const instance: MockMapInstance = {
    on: jest.fn((event: string, layerOrCb: any, maybeCb?: any) => {
      const key = typeof layerOrCb === 'string' ? `${event}:${layerOrCb}` : event;
      const cb = typeof layerOrCb === 'function' ? layerOrCb : maybeCb;
      if (!listeners[key]) {
        listeners[key] = [];
      }
      listeners[key].push(cb);
    }),
    fitBounds: jest.fn(),
    addSource: jest.fn((id: string, config: { data: any }) => {
      const source = {
        data: config.data,
        setData: jest.fn((nextData: any) => {
          source.data = nextData;
        }),
      };
      sources[id] = source;
    }),
    getSource: jest.fn((id: string) => sources[id]),
    addLayer: jest.fn((layer: { id: string }) => {
      layers[layer.id] = { id: layer.id, layout: {} };
    }),
    getLayer: jest.fn((id: string) => layers[id]),
    setLayoutProperty: jest.fn((id: string, prop: string, value: any) => {
      if (layers[id]) {
        layers[id].layout[prop] = value;
      }
    }),
    remove: jest.fn(),
    _emit: (event: string, arg1?: any, arg2?: any) => {
      if (typeof arg1 === 'string') {
        const key = `${event}:${arg1}`;
        (listeners[key] || []).forEach((cb) => cb(arg2));
      } else {
        (listeners[event] || []).forEach((cb) => cb(arg1));
      }
    },
    _sources: sources,
    _layers: layers,
  };

  mockMapInstances.push(instance);
  return instance;
};

jest.mock('mapbox-gl', () => ({
  __esModule: true,
  default: {
    accessToken: '',
    Map: jest.fn(),
  },
}));

const createTestStore = () =>
  configureStore({
    reducer: {
      companies: companiesReducer,
      map: mapReducer,
    },
  });

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

beforeEach(() => {
  mockMapInstances.length = 0;
  (mapboxgl.Map as unknown as jest.Mock).mockImplementation(createMockMapInstance);
});

describe('Map component', () => {
  test('emits finite numeric GeoJSON coordinates for all companies including Creand', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    const pointsSource = map._sources['points'];
    expect(pointsSource).toBeDefined();
    expect(pointsSource.data.features.length).toBeGreaterThan(0);

    for (const feature of pointsSource.data.features) {
      const [lng, lat] = feature.geometry.coordinates;
      expect(typeof lng).toBe('number');
      expect(typeof lat).toBe('number');
      expect(Number.isFinite(lng)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
    }

    const creand = pointsSource.data.features.find(
      (f: any) => f.properties.name === 'Creand'
    );
    expect(creand).toBeDefined();
    expect(creand.geometry.coordinates).toEqual([1.529466, 42.508571]);
  });

  test('does not render "Visitar la Web" button when company website is empty', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    act(() => {
      map._emit('click', 'points', {
        features: [
          {
            properties: {
              name: 'Grup Heracles',
              info: 'Constructora',
              web: '',
              investment: COMPANIES_MODULE.INVESTMENT_TYPE.NACIONAL,
              programs: false,
              startActivity: '',
            },
          },
        ],
      });
    });

    expect(screen.getByText('Grup Heracles')).toBeInTheDocument();
    expect(screen.queryByText(/Visitar la Web/i)).not.toBeInTheDocument();
  });

  test('does not render "Visitar la Web" button for unsafe non-HTTP(S) URLs', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    const unsafeUrl = ['javascript', 'alert(1)'].join(':');

    act(() => {
      map._emit('click', 'points', {
        features: [
          {
            properties: {
              name: 'Test Company',
              info: 'Description',
              web: unsafeUrl,
              investment: '',
              programs: false,
              startActivity: '',
            },
          },
        ],
      });
    });

    expect(screen.getByText('Test Company')).toBeInTheDocument();
    expect(screen.queryByText(/Visitar la Web/i)).not.toBeInTheDocument();
  });

  test('renders "Visitar la Web" as a safe external link for valid HTTPS URLs', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    act(() => {
      map._emit('click', 'points', {
        features: [
          {
            properties: {
              name: 'Andorra Telecom',
              info: "Empresa de telecomunicacions d'Andorra",
              web: 'https://www.andorratelecom.ad',
              investment: COMPANIES_MODULE.INVESTMENT_TYPE.NACIONAL,
              programs: true,
              startActivity: 1975,
            },
          },
        ],
      });
    });

    const link = screen.getByRole('link', { name: /Visitar la Web/i });
    expect(link).toHaveAttribute('href', 'https://www.andorratelecom.ad/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('applies map layer visibility when toggled before map finishes loading', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];

    act(() => {
      store.dispatch(
        MapAction.mapLayer({
          [MAP_MODULE.LAYERS_TYPES.CIRCLE]: false,
          [MAP_MODULE.LAYERS_TYPES.HEATMAP]: true,
        })
      );
    });

    act(() => {
      map._emit('load');
    });

    expect(map._layers['heatmap-layer'].layout.visibility).toBe('visible');
    expect(map._layers['points'].layout.visibility).toBe('none');
  });

  test('uses latest filtered companies when filter is applied before map finishes loading', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];

    act(() => {
      store.dispatch(
        CompaniesAction.filterData({
          location: [COMPANIES_MODULE.LOCATION.CANILLO],
        })
      );
    });

    act(() => {
      map._emit('load');
    });

    const addedData = map.addSource.mock.calls[0][1].data;
    expect(addedData.features).toHaveLength(1);
    expect(addedData.features[0].properties.name).toBe('Sports Dynamic Lab');
  });

  test('does not redundantly call setData when unrelated mapLayer state changes', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    const pointsSource = map._sources['points'];
    pointsSource.setData.mockClear();

    act(() => {
      store.dispatch(
        MapAction.mapLayer({
          [MAP_MODULE.LAYERS_TYPES.CIRCLE]: false,
          [MAP_MODULE.LAYERS_TYPES.HEATMAP]: true,
        })
      );
    });

    expect(pointsSource.setData).not.toHaveBeenCalled();
  });

  test('updates points source via setData when filter changes after load', () => {
    const store = createTestStore();
    render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    act(() => {
      map._emit('load');
    });

    const pointsSource = map._sources['points'];
    pointsSource.setData.mockClear();

    act(() => {
      store.dispatch(
        CompaniesAction.filterData({
          location: [COMPANIES_MODULE.LOCATION.CANILLO],
        })
      );
    });

    expect(pointsSource.setData).toHaveBeenCalledTimes(1);
    expect(pointsSource.data.features).toHaveLength(1);
    expect(pointsSource.data.features[0].properties.name).toBe('Sports Dynamic Lab');
  });

  test('cleans up Mapbox instance on unmount and ignores late load events', () => {
    const store = createTestStore();
    const { unmount } = render(
      <Provider store={store}>
        <Map />
      </Provider>
    );

    const map = mockMapInstances[0];
    unmount();

    expect(map.remove).toHaveBeenCalledTimes(1);

    act(() => {
      map._emit('load');
    });

    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  test('reads Mapbox access token from REACT_APP_MAPBOX_ACCESS_TOKEN env var', () => {
    const previousToken = process.env.REACT_APP_MAPBOX_ACCESS_TOKEN;
    try {
      process.env.REACT_APP_MAPBOX_ACCESS_TOKEN = 'test-mapbox-token';
      const store = createTestStore();
      render(
        <Provider store={store}>
          <Map />
        </Provider>
      );
      expect(mapboxgl.accessToken).toBe('test-mapbox-token');
    } finally {
      if (previousToken === undefined) {
        delete process.env.REACT_APP_MAPBOX_ACCESS_TOKEN;
      } else {
        process.env.REACT_APP_MAPBOX_ACCESS_TOKEN = previousToken;
      }
    }
  });

  test('all companies in dataset define finite numeric coordinates', () => {
    for (const company of COMPANIES.COMPANIES_DATA) {
      expect(typeof company.address.coordinates.latitude).toBe('number');
      expect(typeof company.address.coordinates.longitude).toBe('number');
      expect(Number.isFinite(company.address.coordinates.latitude)).toBe(true);
      expect(Number.isFinite(company.address.coordinates.longitude)).toBe(true);
    }
  });
});

describe('getSafeWebUrl', () => {
  test('accepts valid http and https URLs and rejects empty, malformed, or unsafe URLs', () => {
    expect(getSafeWebUrl('https://www.andorratelecom.ad')).toBe('https://www.andorratelecom.ad/');
    expect(getSafeWebUrl('  http://www.commencal.com/  ')).toBe('http://www.commencal.com/');
    expect(getSafeWebUrl('')).toBeNull();
    expect(getSafeWebUrl('   ')).toBeNull();
    expect(getSafeWebUrl(undefined)).toBeNull();
    expect(getSafeWebUrl('not-a-url')).toBeNull();
    expect(getSafeWebUrl(['javascript', 'alert(1)'].join(':'))).toBeNull();
    expect(getSafeWebUrl('data:text/html,<h1>x</h1>')).toBeNull();
  });
});
