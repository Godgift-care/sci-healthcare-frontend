'use client';

import 'leaflet/dist/leaflet.css';

import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import { useRouter } from 'next/navigation';
import { prefetchDetail } from '@/lib/detail-prefetch';

import { providerLocation, type Provider, type ProviderLocation } from '@/lib/api';
import { clusterMapPoints } from '@/lib/maps';

/**
 * Map of clinics that have published coordinates.
 *
 * Free tiles from OpenStreetMap, no API key and no third-party SDK in the
 * initial bundle: Leaflet is imported on demand inside the effect and this
 * whole module is loaded lazily (see the home page), so read-only visits
 * that never open the map never download it.
 *
 * Markers are `circleMarker`s rather than the default icon, which would need
 * Leaflet's bundled image assets rewritten for the Next asset pipeline.
 * Clinics without a location are not passed in; the caller lists them
 * beside the map.
 */

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Popups are raw HTML, so anything from the API is escaped first. */
function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

type Located = { provider: Provider; location: ProviderLocation };

export function ClinicMap({
  providers,
  className = 'relative z-0 h-80 w-full overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-canvas)]',
}: {
  providers: Provider[];
  className?: string;
}) {
  const router = useRouter();
  const { t } = useLocaleContext();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const [mapReady, setMapReady] = useState(false);
  // Leaflet loads and draws inside an async effect, where a throw would be
  // an unhandled rejection. Keeping it and throwing it during render hands
  // it to the surrounding error boundary instead (#169).
  const [failure, setFailure] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;

    (async () => {
      const L = await import('leaflet');
      if (cancelled || !containerRef.current) return;

      leafletRef.current = L;
      map = L.map(containerRef.current, { scrollWheelZoom: false });
      mapRef.current = map;
      L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(
        map,
      );
      setMapReady(true);
    })().catch((err: unknown) => {
      if (!cancelled) setFailure(err ?? new Error('The map failed to load'));
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !mapReady) return;

    const markerLayer = L.layerGroup().addTo(map);
    const located: Located[] = providers
      .map((provider) => ({ provider, location: providerLocation(provider) }))
      .filter((item): item is Located => item.location !== null);
    const bounds = L.latLngBounds([]);
    for (const { location } of located) bounds.extend([location.lat, location.lng]);
    if (located.length > 0) {
      map.fitBounds(bounds.pad(0.25), { maxZoom: 12 });
    } else {
      map.setView([0, 0], 2);
    }

    const drawMarkers = () => {
      markerLayer.clearLayers();
      const points = located.map((item) => {
        const point = map.latLngToContainerPoint([
          item.location.lat,
          item.location.lng,
        ]);
        return { x: point.x, y: point.y, value: item };
      });

      for (const group of clusterMapPoints(points)) {
        if (group.length > 1) {
          const clusterBounds = L.latLngBounds(
            group.map(({ location }) => [location.lat, location.lng]),
          );
          const center = clusterBounds.getCenter();
          const icon = L.divIcon({
            className: '',
            html: `<span style="display:grid;width:40px;height:40px;place-items:center;border:2px solid white;border-radius:9999px;background:#0f766e;color:white;font-weight:700;box-shadow:0 1px 5px #0006">${group.length}</span>`,
            iconSize: [40, 40],
            iconAnchor: [20, 20],
          });
          const clusterMarker = L.marker(center, {
            icon,
            title: `${group.length} clinics. Zoom in to see individual clinics.`,
          })
            .addTo(markerLayer)
            .bindTooltip(`${group.length} clinics`);
          clusterMarker.on('click', () => {
            if (map.getZoom() < 17) {
              map.setView(center, Math.min(map.getZoom() + 3, 17));
              return;
            }
            const list = document.createElement('ul');
            for (const { provider } of group) {
              const item = document.createElement('li');
              const link = document.createElement('a');
              link.href = `/clinics/${encodeURIComponent(provider.address)}`;
              link.textContent = provider.name;
              item.append(link);
              list.append(item);
            }
            L.popup().setLatLng(center).setContent(list).openOn(map);
          });
          continue;
        }

        const item = group[0];
        if (!item) continue;
        const { provider, location } = item;
        const popup = document.createElement('div');
        popup.innerHTML = `<strong>${escapeHtml(provider.name)}</strong><br>${escapeHtml(provider.country)}<br>`;
        const link = document.createElement('a');
        link.href = `/clinics/${encodeURIComponent(provider.address)}`;
        link.textContent = 'View clinic';
        const warm = () =>
          prefetchDetail({ kind: 'clinic', id: provider.address }, (href) =>
            router.prefetch(href),
          );
        link.addEventListener('mouseenter', warm);
        link.addEventListener('focus', warm);
        link.addEventListener('click', (event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          router.push(link.getAttribute('href')!);
        });
        popup.append(link);
        const directions = directionsLinks(location, provider.name);
        if (directions) {
          popup.append(document.createElement('br'));
          const mapLink = document.createElement('a');
          mapLink.href = directions.web;
          mapLink.target = '_blank';
          mapLink.rel = 'noreferrer';
          mapLink.textContent = t('clinic.openInOpenStreetMap');
          popup.append(mapLink);
        }
        L.circleMarker([location.lat, location.lng], {
          radius: 8,
          color: '#0f766e',
          weight: 2,
          fillColor: '#0f766e',
          fillOpacity: 0.85,
        })
          .addTo(markerLayer)
          .bindPopup(popup);
      }
    };

    drawMarkers();
    map.on('moveend zoomend', drawMarkers);
    return () => {
      map.off('moveend zoomend', drawMarkers);
      markerLayer.remove();
    };
  }, [mapReady, providers, router, t]);

  if (failure) throw failure;

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Map of ${providers.length} clinic${
        providers.length === 1 ? '' : 's'
      } with published locations`}
      className={className}
    />
  );
}
