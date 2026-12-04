import type { ElementRef } from '@angular/core';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonMenuButton,
  IonRefresher,
  IonRefresherContent,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { callOutline, mapOutline, navigateOutline, refreshOutline } from 'ionicons/icons';
import * as L from 'leaflet';

import type { Delivery, LatLng } from '../services/deliveries.service';
import {
  DeliveriesService,
  addressLines,
  directionsUrl,
  formatDistance,
  formatDuration,
  phoneOf,
} from '../services/deliveries.service';

type View = 'map' | 'list';
const VIEW_KEY = 'deliveries.view';

// Portugal, while there's nothing to show
const DEFAULT_CENTER: L.LatLngTuple = [39.5, -8.0];

@Component({
  selector: 'app-deliveries',
  templateUrl: 'deliveries.page.html',
  styleUrls: ['deliveries.page.scss'],
  imports: [
    IonBadge,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonItem,
    IonLabel,
    IonList,
    IonMenuButton,
    IonRefresher,
    IonRefresherContent,
    IonSegment,
    IonSegmentButton,
    IonSpinner,
    IonText,
    IonTitle,
    IonToolbar,
  ],
})
export class DeliveriesPage {
  private service = inject(DeliveriesService);
  private mapElement = viewChild.required<ElementRef<HTMLElement>>('map');

  protected readonly addressLines = addressLines;
  protected readonly formatDistance = formatDistance;
  protected readonly formatDuration = formatDuration;
  protected readonly phoneOf = phoneOf;

  protected readonly view = signal<View>(localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'map');
  protected readonly loading = signal(false);
  protected readonly locating = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly deliveries = signal<Delivery[]>([]);
  protected readonly origin = signal<LatLng | null>(null);
  private readonly locationError = signal<string | null>(null);
  private readonly warnings = signal<string[]>([]);
  private readonly routing = signal<'road' | 'straight' | null>(null);

  protected readonly unlocated = computed(() => this.deliveries().filter((d) => d.lat === null));

  /** What the list should explain: no location, distances in a straight line, API warnings */
  protected readonly notes = computed(() => {
    const notes = [...this.warnings()];
    const noLocation = this.locationError();
    if (noLocation) notes.unshift(`${noLocation} As entregas não estão ordenadas pela distância.`);
    else if (this.routing() === 'straight') notes.push('Distâncias em linha reta.');
    return notes;
  });

  private map?: L.Map;
  private markers = L.layerGroup();
  private markerByKey = new Map<string, L.Marker>();

  constructor() {
    addIcons({ callOutline, mapOutline, navigateOutline, refreshOutline });
  }

  ionViewDidEnter(): void {
    this.ensureMap();
    if (!this.loading() && !this.deliveries().length && !this.error()) this.load();
  }

  protected setView(view: View): void {
    this.view.set(view);
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Remembering the view is only a convenience
    }
    // The map was hidden: it has to measure its box again
    if (view === 'map') setTimeout(() => this.map?.invalidateSize());
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.locating.set(true);
      const located = await this.service.locate();
      this.locating.set(false);
      this.origin.set(located.position);
      this.locationError.set(located.error ?? null);

      const result = await this.service.list(located.position);
      this.deliveries.set(result.deliveries);
      this.warnings.set(result.warnings);
      this.routing.set(result.routing);
      this.drawMarkers();
    } catch {
      this.error.set('Sem ligação à API. Verifica a internet e tenta de novo.');
    } finally {
      this.locating.set(false);
      this.loading.set(false);
    }
  }

  protected async refresh(event: CustomEvent): Promise<void> {
    await this.load();
    (event.target as HTMLIonRefresherElement).complete();
  }

  /** Time to get there, how good the location is and the status: "14 min · Em entrega" */
  protected details(d: Delivery): string {
    const hasAddress = addressLines(d).some(Boolean);
    return [
      d.duration !== null ? formatDuration(d.duration) : '',
      d.lat === null && hasAddress ? 'Morada não encontrada no mapa' : '',
      d.precision && d.precision !== 'address' ? 'localização aproximada' : '',
      d.status_label,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected showOnMap(d: Delivery): void {
    this.setView('map');
    setTimeout(() => {
      const marker = this.markerByKey.get(d.key);
      if (!marker || !this.map) return;
      this.map.setView(marker.getLatLng(), Math.max(this.map.getZoom(), 15));
      marker.openPopup();
    }, 50);
  }

  protected navigate(d: Delivery): void {
    this.openExternal(directionsUrl(d));
  }

  protected call(phone: string): void {
    this.openExternal(`tel:${phone}`);
  }

  // In the app, leaving the page hands the link to the phone (maps app, dialer); in the browser,
  // a new tab keeps this one
  private openExternal(url: string): void {
    if (Capacitor.isNativePlatform() || url.startsWith('tel:')) window.location.href = url;
    else window.open(url, '_blank', 'noopener');
  }

  private ensureMap(): void {
    if (this.map) {
      this.map.invalidateSize();
      return;
    }
    this.map = L.map(this.mapElement().nativeElement, { zoomControl: true }).setView(DEFAULT_CENTER, 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(this.map);
    this.markers.addTo(this.map);
    if (this.deliveries().length) this.drawMarkers();
  }

  /** One pin per address (orders to the same place share it), plus the phone's location */
  private drawMarkers(): void {
    if (!this.map) return;
    this.markers.clearLayers();
    this.markerByKey.clear();

    const groups = new Map<string, Delivery[]>();
    for (const d of this.deliveries()) {
      if (d.lat === null || d.lng === null) continue;
      const key = `${d.lat.toFixed(5)},${d.lng.toFixed(5)}`;
      groups.set(key, [...(groups.get(key) ?? []), d]);
    }

    const bounds: L.LatLngTuple[] = [];
    for (const group of groups.values()) {
      const first = group[0];
      const position: L.LatLngTuple = [first.lat!, first.lng!];
      const kind = group.every((d) => d.source === 'manual')
        ? 'manual'
        : group.some((d) => d.source === 'manual')
          ? 'mixed'
          : 'online';
      const marker = L.marker(position, {
        icon: L.divIcon({
          className: 'pin-marker',
          html: `<div class="pin pin-${kind}">${group.length > 1 ? `<span>${group.length}</span>` : ''}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 28],
          popupAnchor: [0, -26],
        }),
        title: group.map((d) => `${d.number} ${d.name}`).join(', '),
        alt: group.map((d) => `${d.number} ${d.name}`).join(', '),
        keyboard: true,
      });
      marker.bindPopup(() => this.popup(group));
      marker.addTo(this.markers);
      for (const d of group) this.markerByKey.set(d.key, marker);
      bounds.push(position);
    }

    const origin = this.origin();
    if (origin) {
      L.circleMarker([origin.lat, origin.lng], {
        radius: 8,
        color: '#fff',
        weight: 3,
        fillColor: '#1a73e8',
        fillOpacity: 1,
      })
        .bindTooltip('Estou aqui')
        .addTo(this.markers);
      bounds.push([origin.lat, origin.lng]);
    }

    if (bounds.length > 1) this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    else if (bounds.length === 1) this.map.setView(bounds[0], 14);
  }

  // Built from DOM nodes (not HTML text), so names and addresses can't inject markup
  private popup(group: Delivery[]): HTMLElement {
    const box = document.createElement('div');
    box.className = 'popup';
    for (const d of group) {
      const item = document.createElement('div');
      item.className = 'popup-item';
      const title = document.createElement('strong');
      title.textContent = `${d.number} · ${d.name}`;
      item.append(title);
      for (const line of addressLines(d).filter(Boolean)) {
        const p = document.createElement('div');
        p.textContent = line;
        item.append(p);
      }
      const meta = document.createElement('div');
      meta.className = 'popup-meta';
      meta.textContent = [
        d.distance !== null ? formatDistance(d.distance) : '',
        d.duration !== null ? formatDuration(d.duration) : '',
        d.status_label,
      ]
        .filter(Boolean)
        .join(' · ');
      item.append(meta);

      const actions = document.createElement('div');
      actions.className = 'popup-actions';
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = 'Navegar';
      go.addEventListener('click', () => this.navigate(d));
      actions.append(go);
      const phone = phoneOf(d);
      if (phone) {
        const call = document.createElement('button');
        call.type = 'button';
        call.textContent = 'Ligar';
        call.addEventListener('click', () => this.call(phone));
        actions.append(call);
      }
      item.append(actions);
      box.append(item);
    }
    return box;
  }
}
