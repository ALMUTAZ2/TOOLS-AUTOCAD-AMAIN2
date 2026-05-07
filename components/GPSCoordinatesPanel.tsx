import React, { useState } from 'react';
import { Map, ExternalLink, Compass, Navigation, Copy, Check } from 'lucide-react';
import { motion } from 'motion/react';
import { ExtractedPlotData } from '../types';

interface GPSCoordinatesPanelProps {
  selectedPlot: ExtractedPlotData | null;
}

export const GPSCoordinatesPanel: React.FC<GPSCoordinatesPanelProps> = ({ selectedPlot }) => {
  const [activeSourceIndex, setActiveSourceIndex] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  
  // Reset index when plot changes
  React.useEffect(() => {
    setActiveSourceIndex(0);
  }, [selectedPlot?.plot_number]);

  if (!selectedPlot) return null;

  const nearbyTRs = selectedPlot.connectionStatus?.nearbyTransformers || [];
  const currentTR = nearbyTRs[activeSourceIndex] || selectedPlot.connectionStatus?.nearestTransformerCoords;
  const pillarCoords = selectedPlot.connectionStatus?.nearestMiniPillarCoords;
  const meterCoords = selectedPlot.meterCoords;
  const plotCoords = selectedPlot.centroid;

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const getGoogleMapsUrl = (coords?: { lat?: number; lng?: number }) => {
    if (!coords?.lat || !coords?.lng) return null;
    return `https://www.google.com/maps?q=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;
  };

  const trUrl = getGoogleMapsUrl(currentTR);
  const pillarUrl = getGoogleMapsUrl(pillarCoords);
  const meterUrl = getGoogleMapsUrl(meterCoords);
  const plotUrl = getGoogleMapsUrl(plotCoords);

  const handleNextSource = () => {
    if (nearbyTRs.length > 1) {
      setActiveSourceIndex((prev) => (prev + 1) % nearbyTRs.length);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. UNIT-TR Panel (FEEDING SOURCE) */}
      {currentTR && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          key={`tr-panel-${activeSourceIndex}`}
          className="bg-white rounded-2xl shadow-lg border border-blue-100 overflow-hidden h-full flex flex-col"
        >
          <div className="bg-slate-800 px-4 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-400" />
              <h3 className="text-xs font-bold text-white tracking-widest uppercase">
                UNIT-TR
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 text-[9px] font-black uppercase">Source</span>
            </div>
          </div>
          
          <div className="p-3 space-y-3 flex-1">
            {/* UTM Section */}
            <div className="grid grid-cols-2 gap-2">
              <div 
                className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 relative group cursor-pointer hover:border-blue-300 transition-colors"
                onClick={() => copyToClipboard(currentTR.x.toFixed(2), 'tr-x')}
              >
                <span className="text-[9px] font-black text-slate-400 uppercase block mb-0.5">UTM Easting (X)</span>
                <span className="font-mono text-sm font-bold text-slate-900 tracking-tight">{currentTR.x.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'tr-x' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-slate-400" />}
                </div>
              </div>
              <div 
                className="bg-slate-50 p-3 rounded-xl border border-slate-100 relative group cursor-pointer hover:border-blue-300 transition-colors"
                onClick={() => copyToClipboard(currentTR.y.toFixed(2), 'tr-y')}
              >
                <span className="text-[9px] font-black text-slate-400 uppercase block mb-0.5">UTM Northing (Y)</span>
                <span className="font-mono text-sm font-bold text-slate-900 tracking-tight">{currentTR.y.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'tr-y' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-slate-400" />}
                </div>
              </div>
            </div>

            {/* GPS Section */}
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-blue-50/50 p-1 rounded transition-colors"
                onClick={() => copyToClipboard(currentTR.lat?.toFixed(6) || '', 'tr-lat')}
              >
                <span className="text-[9px] font-black text-blue-400 uppercase block mb-0.5">Latitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{currentTR.lat?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'tr-lat' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-blue-300" />}
                </div>
              </div>
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-blue-50/50 p-1.5 rounded transition-colors"
                onClick={() => copyToClipboard(currentTR.lng?.toFixed(6) || '', 'tr-lng')}
              >
                <span className="text-[9px] font-black text-blue-400 uppercase block mb-0.5">Longitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{currentTR.lng?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'tr-lng' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-blue-300" />}
                </div>
              </div>
            </div>

            {trUrl && (
              <a
                href={trUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[10px] transition-all shadow-lg shadow-blue-100 active:scale-95 group"
              >
                <Map className="w-3.5 h-3.5" />
                OPEN FEEDING SOURCE IN MAPS
                <ExternalLink className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </a>
            )}
          </div>
        </motion.div>
      )}

      {/* 2. Pillar Panel (INTERMEDIATE PILLAR) */}
      {pillarCoords && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white rounded-2xl shadow-lg border border-indigo-100 overflow-hidden h-full flex flex-col"
        >
          <div className="bg-indigo-800 px-4 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs font-bold text-white tracking-widest uppercase">MINI-PILLAR</h3>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-400 text-[9px] font-black uppercase">Intermediate</span>
          </div>
          
          <div className="p-3 space-y-3 flex-1">
            <div className="grid grid-cols-2 gap-2">
              <div 
                className="bg-indigo-50/50 p-2.5 rounded-xl border border-indigo-100 relative group cursor-pointer hover:border-indigo-300 transition-colors"
                onClick={() => copyToClipboard(pillarCoords.x?.toFixed(2) || '', 'pillar-x')}
              >
                <span className="text-[9px] font-black text-indigo-600/50 uppercase block mb-0.5">UTM Easting (X)</span>
                <span className="font-mono text-sm font-bold text-indigo-900 tracking-tight">{pillarCoords.x?.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'pillar-x' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-indigo-300" />}
                </div>
              </div>
              <div 
                className="bg-indigo-50/50 p-3 rounded-xl border border-indigo-100 relative group cursor-pointer hover:border-indigo-300 transition-colors"
                onClick={() => copyToClipboard(pillarCoords.y?.toFixed(2) || '', 'pillar-y')}
              >
                <span className="text-[9px] font-black text-indigo-600/50 uppercase block mb-0.5">UTM Northing (Y)</span>
                <span className="font-mono text-sm font-bold text-indigo-900 tracking-tight">{pillarCoords.y?.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'pillar-y' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-indigo-300" />}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-indigo-100 pt-2.5">
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-indigo-50 p-1 rounded transition-colors"
                onClick={() => copyToClipboard(pillarCoords.lat?.toFixed(6) || '', 'pillar-lat')}
              >
                <span className="text-[9px] font-black text-indigo-500 uppercase block mb-0.5">Latitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{pillarCoords.lat?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'pillar-lat' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-indigo-300" />}
                </div>
              </div>
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-indigo-50 p-1.5 rounded transition-colors"
                onClick={() => copyToClipboard(pillarCoords.lng?.toFixed(6) || '', 'pillar-lng')}
              >
                <span className="text-[9px] font-black text-indigo-500 uppercase block mb-0.5">Longitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{pillarCoords.lng?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'pillar-lng' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-indigo-300" />}
                </div>
              </div>
            </div>

            {pillarUrl && (
              <a
                href={pillarUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[10px] transition-all shadow-lg shadow-indigo-100 active:scale-95 group"
              >
                <Map className="w-3.5 h-3.5" />
                OPEN PILLAR LOCATION IN MAPS
                <ExternalLink className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </a>
            )}
          </div>
        </motion.div>
      )}

      {/* 3. Meter Panel (SERVICE POINT) */}
      {meterCoords && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white rounded-2xl shadow-lg border border-emerald-100 overflow-hidden h-full flex flex-col"
        >
          <div className="bg-emerald-800 px-4 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs font-bold text-white tracking-widest uppercase">SERVICE POINT (METER)</h3>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-black uppercase">Endpoint</span>
          </div>
          
          <div className="p-3 space-y-3 flex-1">
            <div className="grid grid-cols-2 gap-2">
              <div 
                className="bg-emerald-50/50 p-2.5 rounded-xl border border-emerald-100 relative group cursor-pointer hover:border-emerald-300 transition-colors"
                onClick={() => copyToClipboard(meterCoords.x?.toFixed(2) || '', 'meter-x')}
              >
                <span className="text-[9px] font-black text-emerald-600/50 uppercase block mb-0.5">UTM Easting (X)</span>
                <span className="font-mono text-sm font-bold text-emerald-900 tracking-tight">{meterCoords.x?.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'meter-x' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-emerald-300" />}
                </div>
              </div>
              <div 
                className="bg-emerald-50/50 p-3 rounded-xl border border-emerald-100 relative group cursor-pointer hover:border-emerald-300 transition-colors"
                onClick={() => copyToClipboard(meterCoords.y?.toFixed(2) || '', 'meter-y')}
              >
                <span className="text-[9px] font-black text-emerald-600/50 uppercase block mb-0.5">UTM Northing (Y)</span>
                <span className="font-mono text-sm font-bold text-emerald-900 tracking-tight">{meterCoords.y?.toFixed(2)}</span>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {copiedField === 'meter-y' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-emerald-300" />}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-emerald-100 pt-2.5">
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-emerald-50 p-1 rounded transition-colors"
                onClick={() => copyToClipboard(meterCoords.lat?.toFixed(6) || '', 'meter-lat')}
              >
                <span className="text-[9px] font-black text-emerald-500 uppercase block mb-0.5">Latitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{meterCoords.lat?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'meter-lat' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-emerald-300" />}
                </div>
              </div>
              <div 
                className="flex flex-col relative group cursor-pointer hover:bg-emerald-50 p-1.5 rounded transition-colors"
                onClick={() => copyToClipboard(meterCoords.lng?.toFixed(6) || '', 'meter-lng')}
              >
                <span className="text-[9px] font-black text-emerald-500 uppercase block mb-0.5">Longitude (GPS)</span>
                <span className="font-mono text-xs font-bold text-slate-700">{meterCoords.lng?.toFixed(6) || 'N/A'}</span>
                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                   {copiedField === 'meter-lng' ? <Check className="w-2.5 h-2.5 text-green-500" /> : <Copy className="w-2.5 h-2.5 text-emerald-300" />}
                </div>
              </div>
            </div>

            {meterUrl && (
              <a
                href={meterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[10px] transition-all shadow-lg shadow-emerald-100 active:scale-95 group"
              >
                <Map className="w-3.5 h-3.5" />
                OPEN SERVICE POINT IN MAPS
                <ExternalLink className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </a>
            )}
          </div>
        </motion.div>
      )}

    </div>
  );
};
