"use client";

import { useEffect, useRef } from "react";
import type { Map as MlMap, Marker, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

/*
 * Мапи's own map: OpenFreeMap's free vector tiles (OpenStreetMap data, no key), recoloured in
 * Мапи's dark teal, with only streets, water, parks and place names: no shops, stops or ads.
 */

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

const C = {
  bg: "#0d2322",
  land: "#10292a",
  park: "#123a31",
  water: "#0b3742",
  building: "#132f2e",
  minor: "#1f4440",
  major: "#2f6b63",
  motorway: "#3f8a7f",
  rail: "#1f4542",
  boundary: "#3b6762",
  text: "#c3e3dc",
  textDim: "#8fb5ae",
  halo: "#0d2322",
};

let styleCache: Promise<StyleSpecification> | null = null;

function mapchoStyle(): Promise<StyleSpecification> {
  styleCache ??= fetch(STYLE_URL)
    .then((r) => r.json() as Promise<StyleSpecification>)
    .then((s) => {
      const layers = s.layers
        .filter((l) => !/aeroway|airport|shield|ice_shelf|glacier|dashline|pier/.test(l.id))
        .map((l) => {
          const id = l.id;
          const paint: Record<string, unknown> = { ...(("paint" in l && l.paint) || {}) };
          const layout: Record<string, unknown> = { ...(("layout" in l && l.layout) || {}) };
          if (l.type === "background") paint["background-color"] = C.bg;
          else if (l.type === "fill") {
            paint["fill-color"] = id.includes("water") ? C.water : id === "park" || id.includes("wood") ? C.park : id === "building" ? C.building : C.land;
            paint["fill-opacity"] = id === "building" ? 0.9 : 1;
            delete paint["fill-outline-color"];
            delete paint["fill-pattern"];
          } else if (l.type === "line") {
            paint["line-color"] = id.includes("waterway")
              ? C.water
              : id.includes("motorway")
                ? C.motorway
                : id.includes("major")
                  ? C.major
                  : id.includes("rail")
                    ? C.rail
                    : id.includes("boundary")
                      ? C.boundary
                      : C.minor;
            if (id.includes("casing")) paint["line-opacity"] = 0;
          } else if (l.type === "symbol") {
            paint["text-color"] = id.startsWith("highway") ? C.textDim : C.text;
            paint["text-halo-color"] = C.halo;
            paint["text-halo-width"] = 1.4;
            delete paint["icon-color"];
          }
          return { ...l, paint, layout } as typeof l;
        });
      return { ...s, layers };
    });
  return styleCache;
}

function pinElement(label: string, precise: boolean) {
  const el = document.createElement("div");
  el.className = "flex flex-col items-center";
  el.innerHTML = `
    <div class="mb-1 max-w-[260px] rounded-xl bg-white px-3 py-1.5 text-center shadow-lg shadow-black/30">
      <div data-label class="text-[13px] font-semibold leading-tight text-zinc-900"></div>
      <div class="mt-0.5 text-[10.5px] font-medium ${precise ? "text-emerald-600" : "text-amber-600"}">${precise ? "намерен до сградата" : "намерена улицата / мястото"}</div>
    </div>
    <svg width="30" height="38" viewBox="0 0 30 38" style="filter: drop-shadow(0 4px 6px rgba(0,0,0,.35))">
      <path d="M15 37C15 37 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 37 15 37Z" fill="#f43f5e" stroke="white" stroke-width="2"/>
      <circle cx="15" cy="14" r="5" fill="white"/>
    </svg>`;
  (el.querySelector("[data-label]") as HTMLElement).textContent = label;
  return el;
}

export function MapchoMap({ lat, lon, label, precise, className }: { lat: number; lon: number; label: string; precise: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);

  // The map, once.
  useEffect(() => {
    let gone = false;
    (async () => {
      const [ml, style] = await Promise.all([import("maplibre-gl"), mapchoStyle()]);
      if (gone || !box.current) return;
      // The bundler can't serve MapLibre's worker; a copy lives in public/maplibre (same version as the package).
      ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const m = new ml.Map({ container: box.current, style, center: [lon, lat], zoom: precise ? 16.5 : 15, attributionControl: { compact: true } });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
      marker.current = new ml.Marker({ element: pinElement(label, precise), anchor: "bottom" }).setLngLat([lon, lat]).addTo(m);
      map.current = m;
      // Credits folded into the small (i) button, not spread over the map.
      m.once("load", () => box.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
    })();
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new address: fly there and move the pin.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    marker.current?.remove();
    void import("maplibre-gl").then((ml) => {
      marker.current = new ml.Marker({ element: pinElement(label, precise), anchor: "bottom" }).setLngLat([lon, lat]).addTo(m);
      m.flyTo({ center: [lon, lat], zoom: precise ? 16.5 : 15, duration: 900 });
    });
  }, [lat, lon, label, precise]);

  return <div ref={box} className={className} />;
}
