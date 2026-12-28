import { useEffect, useRef } from 'react';
import { gravarPontoGPS } from '../services/api';
import { getAuthToken } from '../contexts/AuthContext';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface BackgroundGeolocationPlugin {
  addWatcher(
    options: {
      backgroundMessage?: string;
      backgroundTitle?: string;
      requestPermissions?: boolean;
      stale?: boolean;
      distanceFilter?: number;
    },
    callback: (position?: any, error?: any) => void
  ): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
}

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

interface MagicPipPlugin {
  isSupported(): Promise<{ supported: boolean; sdkInt: number }>;
  setDeliveryActive(options: { active: boolean }): Promise<{ active: boolean }>;
  enterPiP(): Promise<{ entered: boolean }>;
  startNativeGps(options: {
    idEmpresa: string;
    idLote: string;
    numeroPedido: string;
    nomeCliente?: string;
    apiUrl?: string;
    authToken?: string;
  }): Promise<{ started: boolean; reason?: string }>;
  stopNativeGps(): Promise<{ stopped: boolean }>;
  openNavigationWithPiP(options: {
    app: 'waze' | 'maps';
    lat?: string;
    lng?: string;
    endereco?: string;
  }): Promise<{ enteredPip: boolean; launched: string }>;
}

const MagicPip = registerPlugin<MagicPipPlugin>('MagicPip');

export const adicionarGpsLog = (msg: string) => {
  const timestamp = new Date().toLocaleTimeString('pt-BR');
  const logMsg = `[${timestamp}] ${msg}`;
  console.log(logMsg);
  
  if (typeof window !== 'undefined') {
    const win = window as any;
    win._gpsLogs = win._gpsLogs || [];
    win._gpsLogs.unshift(logMsg);
    
    if (win._gpsLogs.length > 150) {
      win._gpsLogs = win._gpsLogs.slice(0, 150);
    }
    
    try {
      localStorage.setItem('gps_debug_logs', JSON.stringify(win._gpsLogs));
    } catch (e) {}
    
    window.dispatchEvent(new CustomEvent('gps-log-added', { detail: logMsg }));
  }
};

export const setEntregaAtivaPiP = (ativa: boolean) => {
  if (typeof window === 'undefined') return;
  if (Capacitor.isNativePlatform()) {
    MagicPip.setDeliveryActive({ active: ativa })
      .then(() => adicionarGpsLog(`PiP nativo entregaAtiva=${ativa}`))
      .catch((e: any) => adicionarGpsLog(`Aviso setDeliveryActive PiP: ${e?.message || e}`));
  }
  if ((window as any).AndroidPip?.setDeliveryActive) {
    try {
      (window as any).AndroidPip.setDeliveryActive(ativa);
    } catch (e) {}
  }
};

export const ativarModoPiP = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  setEntregaAtivaPiP(true);
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await MagicPip.enterPiP();
      adicionarGpsLog(`Modo Picture-in-Picture (Plugin): entered=${res?.entered}`);
      if (res?.entered) return true;
    } catch (e: any) {
      adicionarGpsLog(`Erro MagicPip.enterPiP: ${e?.message || e}`);
    }
  }
  if ((window as any).AndroidPip?.enterPiP) {
    try {
      (window as any).AndroidPip.enterPiP();
      adicionarGpsLog('Modo Picture-in-Picture acionado via AndroidPip.');
      return true;
    } catch (e: any) {
      adicionarGpsLog(`Erro ao ativar PiP via AndroidPip: ${e.message}`);
    }
  }
  return false;
};

export const abrirNavegacaoNativaComPiP = async (
  app: 'waze' | 'maps',
  lat: any,
  lng: any,
  endereco: string
): Promise<boolean> => {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await MagicPip.openNavigationWithPiP({
      app,
      lat: lat !== undefined && lat !== null ? String(lat) : '',
      lng: lng !== undefined && lng !== null ? String(lng) : '',
      endereco: endereco || '',
    });
    adicionarGpsLog(`[Nav+PiP Nativo] app=${app} | enteredPip=${res?.enteredPip} | launched=${res?.launched}`);
    return true;
  } catch (e: any) {
    adicionarGpsLog(`[Nav+PiP Nativo] Erro: ${e?.message || e}`);
    return false;
  }
};

export function useGpsTracker() {
  const watchIdRef = useRef<number | null>(null);
  const intervalIdRef = useRef<any | null>(null);
  const nativeIntervalIdRef = useRef<any | null>(null); // timer de fallback para modo nativo
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wakeLockRef = useRef<any | null>(null);
  const lastCoordsRef = useRef<{ latitude: number; longitude: number; timestamp: number } | null>(null);
  const timeUpdateListenerRef = useRef<(() => void) | null>(null);
  const nativeWatcherIdRef = useRef<string | null>(null);

  const idEmpresaRef = useRef<string>('');
  const idLoteRef = useRef<string>('');
  const numeroPedidoRef = useRef<string>('');

  const isErroBloqueioPlanoOuAssinatura = (msg: string) =>
    /(Erro 402|Erro 403|assinatura|vencid|congelad|cancelad|limite do plano|upgrade|acesso_app|gps_ao_vivo|não está disponível no plano|não inclui)/i.test(
      msg
    );

  // ─── Envio da fila com try/finally para nunca travar ───────────────────────
  const enviarFilaPendentes = async () => {
    const filaSalva = localStorage.getItem('gps_pending_queue');
    if (!filaSalva) return;
    
    let fila: any[] = [];
    try {
      fila = JSON.parse(filaSalva);
    } catch (e) {
      localStorage.removeItem('gps_pending_queue');
      return;
    }
    
    if (fila.length === 0) return;
    
    // Evitar envios concorrentes da fila — mas SEMPRE garantir liberação no finally
    if ((window as any)._gpsSendingQueue) return;
    (window as any)._gpsSendingQueue = true;
    
    adicionarGpsLog(`[Fila] Sincronizando ${fila.length} pontos pendentes...`);
    
    const pontosRestantes = [...fila];
    
    try {
      while (pontosRestantes.length > 0) {
        const ponto = pontosRestantes[0];
        const tStart = Date.now();
        let retries = 0;
        let enviado = false;
        
        // Tenta até 3 vezes com backoff exponencial
        while (retries < 3 && !enviado) {
          try {
            await gravarPontoGPS(
              ponto.idEmpresa,
              ponto.idLote,
              ponto.numeroPedido,
              ponto.latitude,
              ponto.longitude,
              ponto.accuracy,
              ponto.timestamp ? new Date(ponto.timestamp).toISOString() : undefined
            );
            enviado = true;
            pontosRestantes.shift();
            adicionarGpsLog(`[Fila] ✓ Enviado! Lat ${ponto.latitude}, Lng ${ponto.longitude} (${Date.now() - tStart}ms, tentativa ${retries + 1})`);
          } catch (err: any) {
            const msg = String(err?.message || '');
            // Assinatura vencida (402) ou recurso bloqueado pelo plano (403): encerra rastreamento e evita loop infinito
            if (isErroBloqueioPlanoOuAssinatura(msg)) {
              adicionarGpsLog(`[Fila] ✗ Assinatura/plano bloqueado (${msg}). Encerrando rastreamento GPS.`);
              pontosRestantes.length = 0;
              try {
                localStorage.removeItem('gps_tracking_active');
                localStorage.removeItem('gps_pending_queue');
              } catch {}
              stopWatcher();
              enviado = false;
              break;
            }
            // Erros 4xx (exceto falta de rede): descarta o ponto para não travar a fila
            if (/Erro 4\d\d|Sessão|inválid|obrigatóri/i.test(msg)) {
              adicionarGpsLog(`[Fila] ✗ Descartando ponto rejeitado (${msg}) para não travar fila.`);
              pontosRestantes.shift();
              enviado = true;
              break;
            }
            retries++;
            if (retries < 3) {
              adicionarGpsLog(`[Fila] Tentativa ${retries} falhou: ${msg}. Aguardando ${retries * 2}s...`);
              await new Promise(resolve => setTimeout(resolve, retries * 2000));
            } else {
              adicionarGpsLog(`[Fila] ✗ Ponto falhou após 3 tentativas: ${msg}. Suspendendo fila.`);
              break;
            }
          }
        }
        
        if (!enviado) break; // Para o loop se esgotou retentativas
      }
    } finally {
      // CRÍTICO: sempre libera a flag, mesmo que uma exceção inesperada ocorra
      localStorage.setItem('gps_pending_queue', JSON.stringify(pontosRestantes));
      (window as any)._gpsSendingQueue = false;
    }
  };

  // ─── Processamento e deduplicação de ponto GPS ─────────────────────────────
  const processarPontoGPS = (
    latitude: number,
    longitude: number,
    accuracy?: number,
    origem: string = 'Watch',
    speed: number | null = null
  ) => {
    const speedStr = speed !== null ? ` | Vel: ${speed.toFixed(1)}m/s` : '';
    adicionarGpsLog(`GPS Capturado (${origem}): Lat ${latitude}, Lng ${longitude}, Acc ${accuracy || 'N/A'}m${speedStr}`);
    
    if (lastCoordsRef.current) {
      const { latitude: lastLat, longitude: lastLng, timestamp: lastTime } = lastCoordsRef.current;
      const timeDiff = Date.now() - lastTime;

      if (lastLat === latitude && lastLng === longitude) {
        // Coordenadas exatamente idênticas: aguarda só 30s (não 60s) antes de forçar envio
        if (timeDiff < 30 * 1000) {
          adicionarGpsLog('Ponto GPS ignorado: coordenadas idênticas há < 30s. Tentando fila...');
          enviarFilaPendentes(); // Tenta esvaziar fila mesmo sem novo ponto
          return;
        }
      } else {
        const diffLat = Math.abs(lastLat - latitude);
        const diffLng = Math.abs(lastLng - longitude);
        // Deslocamento insignificante (< ~10m) em menos de 10s
        if (diffLat < 0.0001 && diffLng < 0.0001 && timeDiff < 10 * 1000) {
          adicionarGpsLog('Ponto GPS ignorado: deslocamento < 10m em < 10s. Tentando fila...');
          enviarFilaPendentes();
          return;
        }
      }
    }

    let idEmp = idEmpresaRef.current;
    let idLot = idLoteRef.current;
    let numPed = numeroPedidoRef.current;

    if (!idEmp || !idLot || !numPed) {
      try {
        const saved = localStorage.getItem('gps_tracking_active');
        if (saved) {
          const parsed = JSON.parse(saved);
          idEmp = idEmp || parsed.idEmpresa;
          idLot = idLot || parsed.idLote;
          numPed = numPed || parsed.numeroPedido;
        }
      } catch (e) {}
    }

    if (!idEmp || !idLot || !numPed) {
      adicionarGpsLog(`Ponto GPS ignorado: idEmpresa (${idEmp}), idLote (${idLot}), numeroPedido (${numPed}) incompletos.`);
      return;
    }

    lastCoordsRef.current = { latitude, longitude, timestamp: Date.now() };

    // 1. Tentar envio direto imediato (sem atraso de fila)
    gravarPontoGPS(idEmp, idLot, numPed, latitude, longitude, accuracy)
      .then(() => {
        adicionarGpsLog(`[GPS Direto] ✓ Enviado com sucesso! Lat ${latitude}, Lng ${longitude}`);
      })
      .catch((err: any) => {
        const msg = String(err?.message || '');
        if (isErroBloqueioPlanoOuAssinatura(msg)) {
          adicionarGpsLog(`[GPS Direto] ✗ Assinatura/plano bloqueado (${msg}). Parando rastreamento.`);
          try {
            localStorage.removeItem('gps_tracking_active');
            localStorage.removeItem('gps_pending_queue');
          } catch {}
          stopWatcher();
          return;
        }
        adicionarGpsLog(`[GPS Direto] Aviso no envio direto: ${msg}. Adicionando à fila offline...`);
        // 2. Se o envio direto falhar (ex: sem sinal/offline), coloca na fila offline
        const novoPonto = {
          idEmpresa: idEmp,
          idLote: idLot,
          numeroPedido: numPed,
          latitude,
          longitude,
          accuracy,
          timestamp: Date.now()
        };
        let fila: any[] = [];
        try {
          const filaSalva = localStorage.getItem('gps_pending_queue');
          fila = filaSalva ? JSON.parse(filaSalva) : [];
        } catch (e) { fila = []; }
        fila.push(novoPonto);
        localStorage.setItem('gps_pending_queue', JSON.stringify(fila));
        enviarFilaPendentes();
      });
  };

  // ─── Início do rastreamento ─────────────────────────────────────────────────
  const startWatcher = async (idEmpresa: string, idLote: string, numeroPedido: string, nomeCliente: string = '') => {
    adicionarGpsLog(`Iniciando startWatcher para Pedido ${numeroPedido}...`);
    adicionarGpsLog(`UA: ${navigator.userAgent}`);
    
    idEmpresaRef.current = idEmpresa;
    idLoteRef.current = idLote;
    numeroPedidoRef.current = numeroPedido;

    setEntregaAtivaPiP(true);

    // Log de diagnóstico
    if ('getBattery' in navigator) {
      (navigator as any).getBattery().then((battery: any) => {
        adicionarGpsLog(`Bateria: ${(battery.level * 100).toFixed(0)}% | Carregando: ${battery.charging ? 'Sim' : 'Não'}`);
      }).catch(() => {});
    }
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' as PermissionName })
        .then((result) => adicionarGpsLog(`Permissão GPS: ${result.state}`))
        .catch(() => {});
    }

    // Limpar watchers e timers anteriores
    if (nativeWatcherIdRef.current) {
      try { await BackgroundGeolocation.removeWatcher({ id: nativeWatcherIdRef.current }); } catch (e) {}
      nativeWatcherIdRef.current = null;
    }
    if (nativeIntervalIdRef.current !== null) {
      clearInterval(nativeIntervalIdRef.current);
      nativeIntervalIdRef.current = null;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (intervalIdRef.current !== null) {
      clearTimeout(intervalIdRef.current);
      intervalIdRef.current = null;
    }

    // ── MODO NATIVO (APK Android / iOS) ────────────────────────────────────
    // No Android nativo, iniciamos o MagicGpsService (Foreground Service em Java)
    // que captura GPS + envia POST direto via HttpURLConnection a cada 10s,
    // sem depender do WebView/JS (nunca congela atrás do Waze/Maps ou com tela desligada!)
    if (Capacitor.isNativePlatform()) {
      const apiUrlBase = (
        localStorage.getItem('CUSTOM_API_URL')?.trim() ||
        import.meta.env.VITE_API_URL ||
        'https://api.startapp.net.br'
      ).replace(/\/$/, '');

      try {
        const resNative = await MagicPip.startNativeGps({
          idEmpresa,
          idLote,
          numeroPedido,
          nomeCliente,
          apiUrl: apiUrlBase,
          authToken: getAuthToken(),
        });
        adicionarGpsLog(`[MagicGpsService Nativo] started=${resNative?.started}${resNative?.reason ? ` (${resNative.reason})` : ''}`);
        if (resNative?.started) {
          // Serviço nativo Java assumiu 100% do rastreamento + envio HTTP em segundo plano!
          return;
        }
      } catch (e: any) {
        adicionarGpsLog(`[MagicGpsService Nativo] Falha ao iniciar (${e?.message || e}), usando fallback plugin JS.`);
      }

      adicionarGpsLog('Fallback: ativando BackgroundGeolocation Service via JS...');
      BackgroundGeolocation.addWatcher(
        {
          backgroundTitle: 'MagicRoute — Rastreamento Ativo',
          backgroundMessage: 'Localização em transmissão. Não feche o app.',
          requestPermissions: true,
          stale: false,
          distanceFilter: 0 // 0 = dispara por tempo (sem filtro de distância)
        },
        (location: any, error: any) => {
          if (error) {
            adicionarGpsLog(`[GPS Nativo] Callback Erro: ${error.message || JSON.stringify(error)}`);
            return;
          }
          if (location) {
            processarPontoGPS(location.latitude, location.longitude, location.accuracy, 'NativePlugin', location.speed);
          }
        }
      ).then((watcherId) => {
        nativeWatcherIdRef.current = watcherId;
        adicionarGpsLog(`[GPS Nativo] Watcher registrado com sucesso! ID: ${watcherId}`);
      }).catch((err: any) => {
        adicionarGpsLog(`[GPS Nativo] Aviso no addWatcher: ${err.message}`);
      });
    }

    // ── RASTREAMENTO GEOLOCATION DIRETO E RESOLUTO (WEB & NATIVO) ───────────
    adicionarGpsLog('Iniciando geolocalização contínua...');

    // 1. Ponto inicial imediato no momento em que a rota começa (High Accuracy)
    navigator.geolocation.getCurrentPosition(
      (pos) => processarPontoGPS(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'PontoInicial', pos.coords.speed),
      (err) => adicionarGpsLog(`Erro no ponto inicial GPS: ${err.message}`),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    // 2. watchPosition contínuo para transmissão constante em movimento
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => processarPontoGPS(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'Watch', pos.coords.speed),
      (err) => adicionarGpsLog(`watchPosition erro: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );

    // 3. Timer de 10s garantido para captura ininterrupta (mesmo com GPS estático ou em background)
    if (nativeIntervalIdRef.current !== null) {
      clearInterval(nativeIntervalIdRef.current);
    }
    nativeIntervalIdRef.current = setInterval(() => {
      adicionarGpsLog('[Timer 10s] Capturando posição GPS...');
      navigator.geolocation.getCurrentPosition(
        (pos) => processarPontoGPS(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'Timer10s', pos.coords.speed),
        (err) => {
          adicionarGpsLog(`[Timer 10s] Erro no timer: ${err.message}`);
          enviarFilaPendentes();
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 }
      );
    }, 10000);

    // Áudio silencioso para manter a aba ativa no background
    try {
      if ('audioSession' in navigator) {
        try { (navigator as any).audioSession.type = 'playback'; } catch (e) {}
      }
      if (!audioRef.current) {
        audioRef.current = new Audio('data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU2LjM2LjEwMAAAAAAAAAAAAAAA//OEAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIADAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDV1dXV1dXV1dXV1dXV1dXV1dXV1dXV1dXV6urq6urq6urq6urq6urq6urq6urq6urq6v////////////////////////////////8AAAAATGF2YzU2LjQxAAAAAAAAAAAAAAAAJAAAAAAAAAAAASDs90hvAAAAAAAAAAAAAAAAAAAA//MUZAAAAAGkAAAAAAAAA0gAAAAATEFN//MUZAMAAAGkAAAAAAAAA0gAAAAARTMu//MUZAYAAAGkAAAAAAAAA0gAAAAAOTku//MUZAkAAAGkAAAAAAAAA0gAAAAANVVV');
        audioRef.current.loop = true;
      }
      audioRef.current.play().catch(() => {});
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Rastreamento MagicRoute',
          artist: 'Em Transporte',
          album: 'GPS Ativo'
        });
      }
    } catch (e) {}

    // Heartbeat via audio timeupdate (a cada 15s)
    if (audioRef.current) {
      if (timeUpdateListenerRef.current) {
        audioRef.current.removeEventListener('timeupdate', timeUpdateListenerRef.current);
      }
      let lastHb = 0;
      const handleTimeUpdate = () => {
        const now = Date.now();
        if (now - lastHb >= 15000) {
          lastHb = now;
          adicionarGpsLog('Heartbeat via áudio (15s)...');
          navigator.geolocation.getCurrentPosition(
            (pos) => processarPontoGPS(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'Heartbeat', pos.coords.speed),
            (err) => adicionarGpsLog(`Heartbeat GPS erro: ${err.message}`),
            { enableHighAccuracy: false, maximumAge: 15000, timeout: 8000 }
          );
        }
      };
      timeUpdateListenerRef.current = handleTimeUpdate;
      audioRef.current.addEventListener('timeupdate', handleTimeUpdate);
    }

    // Wake Lock
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        adicionarGpsLog('Screen Wake Lock ativo.');
      }
    } catch (e: any) { adicionarGpsLog(`Wake Lock falhou: ${e.message}`); }

    if (!navigator.geolocation) {
      adicionarGpsLog('Erro: geolocalização não suportada.');
      return;
    }

    // Timer recursivo de backup (15s)
    const rodarTimer = () => {
      if (intervalIdRef.current === null) return;
      adicionarGpsLog('Timer GPS backup (15s)...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          processarPontoGPS(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'Timer', pos.coords.speed);
          if (intervalIdRef.current !== null) intervalIdRef.current = setTimeout(rodarTimer, 15000);
        },
        (err) => {
          adicionarGpsLog(`Timer GPS erro: ${err.message}`);
          enviarFilaPendentes(); // Tenta esvaziar fila mesmo sem novo ponto
          if (intervalIdRef.current !== null) intervalIdRef.current = setTimeout(rodarTimer, 15000);
        },
        { enableHighAccuracy: false, maximumAge: 20000, timeout: 10000 }
      );
    };
    intervalIdRef.current = setTimeout(rodarTimer, 15000);
  };

  // ─── Parada do rastreamento ─────────────────────────────────────────────────
  const stopWatcher = async () => {
    adicionarGpsLog('Parando rastreamento GPS...');
    setEntregaAtivaPiP(false);

    if (Capacitor.isNativePlatform()) {
      try {
        await MagicPip.stopNativeGps();
        adicionarGpsLog('[MagicGpsService Nativo] Serviço encerrado.');
      } catch (e) {}
    }
    
    if (nativeWatcherIdRef.current) {
      try { await BackgroundGeolocation.removeWatcher({ id: nativeWatcherIdRef.current }); } catch (e) {}
      nativeWatcherIdRef.current = null;
    }
    if (nativeIntervalIdRef.current !== null) {
      clearInterval(nativeIntervalIdRef.current);
      nativeIntervalIdRef.current = null;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (intervalIdRef.current !== null) {
      clearTimeout(intervalIdRef.current);
      intervalIdRef.current = null;
    }
    if (wakeLockRef.current) {
      try { await wakeLockRef.current.release(); } catch (e) {}
      wakeLockRef.current = null;
    }
    if (audioRef.current) {
      if (timeUpdateListenerRef.current) {
        audioRef.current.removeEventListener('timeupdate', timeUpdateListenerRef.current);
        timeUpdateListenerRef.current = null;
      }
      try { audioRef.current.pause(); } catch (e) {}
      audioRef.current = null;
    }
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    lastCoordsRef.current = null;
    // Garantir liberação da flag de envio
    (window as any)._gpsSendingQueue = false;
    adicionarGpsLog('Rastreamento GPS parado com sucesso.');
  };

  // ─── Montagem do hook ───────────────────────────────────────────────────────
  useEffect(() => {
    // Retomar rastreamento se estava ativo antes (reload/crash)
    const savedActive = localStorage.getItem('gps_tracking_active');
    if (savedActive) {
      try {
        const { idEmpresa, idLote, numeroPedido, nomeCliente } = JSON.parse(savedActive);
        if (idEmpresa && idLote && numeroPedido) {
          adicionarGpsLog(`Retomando rastreamento para pedido ${numeroPedido}...`);
          startWatcher(idEmpresa, idLote, numeroPedido, nomeCliente || '');
        }
      } catch (e: any) {
        adicionarGpsLog(`Erro ao retomar rastreamento: ${e.message}`);
      }
    }

    const handleStartEvent = (e: Event) => {
      const ev = e as CustomEvent;
      const { idEmpresa, idLote, numeroPedido, nomeCliente, audioElement } = ev.detail;
      adicionarGpsLog(`Evento iniciar-gps para pedido ${numeroPedido}.`);
      if (audioElement) audioRef.current = audioElement;
      localStorage.setItem('gps_tracking_active', JSON.stringify({ idEmpresa, idLote, numeroPedido, nomeCliente: nomeCliente || '' }));
      startWatcher(idEmpresa, idLote, numeroPedido, nomeCliente || '');
    };

    const handleStopEvent = () => {
      adicionarGpsLog('Evento parar-gps recebido.');
      localStorage.removeItem('gps_tracking_active');
      stopWatcher();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && localStorage.getItem('gps_tracking_active')) {
        adicionarGpsLog('Visibilidade restaurada — reativando Wake Lock e esvaziando fila.');
        if ('wakeLock' in navigator && !wakeLockRef.current) {
          (navigator as any).wakeLock.request('screen')
            .then((s: any) => { wakeLockRef.current = s; })
            .catch(() => {});
        }
        enviarFilaPendentes();
      }
    };

    window.addEventListener('iniciar-gps', handleStartEvent);
    window.addEventListener('parar-gps', handleStopEvent);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('iniciar-gps', handleStartEvent);
      window.removeEventListener('parar-gps', handleStopEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopWatcher();
    };
  }, []);
}
