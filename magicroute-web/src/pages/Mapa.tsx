import { useEffect, useState, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { buscarEntregasPorLote, buscarPontosGPS } from '../services/api';
import { Map as MapIcon, Loader2, List, ExternalLink, ArrowLeft, Truck } from 'lucide-react';
import { GoogleMap, useJsApiLoader, MarkerF, InfoWindowF, PolylineF } from '@react-google-maps/api';
import { isStatusEntregue, isStatusNaoEntregue, isStatusEmTransporte } from '../utils/statusEntrega';

const libraries: ("places" | "geometry" | "drawing" | "visualization")[] = ['places'];

const getPrimeiroNome = (nomeCompleto: string) => {
  if (!nomeCompleto) return '';
  return nomeCompleto.trim().split(' ')[0];
};

export default function Mapa() {
  const { user } = useAuth();
  const { podeUsar } = useSubscription();
  const temGpsAoVivo = podeUsar('gps_ao_vivo');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const idLote = searchParams.get('idLote') || '';
  const autoFocarMotorista = searchParams.get('focarMotorista') === 'true';
  const autoFocusedRef = useRef<boolean>(false);
  const [entregas, setEntregas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [routePath, setRoutePath] = useState<Array<{ lat: number; lng: number }>>([]);
  const lastRouteSigRef = useRef<string>('');
  const [activeMarker, setActiveMarker] = useState<string | null>(null);
  const [gpsPoints, setGpsPoints] = useState<any[]>([]);
  const [showRealPath, setShowRealPath] = useState(true);
  const [hoveredDelivery, setHoveredDelivery] = useState<string | null>(null);
  const [clickedPolyline, setClickedPolyline] = useState<any | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [preserveViewport, setPreserveViewport] = useState(false);
  const [now, setNow] = useState(Date.now());



  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
    libraries
  });

  const fetchEntregasAndGPS = async (silent = false) => {
    if (!user || !idLote) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const isAdm = user.tipoPessoaAtivo === 'Administrador';
      const result = await buscarEntregasPorLote(user.idEmpresa, isAdm ? '' : user.codigo, idLote);
      setEntregas(result || []);
      
      // Buscar histórico de GPS do motorista isolado por empresa (somente se plano libera GPS ao vivo)
      if (temGpsAoVivo) {
        const points = await buscarPontosGPS(idLote, user.idEmpresa);
        setGpsPoints(points || []);
      } else {
        setGpsPoints([]);
      }
    } catch (err) {
      console.error('Erro ao buscar entregas/GPS:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntregasAndGPS(false);

    // Polling a cada 5 segundos
    const interval = setInterval(() => {
      fetchEntregasAndGPS(true);
    }, 5000);

    return () => clearInterval(interval);
  }, [idLote, user, temGpsAoVivo]);

  useEffect(() => {
    if (!isLoaded || entregas.length === 0) return;

    const e = entregas[0];
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    const latChegada = Number(e.LatitudeLocalChegada) || latSaida;
    const lngChegada = Number(e.LongitudeLocalChegada) || lngSaida;

    if (isNaN(latSaida) || isNaN(lngSaida) || latSaida === 0 || lngSaida === 0) return;

    const coords = entregas.map(ent => {
      const lat = Number(ent.LatitudeEntrega || ent.Latitude);
      const lng = Number(ent.LongitudeEntrega || ent.Longitude);
      return { lat, lng };
    }).filter(c => !isNaN(c.lat) && !isNaN(c.lng) && c.lat !== 0 && c.lng !== 0);

    if (coords.length === 0) return;

    // Deduplica pontos idênticos consecutivos e evita recalcular no polling de 5s se a rota não mudou
    const uniqueCoords = coords.filter((c, i) => {
      if (i === 0) return true;
      return Math.abs(c.lat - coords[i - 1].lat) > 0.0001 || Math.abs(c.lng - coords[i - 1].lng) > 0.0001;
    });

    const routeSig = `${latSaida.toFixed(5)},${lngSaida.toFixed(5)}|${latChegada.toFixed(5)},${lngChegada.toFixed(5)}|${uniqueCoords.map(c => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`).join(';')}`;
    if (routeSig === lastRouteSigRef.current) return;

    let cancelled = false;

    const fetchRoute = async () => {
      const directionsService = new window.google.maps.DirectionsService();
      const CHUNK_SIZE = 23;
      const fullPath: Array<{ lat: number; lng: number }> = [];
      let cursorOrigin = { lat: latSaida, lng: lngSaida };
      const finalDest = { lat: latChegada, lng: lngChegada };

      for (let start = 0; start < uniqueCoords.length; start += CHUNK_SIZE) {
        if (cancelled) return;
        if (start > 0) {
          await new Promise(r => setTimeout(r, 250));
        }

        const slice = uniqueCoords.slice(start, start + CHUNK_SIZE);
        const isLast = start + CHUNK_SIZE >= uniqueCoords.length;
        const destCoord = isLast ? finalDest : slice[slice.length - 1];
        const wpsCoords = isLast ? slice : slice.slice(0, slice.length - 1);

        const wps = wpsCoords.map(c => ({
          location: new window.google.maps.LatLng(c.lat, c.lng),
          stopover: true
        }));

        const chunkPoints = await new Promise<Array<{ lat: number; lng: number }> | null>((resolve) => {
          directionsService.route({
            origin: new window.google.maps.LatLng(cursorOrigin.lat, cursorOrigin.lng),
            destination: new window.google.maps.LatLng(destCoord.lat, destCoord.lng),
            waypoints: wps,
            optimizeWaypoints: false,
            travelMode: window.google.maps.TravelMode.DRIVING
          }, (result, status) => {
            if (status === window.google.maps.DirectionsStatus.OK && result && result.routes && result.routes[0]) {
              const route = result.routes[0];
              const pts: Array<{ lat: number; lng: number }> = [];
              if (route.legs && route.legs.length > 0) {
                for (const leg of route.legs) {
                  for (const step of leg.steps || []) {
                    for (const pt of step.path || []) {
                      pts.push({ lat: pt.lat(), lng: pt.lng() });
                    }
                  }
                }
              }
              if (pts.length === 0 && route.overview_path) {
                for (const pt of route.overview_path) {
                  pts.push({ lat: pt.lat(), lng: pt.lng() });
                }
              }
              resolve(pts);
            } else {
              console.error(`Erro ao traçar rota (bloco ${start}) no Google Maps: ${status}`);
              resolve(null);
            }
          });
        });

        if (chunkPoints && chunkPoints.length > 0) {
          fullPath.push(...chunkPoints);
        } else {
          // Fallback para não deixar o mapa sem traçado caso algum bloco falhe
          fullPath.push(cursorOrigin, ...wpsCoords, destCoord);
        }

        cursorOrigin = slice[slice.length - 1];
      }

      if (!cancelled && fullPath.length > 0) {
        lastRouteSigRef.current = routeSig;
        setRoutePath(fullPath);
      }
    };

    fetchRoute();
    return () => { cancelled = true; };
  }, [isLoaded, entregas]);

  // Ajusta o zoom inicial uma única vez quando o mapa e a rota estiverem prontos
  useEffect(() => {
    if (!map || !isLoaded || routePath.length === 0 || preserveViewport) return;
    const bounds = new window.google.maps.LatLngBounds();
    routePath.forEach(p => bounds.extend(p));
    map.fitBounds(bounds, 40);
    const t = setTimeout(() => setPreserveViewport(true), 800);
    return () => clearTimeout(t);
  }, [map, isLoaded, routePath, preserveViewport]);

  const googleMapsEmbedUrl = () => {
    if (entregas.length === 0) return '';
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

    const e = entregas[0];
    const latSaida = e.LatitudeLocalSaida || e.LATITUDELOCALSAIDA;
    const lngSaida = e.LongitudeLocalSaida || e.LONGITUDELOCALSAIDA;
    const latChegada = e.LatitudeLocalChegada || e.LATITUDELOCALCHEGADA || latSaida;
    const lngChegada = e.LongitudeLocalChegada || e.LONGITUDELOCALCHEGADA || lngSaida;
    
    let pontoSaida = '';
    if (latSaida && lngSaida && Number(latSaida) !== 0 && Number(lngSaida) !== 0) {
      pontoSaida = `${latSaida},${lngSaida}`;
    } else {
      const ruaSaida = e.EnderecoLocalSaida || '';
      const cidadeSaida = e.CidadeLocalSaida || '';
      const ufSaida = e.UFLocalSaida || '';
      pontoSaida = `${ruaSaida}${cidadeSaida ? `, ${cidadeSaida}` : ''}${ufSaida ? ` - ${ufSaida}` : ''}`.trim();
    }

    let pontoChegada = '';
    if (latChegada && lngChegada && Number(latChegada) !== 0 && Number(lngChegada) !== 0) {
      pontoChegada = `${latChegada},${lngChegada}`;
    } else {
      const ruaChegada = e.EnderecoLocalChegada || e.EnderecoLocalSaida || '';
      const cidadeChegada = e.CidadeLocalChegada || e.CidadeLocalSaida || '';
      const ufChegada = e.UFLocalChegada || e.UFLocalSaida || '';
      pontoChegada = `${ruaChegada}${cidadeChegada ? `, ${cidadeChegada}` : ''}${ufChegada ? ` - ${ufChegada}` : ''}`.trim();
    }

    const points = entregas.map(ent => {
      const lat = ent.LatitudeEntrega || ent.Latitude || ent.LATITUDEENTREGA || ent.LATITUDE;
      const lng = ent.LongitudeEntrega || ent.Longitude || ent.LONGITUDEENTREGA || ent.LONGITUDE;
      
      if (lat && lng && Number(lat) !== 0 && Number(lng) !== 0) {
        return `${lat},${lng}`;
      } else {
        const ruaNumero = ent.EnderecoEntrega || ent.ENDERECO || '';
        const bairro = ent.Bairro || ent.BAIRRO || '';
        const cidade = ent.Cidade || ent.CIDADE || '';
        const uf = ent.UFEntrega || ent.UF || '';
        const cep = ent.CEP || ent.Cep || '';
        return `${ruaNumero}${bairro ? `, ${bairro}` : ''}${cidade ? `, ${cidade}` : ''}${uf ? ` - ${uf}` : ''}${cep ? `, ${cep}` : ''}`.trim();
      }
    }).filter(p => p.length > 5);

    if (points.length === 0) return '';

    if (pontoSaida.length > 5) {
      const origin = encodeURIComponent(pontoSaida);
      const destination = encodeURIComponent(pontoChegada || pontoSaida);
      const waypoints = points.map(p => encodeURIComponent(p)).join('|');
      return `https://www.google.com/maps/embed/v1/directions?key=${apiKey}&origin=${origin}&destination=${destination}${waypoints ? `&waypoints=${waypoints}` : ''}`;
    } else {
      const origin = encodeURIComponent(points[0]);
      const destination = encodeURIComponent(points[points.length - 1]);
      const waypoints = points.slice(1, -1).map(p => encodeURIComponent(p)).join('|');
      return `https://www.google.com/maps/embed/v1/directions?key=${apiKey}&origin=${origin}&destination=${destination}${waypoints ? `&waypoints=${waypoints}` : ''}`;
    }
  };

  const getGpsPathsByDelivery = () => {
    const paths: Record<string, { lat: number; lng: number }[][]> = {};
    
    // Agrupar por NumeroPedido
    const byPedido: Record<string, any[]> = {};
    gpsPoints.forEach(pt => {
      const ped = String(pt.NumeroPedido || 'Desconhecido');
      if (!byPedido[ped]) byPedido[ped] = [];
      byPedido[ped].push(pt);
    });

    // Para cada pedido, separar em segmentos se houver salto de localização > ~1km
    Object.entries(byPedido).forEach(([ped, pts]) => {
      paths[ped] = [];
      let currentSegment: { lat: number; lng: number }[] = [];

      pts.forEach(pt => {
        const lat = Number(pt.Latitude);
        const lng = Number(pt.Longitude);
        if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
          if (currentSegment.length > 0) {
            const last = currentSegment[currentSegment.length - 1];
            const dLat = Math.abs(last.lat - lat);
            const dLng = Math.abs(last.lng - lng);
            if (dLat > 0.008 || dLng > 0.008) {
              if (currentSegment.length > 0) {
                paths[ped].push(currentSegment);
              }
              currentSegment = [];
            }
          }
          currentSegment.push({ lat, lng });
        }
      });

      if (currentSegment.length > 0) {
        paths[ped].push(currentSegment);
      }
    });

    return paths;
  };

  const getDeliveryColor = (pedido: string) => {
    const idx = entregas.findIndex(ent => String(ent.NumeroPedido || ent.NUMEROPEDIDO) === String(pedido));
    if (idx === -1) return '#8c2cf5'; // padrão roxo
    const colors = [
      '#10b981', // Emerald
      '#3b82f6', // Blue
      '#f59e0b', // Amber
      '#ef4444', // Red
      '#8b5cf6', // Violet
      '#06b6d4', // Cyan
      '#ec4899', // Pink
      '#14b8a6'  // Teal
    ];
    return colors[idx % colors.length];
  };

  const parseGpsDate = (dateVal: any) => {
    if (!dateVal) return 0;
    if (typeof dateVal === 'number') return dateVal;
    let str = String(dateVal).trim();
    if (str.includes(' ') && !str.includes('T')) str = str.replace(' ', 'T');
    // Não forçar 'Z' em timestamps ISO locais (SQL GETDATE() sem offset) para evitar deslocamento de 180min (UTC-3)
    const t = new Date(str).getTime();
    return isNaN(t) ? 0 : t;
  };

  const getDriverCurrentLocation = () => {
    if (gpsPoints.length === 0) return null;

    const sortedPoints = [...gpsPoints].sort((a, b) => {
      const idA = Number(a.ID || a.id || 0);
      const idB = Number(b.ID || b.id || 0);
      if (idA > 0 && idB > 0) return idA - idB;

      const t1 = parseGpsDate(a.DataRegistroISO || a.DataRegistro || a.dataRegistro);
      const t2 = parseGpsDate(b.DataRegistroISO || b.DataRegistro || b.dataRegistro);
      return t1 - t2;
    });

    // Se houver uma entrega em transporte/ativa, buscar a localização mais recente desse pedido específico
    const inTransit = entregas.find(ent =>
      isStatusEmTransporte(ent.StatusEntrega || ent.STATUSENTREGA || ent.situacaoentrega)
    );

    if (inTransit) {
      const numPedActive = String(inTransit.NumeroPedido || inTransit.NUMEROPEDIDO || '');
      const matchForActive = [...sortedPoints].reverse().find(pt => String(pt.NumeroPedido) === numPedActive);
      if (matchForActive) return matchForActive;
    }

    return sortedPoints[sortedPoints.length - 1];
  };

  const driverLocation = getDriverCurrentLocation();

  const formatGpsTime = (dateStr: string) => {
    if (!dateStr) return 'N/A';
    try {
      let str = String(dateStr).trim();
      if (str.includes(' ') && !str.includes('T')) {
        str = str.replace(' ', 'T');
      }
      const date = new Date(str);
      if (isNaN(date.getTime())) return 'N/A';
      
      const timeStr = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const elapsedMs = now - date.getTime();
      const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000));
      
      let relativeStr = '';
      if (elapsedSec < 60) {
        relativeStr = elapsedSec <= 3 ? 'agora mesmo' : `há ${elapsedSec}s`;
      } else {
        const elapsedMin = Math.floor(elapsedSec / 60);
        relativeStr = `há ${elapsedMin}min`;
      }
      
      return `${timeStr} (${relativeStr})`;
    } catch (e) {
      return 'N/A';
    }
  };

  const getActiveDelivery = () => {
    const inTransit = entregas.find(ent =>
      isStatusEmTransporte(ent.StatusEntrega || ent.STATUSENTREGA || ent.situacaoentrega)
    );
    if (inTransit) return inTransit;

    if (driverLocation) {
      const match = entregas.find(ent => String(ent.NumeroPedido || ent.NUMEROPEDIDO) === String(driverLocation.NumeroPedido));
      if (match) return match;
    }

    return entregas.find(ent => {
      const status = (ent.StatusEntrega || ent.STATUSENTREGA || ent.situacaoentrega || '').toLowerCase();
      return status.includes('pendente');
    });
  };

  const activeDelivery = getActiveDelivery();

  const truckSvgPath = 'M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm12 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm2-5.5h-3V9h3v4z';

  const getDriverIcon = () => {
    if (!window.google) return undefined;
    return {
      path: truckSvgPath,
      fillColor: '#10b981',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 1.5,
      scale: 1.4,
      anchor: new window.google.maps.Point(12, 12)
    };
  };

  const focusOnDriver = () => {
    if (map && driverLocation) {
      map.panTo({ lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) });
      map.setZoom(16);
      setPreserveViewport(true);
    }
  };

  // Se a página foi aberta via botão "Ver ao vivo" (?focarMotorista=true), foca automaticamente no motorista assim que o GPS carregar
  useEffect(() => {
    if (!autoFocarMotorista || autoFocusedRef.current || !map || !driverLocation) return;
    const lat = Number(driverLocation.Latitude);
    const lng = Number(driverLocation.Longitude);
    if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
      autoFocusedRef.current = true;
      setPreserveViewport(true);
      map.panTo({ lat, lng });
      map.setZoom(16);
    }
  }, [autoFocarMotorista, map, driverLocation]);

  const handleRecenterRoute = () => {
    if (!map || entregas.length === 0) return;
    const bounds = new window.google.maps.LatLngBounds();
    
    const e = entregas[0];
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    if (!isNaN(latSaida) && !isNaN(lngSaida) && latSaida !== 0 && lngSaida !== 0) {
      bounds.extend(new window.google.maps.LatLng(latSaida, lngSaida));
    }
    
    entregas.forEach(ent => {
      const lat = Number(ent.LatitudeEntrega || ent.Latitude);
      const lng = Number(ent.LongitudeEntrega || ent.Longitude);
      if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
        bounds.extend(new window.google.maps.LatLng(lat, lng));
      }
    });

    if (driverLocation) {
      const lat = Number(driverLocation.Latitude);
      const lng = Number(driverLocation.Longitude);
      if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
        bounds.extend(new window.google.maps.LatLng(lat, lng));
      }
    }
    
    map.fitBounds(bounds);
  };

  const e_first = entregas[0] || {};
  const nomeMotorista = e_first.NomeMotorista || e_first.Nome || e_first.NOMEMOTORISTA || `Motorista #${e_first.CodigoMotorista || ''}`;

  const renderGoogleMap = (height: string) => {
    if (loadError) return <div>Erro ao carregar o mapa. Verifique a chave de API.</div>;
    if (!isLoaded) return <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Loader2 className="animate-spin" size={40} color="#8c2cf5" /></div>;

    const e = entregas[0] || {};
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    const latChegada = Number(e.LatitudeLocalChegada) || latSaida;
    const lngChegada = Number(e.LongitudeLocalChegada) || lngSaida;

    const hasSaida = !isNaN(latSaida) && !isNaN(lngSaida) && latSaida !== 0 && lngSaida !== 0;
    const hasChegada = !isNaN(latChegada) && !isNaN(lngChegada) && latChegada !== 0 && lngChegada !== 0;
    const isSameStartEnd = latSaida === latChegada && lngSaida === lngChegada;

    const center = hasSaida ? { lat: latSaida, lng: lngSaida } : { lat: -23.5505, lng: -46.6333 };

    const getCircleIcon = (color: string) => {
      if (!window.google) return undefined;
      return {
        path: window.google.maps.SymbolPath.CIRCLE,
        fillColor: color,
        fillOpacity: 1,
        strokeColor: 'white',
        strokeWeight: 2,
        scale: 12,
        labelOrigin: new window.google.maps.Point(0, 0)
      };
    };

    return (
      <div style={{ height: height, width: '100%', position: 'relative', zIndex: 1 }}>
        <GoogleMap
          mapContainerStyle={{ width: '100%', height: '100%' }}
          center={preserveViewport ? undefined : center}
          zoom={preserveViewport ? undefined : 13}
          onLoad={(map) => {
            setMap(map);
          }}
          options={{
            disableDefaultUI: false,
            zoomControl: true,
            mapTypeControl: false,
            streetViewControl: false,
          }}
        >
          {routePath.length > 1 && (
            <PolylineF
              path={routePath}
              options={{
                strokeColor: '#8c2cf5',
                strokeWeight: 5,
                strokeOpacity: 0.85,
                zIndex: 2,
              }}
            />
          )}

          {hasSaida && (
            <MarkerF 
              position={{ lat: latSaida, lng: lngSaida }} 
              icon={getCircleIcon('#2a9d8f')} 
              label={{ text: isSameStartEnd ? 'S/V' : 'S', color: 'white', fontSize: '11px', fontWeight: 'bold' }}
              onClick={() => setActiveMarker('start')}
            >
              {activeMarker === 'start' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', color: '#333' }}>
                    <strong>{isSameStartEnd ? 'Saída e Volta' : 'Saída'}: {e.LocalSaida || 'Base Central'}</strong><br />
                    {e.EnderecoLocalSaida}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}

          {hasChegada && !isSameStartEnd && (
            <MarkerF 
              position={{ lat: latChegada, lng: lngChegada }} 
              icon={getCircleIcon('#2a9d8f')} 
              label={{ text: 'V', color: 'white', fontSize: '11px', fontWeight: 'bold' }}
              onClick={() => setActiveMarker('end')}
            >
              {activeMarker === 'end' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', color: '#333' }}>
                    <strong>Volta: {e.LocalChegada || 'Base Central'}</strong><br />
                    {e.EnderecoLocalChegada}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}

          {entregas.map((ent, idx) => {
            const lat = Number(ent.LatitudeEntrega || ent.Latitude);
            const lng = Number(ent.LongitudeEntrega || ent.Longitude);
            if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;

            return (
              <MarkerF 
                key={idx}
                position={{ lat, lng }} 
                icon={getCircleIcon('#8c2cf5')} 
                label={{ text: String(idx + 1), color: 'white', fontSize: '11px', fontWeight: 'bold' }}
                onClick={() => setActiveMarker(`ent-${idx}`)}
              >
                {activeMarker === `ent-${idx}` && (
                  <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                    <div style={{ fontSize: '12px', color: '#333' }}>
                      <strong>Parada {idx + 1}: {ent.NomeCliente || 'Cliente'}</strong><br />
                      Doc/Pedido: {ent.NumeroPedido || 'N/A'}<br />
                      Endereço: {ent.EnderecoEntrega || 'Não informado'}
                    </div>
                  </InfoWindowF>
                )}
              </MarkerF>
            );
          })}

          {/* Renderizar trajeto do GPS real realizado pelo motorista */}
          {showRealPath && Object.entries(getGpsPathsByDelivery()).map(([pedido, segments]) => {
            const color = getDeliveryColor(pedido);
            const isHovered = hoveredDelivery === pedido;
            return segments.map((path, segIdx) => (
              <PolylineF
                key={`${pedido}-${segIdx}`}
                path={path}
                onClick={(e) => {
                  setClickedPolyline({
                    pedido,
                    lat: e.latLng?.lat() || path[path.length - 1].lat,
                    lng: e.latLng?.lng() || path[path.length - 1].lng
                  });
                }}
                options={{
                  strokeColor: color,
                  strokeOpacity: isHovered ? 1.0 : (hoveredDelivery ? 0.35 : 0.85),
                  strokeWeight: isHovered ? 8 : 5,
                  icons: window.google ? [{
                    icon: {
                      path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                      scale: isHovered ? 4.5 : 3.5,
                      fillColor: color,
                      fillOpacity: 1,
                      strokeColor: '#ffffff',
                      strokeWeight: 1.5,
                    },
                    offset: '50px',
                    repeat: '100px'
                  }] : undefined
                }}
              />
            ));
          })}

          {/* Linha dinâmica conectando o motorista à entrega ativa (Estilo Uber/iFood) */}
          {driverLocation && activeDelivery && (
            (() => {
              const destLat = Number(activeDelivery.LatitudeEntrega || activeDelivery.Latitude || activeDelivery.LATITUDEENTREGA || activeDelivery.LATITUDE);
              const destLng = Number(activeDelivery.LongitudeEntrega || activeDelivery.Longitude || activeDelivery.LONGITUDEENTREGA || activeDelivery.LONGITUDE);
              if (isNaN(destLat) || isNaN(destLng) || destLat === 0 || destLng === 0) return null;
              
              return (
                <PolylineF
                  path={[
                    { lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) },
                    { lat: destLat, lng: destLng }
                  ]}
                  options={{
                    strokeColor: '#3b82f6',
                    strokeOpacity: 0,
                    icons: [{
                      icon: {
                        path: 'M 0,-1 0,1',
                        strokeOpacity: 0.8,
                        scale: 3,
                        strokeColor: '#3b82f6',
                        strokeWeight: 3
                      },
                      offset: '0',
                      repeat: '15px'
                    }]
                  }}
                />
              );
            })()
          )}

          {/* Marcador do Motorista em Tempo Real */}
          {driverLocation && (
            <MarkerF
              position={{ lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) }}
              icon={getDriverIcon()}
              onClick={() => setActiveMarker('driver')}
            >
              {activeMarker === 'driver' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', padding: '4px', maxWidth: '240px', color: '#333' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', display: 'inline-block' }}></span>
                      <strong style={{ color: '#10b981' }}>Motorista Online (GPS)</strong>
                    </div>
                    <strong>Motorista:</strong> {nomeMotorista}<br />
                    <strong>Último sinal:</strong> {formatGpsTime(driverLocation.DataRegistro || driverLocation.dataRegistro)}<br />
                    {activeDelivery ? (
                      <>
                        <strong>Indo para:</strong> {activeDelivery.NomeCliente}<br />
                        <strong>Pedido:</strong> {activeDelivery.NumeroPedido}<br />
                        <strong>Endereço:</strong> {activeDelivery.EnderecoEntrega}
                      </>
                    ) : (
                      <span>Em trânsito</span>
                    )}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}

          {/* Tooltip ao clicar no trajeto */}
          {clickedPolyline && (
            <InfoWindowF
              position={{ lat: clickedPolyline.lat, lng: clickedPolyline.lng }}
              onCloseClick={() => setClickedPolyline(null)}
            >
              <div style={{ fontSize: '12px', padding: '4px', maxWidth: '220px', color: '#333' }}>
                <strong style={{ color: '#8c2cf5' }}>Trajeto de Entrega Realizado</strong><br />
                {(() => {
                  const match = entregas.find(ent => String(ent.NumeroPedido || ent.NUMEROPEDIDO) === String(clickedPolyline.pedido));
                  if (!match) return `Pedido: ${clickedPolyline.pedido}`;
                  return (
                    <>
                      <strong>Cliente:</strong> {match.NomeCliente}<br />
                      <strong>Pedido:</strong> {match.NumeroPedido}<br />
                      <strong>Status atual:</strong> {match.StatusEntrega}
                    </>
                  );
                })()}
              </div>
            </InfoWindowF>
          )}
        </GoogleMap>

        {/* Botão de Centralizar Rota flutuante */}
        <button 
          onClick={handleRecenterRoute}
          style={{
            position: 'absolute',
            bottom: '16px',
            left: '16px',
            background: 'rgba(255, 255, 255, 0.9)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(226, 232, 240, 0.8)',
            borderRadius: '10px',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#0f172a',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            zIndex: 10,
          }}
        >
          <MapIcon size={16} color="#8c2cf5" /> Centralizar Rota
        </button>

        {/* Card Flutuante de Rastreamento em Tempo Real */}
        {driverLocation && (
          <div style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            background: 'rgba(255, 255, 255, 0.9)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(226, 232, 240, 0.8)',
            boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
            borderRadius: '12px',
            padding: '16px',
            width: '320px',
            zIndex: 10,
            fontFamily: 'sans-serif'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="live-pulse" style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: '#10b981',
                  boxShadow: '0 0 0 0 rgba(16, 185, 129, 0.7)'
                }}></span>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Rastreamento ao Vivo</span>
              </div>
              <button 
                onClick={focusOnDriver}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: '#0f172a',
                  cursor: 'pointer',
                  transition: 'background 0.2s'
                }}
              >
                Focar Motorista
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#475569'
              }}>
                <Truck size={18} />
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: '#1e293b' }}>{nomeMotorista}</p>
                <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#10b981', fontWeight: 600 }}>
                  Sinal: {formatGpsTime(driverLocation.DataRegistro || driverLocation.dataRegistro)}
                </p>
                {activeDelivery ? (
                  <>
                    <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                      Indo para: <strong style={{ color: '#0f172a' }}>{activeDelivery.NomeCliente}</strong>
                    </p>
                    <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: '#94a3b8' }}>
                      Parada #{entregas.findIndex(ent => String(ent.NumeroPedido || ent.NUMEROPEDIDO) === String(activeDelivery.NumeroPedido)) + 1} • Pedido: {activeDelivery.NumeroPedido}
                    </p>
                  </>
                ) : (
                  <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#64748b' }}>Em deslocamento...</p>
                )}
              </div>
            </div>
            
            <style>{`
              .live-pulse {
                animation: pulse 2s infinite;
              }
              @keyframes pulse {
                0% {
                  box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7);
                }
                70% {
                  box-shadow: 0 0 0 6px rgba(16, 185, 129, 0);
                }
                100% {
                  box-shadow: 0 0 0 0 rgba(16, 185, 129, 0);
                }
              }
            `}</style>
          </div>
        )}
      </div>
    );
  };

  const isMotorista = user?.tipoPessoaAtivo === 'Motorista';

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '300px', gap: '12px' }}>
        <Loader2 className="animate-spin" size={40} color="#8c2cf5" />
        <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Carregando entregas...</p>
      </div>
    );
  }

  // RENDERIZAÇÃO PARA MOTORISTA (Mobile)
  if (isMotorista) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
        {/* Botão flutuante de Voltar no topo esquerdo */}
        <button 
          onClick={() => navigate(`/entregas?idLote=${idLote}`)} 
          style={{ 
            position: 'absolute',
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            left: '16px',
            background: 'rgba(255, 255, 255, 0.9)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(226, 232, 240, 0.8)',
            borderRadius: '50%', 
            width: '44px',
            height: '44px',
            color: '#0f172a', 
            cursor: 'pointer', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            zIndex: 10
          }}
        >
          <ArrowLeft size={20} />
        </button>

        {/* Botão flutuante para toggle GPS no topo direito */}
        <button 
          onClick={() => setShowRealPath(!showRealPath)}
          style={{ 
            position: 'absolute',
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            right: '16px',
            background: showRealPath ? '#2a9d8f' : 'rgba(255, 255, 255, 0.9)',
            backdropFilter: 'blur(8px)',
            border: showRealPath ? 'none' : '1px solid rgba(226, 232, 240, 0.8)', 
            borderRadius: '20px', 
            padding: '10px 16px', 
            color: showRealPath ? '#fff' : '#0f172a', 
            fontSize: '0.75rem', 
            fontWeight: 700, 
            cursor: 'pointer',
            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            zIndex: 10
          }}
        >
          {showRealPath ? 'Ver GPS' : 'Original'}
        </button>
        
        <div style={{ flex: 1, position: 'relative', width: '100%', height: '100%' }}>
          {renderGoogleMap('100%')}
        </div>
      </div>
    );
  }

  // RENDERIZAÇÃO PARA ADMIN / DESKTOP (altura travada na viewport com scroll só na lista lateral)
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: 'calc(100vh - 115px)',
      minHeight: '540px',
      width: '100%',
      maxWidth: '100%',
      overflow: 'hidden',
      borderRadius: '14px',
      border: '1px solid #e2e8f0',
      background: '#ffffff',
      fontFamily: 'sans-serif',
      boxSizing: 'border-box',
    }}>
      {/* Top Header */}
      <div style={{ padding: '16px 20px', background: '#ffffff', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button onClick={() => navigate(`/entregas?idLote=${idLote}`)} style={{ background: '#f1f5f9', border: 'none', borderRadius: '10px', padding: '8px', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' }}>
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>Painel de Roteamento ao Vivo</h1>
            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
              Lote #{idLote} • {entregas.length} paradas • {entregas.filter(ent => isStatusEntregue(ent.StatusEntrega || ent.STATUSENTREGA)).length}/{entregas.length} concluídas
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => navigate(`/entregas?idLote=${idLote}`)} style={{ background: '#f3f0ff', border: 'none', color: '#8c2cf5', padding: '8px 16px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s' }}>
            <List size={14} /> Ver Lista
          </button>
          <button 
            onClick={() => setShowRealPath(!showRealPath)}
            style={{ 
              background: showRealPath ? '#ecfdf5' : '#f1f5f9', 
              border: '1px solid',
              borderColor: showRealPath ? '#059669' : '#cbd5e1',
              color: showRealPath ? '#059669' : '#475569', 
              padding: '8px 16px', 
              borderRadius: '8px', 
              fontSize: '0.8rem', 
              fontWeight: 700, 
              cursor: 'pointer', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '6px', 
              transition: 'all 0.2s' 
            }}
          >
            <MapIcon size={14} /> {showRealPath ? 'Ocultar Trajeto Real' : 'Exibir Trajeto Real'}
          </button>
        </div>
      </div>

      {/* Aviso amigável quando o plano atual não inclui GPS ao vivo */}
      {!temGpsAoVivo && (
        <div
          style={{
            padding: '10px 20px',
            background: 'rgba(140,44,245,0.08)',
            borderBottom: '1px solid rgba(140,44,245,0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            fontSize: '0.82rem',
            color: '#5b21b6',
          }}
        >
          <span>
            <strong>Rastreamento GPS ao vivo indisponível no plano atual:</strong> o mapa continua exibindo a rota planejada e as paradas. Faça upgrade para o plano <strong>Prata</strong> ou superior para acompanhar o motorista em tempo real.
          </span>
          {user?.tipoPessoaAtivo === 'Administrador' && (
            <button
              onClick={() => navigate('/planos')}
              style={{
                padding: '6px 12px',
                borderRadius: '7px',
                border: 'none',
                background: '#8c2cf5',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              Ver Planos
            </button>
          )}
        </div>
      )}

      {/* Main Content Side-by-Side */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        {/* Left Sidebar: Paradas e Legendas */}
        <div style={{
          width: '330px',
          flexShrink: 0,
          background: '#ffffff',
          borderRight: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
          height: '100%'
        }}>
          <div style={{ padding: '16px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc' }}>
            <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Sequência de Paradas
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#64748b' }}>
              Passe o mouse sobre uma parada para destacar seu trajeto no mapa
            </p>
          </div>

          <div style={{ flex: 1, padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {/* Saída da Base */}
            {entregas.length > 0 && (() => {
              const first = entregas[0];
              return (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: '#2a9d8f',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.75rem',
                    fontWeight: 700
                  }}>S</div>
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                      Saída: {first.LocalSaida || 'Base Central'}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '240px' }}>
                      {first.EnderecoLocalSaida}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Paradas do Lote */}
            {entregas.map((ent, idx) => {
              const pedido = ent.NumeroPedido || ent.NUMEROPEDIDO || '';
              const color = getDeliveryColor(pedido);
              const isHovered = hoveredDelivery === pedido;
              const isDeliveryActive = activeDelivery && String(activeDelivery.NumeroPedido) === String(pedido);
              
              return (
                <div 
                  key={idx}
                  onMouseEnter={() => setHoveredDelivery(pedido)}
                  onMouseLeave={() => setHoveredDelivery(null)}
                  onClick={() => {
                    const lat = Number(ent.LatitudeEntrega || ent.Latitude);
                    const lng = Number(ent.LongitudeEntrega || ent.Longitude);
                    if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
                      map?.panTo({ lat, lng });
                      map?.setZoom(15);
                      setActiveMarker(`ent-${idx}`);
                    }
                  }}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: isHovered ? '#f1f5f9' : (isDeliveryActive ? '#eff6ff' : '#ffffff'),
                    border: `1px solid ${isDeliveryActive ? '#3b82f6' : (isHovered ? '#cbd5e1' : '#e2e8f0')}`,
                    borderLeft: `4px solid ${color}`,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    transition: 'all 0.2s',
                    boxShadow: isHovered ? '0 4px 6px -1px rgba(0, 0, 0, 0.05)' : 'none'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>
                      Parada {idx + 1} • Pedido {pedido}
                    </span>
                    <span style={{
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: 
                        isStatusNaoEntregue(ent.StatusEntrega) ? '#fee2e2' :
                        isStatusEntregue(ent.StatusEntrega) ? '#dcfce7' : 
                        isStatusEmTransporte(ent.StatusEntrega) ? '#dbeafe' : '#fef3c7',
                      color: 
                        isStatusNaoEntregue(ent.StatusEntrega) ? '#b91c1c' :
                        isStatusEntregue(ent.StatusEntrega) ? '#15803d' : 
                        isStatusEmTransporte(ent.StatusEntrega) ? '#1d4ed8' : '#b45309'
                    }}>
                      {isStatusNaoEntregue(ent.StatusEntrega) ? 'Não Entregue' : (ent.StatusEntrega || 'Pendente')}
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 700, color: '#1e293b' }}>
                    {ent.NomeCliente || 'Cliente'}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {ent.EnderecoEntrega}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Map Pane */}
        <div style={{ flex: 1, position: 'relative', height: '100%' }}>
          {renderGoogleMap('100%')}
        </div>
      </div>
    </div>
  );
}
