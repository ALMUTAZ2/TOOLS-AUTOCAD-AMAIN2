import React, { useState, useMemo } from 'react';
// Main App Component for AutoCAD Plot Intelligence
import { LayoutDashboard, Loader2, Search, AlertCircle, FileText, Map } from 'lucide-react';
import { motion } from 'motion/react';
import { FileUpload } from './components/FileUpload';
import { PlotViewer } from './components/PlotViewer';
import { ResultsTable } from './components/ResultsTable';
import { ConnectionProposal } from './components/ConnectionProposal';
import { GPSCoordinatesPanel } from './components/GPSCoordinatesPanel';
import { processDxfData } from './services/dxfParser';
import { analyzePlotsRulesBased } from './services/geminiService';
import { convertUTMToLatLng } from './services/coordConverter';
import { ParsedPlot, ExtractedPlotData, ProcessStatus, InfrastructureEntity } from './types';
import { polygonContains } from 'd3-polygon';

function App() {
  const [status, setStatus] = useState<ProcessStatus>(ProcessStatus.IDLE);
  const [plots, setPlots] = useState<ParsedPlot[]>([]);
  const [infrastructure, setInfrastructure] = useState<InfrastructureEntity[]>([]);
  const [layers, setLayers] = useState<string[]>([]);
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);
  const [results, setResults] = useState<ExtractedPlotData[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearchQuery, setActiveSearchQuery] = useState<string | null>(null);

  const filteredResults = useMemo(() => {
    if (!activeSearchQuery?.trim()) return results;
    return results.filter(r => 
      r.plot_number.trim() === activeSearchQuery.trim()
    );
  }, [results, activeSearchQuery]);

  const handleSearch = () => {
    setActiveSearchQuery(searchQuery);
  };

  const handleFileLoaded = async (content: string | ArrayBuffer, fileName: string) => {
    try {
      const isDWG = fileName.toLowerCase().endsWith('.dwg');
      
      setStatus(ProcessStatus.PARSING);
      setError(null);
      setPlots([]);
      setResults([]);
      setSearchQuery('');
      setActiveSearchQuery(null);
      
      console.log(`Parsing ${fileName}...`);
      
      setTimeout(async () => {
        try {
          let parsedData: ParsedPlot[] = [];
          let currentInfra: InfrastructureEntity[] = [];
          
          if (isDWG) {
            const { parseDwg } = await import('./services/dwgParser');
            const entities = await parseDwg(content as ArrayBuffer);
            
            if (entities && entities.length > 0) {
               const parsedValues = processDxfData(entities);
               setPlots(parsedValues.plots);
               setInfrastructure(parsedValues.infrastructure);
               setLayers(parsedValues.layers);
               setSelectedLayers(parsedValues.layers);
               parsedData = parsedValues.plots;
               currentInfra = parsedValues.infrastructure;
            } else {
               throw new Error("No recognizable entities (lines/polylines) found in this DWG version.");
            }
          } else {
            const parsedValues = processDxfData(content as string);
            setPlots(parsedValues.plots);
            setInfrastructure(parsedValues.infrastructure);
            setLayers(parsedValues.layers);
            setSelectedLayers(parsedValues.layers);
            parsedData = parsedValues.plots;
            currentInfra = parsedValues.infrastructure;
          }

          if (parsedData.length === 0) {
            throw new Error(`Geometric analysis found 0 plots.`);
          }

          setStatus(ProcessStatus.ANALYZING);
          
          setTimeout(() => {
            try {
              const extractedData = analyzePlotsRulesBased(parsedData);
              
              // Link geometry with extracted data and find nearest infrastructure
              const resultsWithMeters = extractedData.map(res => {
                const plotPoly = parsedData.find(p => p.id === res.originalId);
                if (!plotPoly) return res;

                // 1. Check for internal meter
                const ring: [number, number][] = plotPoly.vertices.map(v => [v.x, v.y]);
                const meters = currentInfra.filter(infra => 
                  infra.type === 'METER' || (infra.layer || '').toUpperCase().includes('METER')
                );
                
                const internalMeter = meters.find(meter => {
                  return meter.geometry.points.some(p => polygonContains(ring, [p.x, p.y]));
                });

                const hasMeter = !!internalMeter;
                const meterPoint = internalMeter?.geometry.points[0];
                const meterLatLng = meterPoint ? convertUTMToLatLng(meterPoint.x, meterPoint.y) : undefined;
                const meterCoords = meterPoint ? { ...meterPoint, ...meterLatLng } : undefined;

                // 2. Find Plot Center for distance calculations
                const centerX = plotPoly.vertices.reduce((sum, v) => sum + v.x, 0) / plotPoly.vertices.length;
                const centerY = plotPoly.vertices.reduce((sum, v) => sum + v.y, 0) / plotPoly.vertices.length;
                const plotCenter = { x: centerX, y: centerY };
                const plotLatLng = convertUTMToLatLng(centerX, centerY);

                const getDist = (p1: {x: number, y: number}, p2: {x: number, y: number}) => 
                  Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));

                // 3. Robust Infrastructure Tracing (Plot -> Meter -> Cables -> TR)
                const connectedInfraIds = new Set<number>();
                const plotRings = [plotPoly.vertices.map(v => [v.x, v.y] as [number, number])];
                const plotVertices = plotPoly.vertices;
                
                // Phase A: Find Meters
                currentInfra.forEach((infra, idx) => {
                  const layer = (infra.layer || '').toUpperCase();
                  if (infra.type !== 'METER' && !layer.includes('METER') && !layer.includes('KWH')) return;
                  const isNear = infra.geometry.points.some(p => 
                    plotRings.some(ring => polygonContains(ring, [p.x, p.y])) || 
                    plotVertices.some(pv => getDist(p, pv) < 10)
                  );
                  if (isNear) connectedInfraIds.add(idx);
                });

                // Phase B: Trace Cables (Iteratively expand to find full path)
                let expanded = true;
                const lvCables = currentInfra.map((infra, idx) => ({ infra, idx, layer: (infra.layer || '').toUpperCase() }))
                  .filter(item => item.infra.type === 'CABLE' || item.layer.includes('LV') || item.layer.includes('LINE'));

                for (let i = 0; i < 25; i++) { // Increase hop depth for long routes
                  expanded = false;
                  lvCables.forEach(({ infra, idx }) => {
                    if (connectedInfraIds.has(idx)) return;
                    const isConnected = Array.from(connectedInfraIds).some(cIdx => {
                      const cInfra = currentInfra[cIdx];
                      const ends1 = [infra.geometry.points[0], infra.geometry.points[infra.geometry.points.length-1]];
                      const ends2 = [cInfra.geometry.points[0], cInfra.geometry.points[cInfra.geometry.points.length-1]];
                      // More robust connection check for cable ends
                      return ends1.some(e1 => ends2.some(e2 => e1 && e2 && getDist(e1, e2) < 25));
                    });
                    if (isConnected) {
                      connectedInfraIds.add(idx);
                      expanded = true;
                    }
                  });
                  if (!expanded) break;
                }

                // Phase C: Find and rank candidate Transformers
                const trEntities = currentInfra.filter(i => {
                  const type = i.type === 'TRANSFORMER';
                  const layer = (i.layer || '').toUpperCase();
                  const label = (i.label || '').toUpperCase();
                  return type || layer.includes('TR ') || layer.includes('TR-') || label.includes('TR');
                });

                let candidateTRs: any[] = [];
                trEntities.forEach(tr => {
                  const pt = tr.geometry.points[0];
                  if (!pt) return;
                  
                  const distToPlot = getDist(plotCenter, pt);
                  // Check if connected via trace
                  const isConnected = Array.from(connectedInfraIds).some(cIdx => {
                    const cInfra = currentInfra[cIdx];
                    const ends = [cInfra.geometry.points[0], cInfra.geometry.points[cInfra.geometry.points.length-1]];
                    return ends.some(e => e && getDist(e, pt) < 60);
                  });
                  
                  const layer = (tr.layer || '').toUpperCase();
                  const label = (tr.label || '').toUpperCase();
                  const isTRC = layer.includes('TR C') || label.includes('TR C');
                  
                  // Priority assignment
                  let priority = 4;
                  if (isConnected) priority = 1;
                  else if (isTRC && distToPlot < 100) priority = 2;
                  else if (distToPlot < 50) priority = 3;
                  
                  candidateTRs.push({ 
                    tr, 
                    pt, 
                    dist: isConnected ? 0 : distToPlot, 
                    distToPlot,
                    isTRC, 
                    priority, 
                    label: tr.label && tr.label !== 'UNIT-TR' && tr.label !== 'TRANSFORMER' 
                      ? tr.label 
                      : (isTRC ? "UNIT-TR" : (tr.label || "TRANSFORMER"))
                  });
                });

                const allPotentialTRs = candidateTRs
                  .sort((a, b) => a.priority - b.priority || a.dist - b.dist)
                  .map(t => {
                    const latLng = convertUTMToLatLng(t.pt.x, t.pt.y);
                    return {
                      label: t.label,
                      x: t.pt.x,
                      y: t.pt.y,
                      lat: latLng.lat,
                      lng: latLng.lng,
                      distance: t.distToPlot, // Store distance to plot for UI
                      isTRC: t.isTRC
                    };
                  });

                const nearestTRItem = allPotentialTRs[0];
                const nearbyTRs = allPotentialTRs.slice(0, 5);
                const trPoint = nearestTRItem ? { x: nearestTRItem.x, y: nearestTRItem.y } : undefined;
                const trLatLng = nearestTRItem ? { lat: nearestTRItem.lat, lng: nearestTRItem.lng } : undefined;
                
                // 4. Find Nearest Pillar
                const pillars = currentInfra.filter(i => i.type === 'PILLAR');
                let nearestPL = null;
                let minDistPL = Infinity;

                pillars.forEach(pl => {
                  const plPoint = pl.geometry.points[0];
                  if (!plPoint) return;
                  const dist = getDist(plotCenter, plPoint);
                  if (dist < minDistPL) {
                    minDistPL = dist;
                    nearestPL = pl;
                  }
                });


                
                const plPoint = nearestPL?.geometry.points[0];

                const plLatLng = plPoint ? convertUTMToLatLng(plPoint.x, plPoint.y) : undefined;

                return { 
                  ...res, 
                  hasMeter,
                  meterCoords,
                  centroid: { ...plotCenter, ...plotLatLng },
                  connectionStatus: {
                    ...res.connectionStatus,
                    connected: hasMeter,
                    nearestTransformer: nearestTRItem?.label || 'NOT FOUND',
                    nearestTransformerCoords: trPoint ? { ...trPoint, ...trLatLng } : undefined,
                    nearbyTransformers: nearbyTRs,
                    nearestMiniPillar: nearestPL?.label || (nearestPL ? 'PILLAR' : 'NOT FOUND'),
                    nearestMiniPillarCoords: plPoint ? { ...plPoint, ...plLatLng } : undefined,
                    gapReason: !hasMeter ? 'Connection Required via LV Cable Trace' : 'Existing Service connection verified'
                  }
                };
              });

              setResults(resultsWithMeters);
              setStatus(ProcessStatus.COMPLETE);
            } catch (err: any) {
              console.error(err);
              setError(err.message || "Error during local analysis");
              setStatus(ProcessStatus.ERROR);
            }
          }, 50);

        } catch (err: any) {
           console.error("Parsing error:", err);
           setError(err.message || "Error parsing file.");
           setStatus(ProcessStatus.ERROR);
        }
      }, 50);

    } catch (err: any) {
      console.error(err);
      setError(err.message || "An unexpected error occurred");
      setStatus(ProcessStatus.ERROR);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 p-2 rounded-lg">
              <LayoutDashboard className="w-5 h-5 text-white" />
            </div>
            <h1 className="font-bold text-xl tracking-tight">Extractor AutoCAD AI</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-1 rounded bg-green-100 text-green-700 text-xs font-bold uppercase tracking-wide">Local Engine</span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        
        {/* Intro Section */}
        <section className="bg-white rounded-2xl p-8 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <h2 className="text-3xl font-bold text-slate-900 tracking-tight">Professional CAD Plot Intelligence</h2>
              <p className="text-slate-500 max-w-xl leading-relaxed">
                Unlock cadastral data from <strong>.dxf</strong> and <strong>.dwg</strong> drawings. 
                Our AI-driven geometric engine automatically extracts plot numbers, surface areas, land use activities, and <strong>traces LV 300/70SQMM cable connections</strong>.
              </p>
            </div>
            <div className="flex flex-col gap-2 shrink-0">
               <div className="flex items-center gap-2 text-xs font-bold text-blue-600 uppercase bg-blue-50 px-3 py-2 rounded-full border border-blue-100">
                  <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></span>
                  DWG Support Enabled (Beta)
               </div>
               <button 
                   onClick={() => {
                  const sampleDxf = `0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
PLOT-Residential
90
4
70
1
10
100.0
20
100.0
10
300.0
20
100.0
10
300.0
20
300.0
10
100.0
20
300.0
0
TEXT
8
MOM-plot number
10
200.0
20
200.0
1
68
0
LWPOLYLINE
8
INFRA-TR
90
4
70
1
10
-300.0
20
150.0
10
-250.0
20
150.0
10
-250.0
20
250.0
10
-300.0
20
250.0
0
TEXT
8
INFRA-TEXT
10
-275.0
20
200.0
1
TR7
0
LWPOLYLINE
8
CABLE-LV-300
90
2
10
-250.0
20
200.0
10
-100.0
20
200.0
0
LWPOLYLINE
8
INFRA-PILLAR
90
4
10
-100.0
20
190.0
10
-80.0
20
190.0
10
-80.0
20
210.0
10
-100.0
20
210.0
0
TEXT
8
INFRA-TEXT
10
-90.0
20
200.0
1
P5
0
LWPOLYLINE
8
CABLE-LV-300
90
2
10
-80.0
20
200.0
10
100.0
20
200.0
0
LWPOLYLINE
8
CABLE-LV-70
90
2
10
100.0
20
200.0
10
200.0
20
200.0
0
LWPOLYLINE
8
INFRA-METER
90
4
10
195.0
20
195.0
10
205.0
20
195.0
10
205.0
20
205.0
10
195.0
20
205.0
0
ENDSEC
0
EOF`;
                  const blob = new Blob([sampleDxf], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'sample_plot.dxf';
                  a.click();
                }}
                className="text-xs font-semibold text-slate-400 hover:text-blue-600 transition-colors flex items-center gap-1 justify-center"
               >
                 Download Sample DXF
               </button>
            </div>
          </div>
        </section>

        {/* Upload Section */}
        <section>
          <FileUpload 
            onFileLoaded={handleFileLoaded} 
            disabled={status === ProcessStatus.PARSING || status === ProcessStatus.ANALYZING}
          />
        </section>

        {/* Status Indicators */}
        {status === ProcessStatus.PARSING && (
          <div className="flex items-center gap-3 text-blue-600 bg-blue-50 p-4 rounded-lg animate-pulse border border-blue-100">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="font-medium">Reading DXF geometry...</span>
          </div>
        )}

        {status === ProcessStatus.ANALYZING && (
          <div className="flex items-center gap-3 text-purple-600 bg-purple-50 p-4 rounded-lg animate-pulse border border-purple-100">
             <Loader2 className="w-5 h-5 animate-spin" />
            <span className="font-medium">
              Applying rule-based analysis...
            </span>
          </div>
        )}

        {error && (
          <div className="space-y-6">
            <div className="bg-red-50 text-red-700 p-8 rounded-2xl border border-red-200 shadow-sm">
              <div className="flex items-center gap-3 font-bold text-xl mb-3">
                <AlertCircle className="w-6 h-6 shrink-0" />
                Processing Error
              </div>
              <p className="text-base font-medium leading-relaxed opacity-90">
                {error}
              </p>
            </div>

            {/* DWG Conversion Guide - Enhanced UI */}
            {error.toLowerCase().includes('dwg') && (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-6">
                <div className="flex items-center gap-3 text-slate-800">
                   <div className="bg-blue-100 p-2 rounded-lg">
                      <FileText className="w-5 h-5 text-blue-600" />
                   </div>
                   <h4 className="font-bold text-lg">Solution: Convert DWG to DXF</h4>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <h5 className="font-semibold text-slate-700 flex items-center gap-2">
                       <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 text-xs font-bold">1</span>
                       In AutoCAD (Recommended)
                    </h5>
                    <ul className="space-y-3 text-sm text-slate-600">
                      <li className="flex gap-2">
                        <span className="text-blue-500 font-bold">•</span>
                        Open your file and type <code>SAVEAS</code> in the command line.
                      </li>
                      <li className="flex gap-2">
                        <span className="text-blue-500 font-bold">•</span>
                        Choose <strong>AutoCAD 2010/2013 DXF (*.dxf)</strong>.
                      </li>
                      <li className="flex gap-2">
                        <span className="text-blue-500 font-bold">•</span>
                        Upload the new <strong>.dxf</strong> file here for instant extraction.
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-4">
                    <h5 className="font-semibold text-slate-700 flex items-center gap-2">
                       <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 text-xs font-bold">2</span>
                       Online Converters
                    </h5>
                    <p className="text-sm text-slate-600">
                      If you don't have AutoCAD, search for "DWG to DXF online" to convert your file. 
                    </p>
                    <div className="bg-slate-50 p-3 rounded-lg text-xs text-slate-500 italic">
                      DXF is the open industry standard for numeric data extraction and geometry analysis.
                    </div>
                  </div>
                </div>
                
                <div className="pt-4 border-t border-slate-100 flex justify-end">
                  <button 
                    onClick={() => { setError(null); setStatus(ProcessStatus.IDLE); }}
                    className="text-slate-500 hover:text-slate-800 text-sm font-semibold transition-colors"
                  >
                    Dismiss Error
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Results Section */}
        {plots.length > 0 && (
          <div className="space-y-8">
            {/* Search Bar */}
            <div className="bg-white p-8 rounded-2xl shadow-md border-2 border-blue-50">
               <div className="flex flex-col gap-6">
                 <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="bg-blue-600 p-2 rounded-lg text-white shadow-lg shadow-blue-200">
                        <Search className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-xl font-bold text-slate-800 tracking-tight">Plot Search Engine</h3>
                        <p className="text-slate-500 text-sm">Enter the exact plot number to display results</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-black text-slate-900 leading-none">{plots.length}</div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Total Plots Map</div>
                    </div>
                 </div>

                 <div className="flex items-end gap-3">
                   <div className="flex-1 space-y-2">
                     <label htmlFor="plot-search" className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">
                       Plot Number
                     </label>
                     <input
                       id="plot-search"
                       type="text"
                       placeholder="e.g. 68"
                       value={searchQuery}
                       onChange={(e) => setSearchQuery(e.target.value)}
                       onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                       className="w-full px-5 py-4 bg-slate-50 border-2 border-slate-100 rounded-xl focus:border-blue-500 focus:bg-white outline-none transition-all text-lg font-medium text-slate-900"
                     />
                   </div>
                   <button
                     onClick={handleSearch}
                     className="px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-all shadow-lg shadow-blue-200 active:scale-95 h-[62px]"
                   >
                     SEARCH
                   </button>
                 </div>

                 {activeSearchQuery !== null && (
                   <div className="flex items-center justify-between text-sm pt-2 border-t border-slate-100">
                     <div className="flex items-center gap-2">
                       <span className="text-slate-500 font-medium">
                         {activeSearchQuery === '' 
                           ? `Showing all ${plots.length} plots` 
                           : `Result for Plot: `}
                       </span>
                       {activeSearchQuery !== '' && (
                         <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded font-bold">
                           {activeSearchQuery}
                         </span>
                       )}
                     </div>
                     <button 
                       onClick={() => {
                         setSearchQuery('');
                         setActiveSearchQuery(null);
                       }}
                       className="text-slate-400 hover:text-red-500 font-semibold transition-colors flex items-center gap-1"
                     >
                       Hide Results
                     </button>
                   </div>
                 )}
               </div>
            </div>

            {activeSearchQuery !== null && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {/* Visualizer - Takes up 3 cols on mobile, 2 on desktop */}
                <div className="md:col-span-3 space-y-4">
                   <div className="flex items-center justify-between">
                     <h3 className="font-semibold text-slate-800">Geometry Preview</h3>
                     <span className="text-xs font-mono bg-slate-200 px-2 py-1 rounded text-slate-600">
                       {plots.length} POLYGONS
                     </span>
                   </div>
                    <div id="technical-viewport">
                    <div className="mb-4 p-4 bg-white rounded-xl border border-slate-200">
                      <div className="w-full mb-3 flex items-center justify-between border-b border-slate-50 pb-2">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Filter by Layer</span>
                        <div className="flex gap-4">
                          <button 
                            onClick={() => setSelectedLayers(layers)}
                            className="text-[10px] font-bold text-blue-600 hover:underline"
                          >
                            Select All
                          </button>
                          <button 
                            onClick={() => setSelectedLayers([])}
                            className="text-[10px] font-bold text-slate-400 hover:text-red-500 transition-colors"
                          >
                            Clear All
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-2 custom-scrollbar">
                        {layers.map(layer => (
                          <button
                            key={layer}
                            onClick={() => {
                              setSelectedLayers(prev => 
                                prev.includes(layer) ? prev.filter(l => l !== layer) : [...prev, layer]
                              );
                            }}
                            className={`px-3 py-1 rounded-full text-[10px] font-bold transition-all border ${
                              selectedLayers.includes(layer)
                                ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                : 'bg-white text-slate-400 border-slate-200 hover:border-blue-400'
                            }`}
                          >
                            {layer}
                          </button>
                        ))}
                      </div>
                    </div>
                    <PlotViewer 
                        plots={plots} 
                        infrastructure={infrastructure}
                        selectedLayers={selectedLayers}
                        results={results} 
                        searchQuery={activeSearchQuery || undefined} 
                      />
                   </div>


                </div>

                {/* Data Table */}
                <div className={filteredResults.length === 1 ? "md:col-span-3" : "md:col-span-2"}>
                  <ResultsTable data={filteredResults} />
                </div>

                {/* Connection Proposal Section */}
                {filteredResults.length === 1 ? (
                  <div className="md:col-span-3 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-6 mt-4 items-start">
                    <div className="flex flex-col gap-6">
                      <ConnectionProposal 
                        selectedPlot={filteredResults[0]} 
                      />
                      
                      {/* Plot Centroid Panel Moved Here */}
                      {filteredResults[0].centroid && (
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.2 }}
                          className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden opacity-80 flex flex-col"
                        >
                          <div className="bg-slate-700 px-4 py-2 flex items-center gap-2">
                            <Map className="w-4 h-4 text-slate-300" />
                            <h3 className="text-[10px] font-bold text-white tracking-widest uppercase">PLOT GPS COORDINATES</h3>
                          </div>
                          
                          <div className="p-3 space-y-2 flex-1">
                            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[11px]">
                              <div className="flex justify-between border-b border-slate-100 pb-1">
                                <span className="text-slate-400 font-bold">UTM X:</span>
                                <span className="font-mono font-bold text-slate-900">{filteredResults[0].centroid.x.toFixed(1)}</span>
                              </div>
                              <div className="flex justify-between border-b border-slate-100 pb-1">
                                <span className="text-slate-400 font-bold">UTM Y:</span>
                                <span className="font-mono font-bold text-slate-900">{filteredResults[0].centroid.y.toFixed(1)}</span>
                              </div>
                              <div className="flex justify-between border-b border-slate-100 pb-1">
                                <span className="text-slate-400 font-bold">Lat:</span>
                                <span className="font-mono font-bold text-slate-900">{filteredResults[0].centroid.lat?.toFixed(5)}</span>
                              </div>
                              <div className="flex justify-between border-b border-slate-100 pb-1">
                                <span className="text-slate-400 font-bold">Lng:</span>
                                <span className="font-mono font-bold text-slate-900">{filteredResults[0].centroid.lng?.toFixed(5)}</span>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </div>
                    
                    <div className="space-y-4">
                      <GPSCoordinatesPanel 
                        selectedPlot={filteredResults[0]} 
                      />
                    </div>
                  </div>
                ) : (
                  <div className="md:col-span-1">
                    <div className="bg-slate-100 rounded-2xl h-full flex flex-col items-center justify-center p-8 text-center border-2 border-dashed border-slate-200">
                      <div className="bg-white p-3 rounded-full shadow-sm mb-4">
                        <Search className="w-6 h-6 text-slate-300" />
                      </div>
                      <h4 className="font-bold text-slate-400">Connection Details</h4>
                      <p className="text-xs text-slate-400 mt-2">Search for a specific plot number to see technical connection proposals</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      </main>
    </div>
  );
}

export default App;