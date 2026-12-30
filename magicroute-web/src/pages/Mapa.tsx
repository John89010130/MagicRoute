import { useEffect, useState, useRef, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { buscarEntregasPorLote, buscarPontosGPS, buscarPausasLote } from '../services/api';
import { Map as MapIcon, Loader2, List, ArrowLeft, Truck, Pause, Home } from 'lucide-react';
import { GoogleMap, useJsApiLoader, MarkerF, InfoWindowF, PolylineF } from '@react-google-maps/api';
import {
  isStatusEntregue,
  isStatusNaoEntregue,
  isStatusEmTransporte,
  isLoteConcluido,
} from '../utils/statusEntrega';

const libraries: ('places' | 'geometry' | 'drawing' | 'visualization')[] = ['places'];

type MapViewMode = 'ambos' | 'real' | 'planejado';

function haversineKm(p1: { lat: number; lng: number }, p2: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((p2.lat - p1.lat) * Math.PI) / 180;
  const dLng = ((p2.lng - p1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((p1.lat * Math.PI) / 180) *
      Math.cos((p2.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatarHoraPausa(horaFuso?: string | null, isoStr?: string | null, fallback?: any): string {
  if (horaFuso && /^\d{2}:\d{2}$/.test(String(horaFuso).trim())) {
    return String(horaFuso).trim();
  }
  const raw = String(isoStr || fallback || '').trim();
  if (!raw) return '--:--';
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  const isoUtc =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw) && !/Z$|[+-]\d{2}:\d{2}$/.test(raw)
      ? `${raw}Z`
      : raw;
  try {
    const d = new Date(isoUtc);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {}
  return '--:--';
}

function formatarDuracaoPausa(segundos?: number | null, minutos?: number | null): string {
  const sec = Number(segundos);
  if (!isNaN(sec) && sec >= 0 && sec < 60) {
    return `${Math.round(sec)}s`;
  }
  const min = !isNaN(sec) && sec >= 60 ? Math.round(sec / 60) : Math.max(0, Number(minutos || 0));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rem = min % 60;
  return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
}

function getStatusColor(status?: string): string {
  if (isStatusNaoEntregue(status)) return '#dc2626';
  if (isStatusEntregue(status)) return '#16a34a';
  if (isStatusEmTransporte(status)) return '#2563eb';
  return '#64748b';
}

function getStatusLabel(status?: string): string {
  if (isStatusNaoEntregue(status)) return 'Não Entregue';
  if (isStatusEntregue(status)) return 'Entregue';
  if (isStatusEmTransporte(status)) return 'Em Transporte';
  return 'Pendente';
}

function getStatusBadgeColors(status?: string): { bg: string; color: string } {
  if (isStatusNaoEntregue(status)) return { bg: '#fee2e2', color: '#b91c1c' };
  if (isStatusEntregue(status)) return { bg: '#dcfce7', color: '#15803d' };
  if (isStatusEmTransporte(status)) return { bg: '#dbeafe', color: '#1d4ed8' };
  return { bg: '#f1f5f9', color: '#475569' };
}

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
  const [gpsPoints, setGpsPoints] = useState<any[]>([]);
  const [pausas, setPausas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [routePath, setRoutePath] = useState<Array<{ lat: number; lng: number }>>([]);
  const lastRouteSigRef = useRef<string>('');
  const [activeMarker, setActiveMarker] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<MapViewMode>('ambos');
  const [hoveredDelivery, setHoveredDelivery] = useState<string | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [preserveViewport, setPreserveViewport] = useState(false);
  const [now, setNow] = useState(Date.now());

  const loteConcluido = useMemo(() => {
    if (entregas.length === 0) return false;
    return isLoteConcluido(entregas[0]?.SituacaoLote || entregas[0]?.Situacao);
  }, [entregas]);

  useEffect(() => {
    if (loteConcluido) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [loteConcluido]);

  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
    libraries,
  });

  const fetchEntregasAndGPS = async (silent = false) => {
    if (!user || !idLote) {
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const isAdm = user.tipoPessoaAtivo === 'Administrador';
      const [result, points, pausasRes] = await Promise.all([
        buscarEntregasPorLote(user.idEmpresa, isAdm ? '' : user.codigo, idLote),
        temGpsAoVivo ? buscarPontosGPS(idLote, user.idEmpresa).catch(() => []) : Promise.resolve([]),
        buscarPausasLote(idLote).catch(() => []),
      ]);
      setEntregas(Array.isArray(result) ? result : []);
      setGpsPoints(Array.isArray(points) ? points : []);
      setPausas(Array.isArray(pausasRes) ? pausasRes : []);
    } catch (err) {
      console.error('Erro ao buscar entregas/GPS:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntregasAndGPS(false);
  }, [idLote, user, temGpsAoVivo]);

  // Polling de 5s SOMENTE enquanto o lote não estiver concluído
  useEffect(() => {
    if (loteConcluido || !user || !idLote) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchEntregasAndGPS(true);
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [idLote, user, temGpsAoVivo, loteConcluido]);

  // Traçado da Rota Planejada (Directions API em blocos de 23 waypoints)
  useEffect(() => {
    if (!isLoaded || entregas.length === 0) return;

    const e = entregas[0];
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    const latChegada = Number(e.LatitudeLocalChegada) || latSaida;
    const lngChegada = Number(e.LongitudeLocalChegada) || lngSaida;

    if (isNaN(latSaida) || isNaN(lngSaida) || latSaida === 0 || lngSaida === 0) return;

    const coords = entregas
      .map((ent) => ({
        lat: Number(ent.LatitudeEntrega || ent.Latitude),
        lng: Number(ent.LongitudeEntrega || ent.Longitude),
      }))
      .filter((c) => !isNaN(c.lat) && !isNaN(c.lng) && c.lat !== 0 && c.lng !== 0);

    if (coords.length === 0) return;

    const uniqueCoords = coords.filter((c, i) => {
      if (i === 0) return true;
      return Math.abs(c.lat - coords[i - 1].lat) > 0.0001 || Math.abs(c.lng - coords[i - 1].lng) > 0.0001;
    });

    const routeSig = `${latSaida.toFixed(5)},${lngSaida.toFixed(5)}|${latChegada.toFixed(5)},${lngChegada.toFixed(5)}|${uniqueCoords.map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`).join(';')}`;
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
          await new Promise((r) => setTimeout(r, 250));
        }

        const slice = uniqueCoords.slice(start, start + CHUNK_SIZE);
        const isLast = start + CHUNK_SIZE >= uniqueCoords.length;
        const destCoord = isLast ? finalDest : slice[slice.length - 1];
        const wpsCoords = isLast ? slice : slice.slice(0, slice.length - 1);

        const wps = wpsCoords.map((c) => ({
          location: new window.google.maps.LatLng(c.lat, c.lng),
          stopover: true,
        }));

        const chunkPoints = await new Promise<Array<{ lat: number; lng: number }> | null>((resolve) => {
          directionsService.route(
            {
              origin: new window.google.maps.LatLng(cursorOrigin.lat, cursorOrigin.lng),
              destination: new window.google.maps.LatLng(destCoord.lat, destCoord.lng),
              waypoints: wps,
              optimizeWaypoints: false,
              travelMode: window.google.maps.TravelMode.DRIVING,
            },
            (result, status) => {
              if (status === window.google.maps.DirectionsStatus.OK && result?.routes?.[0]) {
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
                resolve(null);
              }
            }
          );
        });

        if (chunkPoints && chunkPoints.length > 0) {
          fullPath.push(...chunkPoints);
        } else {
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
    return () => {
      cancelled = true;
    };
  }, [isLoaded, entregas]);

  // Ajusta o zoom inicial uma única vez quando o mapa e a rota estiverem prontos
  useEffect(() => {
    if (!map || !isLoaded || routePath.length === 0 || preserveViewport) return;
    const bounds = new window.google.maps.LatLngBounds();
    routePath.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 48);
    const t = setTimeout(() => setPreserveViewport(true), 800);
    return () => clearTimeout(t);
  }, [map, isLoaded, routePath, preserveViewport]);

  const parseGpsDate = (dateVal: any) => {
    if (!dateVal) return 0;
    if (typeof dateVal === 'number') return dateVal;
    let str = String(dateVal).trim();
    if (str.includes(' ') && !str.includes('T')) str = str.replace(' ', 'T');
    const t = new Date(str).getTime();
    return isNaN(t) ? 0 : t;
  };

  // Pontos GPS ordenados cronologicamente (ID crescente, fallback timestamp)
  const sortedGpsPoints = useMemo(() => {
    return [...gpsPoints]
      .filter((pt) => {
        const lat = Number(pt.Latitude);
        const lng = Number(pt.Longitude);
        return !isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0;
      })
      .sort((a, b) => {
        const idA = Number(a.ID || a.id || 0);
        const idB = Number(b.ID || b.id || 0);
        if (idA > 0 && idB > 0) return idA - idB;
        const t1 = parseGpsDate(a.DataRegistroISO || a.DataRegistro || a.dataRegistro);
        const t2 = parseGpsDate(b.DataRegistroISO || b.DataRegistro || b.dataRegistro);
        return t1 - t2;
      });
  }, [gpsPoints]);

  // Trajeto Real Contínuo (1 fluxo principal azul-petróleo + trecho final RETORNO diferenciado)
  // + segmentos individuais por pedido para destaque suave no hover da sidebar
  const { mainRealSegments, retornoRealSegments, highlightSegment, kmRealGps } = useMemo(() => {
    const mainSegs: Array<Array<{ lat: number; lng: number }>> = [];
    const retSegs: Array<Array<{ lat: number; lng: number }>> = [];
    const byPedidoPts: Record<string, Array<{ lat: number; lng: number }>> = {};

    let curMain: Array<{ lat: number; lng: number }> = [];
    let curRet: Array<{ lat: number; lng: number }> = [];
    let lastMainPt: { lat: number; lng: number } | null = null;
    let totalKm = 0;
    let prevValid: { lat: number; lng: number } | null = null;

    for (const pt of sortedGpsPoints) {
      const coord = { lat: Number(pt.Latitude), lng: Number(pt.Longitude) };
      const ped = String(pt.NumeroPedido || '').trim();
      const isRetorno = ped.toUpperCase() === 'RETORNO';

      if (prevValid) {
        const d = haversineKm(prevValid, coord);
        if (d < 5) totalKm += d;
      }
      prevValid = coord;

      if (!byPedidoPts[ped]) byPedidoPts[ped] = [];
      byPedidoPts[ped].push(coord);

      if (isRetorno) {
        if (curRet.length === 0 && lastMainPt && haversineKm(lastMainPt, coord) < 5) {
          curRet.push(lastMainPt);
        }
        if (curRet.length > 0 && haversineKm(curRet[curRet.length - 1], coord) > 5) {
          if (curRet.length > 1) retSegs.push(curRet);
          curRet = [];
        }
        curRet.push(coord);
      } else {
        if (curMain.length > 0 && haversineKm(curMain[curMain.length - 1], coord) > 5) {
          if (curMain.length > 1) mainSegs.push(curMain);
          curMain = [];
        }
        curMain.push(coord);
        lastMainPt = coord;
      }
    }

    if (curMain.length > 1) mainSegs.push(curMain);
    if (curRet.length > 1) retSegs.push(curRet);

    const hl = hoveredDelivery ? byPedidoPts[String(hoveredDelivery).trim()] || [] : [];

    return {
      mainRealSegments: mainSegs,
      retornoRealSegments: retSegs,
      highlightSegment: hl,
      kmRealGps: totalKm,
    };
  }, [sortedGpsPoints, hoveredDelivery]);

  const kmPrevisto = useMemo(() => {
    return entregas.reduce((acc, ent) => acc + Number(ent.DistanciaPrevista || 0), 0);
  }, [entregas]);

  const qtdEntregues = useMemo(
    () => entregas.filter((ent) => isStatusEntregue(ent.StatusEntrega || ent.STATUSENTREGA)).length,
    [entregas]
  );
  const qtdNaoEntregues = useMemo(
    () => entregas.filter((ent) => isStatusNaoEntregue(ent.StatusEntrega || ent.STATUSENTREGA)).length,
    [entregas]
  );

  const driverLocation = useMemo(() => {
    if (loteConcluido || sortedGpsPoints.length === 0) return null;
    const inTransit = entregas.find((ent) =>
      isStatusEmTransporte(ent.StatusEntrega || ent.STATUSENTREGA || ent.situacaoentrega)
    );
    if (inTransit) {
      const numPedActive = String(inTransit.NumeroPedido || inTransit.NUMEROPEDIDO || '');
      const matchForActive = [...sortedGpsPoints].reverse().find((pt) => String(pt.NumeroPedido) === numPedActive);
      if (matchForActive) return matchForActive;
    }
    return sortedGpsPoints[sortedGpsPoints.length - 1];
  }, [loteConcluido, sortedGpsPoints, entregas]);

  const activeDelivery = useMemo(() => {
    if (loteConcluido) return null;
    const inTransit = entregas.find((ent) =>
      isStatusEmTransporte(ent.StatusEntrega || ent.STATUSENTREGA || ent.situacaoentrega)
    );
    if (inTransit) return inTransit;
    if (driverLocation) {
      const match = entregas.find(
        (ent) => String(ent.NumeroPedido || ent.NUMEROPEDIDO) === String(driverLocation.NumeroPedido)
      );
      if (match) return match;
    }
    return null;
  }, [loteConcluido, entregas, driverLocation]);

  const formatGpsTime = (dateStr: string) => {
    if (!dateStr) return 'N/A';
    try {
      let str = String(dateStr).trim();
      if (str.includes(' ') && !str.includes('T')) str = str.replace(' ', 'T');
      const isoUtc =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str) && !/Z$|[+-]\d{2}:\d{2}$/.test(str)
          ? `${str}Z`
          : str;
      const date = new Date(isoUtc);
      if (isNaN(date.getTime())) return 'N/A';
      const timeStr = date.toLocaleTimeString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const elapsedSec = Math.max(0, Math.floor((now - date.getTime()) / 1000));
      const relativeStr =
        elapsedSec < 60
          ? elapsedSec <= 3
            ? 'agora'
            : `há ${elapsedSec}s`
          : `há ${Math.floor(elapsedSec / 60)}min`;
      return `${timeStr} (${relativeStr})`;
    } catch {
      return 'N/A';
    }
  };

  const truckSvgPath =
    'M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm12 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm2-5.5h-3V9h3v4z';

  const getDriverIcon = () => {
    if (!window.google) return undefined;
    return {
      path: truckSvgPath,
      fillColor: '#10b981',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 1.5,
      scale: 1.35,
      anchor: new window.google.maps.Point(12, 12),
    };
  };

  const focusOnDriver = () => {
    if (map && driverLocation) {
      map.panTo({ lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) });
      map.setZoom(16);
      setPreserveViewport(true);
    }
  };

  useEffect(() => {
    if (loteConcluido || !autoFocarMotorista || autoFocusedRef.current || !map || !driverLocation) return;
    const lat = Number(driverLocation.Latitude);
    const lng = Number(driverLocation.Longitude);
    if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
      autoFocusedRef.current = true;
      setPreserveViewport(true);
      map.panTo({ lat, lng });
      map.setZoom(16);
    }
  }, [loteConcluido, autoFocarMotorista, map, driverLocation]);

  const handleRecenterRoute = () => {
    if (!map || entregas.length === 0) return;
    const bounds = new window.google.maps.LatLngBounds();

    const e = entregas[0];
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    if (!isNaN(latSaida) && !isNaN(lngSaida) && latSaida !== 0 && lngSaida !== 0) {
      bounds.extend(new window.google.maps.LatLng(latSaida, lngSaida));
    }

    entregas.forEach((ent) => {
      const lat = Number(ent.LatitudeEntrega || ent.Latitude);
      const lng = Number(ent.LongitudeEntrega || ent.Longitude);
      if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
        bounds.extend(new window.google.maps.LatLng(lat, lng));
      }
    });

    pausas.forEach((p) => {
      const lat = Number(p.Latitude);
      const lng = Number(p.Longitude);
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

    map.fitBounds(bounds, 48);
  };

  const eFirst = entregas[0] || {};
  const nomeMotorista =
    eFirst.NomeMotorista || eFirst.Nome || eFirst.NOMEMOTORISTA || `Motorista #${eFirst.CodigoMotorista || ''}`;

  const showPlanned = viewMode === 'ambos' || viewMode === 'planejado';
  const showReal = viewMode === 'ambos' || viewMode === 'real';

  const renderSegmentedControl = (compact = false) => {
    const options: Array<{ key: MapViewMode; label: string }> = [
      { key: 'ambos', label: 'Ambos' },
      { key: 'real', label: 'Trajeto Real' },
      { key: 'planejado', label: 'Planejado' },
    ];
    return (
      <div
        style={{
          display: 'inline-flex',
          background: '#f1f5f9',
          padding: '3px',
          borderRadius: '9px',
          border: '1px solid #e2e8f0',
          gap: '2px',
        }}
      >
        {options.map((opt) => {
          const active = viewMode === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setViewMode(opt.key)}
              style={{
                border: 'none',
                borderRadius: '7px',
                padding: compact ? '6px 9px' : '6px 12px',
                fontSize: compact ? '0.72rem' : '0.78rem',
                fontWeight: active ? 700 : 600,
                background: active ? '#ffffff' : 'transparent',
                color: active ? '#0f172a' : '#64748b',
                boxShadow: active ? '0 1px 3px rgba(15, 23, 42, 0.1)' : 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  const renderGoogleMap = (height: string) => {
    if (loadError) return <div style={{ padding: '24px', color: '#dc2626' }}>Erro ao carregar o mapa. Verifique a chave de API.</div>;
    if (!isLoaded) {
      return (
        <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Loader2 className="animate-spin" size={36} color="#8c2cf5" />
        </div>
      );
    }

    const e = entregas[0] || {};
    const latSaida = Number(e.LatitudeLocalSaida);
    const lngSaida = Number(e.LongitudeLocalSaida);
    const latChegada = Number(e.LatitudeLocalChegada) || latSaida;
    const lngChegada = Number(e.LongitudeLocalChegada) || lngSaida;

    const hasSaida = !isNaN(latSaida) && !isNaN(lngSaida) && latSaida !== 0 && lngSaida !== 0;
    const hasChegada = !isNaN(latChegada) && !isNaN(lngChegada) && latChegada !== 0 && lngChegada !== 0;
    const isSameStartEnd = hasSaida && hasChegada && Math.abs(latSaida - latChegada) < 0.0001 && Math.abs(lngSaida - lngChegada) < 0.0001;

    const center = hasSaida ? { lat: latSaida, lng: lngSaida } : { lat: -23.5505, lng: -46.6333 };

    const getCircleIcon = (color: string, scale = 12) => {
      if (!window.google) return undefined;
      return {
        path: window.google.maps.SymbolPath.CIRCLE,
        fillColor: color,
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2,
        scale,
        labelOrigin: new window.google.maps.Point(0, 0),
      };
    };

    return (
      <div style={{ height, width: '100%', position: 'relative', zIndex: 1 }}>
        <GoogleMap
          mapContainerStyle={{ width: '100%', height: '100%' }}
          center={preserveViewport ? undefined : center}
          zoom={preserveViewport ? undefined : 13}
          onLoad={(m) => setMap(m)}
          options={{
            disableDefaultUI: false,
            zoomControl: true,
            mapTypeControl: false,
            streetViewControl: false,
          }}
        >
          {/* Camada 1: Rota Planejada (tracejado discreto de referência) */}
          {showPlanned && routePath.length > 1 && (
            <PolylineF
              path={routePath}
              options={{
                strokeColor: '#7c3aed',
                strokeOpacity: 0,
                strokeWeight: 3,
                zIndex: 2,
                icons: [
                  {
                    icon: {
                      path: 'M 0,-1 0,1',
                      strokeOpacity: viewMode === 'planejado' ? 0.78 : 0.45,
                      strokeColor: '#7c3aed',
                      strokeWeight: 3,
                      scale: 3,
                    },
                    offset: '0',
                    repeat: '16px',
                  },
                ],
              }}
            />
          )}

          {/* Camada 2A: Trajeto Real Contínuo (Entregas) em azul-petróleo nítido #0284c7 */}
          {showReal &&
            mainRealSegments.map((seg, idx) => (
              <PolylineF
                key={`real-main-${idx}`}
                path={seg}
                options={{
                  strokeColor: '#0284c7',
                  strokeOpacity: hoveredDelivery ? 0.4 : 0.95,
                  strokeWeight: 4,
                  zIndex: 4,
                  icons: window.google
                    ? [
                        {
                          icon: {
                            path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                            scale: 2.8,
                            fillColor: '#0284c7',
                            fillOpacity: hoveredDelivery ? 0.45 : 0.95,
                            strokeColor: '#ffffff',
                            strokeWeight: 1,
                          },
                          offset: '80px',
                          repeat: '160px',
                        },
                      ]
                    : undefined,
                }}
              />
            ))}

          {/* Camada 2B: Trecho de Retorno à Base em ardósia discreto #334155 */}
          {showReal &&
            retornoRealSegments.map((seg, idx) => (
              <PolylineF
                key={`real-ret-${idx}`}
                path={seg}
                options={{
                  strokeColor: '#334155',
                  strokeOpacity: hoveredDelivery ? 0.35 : 0.85,
                  strokeWeight: 3,
                  zIndex: 3,
                  icons: window.google
                    ? [
                        {
                          icon: {
                            path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                            scale: 2.4,
                            fillColor: '#334155',
                            fillOpacity: 0.9,
                            strokeColor: '#ffffff',
                            strokeWeight: 1,
                          },
                          offset: '90px',
                          repeat: '180px',
                        },
                      ]
                    : undefined,
                }}
              />
            ))}

          {/* Destaque suave ao passar o mouse sobre uma parada na sidebar */}
          {showReal && highlightSegment.length > 1 && (
            <PolylineF
              path={highlightSegment}
              options={{
                strokeColor: '#0369a1',
                strokeOpacity: 1,
                strokeWeight: 6,
                zIndex: 6,
              }}
            />
          )}

          {/* Marcador Base Saída (ou Saída/Volta) */}
          {hasSaida && (
            <MarkerF
              position={{ lat: latSaida, lng: lngSaida }}
              icon={getCircleIcon('#0d9488', 13)}
              label={{ text: isSameStartEnd ? 'S/V' : 'S', color: '#ffffff', fontSize: '10px', fontWeight: 'bold' }}
              zIndex={8}
              onClick={() => setActiveMarker('start')}
            >
              {activeMarker === 'start' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', color: '#1e293b', maxWidth: '240px', lineHeight: 1.45 }}>
                    <strong style={{ color: '#0d9488' }}>
                      {isSameStartEnd ? 'Base (Saída e Volta)' : 'Base de Saída'}
                    </strong>
                    <div style={{ fontWeight: 700, marginTop: '2px' }}>{e.LocalSaida || 'Base Central'}</div>
                    {e.EnderecoLocalSaida && <div style={{ color: '#475569' }}>{e.EnderecoLocalSaida}</div>}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}

          {/* Marcador Base Volta (quando diferente da saída) */}
          {hasChegada && !isSameStartEnd && (
            <MarkerF
              position={{ lat: latChegada, lng: lngChegada }}
              icon={getCircleIcon('#0d9488', 13)}
              label={{ text: 'V', color: '#ffffff', fontSize: '10px', fontWeight: 'bold' }}
              zIndex={8}
              onClick={() => setActiveMarker('end')}
            >
              {activeMarker === 'end' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', color: '#1e293b', maxWidth: '240px', lineHeight: 1.45 }}>
                    <strong style={{ color: '#0d9488' }}>Base de Retorno</strong>
                    <div style={{ fontWeight: 700, marginTop: '2px' }}>{e.LocalChegada || 'Base Central'}</div>
                    {e.EnderecoLocalChegada && <div style={{ color: '#475569' }}>{e.EnderecoLocalChegada}</div>}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}

          {/* Marcadores das Paradas coloridos por Status Real */}
          {entregas.map((ent, idx) => {
            const lat = Number(ent.LatitudeEntrega || ent.Latitude);
            const lng = Number(ent.LongitudeEntrega || ent.Longitude);
            if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;

            const rawStatus = ent.StatusEntrega || ent.STATUSENTREGA;
            const pinColor = getStatusColor(rawStatus);
            const statusLbl = getStatusLabel(rawStatus);
            const badgeStyle = getStatusBadgeColors(rawStatus);
            const isNaoEnt = isStatusNaoEntregue(rawStatus);
            const horaReal =
              ent.HoraInicioEntrega && ent.HoraFinalEntrega
                ? `${ent.HoraInicioEntrega} → ${ent.HoraFinalEntrega}`
                : ent.HoraFinalEntrega || ent.HoraInicioEntrega || '';

            return (
              <MarkerF
                key={`ent-${idx}`}
                position={{ lat, lng }}
                icon={getCircleIcon(pinColor, 12)}
                label={{ text: String(idx + 1), color: '#ffffff', fontSize: '11px', fontWeight: 'bold' }}
                zIndex={9}
                onClick={() => setActiveMarker(`ent-${idx}`)}
              >
                {activeMarker === `ent-${idx}` && (
                  <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                    <div style={{ fontSize: '12px', color: '#1e293b', maxWidth: '250px', lineHeight: 1.45 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <strong>Parada {idx + 1}</strong>
                        <span
                          style={{
                            background: badgeStyle.bg,
                            color: badgeStyle.color,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          {statusLbl}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700 }}>{ent.NomeCliente || 'Cliente'}</div>
                      <div style={{ color: '#475569' }}>Pedido: {ent.NumeroPedido || 'N/A'}</div>
                      <div style={{ color: '#475569' }}>{ent.EnderecoEntrega || 'Endereço não informado'}</div>
                      {horaReal && (
                        <div style={{ marginTop: '4px', color: '#334155', fontWeight: 600 }}>
                          Horário real: {horaReal}
                        </div>
                      )}
                      {isNaoEnt && ent.Observacoes && (
                        <div
                          style={{
                            marginTop: '5px',
                            padding: '4px 7px',
                            borderRadius: '6px',
                            background: '#fef2f2',
                            color: '#b91c1c',
                            fontWeight: 600,
                            fontSize: '11px',
                          }}
                        >
                          Motivo: {ent.Observacoes}
                        </div>
                      )}
                    </div>
                  </InfoWindowF>
                )}
              </MarkerF>
            );
          })}

          {/* Marcadores das Pausas Reais (#d97706, rótulo P) */}
          {pausas.map((p: any, idx: number) => {
            const lat = Number(p.Latitude);
            const lng = Number(p.Longitude);
            if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;

            const hIni = formatarHoraPausa(p.HoraInicioFuso, p.DataHoraInicioISO, p.DataHoraInicio);
            const hFim = p.DataHoraFim
              ? formatarHoraPausa(p.HoraFimFuso, p.DataHoraFimISO, p.DataHoraFim)
              : 'Em andamento';
            const durTxt = formatarDuracaoPausa(p.DuracaoSegundosAtual, p.DuracaoMinutos);

            return (
              <MarkerF
                key={`pausa-${p.ID || idx}`}
                position={{ lat, lng }}
                icon={getCircleIcon('#d97706', 11)}
                label={{ text: 'P', color: '#ffffff', fontSize: '10px', fontWeight: 'bold' }}
                zIndex={10}
                onClick={() => setActiveMarker(`pausa-${p.ID || idx}`)}
              >
                {activeMarker === `pausa-${p.ID || idx}` && (
                  <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                    <div style={{ fontSize: '12px', color: '#1e293b', maxWidth: '230px', lineHeight: 1.45 }}>
                      <strong style={{ color: '#b45309' }}>Pausa — {p.Motivo || 'Pausa'}</strong>
                      {p.Descricao && <div style={{ color: '#475569', marginTop: '2px' }}>{p.Descricao}</div>}
                      <div style={{ marginTop: '4px', fontWeight: 600, color: '#334155' }}>
                        {hIni} → {hFim} ({durTxt})
                      </div>
                    </div>
                  </InfoWindowF>
                )}
              </MarkerF>
            );
          })}

          {/* Em Andamento: linha tracejada do motorista à entrega ativa + marcador de caminhão */}
          {!loteConcluido && driverLocation && activeDelivery && (() => {
            const destLat = Number(activeDelivery.LatitudeEntrega || activeDelivery.Latitude);
            const destLng = Number(activeDelivery.LongitudeEntrega || activeDelivery.Longitude);
            if (isNaN(destLat) || isNaN(destLng) || destLat === 0 || destLng === 0) return null;
            return (
              <PolylineF
                path={[
                  { lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) },
                  { lat: destLat, lng: destLng },
                ]}
                options={{
                  strokeColor: '#2563eb',
                  strokeOpacity: 0,
                  zIndex: 5,
                  icons: [
                    {
                      icon: {
                        path: 'M 0,-1 0,1',
                        strokeOpacity: 0.75,
                        scale: 2.5,
                        strokeColor: '#2563eb',
                        strokeWeight: 2.5,
                      },
                      offset: '0',
                      repeat: '14px',
                    },
                  ],
                }}
              />
            );
          })()}

          {!loteConcluido && driverLocation && (
            <MarkerF
              position={{ lat: Number(driverLocation.Latitude), lng: Number(driverLocation.Longitude) }}
              icon={getDriverIcon()}
              zIndex={12}
              onClick={() => setActiveMarker('driver')}
            >
              {activeMarker === 'driver' && (
                <InfoWindowF onCloseClick={() => setActiveMarker(null)}>
                  <div style={{ fontSize: '12px', padding: '2px', maxWidth: '230px', color: '#1e293b', lineHeight: 1.45 }}>
                    <strong style={{ color: '#059669' }}>Motorista Online (GPS)</strong>
                    <div>{nomeMotorista}</div>
                    <div style={{ color: '#475569' }}>
                      Último sinal: {formatGpsTime(driverLocation.DataRegistroISO || driverLocation.DataRegistro || driverLocation.dataRegistro)}
                    </div>
                    {activeDelivery && (
                      <div style={{ marginTop: '3px', color: '#334155' }}>
                        Destino: <strong>{activeDelivery.NomeCliente}</strong>
                      </div>
                    )}
                  </div>
                </InfoWindowF>
              )}
            </MarkerF>
          )}
        </GoogleMap>

        {/* Botão Centralizar Rota (bottom: 32px, left: 12px para não encostar na marca d'água do Google) */}
        <button
          onClick={handleRecenterRoute}
          style={{
            position: 'absolute',
            bottom: '32px',
            left: '12px',
            background: 'rgba(255, 255, 255, 0.94)',
            border: '1px solid #cbd5e1',
            borderRadius: '9px',
            padding: '8px 13px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            color: '#0f172a',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.8rem',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.1)',
            zIndex: 10,
          }}
        >
          <MapIcon size={15} color="#7c3aed" /> Centralizar Rota
        </button>

        {/* Card compacto Ao Vivo (SOMENTE se lote em andamento; posicionado em top: 12px, left: 12px) */}
        {!loteConcluido && driverLocation && (
          <div
            style={{
              position: 'absolute',
              top: '12px',
              left: '12px',
              background: 'rgba(255, 255, 255, 0.95)',
              border: '1px solid #e2e8f0',
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.1)',
              borderRadius: '10px',
              padding: '10px 12px',
              width: '265px',
              zIndex: 10,
              fontFamily: 'sans-serif',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  className="live-pulse"
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    background: '#10b981',
                    display: 'inline-block',
                  }}
                />
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Ao Vivo
                </span>
              </div>
              <button
                onClick={focusOnDriver}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                Focar
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Truck size={16} color="#475569" style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {nomeMotorista}
                </div>
                <div style={{ fontSize: '0.71rem', color: '#059669', fontWeight: 600 }}>
                  {formatGpsTime(driverLocation.DataRegistroISO || driverLocation.DataRegistro || driverLocation.dataRegistro)}
                </div>
                {activeDelivery && (
                  <div style={{ fontSize: '0.71rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Indo para: <strong style={{ color: '#1e293b' }}>{activeDelivery.NomeCliente}</strong>
                  </div>
                )}
              </div>
            </div>
            <style>{`
              .live-pulse { animation: pulse 2s infinite; }
              @keyframes pulse {
                0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
                70% { box-shadow: 0 0 0 6px rgba(16, 185, 129, 0); }
                100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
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
        <Loader2 className="animate-spin" size={36} color="#8c2cf5" />
        <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Carregando mapa da rota...</p>
      </div>
    );
  }

  // RENDERIZAÇÃO MOBILE (Motorista)
  if (isMotorista) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
        <button
          onClick={() => navigate(`/entregas?idLote=${idLote}`)}
          style={{
            position: 'absolute',
            top: 'calc(14px + env(safe-area-inset-top, 0px))',
            left: '14px',
            background: 'rgba(255, 255, 255, 0.94)',
            border: '1px solid #cbd5e1',
            borderRadius: '50%',
            width: '42px',
            height: '42px',
            color: '#0f172a',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.12)',
            zIndex: 10,
          }}
        >
          <ArrowLeft size={19} />
        </button>

        <div
          style={{
            position: 'absolute',
            top: 'calc(14px + env(safe-area-inset-top, 0px))',
            right: '14px',
            zIndex: 10,
          }}
        >
          {renderSegmentedControl(true)}
        </div>

        <div style={{ flex: 1, position: 'relative', width: '100%', height: '100%' }}>
          {renderGoogleMap('100%')}
        </div>
      </div>
    );
  }

  // RENDERIZAÇÃO ADMIN / DESKTOP
  const subtituloHeader = loteConcluido
    ? `Lote #${idLote} • Concluída • ${qtdEntregues} entregues${qtdNaoEntregues > 0 ? ` · ${qtdNaoEntregues} não entregue(s)` : ''}`
    : `Lote #${idLote} • ${entregas.length} paradas • ${qtdEntregues} entregues${qtdNaoEntregues > 0 ? ` · ${qtdNaoEntregues} não entr.` : ''}`;

  return (
    <div
      style={{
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
      }}
    >
      {/* Cabeçalho Clean */}
      <div
        style={{
          padding: '14px 20px',
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            onClick={() => navigate(`/entregas?idLote=${idLote}`)}
            style={{
              background: '#f1f5f9',
              border: 'none',
              borderRadius: '9px',
              padding: '8px',
              color: '#475569',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title="Voltar para lista de entregas"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
              {loteConcluido ? 'Resumo da Rota' : 'Painel de Roteamento ao Vivo'}
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '0.79rem', color: '#64748b' }}>
              {subtituloHeader}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {renderSegmentedControl(false)}
          <button
            onClick={() => navigate(`/entregas?idLote=${idLote}`)}
            style={{
              background: '#f3f0ff',
              border: 'none',
              color: '#7c3aed',
              padding: '8px 14px',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <List size={14} /> Ver Lista
          </button>
        </div>
      </div>

      {/* Aviso de plano sem GPS ao vivo */}
      {!temGpsAoVivo && (
        <div
          style={{
            padding: '9px 20px',
            background: 'rgba(140,44,245,0.07)',
            borderBottom: '1px solid rgba(140,44,245,0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            fontSize: '0.8rem',
            color: '#5b21b6',
          }}
        >
          <span>
            <strong>GPS ao vivo indisponível no plano atual:</strong> o mapa exibe a rota planejada e as paradas. Faça upgrade para o plano <strong>Prata</strong> ou superior para acompanhar o trajeto real.
          </span>
          <button
            onClick={() => navigate('/planos')}
            style={{
              padding: '5px 12px',
              borderRadius: '7px',
              border: 'none',
              background: '#8c2cf5',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.76rem',
              cursor: 'pointer',
            }}
          >
            Ver Planos
          </button>
        </div>
      )}

      {/* Conteúdo Principal: Sidebar + Mapa */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        {/* Sidebar Esquerda */}
        <div
          style={{
            width: '340px',
            flexShrink: 0,
            background: '#ffffff',
            borderRight: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            overflow: 'hidden',
          }}
        >
          {/* Faixa Compacta Comparativa: KM Previsto vs KM Real (GPS) + Pausas */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 0.75fr',
              borderBottom: '1px solid #e2e8f0',
              background: '#f8fafc',
              flexShrink: 0,
            }}
          >
            <div style={{ padding: '10px 12px', borderRight: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.67rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                KM Previsto
              </div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
                {kmPrevisto > 0 ? `${kmPrevisto.toFixed(1).replace('.', ',')} km` : '—'}
              </div>
            </div>
            <div style={{ padding: '10px 12px', borderRight: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.67rem', fontWeight: 700, color: '#0284c7', textTransform: 'uppercase' }}>
                KM Real (GPS)
              </div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0369a1', marginTop: '2px' }}>
                {sortedGpsPoints.length > 1 ? `${kmRealGps.toFixed(1).replace('.', ',')} km` : '—'}
              </div>
            </div>
            <div style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: '0.67rem', fontWeight: 700, color: '#b45309', textTransform: 'uppercase' }}>
                Pausas
              </div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#92400e', marginTop: '2px' }}>
                {pausas.length}
              </div>
            </div>
          </div>

          <div style={{ padding: '12px 14px 8px', borderBottom: '1px solid #f1f5f9', flexShrink: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Sequência de Paradas
            </h3>
          </div>

          {/* Lista rolável de paradas, pausas e retorno */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {/* Saída da Base */}
            {entregas.length > 0 && (
              <div
                onClick={() => {
                  const lat = Number(eFirst.LatitudeLocalSaida);
                  const lng = Number(eFirst.LongitudeLocalSaida);
                  if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
                    map?.panTo({ lat, lng });
                    map?.setZoom(15);
                    setActiveMarker('start');
                  }
                }}
                style={{
                  padding: '9px 11px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: '#0d9488',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  S
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: '0.79rem', fontWeight: 700, color: '#1e293b' }}>
                    Saída: {eFirst.LocalSaida || 'Base Central'}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {eFirst.EnderecoLocalSaida || 'Depósito de saída'}
                  </p>
                </div>
              </div>
            )}

            {/* Paradas do Lote */}
            {entregas.map((ent, idx) => {
              const pedido = String(ent.NumeroPedido || ent.NUMEROPEDIDO || '');
              const rawStatus = ent.StatusEntrega || ent.STATUSENTREGA;
              const statusColor = getStatusColor(rawStatus);
              const statusLbl = getStatusLabel(rawStatus);
              const badgeStyle = getStatusBadgeColors(rawStatus);
              const isNaoEnt = isStatusNaoEntregue(rawStatus);
              const isHovered = hoveredDelivery === pedido;
              const isDeliveryActive = !loteConcluido && activeDelivery && String(activeDelivery.NumeroPedido) === pedido;
              const horaReal =
                ent.HoraInicioEntrega && ent.HoraFinalEntrega
                  ? `${ent.HoraInicioEntrega} → ${ent.HoraFinalEntrega}`
                  : ent.HoraFinalEntrega || ent.HoraInicioEntrega || '';

              return (
                <div
                  key={`side-ent-${idx}`}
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
                    padding: '10px 11px',
                    borderRadius: '8px',
                    background: isHovered ? '#f8fafc' : isDeliveryActive ? '#eff6ff' : '#ffffff',
                    border: `1px solid ${isDeliveryActive ? '#3b82f6' : isHovered ? '#cbd5e1' : '#e2e8f0'}`,
                    borderLeft: `4px solid ${statusColor}`,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                    transition: 'background 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>
                      #{idx + 1} • Pedido {pedido}
                    </span>
                    <span
                      style={{
                        fontSize: '0.66rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: badgeStyle.bg,
                        color: badgeStyle.color,
                      }}
                    >
                      {statusLbl}
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 700, color: '#1e293b' }}>
                    {ent.NomeCliente || 'Cliente'}
                  </p>
                  <p style={{ margin: 0, fontSize: '0.71rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {ent.EnderecoEntrega}
                  </p>
                  {horaReal && (
                    <p style={{ margin: '1px 0 0', fontSize: '0.71rem', fontWeight: 600, color: '#475569' }}>
                      {horaReal}
                    </p>
                  )}
                  {isNaoEnt && ent.Observacoes && (
                    <p style={{ margin: '1px 0 0', fontSize: '0.71rem', color: '#b91c1c', lineHeight: 1.3 }}>
                      Motivo: {ent.Observacoes}
                    </p>
                  )}
                </div>
              );
            })}

            {/* Pausas Reais Registradas */}
            {pausas.map((p: any, idx: number) => {
              const hIni = formatarHoraPausa(p.HoraInicioFuso, p.DataHoraInicioISO, p.DataHoraInicio);
              const hFim = p.DataHoraFim
                ? formatarHoraPausa(p.HoraFimFuso, p.DataHoraFimISO, p.DataHoraFim)
                : 'Em andamento';
              const durTxt = formatarDuracaoPausa(p.DuracaoSegundosAtual, p.DuracaoMinutos);
              const temCoord =
                !isNaN(Number(p.Latitude)) &&
                !isNaN(Number(p.Longitude)) &&
                Number(p.Latitude) !== 0 &&
                Number(p.Longitude) !== 0;

              return (
                <div
                  key={`side-pausa-${p.ID || idx}`}
                  onClick={() => {
                    if (temCoord) {
                      map?.panTo({ lat: Number(p.Latitude), lng: Number(p.Longitude) });
                      map?.setZoom(15);
                      setActiveMarker(`pausa-${p.ID || idx}`);
                    }
                  }}
                  style={{
                    padding: '9px 11px',
                    borderRadius: '8px',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderLeft: '4px solid #d97706',
                    cursor: temCoord ? 'pointer' : 'default',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '9px',
                  }}
                >
                  <div
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      background: '#d97706',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '1px',
                    }}
                  >
                    <Pause size={11} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#92400e' }}>
                      Pausa: {p.Motivo || 'Pausa'}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#78350f', fontWeight: 600 }}>
                      {hIni} → {hFim} ({durTxt})
                    </div>
                    {p.Descricao && (
                      <div style={{ fontSize: '0.7rem', color: '#92400e', marginTop: '1px' }}>{p.Descricao}</div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Retorno à Base */}
            {entregas.length > 0 && (
              <div
                onClick={() => {
                  const lat = Number(eFirst.LatitudeLocalChegada || eFirst.LatitudeLocalSaida);
                  const lng = Number(eFirst.LongitudeLocalChegada || eFirst.LongitudeLocalSaida);
                  if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
                    map?.panTo({ lat, lng });
                    map?.setZoom(15);
                    const same =
                      Math.abs(Number(eFirst.LatitudeLocalSaida) - lat) < 0.0001 &&
                      Math.abs(Number(eFirst.LongitudeLocalSaida) - lng) < 0.0001;
                    setActiveMarker(same ? 'start' : 'end');
                  }
                }}
                style={{
                  padding: '9px 11px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderLeft: '4px solid #334155',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: '#334155',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Home size={12} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: '0.79rem', fontWeight: 700, color: '#1e293b' }}>
                    Retorno à Base
                  </p>
                  <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {eFirst.LocalChegada || eFirst.LocalSaida || 'Base Central'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Legenda Compacta em 1 Faixa no Rodapé da Sidebar */}
          <div
            style={{
              padding: '9px 12px',
              borderTop: '1px solid #e2e8f0',
              background: '#f8fafc',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px 12px',
              fontSize: '0.68rem',
              fontWeight: 600,
              color: '#475569',
              flexShrink: 0,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '0', borderTop: '2px dashed #7c3aed', display: 'inline-block' }} />
              Planejado
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '3px', background: '#0284c7', borderRadius: '2px', display: 'inline-block' }} />
              Real
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '2.5px', background: '#334155', borderRadius: '2px', display: 'inline-block' }} />
              Retorno
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#16a34a', display: 'inline-block' }} />
              Entregue
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#dc2626', display: 'inline-block' }} />
              Não Entr.
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#d97706', display: 'inline-block' }} />
              Pausa
            </span>
          </div>
        </div>

        {/* Painel do Mapa à Direita */}
        <div style={{ flex: 1, position: 'relative', height: '100%' }}>
          {renderGoogleMap('100%')}
        </div>
      </div>
    </div>
  );
}
