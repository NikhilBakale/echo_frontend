import { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { X, MapPin } from 'lucide-react';

// Fix Leaflet default icon paths broken by Vite bundling
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

export interface MapPin {
  id: string;
  name: string;
  lat: number;
  lng: number;
  locationName: string;
  type: 'server' | 'standalone';
  clientCount?: number;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  pins: MapPin[];
}

// Small teardrop pin — red for server, green for standalone
function makePinIcon(type: 'server' | 'standalone') {
  const bg  = type === 'server' ? '#7f1d1d' : '#14532d';
  const brd = type === 'server' ? '#fca5a5' : '#86efac';
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;">
      <div style="
        width:16px;height:16px;
        border-radius:50% 50% 50% 0;
        background:${bg};
        border:2.5px solid ${brd};
        transform:rotate(-45deg);
        box-shadow:0 2px 5px rgba(0,0,0,0.38);
      "></div>
    </div>`;
  return L.divIcon({
    className: '',
    html,
    iconSize:    [16, 16],
    iconAnchor:  [8, 16],
    popupAnchor: [0, -20],
  });
}

// Individual marker — hover shows popup, click zooms
function PinMarker({ pin }: { pin: MapPin }) {
  const markerRef = useRef<L.Marker | null>(null);
  const map = useMap();
  return (
    <Marker
      ref={markerRef}
      position={[pin.lat, pin.lng]}
      icon={makePinIcon(pin.type)}
      eventHandlers={{
        mouseover: () => markerRef.current?.openPopup(),
        mouseout:  () => markerRef.current?.closePopup(),
        click:     () => map.flyTo([pin.lat, pin.lng], 10, { animate: true, duration: 1.0 }),
      }}
    >
      <Popup autoPan={false} closeButton={false} minWidth={140} className="compact-popup">
        <div style={{ fontFamily:'system-ui,sans-serif', fontSize:11, lineHeight:1.2, padding:'4px 0' }}>
          <div style={{ fontWeight:700, color:'#111' }}>
            {pin.name}{pin.type === 'server' && pin.clientCount !== undefined ? <span style={{ fontWeight:400, color:'#888' }}> ({pin.clientCount} Client{pin.clientCount !== 1 ? 's' : ''})</span> : null}
          </div>
          <div style={{ fontWeight:400, color:'#555', marginTop:0 }}>{pin.locationName || <em style={{color:'#bbb'}}>No location name</em>}</div>
          <div style={{ fontWeight:400, color:'#888', marginTop:0 }}>
            {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
          </div>
        </div>
      </Popup>
    </Marker>
  );
}

// Fit all pins in view on open
function BoundsController({ pins }: { pins: MapPin[] }) {
  const map = useMap();
  useEffect(() => {
    if (pins.length === 0) return;
    if (pins.length === 1) { map.setView([pins[0].lat, pins[0].lng], 11); return; }
    const bounds = L.latLngBounds(pins.map(p => [p.lat, p.lng]));
    map.fitBounds(bounds, { padding: [70, 70] });
  }, [pins, map]);
  return null;
}

export function NetworkMapModal({ isOpen, onClose, pins }: Props) {
  const validPins       = pins.filter(p => !(p.lat === 0 && p.lng === 0));
  const serverCount     = validPins.filter(p => p.type === 'server').length;
  const standaloneCount = validPins.filter(p => p.type === 'standalone').length;
  const noLocCount      = pins.length - validPins.length;

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const defaultCenter: [number, number] =
    validPins.length > 0 ? [validPins[0].lat, validPins[0].lng] : [20.5937, 78.9629];

  return (
    <div
      className="fixed inset-0 z-[9000] flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.70)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl flex flex-col"
        style={{ width: '96vw', maxWidth: 1400, height: '92vh' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[#0D6979]/10">
              <MapPin className="w-5 h-5 text-[#0D6979]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Network Map</h2>
              <p className="text-gray-400 text-xs">All recording station locations</p>
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center gap-5 mr-10">
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-full bg-red-500 border-2 border-white shadow" />
              <span className="text-xs text-gray-600 font-medium">
                {serverCount} Server{serverCount !== 1 ? 's' : ''}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-full bg-green-600 border-2 border-white shadow" />
              <span className="text-xs text-gray-600 font-medium">
                {standaloneCount} Standalone{standaloneCount !== 1 ? 's' : ''}
              </span>
            </div>
            {noLocCount > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 rounded-full bg-gray-300 border-2 border-white shadow" />
                <span className="text-xs text-gray-400">{noLocCount} no location</span>
              </div>
            )}
            
          </div>

          <button
            onClick={onClose}
            className="absolute top-3.5 right-4 p-1.5 rounded-lg hover:bg-gray-100 transition-colors text-gray-400 hover:text-gray-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Map area */}
        <div className="flex-1 rounded-b-2xl overflow-hidden">
          <style>{`.compact-popup .leaflet-popup-content-wrapper{padding:0;border-radius:6px}.compact-popup .leaflet-popup-content{margin:5px 9px}`}</style>
          {validPins.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-300 gap-3">
              <MapPin className="w-14 h-14 opacity-20" />
              <p className="text-sm text-gray-400">No location data set for any station.</p>
              <p className="text-xs text-gray-300 text-center max-w-xs">
                Use the Server Location / Standalone Location button on each station to set coordinates.
              </p>
            </div>
          ) : (
            <MapContainer
              center={defaultCenter}
              zoom={5}
              style={{ width: '100%', height: '100%' }}
              scrollWheelZoom={true}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <BoundsController pins={validPins} />
              {validPins.map(pin => <PinMarker key={pin.id} pin={pin} />)}
            </MapContainer>
          )}
        </div>
      </div>
    </div>
  );
}
