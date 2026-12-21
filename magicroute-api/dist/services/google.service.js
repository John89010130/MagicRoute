"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.geocodeAddress = geocodeAddress;
exports.getDirectionsETA = getDirectionsETA;
async function fetchWithTimeout(url, init = {}, timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    }
    finally {
        clearTimeout(timer);
    }
}
async function geocodeAddress(params) {
    const endereco = (params.endereco || '').trim();
    const bairro = (params.bairro || '').trim();
    const cidade = (params.cidade || '').trim();
    const uf = (params.uf || '').trim();
    const cep = (params.cep || '').replace(/\D/g, '').trim();
    const pais = (params.pais || 'Brasil').trim();
    const cidadeUf = [cidade, uf].filter(Boolean).join(' - ');
    const cepFmt = cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
    const tentativas = [];
    // 1. Endereço completo
    if (endereco && cidadeUf) {
        tentativas.push({
            query: [endereco, bairro, cidadeUf, cepFmt, pais].filter(Boolean).join(', '),
            precisao: 'exata',
        });
        if (bairro) {
            tentativas.push({
                query: [endereco, cidadeUf, pais].filter(Boolean).join(', '),
                precisao: 'exata',
            });
        }
    }
    else if (endereco) {
        tentativas.push({
            query: [endereco, bairro, cepFmt, pais].filter(Boolean).join(', '),
            precisao: 'exata',
        });
    }
    // 2. Fallback por Bairro + Cidade/UF + CEP (para zona rural / S/N / povoados)
    if ((bairro || cepFmt) && cidadeUf) {
        tentativas.push({
            query: [bairro, cidadeUf, cepFmt, pais].filter(Boolean).join(', '),
            precisao: 'aproximada_bairro_cep',
        });
    }
    // 3. Fallback por Cidade/UF
    if (cidadeUf) {
        tentativas.push({
            query: [cidadeUf, pais].filter(Boolean).join(', '),
            precisao: 'aproximada_cidade',
        });
    }
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    // Tenta Google Geocoding API primeiro (muito mais preciso no interior/Nordeste)
    if (apiKey) {
        for (const t of tentativas) {
            try {
                const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(t.query)}&region=br&language=pt-BR&key=${apiKey}`;
                const res = await fetchWithTimeout(url, {}, 8000);
                const data = (await res.json());
                if (data.status === 'OK' && data.results && data.results.length > 0) {
                    const top = data.results[0];
                    const loc = top.geometry?.location;
                    const locType = top.geometry?.location_type;
                    if (loc && !isNaN(loc.lat) && !isNaN(loc.lng)) {
                        let precisao = t.precisao;
                        if (precisao === 'exata' && locType === 'APPROXIMATE') {
                            precisao = 'aproximada_cidade';
                        }
                        return {
                            lat: Number(loc.lat),
                            lng: Number(loc.lng),
                            precisao,
                            provedor: 'google',
                            formattedAddress: top.formatted_address,
                        };
                    }
                }
                else if (data.status === 'REQUEST_DENIED' || data.status === 'OVER_QUERY_LIMIT') {
                    console.warn('[Google Geocode] Indisponível, caindo para Nominatim:', data.status, data.error_message);
                    break;
                }
            }
            catch (err) {
                console.warn('[Google Geocode] Erro na tentativa:', t.query, err);
            }
        }
    }
    // Fallback Nominatim (usando sempre a UF real, nunca hardcoded)
    for (let i = 0; i < tentativas.length; i++) {
        const t = tentativas[i];
        try {
            if (i > 0)
                await new Promise((r) => setTimeout(r, 1100));
            const res = await fetchWithTimeout(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(t.query)}`, { headers: { 'User-Agent': 'MagicRouteAPI/1.0' } }, 8000);
            const data = (await res.json());
            if (data && data[0]) {
                const lat = parseFloat(data[0].lat);
                const lng = parseFloat(data[0].lon);
                if (!isNaN(lat) && !isNaN(lng)) {
                    return {
                        lat,
                        lng,
                        precisao: t.precisao,
                        provedor: 'nominatim',
                        formattedAddress: data[0].display_name,
                    };
                }
            }
        }
        catch (err) {
            console.warn('[Nominatim Geocode] Erro na tentativa:', t.query, err);
        }
    }
    return null;
}
async function getDirectionsETA(origin, destination, waypoints, optimize = false) {
    try {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;
        if (!apiKey) {
            throw new Error('GOOGLE_MAPS_API_KEY is not defined in backend');
        }
        const originStr = `${origin.lat},${origin.lng}`;
        const destStr = `${destination.lat},${destination.lng}`;
        const waypointsFormatted = waypoints.map(w => `${w.lat},${w.lng}`).join('|');
        const waypointsParam = waypointsFormatted ? `${optimize ? 'optimize:true|' : ''}${waypointsFormatted}` : '';
        const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${originStr}&destination=${destStr}${waypointsParam ? `&waypoints=${waypointsParam}` : ''}&key=${apiKey}`;
        const res = await fetchWithTimeout(url, {}, 15000);
        const data = await res.json();
        if (data.status !== 'OK') {
            console.error('Google Directions API Error:', data.status, data.error_message);
            return null;
        }
        return {
            legs: data.routes[0]?.legs || [],
            waypoint_order: data.routes[0]?.waypoint_order || []
        };
    }
    catch (error) {
        console.error('Error fetching Google Directions:', error);
        return null;
    }
}
//# sourceMappingURL=google.service.js.map