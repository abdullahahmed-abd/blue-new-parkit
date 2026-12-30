import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Images, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import { DEFAULT_REGION } from '../config/env';
import { ageMin, fits } from '../world/data';
import { tier } from '../lib/clock';
import { useT } from '../lib/i18n';
import {
  getLocalStreetsGeoJSON,
  haversineMeters,
  posToLngLat,
  prepareRouteSampler,
  radiusCircleGeoJSON,
  sampleRouteArrowsGeoJSON,
  spaceKerbGeoJSONFeature,
  spaceLngLat,
  spreadOverlappingPlaces,
  xyToLngLat,
} from '../lib/geoCoords';
import { Ico } from '../ui/Icon';
import { C } from '../theme/colors';
import { bw, ms, s, vs } from '../theme/responsive';
import { din } from '../theme/typography';

// MapLibre zoom levels mapped from the original ZOOMS = [0.75, 1.3, 2.8]
export const ZOOMS = [15.2, 16.4, 17.6];

const BASE_MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const ROUTE_ARROW_IMG = require('../assets/route-arrow.png');

function MapButton({ icon, label, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: s(44),
        height: s(44),
        backgroundColor: pressed ? C.pressBlue : '#fff',
        borderWidth: bw(2),
        borderColor: C.blue,
        borderRadius: ms(8, 0.4),
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 3,
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
      })}
    >
      <Ico n={icon} s={20} c={C.blue} w={icon === 'locate' ? 2.6 : 3} />
    </Pressable>
  );
}

const YouDot = memo(function YouDot({ heading }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(anim, {
        toValue: 1,
        duration: 2000,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);

  const hasHeading = typeof heading === 'number' && Number.isFinite(heading);

  return (
    <View style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
      <Animated.View
        style={{
          position: 'absolute',
          width: 30,
          height: 30,
          borderRadius: 15,
          backgroundColor: C.blue,
          opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0.32, 0] }),
          transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.7] }) }],
        }}
      />
      {hasHeading ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: 42,
            height: 42,
            alignItems: 'center',
            transform: [{ rotate: `${Math.round(heading)}deg` }],
          }}
        >
          <View
            style={{
              width: 0,
              height: 0,
              borderLeftWidth: 6,
              borderRightWidth: 6,
              borderBottomWidth: 10,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: C.blue,
              marginTop: 1,
            }}
          />
        </View>
      ) : null}
      <View
        style={{
          width: 18,
          height: 18,
          borderRadius: 9,
          backgroundColor: C.blue,
          borderWidth: 3.5,
          borderColor: '#fff',
        }}
      />
    </View>
  );
});

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

const FlowingRouteArrows = memo(function FlowingRouteArrows({ routeCoordinates, liveZoom }) {
  const [arrowPhase, setArrowPhase] = useState(0);
  const routeSampler = useMemo(
    () => prepareRouteSampler(routeCoordinates),
    [routeCoordinates],
  );

  useEffect(() => {
    if (!routeSampler) {
      setArrowPhase(0);
      return undefined;
    }
    const timer = setInterval(() => {
      setArrowPhase((prev) => (prev + 50 / 900) % 1);
    }, 50);
    return () => clearInterval(timer);
  }, [routeSampler]);

  const routeArrowsGeoJSON = useMemo(() => {
    if (!routeSampler) return EMPTY_FC;
    const metersPerPx =
      (156543.03 * Math.cos((routeSampler.centerLat * Math.PI) / 180)) /
      Math.pow(2, liveZoom);
    const spacingMeters = Math.max(8, 26 * metersPerPx);
    return sampleRouteArrowsGeoJSON(routeSampler, arrowPhase, spacingMeters, 55);
  }, [routeSampler, arrowPhase, liveZoom]);

  return (
    <GeoJSONSource id="active-route-arrows-src" data={routeArrowsGeoJSON}>
      <Layer
        id="route-arrows-layer"
        type="symbol"
        layout={{
          'icon-image': 'route-arrow',
          'icon-size': 0.24,
          'icon-rotate': ['get', 'bearing'],
          'icon-rotation-alignment': 'map',
          'icon-pitch-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        }}
      />
    </GeoJSONSource>
  );
});

const SpacePin = memo(function SpacePin({ active, tight, stale, fresh, matchedVehicle, reported, isBackend, onPress }) {
  const fill = reported
    ? C.greyLt
    : isBackend
      ? (matchedVehicle ? C.green : C.blue)
      : (tight || stale ? C.greyLt : matchedVehicle ? C.green : C.blue);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      style={{ padding: 4 }}
    >
      <View
        style={{
          width: matchedVehicle ? 30 : 26,
          height: matchedVehicle ? 30 : 26,
          borderRadius: 7,
          backgroundColor: fill,
          borderWidth: active ? 2.5 : matchedVehicle ? 2 : 0,
          borderColor: active ? C.ink : matchedVehicle ? '#fff' : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
          elevation: matchedVehicle ? 4 : 1,
        }}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 2,
            left: 2,
            right: 2,
            bottom: 2,
            borderRadius: 4,
            borderWidth: 1.6,
            borderColor: '#fff',
          }}
        />
        <Text style={din(matchedVehicle ? 15 : 14, 0, '#fff', { textTransform: 'none', lineHeight: 17 })}>P</Text>
      </View>
      {!reported && ((fresh && !tight) || matchedVehicle) ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 11,
            height: 11,
            borderRadius: 6,
            backgroundColor: C.green,
            borderWidth: 2,
            borderColor: '#fff',
          }}
        />
      ) : null}
    </Pressable>
  );
});

const SavedPlacePin = memo(function SavedPlacePin({ place, selected, labelText, onPress }) {
  const icon = place.label === 'HOME' ? 'home' : place.label === 'OFFICE' ? 'briefcase' : 'pin';
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={labelText}
      style={{ alignItems: 'center', padding: 2 }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 8,
          backgroundColor: selected ? C.blue : '#fff',
          borderWidth: 2,
          borderColor: selected ? '#fff' : C.blue,
          elevation: selected ? 6 : 3,
          shadowColor: '#000',
          shadowOpacity: 0.18,
          shadowRadius: 4,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        <Ico n={icon} s={13} c={selected ? '#fff' : C.blue} w={2.6} />
        <Text
          numberOfLines={1}
          style={[
            din(10.5, 0.4, selected ? '#fff' : C.ink, { textTransform: 'none' }),
            { maxWidth: 110 },
          ]}
        >
          {labelText}
        </Text>
      </View>
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: 5,
          borderRightWidth: 5,
          borderTopWidth: 6,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderTopColor: selected ? C.blue : C.blue,
          marginTop: -1,
        }}
      />
    </Pressable>
  );
});

const CarPin = memo(function CarPin({ label }) {
  return (
    <View style={{ alignItems: 'center' }} pointerEvents="none">
      <View
        style={{
          paddingHorizontal: 10,
          height: 26,
          borderRadius: 6,
          backgroundColor: C.blue,
          borderWidth: 2.5,
          borderColor: '#fff',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={din(12, 1, '#fff')}>{label}</Text>
      </View>
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: 6,
          borderRightWidth: 6,
          borderTopWidth: 7,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderTopColor: C.blue,
          marginTop: -1,
        }}
      />
      <View
        style={{
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: C.ink,
          borderWidth: 2,
          borderColor: '#fff',
          marginTop: 1,
        }}
      />
    </View>
  );
});

function toBounds(points) {
  const lngs = points.map((pt) => pt[0]);
  const lats = points.map((pt) => pt[1]);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const padLon = Math.max(0.0005, (east - west) * 0.12);
  const padLat = Math.max(0.0005, (north - south) * 0.12);
  return [west - padLon, south - padLat, east + padLon, north + padLat];
}

export function KerbMap(p) {
  const t = useT();
  const cameraRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const initialZoom = ZOOMS[p.zoom ?? 1] ?? ZOOMS[1];
  const currentZoomRef = useRef(initialZoom);
  const hasCenteredRef = useRef(false);
  const lastPlaceKeyRef = useRef(null);
  const [liveZoom, setLiveZoom] = useState(initialZoom);
  const [liveBearing, setLiveBearing] = useState(0);

  const spreadPlaces = useMemo(
    () => spreadOverlappingPlaces(p.savedPlaces ?? []),
    [p.savedPlaces],
  );

  const activeRadiusTarget = p.alertSession ?? p.selectedPlace ?? p.selectedRoad ?? null;

  const placeRadiusGeoJSON = useMemo(() => {
    if (!activeRadiusTarget) return EMPTY_FC;
    return radiusCircleGeoJSON(
      activeRadiusTarget.longitude,
      activeRadiusTarget.latitude,
      p.placeRadiusMeters ?? 400,
    );
  }, [activeRadiusTarget, p.placeRadiusMeters]);

  const alertCenter = p.alertSpot ?? p.alertSession;
  const selectedPlaceKey = alertCenter ? JSON.stringify([p.alertSession?.sessionId,alertCenter.latitude,alertCenter.longitude]) : activeRadiusTarget
    ? `${activeRadiusTarget.id ?? activeRadiusTarget.key ?? 'road'}:${p.placeRadiusMeters ?? 400}`
    : null;

  const pickedLngLat = useMemo(
    () =>
      p.pickedCoord &&
      typeof p.pickedCoord.longitude === 'number' &&
      typeof p.pickedCoord.latitude === 'number'
        ? [p.pickedCoord.longitude, p.pickedCoord.latitude]
        : null,
    [p.pickedCoord],
  );

  const youLngLat = useMemo(
    () => (p.you ? posToLngLat(p.you) : null),
    [p.you],
  );

  const carLngLat = useMemo(
    () => (p.carAt ? posToLngLat(p.carAt.pos) : null),
    [p.carAt],
  );

  const initialCenter = useMemo(() => {
    if (p.focus) return posToLngLat(p.focus);
    if (youLngLat) return youLngLat;
    return [DEFAULT_REGION.longitude, DEFAULT_REGION.latitude];
  }, [p.focus, youLngLat]);

  const routeCoordinates = useMemo(() => {
    if (!p.route) return [];
    if (Array.isArray(p.route.lngLats) && p.route.lngLats.length >= 2) {
      return p.route.lngLats;
    }
    if (Array.isArray(p.route.pts) && p.route.pts.length >= 2) {
      return p.route.pts.map(xyToLngLat);
    }
    return [];
  }, [p.route]);

  const routeGeoJSON = useMemo(() => {
    if (routeCoordinates.length < 2) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'active-route',
          properties: {},
          geometry: { type: 'LineString', coordinates: routeCoordinates },
        },
      ],
    };
  }, [routeCoordinates]);

  const localStreetsGeoJSON = useMemo(() => getLocalStreetsGeoJSON(), []);

  const takenKerbsGeoJSON = useMemo(() => {
    const features = (p.allSpaces ?? [])
      .filter((sp) => sp.status !== 'free')
      .map((sp) => spaceKerbGeoJSONFeature(sp, { status: sp.status }));
    return { type: 'FeatureCollection', features };
  }, [p.allSpaces]);

  const freeKerbsGeoJSON = useMemo(() => {
    const repSet = new Set(Array.isArray(p.reportedIds) ? p.reportedIds : []);
    const features = (p.spaces ?? []).map((sp) => {
      const tt = tier(ageMin(sp, p.now));
      const tight = !fits(p.car, sp);
      const isRep = Boolean(sp.isReported ?? repSet.has(sp.id));
      const isGray = isRep || (!sp.isBackend && (tight || tt === 'g3'));
      return spaceKerbGeoJSONFeature(sp, {
        color: isGray ? C.greyLt : C.green,
        opacity: !sp.isBackend && tt === 'g2' && !tight ? 0.72 : 1,
        width: p.selected === sp.id ? 7 : 5,
      });
    });
    return { type: 'FeatureCollection', features };
  }, [p.spaces, p.now, p.car, p.selected, p.reportedIds]);

  // Compute target camera view from props (`fit`, `focus`, `you`, `zoom`)
  const targetFitPoints = useMemo(() => {
    if (p.followUser) return [];
    const pts = [];
    if (Array.isArray(p.fit) && p.fit.length) {
      for (const q of p.fit) pts.push(posToLngLat(q));
    }
    for (const coord of routeCoordinates) pts.push(coord);
    return pts;
  }, [p.followUser, p.fit, routeCoordinates]);

  const fitKey = targetFitPoints.map((c) => `${c[0].toFixed(4)},${c[1].toFixed(4)}`).join('|');
  const focusLngLat = useMemo(
    () => (p.focus ? posToLngLat(p.focus) : youLngLat ?? [DEFAULT_REGION.longitude, DEFAULT_REGION.latitude]),
    [p.focus, youLngLat],
  );
  const focusKey = `${focusLngLat[0].toFixed(5)},${focusLngLat[1].toFixed(5)}`;

  const recenterCamera = useCallback(
    (animated = true, force = false) => {
      if (!cameraRef.current) return;
      const duration = animated ? 420 : 0;

      if (targetFitPoints.length >= 2 && (!p.followUser || !youLngLat)) {
        const bounds = toBounds(targetFitPoints);
        const spanDeg = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1], 0.0005);
        const fitZoom = Math.max(8, Math.min(18.5, Math.log2(360 / spanDeg) - 0.5));
        currentZoomRef.current = fitZoom;
        setLiveZoom(fitZoom);
        cameraRef.current.fitBounds(bounds, {
          padding: {
            top: 32 + (p.controlsTopOffset ?? 0),
            right: p.hideControls ? 28 : 74,
            bottom: 32,
            left: 28,
          },
          duration,
          easing: animated ? 'ease' : undefined,
        });
        hasCenteredRef.current = true;
        if (force) setDirty(false);
        return;
      }

      if (selectedPlaceKey && activeRadiusTarget) {
        const rad = p.placeRadiusMeters ?? 400;
        const radZoom = rad >= 800 ? 14.3 : rad >= 400 ? 15.2 : 16.1;
        if (lastPlaceKeyRef.current !== selectedPlaceKey || force) {
          lastPlaceKeyRef.current = selectedPlaceKey;
          currentZoomRef.current = radZoom;
          setLiveZoom(radZoom);
          cameraRef.current.easeTo({
            center: alertCenter ? [alertCenter.longitude,alertCenter.latitude] : [activeRadiusTarget.longitude, activeRadiusTarget.latitude],
            zoom: radZoom,
            duration,
            easing: animated ? 'ease' : undefined,
          });
          hasCenteredRef.current = true;
          if (force) setDirty(false);
          return;
        }
      } else {
        lastPlaceKeyRef.current = null;
      }

      if (!hasCenteredRef.current) {
        const startZoom = ZOOMS[p.zoom ?? 1] ?? ZOOMS[1];
        currentZoomRef.current = startZoom;
        setLiveZoom(startZoom);
        cameraRef.current.setStop({
          center: focusLngLat,
          zoom: startZoom,
          duration,
          easing: animated ? 'ease' : undefined,
        });
        hasCenteredRef.current = true;
      } else {
        // Keep the user's current zoom level while moving center to follow the live pointer
        cameraRef.current.easeTo({
          center: focusLngLat,
          duration,
          easing: animated ? 'ease' : undefined,
        });
      }
      if (force) setDirty(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitKey, focusKey, selectedPlaceKey, p.followUser, p.zoom, p.hideControls, p.controlsTopOffset],
  );

  useEffect(() => {
    if (selectedPlaceKey) {
      setDirty(false);
    }
  }, [selectedPlaceKey]);

  useEffect(() => {
    if (!mapReady) return;
    if (dirty && !selectedPlaceKey) return;
    recenterCamera(hasCenteredRef.current, false);
  }, [mapReady, dirty, selectedPlaceKey, recenterCamera]);

  const zoomBy = useCallback((delta) => {
    if (!cameraRef.current) return;
    const nextZoom = Math.max(3, Math.min(20, currentZoomRef.current + delta));
    currentZoomRef.current = nextZoom;
    setLiveZoom(nextZoom);
    cameraRef.current.zoomTo(nextZoom, { duration: 220, easing: 'ease' });
  }, []);

  const syncCameraFromEvent = useCallback((e) => {
    const z = e?.nativeEvent?.zoom;
    if (typeof z === 'number' && Number.isFinite(z)) {
      currentZoomRef.current = z;
      setLiveZoom((prev) => (Math.abs(prev - z) >= 0.15 ? z : prev));
    }
    const b = e?.nativeEvent?.bearing;
    if (typeof b === 'number' && Number.isFinite(b)) {
      setLiveBearing((prev) => (Math.abs(prev - b) >= 1 ? b : prev));
    }
  }, []);

  const onRegionIsChanging = useCallback((e) => {
    syncCameraFromEvent(e);
  }, [syncCameraFromEvent]);

  const onRegionDidChange = useCallback((e) => {
    syncCameraFromEvent(e);
    if (e?.nativeEvent?.userInteraction) {
      const center = e?.nativeEvent?.center;
      if (Array.isArray(center) && center.length >= 2 && youLngLat) {
        const pannedMeters = haversineMeters(
          center[1],
          center[0],
          youLngLat[1],
          youLngLat[0],
        );
        // Pinch-zooming or 360-rotating near the pointer keeps follow-mode active; only panning away pauses follow
        if (pannedMeters > 45) {
          setDirty(true);
        }
      } else {
        setDirty(true);
      }
    }
  }, [syncCameraFromEvent, youLngLat]);

  const frameStyle = p.flush
    ? null
    : { borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4) };

  const controlsTop = 8 + (p.controlsTopOffset ?? 0);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={p.label ?? t('Map of the streets around you', 'Karte der Straßen um dich herum')}
      style={[
        { backgroundColor: C.mapBg, overflow: 'hidden' },
        frameStyle,
        p.fill ? { flex: 1, minHeight: 0 } : { height: vs(p.height ?? 260) },
        p.style,
      ]}
    >
      <Map
        mapStyle={BASE_MAP_STYLE}
        style={{ flex: 1 }}
        attribution={false}
        logo={false}
        compass={p.interactive !== false}
        compassPosition={{ top: 8 + (p.controlsTopOffset ?? 0), left: 8 }}
        dragPan={p.interactive !== false}
        touchZoom={p.interactive !== false}
        doubleTapZoom={p.interactive !== false}
        doubleTapHoldZoom={p.interactive !== false}
        touchRotate={p.interactive !== false}
        touchPitch={p.interactive !== false}
        onDidFinishLoadingMap={() => setMapReady(true)}
        onRegionIsChanging={onRegionIsChanging}
        onRegionDidChange={onRegionDidChange}
        onPress={(e) => {
          if (!p.onMapPress) return;
          const c = e?.geometry?.coordinates ?? e?.nativeEvent?.lngLat;
          if (Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])) {
            p.onMapPress({ longitude: c[0], latitude: c[1] });
          }
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: initialCenter,
            zoom: ZOOMS[p.zoom ?? 1] ?? ZOOMS[1],
          }}
          minZoom={3}
          maxZoom={20}
        />

        {/* Local Ehrenfeld road network (guarantees crisp Signalblau streets even offline) */}
        <GeoJSONSource id="local-streets-src" data={localStreetsGeoJSON}>
          <Layer
            id="local-streets-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': C.casing,
              'line-width': ['case', ['==', ['get', 'cls'], 'main'], 11, 7],
              'line-opacity': 0.5,
            }}
          />
          <Layer
            id="local-streets-fill"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#FFFFFF',
              'line-width': ['case', ['==', ['get', 'cls'], 'main'], 8, 5],
              'line-opacity': 0.65,
            }}
          />
        </GeoJSONSource>

        {/* Occupied / taken kerb lines */}
        <GeoJSONSource id="taken-kerbs-src" data={takenKerbsGeoJSON}>
          <Layer
            id="taken-kerbs-line"
            type="line"
            paint={{
              'line-color': C.casing,
              'line-width': 3,
              'line-opacity': 0.9,
            }}
          />
        </GeoJSONSource>

        {/* Free parking kerb lines */}
        <GeoJSONSource id="free-kerbs-src" data={freeKerbsGeoJSON}>
          <Layer
            id="free-kerbs-casing"
            type="line"
            paint={{
              'line-color': '#FFFFFF',
              'line-width': 9,
            }}
          />
          <Layer
            id="free-kerbs-line"
            type="line"
            paint={{
              'line-color': ['get', 'color'],
              'line-width': ['get', 'width'],
              'line-opacity': ['get', 'opacity'],
            }}
          />
        </GeoJSONSource>

        {/* Active driving / walking route (dashed line on straight-line fallback, animated chevron arrows on OSRM route) */}
        <Images images={{ 'route-arrow': ROUTE_ARROW_IMG }} />
        <GeoJSONSource id="active-route-src" data={routeGeoJSON}>
          <Layer
            id="route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': '#FFFFFF',
              'line-width': p.route?.isFallback ? 10 : 14,
            }}
          />
          {p.route?.isFallback ? (
            <Layer
              id="route-line-dashed"
              type="line"
              layout={{ 'line-cap': 'butt', 'line-join': 'round' }}
              paint={{
                'line-color': C.blue,
                'line-width': 6,
                'line-dasharray': [2.2, 1.8],
              }}
            />
          ) : (
            <Layer
              id="route-line"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': C.blue,
                'line-width': 10,
              }}
            />
          )}
        </GeoJSONSource>
        {!p.route?.isFallback ? (
          <FlowingRouteArrows routeCoordinates={routeCoordinates} liveZoom={liveZoom} />
        ) : null}

        {/* Search radius circle around active Saved Place */}
        <GeoJSONSource id="saved-place-radius-src" data={placeRadiusGeoJSON}>
          <Layer
            id="saved-place-radius-fill"
            type="fill"
            paint={{
              'fill-color': C.blue,
              'fill-opacity': 0.1,
            }}
          />
          <Layer
            id="saved-place-radius-stroke"
            type="line"
            paint={{
              'line-color': C.blue,
              'line-width': 2.5,
              'line-opacity': 0.75,
            }}
          />
        </GeoJSONSource>

        {/* Interactive P badges for free slots */}
        {(p.spaces ?? []).map((sp) => {
          const tt = tier(ageMin(sp, p.now));
          const tight = !fits(p.car, sp);
          const isRep = Boolean(
            sp.isReported ?? (Array.isArray(p.reportedIds) && p.reportedIds.includes(sp.id)),
          );
          const userVeh =
            typeof p.userVehicleType === 'string' && p.userVehicleType.trim()
              ? p.userVehicleType.trim().toUpperCase()
              : null;
          const slotVeh =
            typeof sp.vehicleType === 'string' && sp.vehicleType.trim()
              ? sp.vehicleType.trim().toUpperCase()
              : null;
          const matchedVehicle = Boolean(userVeh && slotVeh && userVeh === slotVeh);
          return (
            <Marker
              key={`pin-${sp.id}`}
              id={`pin-${sp.id}`}
              lngLat={spaceLngLat(sp)}
              anchor="center"
              onPress={() => p.onSelect?.(sp.id)}
            >
              <SpacePin
                active={p.selected === sp.id}
                tight={tight}
                stale={tt === 'g3'}
                fresh={tt === 'g1'}
                matchedVehicle={matchedVehicle}
                reported={isRep}
                isBackend={sp.isBackend}
                onPress={() => p.onSelect?.(sp.id)}
              />
            </Marker>
          );
        })}

        {/* Saved Places markers (HOME, OFFICE, OTHER — offset cleanly when clustered) */}
        {spreadPlaces.map((pl) => {
          const labelText =
            pl.label === 'HOME'
              ? t('Home', 'Zuhause')
              : pl.label === 'OFFICE'
                ? t('Office', 'Büro')
                : pl.name || t('Saved place', 'Ort');
          return (
            <Marker
              key={`saved-place-${pl.id}`}
              id={`saved-place-${pl.id}`}
              lngLat={pl.displayLngLat}
              anchor="bottom"
              onPress={() => p.onSelectPlace?.(pl.id)}
            >
              <SavedPlacePin
                place={pl}
                selected={p.selectedPlace?.id === pl.id}
                labelText={labelText}
                onPress={() => p.onSelectPlace?.(pl.id)}
              />
            </Marker>
          );
        })}

        {/* Selected searched road marker */}
        {p.selectedRoad && typeof p.selectedRoad.longitude === 'number' && typeof p.selectedRoad.latitude === 'number' ? (
          <Marker
            id="selected-road-marker"
            lngLat={[p.selectedRoad.longitude, p.selectedRoad.latitude]}
            anchor="bottom"
          >
            <SavedPlacePin
              place={{ label: 'OTHER', name: p.selectedRoad.label }}
              selected
              labelText={p.selectedRoad.label}
            />
          </Marker>
        ) : null}

        {/* Draft pin-drop coordinate marker when picking a new Saved Place */}
        {pickedLngLat ? (
          <Marker id="picked-place-marker" lngLat={pickedLngLat} anchor="bottom">
            <CarPin label={t('PIN', 'ORT')} />
          </Marker>
        ) : null}

        {/* Parked car / leaving kerb pin */}
        {carLngLat && p.carAt ? (
          <Marker id="car-marker" lngLat={carLngLat} anchor="bottom">
            <CarPin label={p.carAt.label} />
          </Marker>
        ) : null}

        {/* User live location dot (with directional heading cone adjusted for 360 map rotation) */}
        {youLngLat ? (
          <Marker id="you-marker" lngLat={youLngLat} anchor="center">
            <YouDot
              heading={
                typeof p.heading === 'number' && Number.isFinite(p.heading)
                  ? ((p.heading - liveBearing) % 360 + 360) % 360
                  : null
              }
            />
          </Marker>
        ) : null}
      </Map>

      {!p.hideControls && (
        <View style={{ position: 'absolute', right: 8, top: controlsTop, gap: 6, zIndex: 10 }}>
          <MapButton icon="plus" label={t('Zoom in', 'Vergrößern')} onPress={() => zoomBy(1)} />
          <MapButton icon="minus" label={t('Zoom out', 'Verkleinern')} onPress={() => zoomBy(-1)} />
          {dirty ? (
            <MapButton
              icon="locate"
              label={t('Back to my position', 'Zurück zu meiner Position')}
              onPress={() => {
                recenterCamera(true, true);
                p.onLocate?.();
              }}
            />
          ) : null}
        </View>
      )}

      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 8,
          bottom: 8,
          backgroundColor: 'rgba(255,255,255,.88)',
          borderRadius: 4,
          paddingVertical: 3,
          paddingHorizontal: 7,
        }}
      >
        <Text style={din(8, 0.9, C.grey)}>
          {t(
            '© OpenFreeMap · OpenMapTiles · OpenStreetMap contributors',
            '© OpenFreeMap · OpenMapTiles · OpenStreetMap-Mitwirkende',
          )}
        </Text>
      </View>
    </View>
  );
}
