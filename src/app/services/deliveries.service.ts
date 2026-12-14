import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

import { environment } from '../../environments/environment';

export interface LatLng {
  lat: number;
  lng: number;
}

/** An order still to deliver, online or manual, as the Mindy API returns it (GET /api/deliveries) */
export interface Delivery {
  key: string;
  source: 'online' | 'manual';
  id: number;
  /** "#5001" for an online order, "M12" for a manual one */
  number: string;
  name: string;
  /** Phone or email */
  contact: string;
  status: 'processing' | 'on-hold' | 'em-entrega';
  status_label: string;
  total: number;
  item_count: number;
  created_at: string;
  address: { address1: string; address2: string; postcode: string; city: string; country: string };
  /** Coordinates of the address; null when it wasn't found */
  lat: number | null;
  lng: number | null;
  /** What matched the coordinates: the full address, only the postcode, or only the city */
  precision: 'address' | 'postcode' | 'city' | null;
  /** From the phone's location, in metres and seconds (by road, or in a straight line) */
  distance: number | null;
  duration: number | null;
}

export interface DeliveriesResult {
  origin: LatLng | null;
  /** How the distances were measured; null without the phone's location */
  routing: 'road' | 'straight' | null;
  warnings: string[];
  deliveries: Delivery[];
}

/** The phone's location, or the reason it isn't available */
export type Located = { position: LatLng; error?: undefined } | { position: null; error: string };

@Injectable({ providedIn: 'root' })
export class DeliveriesService {
  private readonly auth = inject(AuthService);
  /** The phone's current location (asks for permission the first time) */
  async locate(): Promise<Located> {
    try {
      if (Capacitor.isNativePlatform()) {
        const permission = await Geolocation.checkPermissions();
        if (permission.location !== 'granted' && permission.coarseLocation !== 'granted') {
          const asked = await Geolocation.requestPermissions();
          if (asked.location !== 'granted' && asked.coarseLocation !== 'granted') {
            return { position: null, error: 'Sem autorização para usar a localização.' };
          }
        }
      }
      const { coords } = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 15000,
        maximumAge: 60000,
      });
      return { position: { lat: coords.latitude, lng: coords.longitude } };
    } catch (e) {
      const message = (e as Error).message || '';
      return {
        position: null,
        error: /denied|permission/i.test(message)
          ? 'Sem autorização para usar a localização.'
          : 'Não foi possível obter a localização.',
      };
    }
  }

  /** Orders still to deliver, the nearest to `from` first */
  async list(from: LatLng | null): Promise<DeliveriesResult> {
    const params = from ? `?lat=${from.lat.toFixed(6)}&lng=${from.lng.toFixed(6)}` : '';
    // Addresses never looked up before are located one per second, so the first load can be slow
    const res = await this.auth.fetch(`${environment.apiUrl}/deliveries${params}`, {
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) throw new Error(`A API respondeu ${res.status}`);
    return res.json();
  }
}

const km = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });

/** "850 m", "12,3 km" */
export function formatDistance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${km.format(metres / 1000)} km`;
}

/** "8 min", "1 h 05 min" */
export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** The address on one or two lines: "Rua São José, 354" and "2750-134 Cascais" */
export function addressLines(d: Delivery): [string, string] {
  const street = [d.address.address1, d.address.address2].filter(Boolean).join(', ');
  return [street, [d.address.postcode, d.address.city].filter(Boolean).join(' ')];
}

/** Directions to the address in the phone's maps app */
export function directionsUrl(d: Delivery): string {
  const destination =
    d.lat !== null && d.lng !== null ? `${d.lat},${d.lng}` : addressLines(d).filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

/** The contact, when it is a phone number */
export function phoneOf(d: Delivery): string | null {
  const digits = d.contact.replace(/[\s().-]/g, '');
  return /^\+?\d{9,15}$/.test(digits) ? digits : null;
}
