import { useCallback, useEffect, useMemo, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import { useAppDispatch, useAppSelector } from 'config/store/hooks';
import { selecFilteredData } from 'modules/companies/selector';
import { COMPANIES_MODULE } from 'models/companies';
import { isMapLoading, selectIsDark, selectMapLayer } from 'modules/map/selector';
import { MapAction } from 'modules/map/actions';
import { Button, notification, Space } from 'antd';
import { MAP_MODULE } from 'models/map';
import { GlobalOutlined, CalendarOutlined, DollarOutlined, RocketOutlined } from '@ant-design/icons';

export const getSafeWebUrl = (web?: string): string | null => {
  if (!web || !web.trim()) {
    return null;
  }

  try {
    const parsed = new URL(web.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

const toFiniteCoordinate = (value: unknown): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const buildPointsGeoJson = (companies: any[] = []): GeoJSON.FeatureCollection<GeoJSON.Point> => ({
  type: 'FeatureCollection',
  features: companies.reduce<Array<GeoJSON.Feature<GeoJSON.Point>>>((acc, company) => {
    const longitude = toFiniteCoordinate(company?.address?.coordinates?.longitude);
    const latitude = toFiniteCoordinate(company?.address?.coordinates?.latitude);

    if (longitude === null || latitude === null) {
      return acc;
    }

    acc.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [longitude, latitude],
      },
      properties: {
        name: company.name,
        type: company.type,
        sector: company.sector,
        image: company.logo,
        info: company.info,
        web: company.contact?.url ?? '',
        investment: company.investment,
        programs: company.programs,
        startActivity: company.startActivity,
      },
    });
    return acc;
  }, []),
});

const applyLayerVisibility = (
  map: mapboxgl.Map,
  mapLayer: { [MAP_MODULE.LAYERS_TYPES.CIRCLE]: boolean; [MAP_MODULE.LAYERS_TYPES.HEATMAP]: boolean }
) => {
  if (mapLayer[MAP_MODULE.LAYERS_TYPES.CIRCLE]) {
    map.getLayer('heatmap-layer') && map.setLayoutProperty('heatmap-layer', 'visibility', 'none');
    map.getLayer('points') && map.setLayoutProperty('points', 'visibility', 'visible');
  } else {
    map.getLayer('heatmap-layer') && map.setLayoutProperty('heatmap-layer', 'visibility', 'visible');
    map.getLayer('points') && map.setLayoutProperty('points', 'visibility', 'none');
  }
};

const Map = () => {
  const dispatch = useAppDispatch();
  const companiesFilter = useAppSelector(selecFilteredData);
  const isDark = useAppSelector(selectIsDark);
  const mapLayer = useAppSelector(selectMapLayer);
  const isLoading = useAppSelector(isMapLoading);

  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<mapboxgl.Map | null>(null);

  const geoJsonData = useMemo(() => buildPointsGeoJson(companiesFilter), [companiesFilter]);
  const latestGeoJsonRef = useRef(geoJsonData);
  const latestMapLayerRef = useRef(mapLayer);

  const [api, contextHolder] = notification.useNotification();

  const openNotification = useCallback(
    (
      message?: string,
      description?: string,
      web?: string,
      investment?: string,
      programs?: boolean | string,
      startActivity?: string | number
    ) => {
      const safeWebUrl = getSafeWebUrl(web);

      api.open({
        message: (<><RocketOutlined /> <strong>{message}</strong></>),
        description: (<>
          <div style={{ color: 'grey' }}>{description}</div>
          <div style={{ paddingLeft: '7%', paddingTop: '5px' }}>
            {startActivity && startActivity !== '' &&
              (<> <CalendarOutlined /> <strong>Inici d'Activitat: </strong> {startActivity} </>)
            }
            <br />
            {/* <RiseOutlined /> <strong> Participació en programes ARI/AB: </strong> {programs ? 'Sí' : 'No' } */}
            <br />
            {investment &&
              (<> <DollarOutlined /> <strong>Inversió: </strong> {
                investment === COMPANIES_MODULE.INVESTMENT_TYPE.NACIONAL
                  ? COMPANIES_MODULE.INVESTMENT_TYPE.NACIONAL
                  : COMPANIES_MODULE.INVESTMENT_TYPE.OUT_SIDER
              }  </>)
            }
          </div>
        </>),
        showProgress: true,
        pauseOnHover: true,
        actions: safeWebUrl ? (
          <Space>
            <Button
              type="primary"
              size="small"
              href={safeWebUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <GlobalOutlined /> Visitar la Web
            </Button>
          </Space>
        ) : undefined,
      });
    },
    [api]
  );

  const openNotificationRef = useRef(openNotification);

  useEffect(() => {
    openNotificationRef.current = openNotification;
  }, [openNotification]);

  useEffect(() => {
    latestGeoJsonRef.current = geoJsonData;
    if (mapInstance.current) {
      const source = mapInstance.current.getSource('points');
      if (source) {
        (source as mapboxgl.GeoJSONSource).setData(geoJsonData);
      }
    }
  }, [geoJsonData]);

  useEffect(() => {
    latestMapLayerRef.current = mapLayer;
    if (!isLoading && mapContainer.current && mapInstance.current) {
      applyLayerVisibility(mapInstance.current, mapLayer);
    }
  }, [mapLayer, isLoading]);

  //Cargamos el mapa, solo en la primera carga
  useEffect(() => {
    if (!mapContainer.current) {
      return;
    }

    let isCancelled = false;
    dispatch(MapAction.setLoadingTrue());

    //Creo la instancia del MAPA
    mapboxgl.accessToken = process.env.REACT_APP_MAPBOX_ACCESS_TOKEN ?? '';

    const map = new mapboxgl.Map({
      container: mapContainer.current,
      style: isDark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11',
      // style: 'mapbox://styles/mapbox/dark-v11',
      center: [1.5211, 42.5078],
      zoom: 10.5,
      pitch: 0, // Inclina el mapa para una mejor visualización en 3D
      bearing: -17.6, // Orientación del mapa
      antialias: false, // Suaviza los bordes de los objetos 3D
      attributionControl: false // <- Desactiva el control automático
    });
    mapInstance.current = map;

    //CARGAMOS LOS DATOS
    map.on('load', () => {
      if (isCancelled || mapInstance.current !== map) {
        return;
      }

      if (!map.getSource('points')) {
        //POSICIONAMOS EL MAPA
        map.fitBounds([[1.413, 42.428], [1.786, 42.656]], {
          padding: {
            top: 20,
            bottom: 20,
            left: window.innerWidth * 0.30 + 20,
            right: 20
          },
          duration: 1000
        });

        map.addSource('points', {
          type: 'geojson',
          data: latestGeoJsonRef.current,
        });
      }

      // MAPA DE CALOR
      if (!map.getLayer('heatmap-layer')) {
        map.addLayer({
          id: 'heatmap-layer',
          type: 'heatmap',
          source: 'points',
          maxzoom: 15,
          paint: {
            // Peso uniforme para que todas las empresas contribuyan por igual al mapa de calor
            'heatmap-weight': 1,
            // Ajuste del radio del heatmap en función del nivel de zoom
            'heatmap-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              0, 10, // Radio menor en niveles de zoom bajos
              9, 30 // Radio mayor en niveles de zoom altos
            ],

            // Colores del mapa de calor para resaltar zonas con más empresas en rojo
            'heatmap-color': [
              'interpolate',
              ['linear'],
              ['heatmap-density'],
              0, 'rgba(0,0,0,0)', // Transparente para zonas sin empresas
              0.2, 'rgb(255,255,178)', // Amarillo claro para baja densidad
              0.4, 'rgb(254,204,92)', // Amarillo intenso para densidad media
              0.6, 'rgb(253,141,60)', // Naranja para mayor densidad
              0.8, 'rgb(252,78,42)', // Naranja-rojo para densidad alta
              1, 'rgb(177,0,38)' // Rojo oscuro para máxima densidad
            ],

            // Opacidad del heatmap para que sea más visible en niveles de zoom más cercanos
            'heatmap-opacity': [
              'interpolate',
              ['linear'],
              ['zoom'],
              7, 1, // Opacidad completa en niveles de zoom medio-alto
              9, 0.6 // Reducción de opacidad en niveles de zoom muy altos
            ],
          },
        });
      }

      // MAPA DE PUNTOS
      if (!map.getLayer('points')) {
        map.addLayer({
          id: 'points',
          type: 'circle',
          source: 'points',
          paint: {
            'circle-radius': 8,
            'circle-color': [
              'match',
              ['get', 'type'],
              COMPANIES_MODULE.TYPE.CORPORATE, '#0074D9',
              COMPANIES_MODULE.TYPE.EMPRENETEUR, '#2ECC40',
              COMPANIES_MODULE.TYPE.EMPRESA_PETITA, '#FF4136',
              COMPANIES_MODULE.TYPE.START_UP, '#FF851B',
              '#ffffff',
            ],
          },
        });
      }

      applyLayerVisibility(map, latestMapLayerRef.current);

      map.on('click', 'points', (e) => {
        if (e.features && e.features.length > 0) {
          openNotificationRef.current(
            e.features[0].properties?.name,
            e.features[0].properties?.info,
            e.features[0].properties?.web,
            e.features[0].properties?.investment,
            e.features[0].properties?.programs,
            e.features[0].properties?.startActivity
          );
        }
      });

      dispatch(MapAction.setLoadingFalse());
    });

    return () => {
      isCancelled = true;
      map.remove();
      if (mapInstance.current === map) {
        mapInstance.current = null;
      }
    };
  }, [dispatch, isDark]);

  return (
    <>
      {contextHolder}
      <div ref={mapContainer} style={{ width: '100vw', height: '100vh' }} />
    </>
  );
};

export default Map;
