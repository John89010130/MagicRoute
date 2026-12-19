export interface GeocodeResult {
    lat: number;
    lng: number;
    precisao: 'exata' | 'aproximada_bairro_cep' | 'aproximada_cidade';
    provedor: 'google' | 'nominatim';
    formattedAddress?: string;
}
export declare function geocodeAddress(params: {
    endereco?: string;
    bairro?: string;
    cidade?: string;
    uf?: string;
    cep?: string;
    pais?: string;
}): Promise<GeocodeResult | null>;
export declare function getDirectionsETA(origin: {
    lat: number;
    lng: number;
}, destination: {
    lat: number;
    lng: number;
}, waypoints: {
    lat: number;
    lng: number;
}[], optimize?: boolean): Promise<{
    legs: any;
    waypoint_order: any;
} | null>;
//# sourceMappingURL=google.service.d.ts.map