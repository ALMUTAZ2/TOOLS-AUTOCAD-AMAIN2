import React, { useMemo, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ZoomIn, ZoomOut, Maximize, MousePointer2 } from 'lucide-react';
import { ParsedPlot, ExtractedPlotData, InfrastructureEntity } from '../types';
import { polygonContains } from 'd3-polygon';

interface PlotViewerProps {
  plots: ParsedPlot[];
  infrastructure: InfrastructureEntity[];
  selectedLayers?: string[];
  results: ExtractedPlotData[];
  searchQuery?: string;
}

export const PlotViewer: React.FC<PlotViewerProps> = ({ plots, infrastructure, selectedLayers, results, searchQuery }) => {
  const [manualZoom, setManualZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [clickedLayer, setClickedLayer] = useState<{ name: string; label?: string; x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number, y: number, panX: number, panY: number } | null>(null);
  
  // Reset manual zoom and pan when search query changes to ensure "automatic" focus
  React.useEffect(() => {
    if (searchQuery) {
      setManualZoom(1);
      setPanOffset({ x: 0, y: 0 });
    }
    setClickedLayer(null);
  }, [searchQuery]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!containerRef.current) return;
    
    setIsPanning(true);
    dragStart.current = {
      x: e.pageX,
      y: e.pageY,
      panX: panOffset.x,
      panY: panOffset.y
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning || !dragStart.current || !containerRef.current) return;
    
    e.preventDefault();
    
    // Calculate how many CAD units per pixel on screen
    const rect = containerRef.current.getBoundingClientRect();
    const scaleX = bounds.width / rect.width;
    const scaleY = bounds.height / rect.height;
    
    const dx = (e.pageX - dragStart.current.x) * scaleX;
    const dy = (e.pageY - dragStart.current.y) * scaleY;
    
    // Update pan offset (inverted because we move the camera/viewBox)
    setPanOffset({
      x: dragStart.current.panX - dx,
      y: dragStart.current.panY + dy // Y is inverted in CAD vs Screen
    });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    dragStart.current = null;
  };

  // Filter by selected layers
  const visiblePlots = useMemo(() => {
    if (!selectedLayers) return plots;
    return plots.filter(p => selectedLayers.includes(p.layer));
  }, [plots, selectedLayers]);

  const visibleInfrastructure = useMemo(() => {
    if (!selectedLayers) return infrastructure;
    return infrastructure.filter(i => selectedLayers.includes(i.layer));
  }, [infrastructure, selectedLayers]);

  // Find matching plots based on search query
  const matchingPlots = useMemo(() => {
    if (!searchQuery) return [];
    return visiblePlots.filter(p => {
      const result = results.find(r => r.originalId === p.id);
      return result?.plot_number.trim() === searchQuery.trim();
    });
  }, [visiblePlots, results, searchQuery]);

  const hasMatch = matchingPlots.length > 0;

  // Identify infrastructure to highlight (Strict hierarchical trace: Plot -> Meter -> LV 70 -> Pillar -> LV 300 -> TR)
  const getEnds = (points: { x: number; y: number }[]) => {
  if (points.length === 0) return [];
  return [points[0], points[points.length - 1]];
};

const isEndConnected = (
  cablePoints: { x: number; y: number }[],
  targetPoints: { x: number; y: number }[],
  threshold: number
) => {
  const ends = getEnds(cablePoints);

  return ends.some(p1 =>
    targetPoints.some(p2 =>
      Math.hypot(p1.x - p2.x, p1.y - p2.y) < threshold
    )
  );
};
const getTransformerLabel = (infra: any) => {
  if (infra.label && infra.label !== 'UNIT-TR' && infra.label !== 'TRANSFORMER') {
    return infra.label;
  }
  const text = (infra.label || infra.layer || '').toUpperCase();
  const match = text.match(/TR[\s\-]?(\d+)/);
  if (match) return `TR ${match[1]}`;
  return 'TR';
};
const getInfraCenter = (infra: any) => {
  const points = infra.geometry.points;
  return {
    x: points.reduce((sum: number, p: any) => sum + p.x, 0) / points.length,
    y: points.reduce((sum: number, p: any) => sum + p.y, 0) / points.length,
  };
};

const findNearestCadText = (
  targetInfra: any,
  allInfra: any[],
  pattern: RegExp,
  maxDistance = 100
) => {
  const center = getInfraCenter(targetInfra);

  let nearestText: string | null = null;
  let minDistance = Infinity;

  allInfra.forEach(item => {
    const text = (item.label || '').trim();
    if (!text) return;

    const match = text.match(pattern);
    if (!match) return;

    const itemCenter = getInfraCenter(item);
    const dist = Math.hypot(center.x - itemCenter.x, center.y - itemCenter.y);

    if (dist < maxDistance && dist < minDistance) {
      minDistance = dist;
      nearestText = match[0];
    }
  });

  return nearestText;
};
  const highlightedInfraIds = useMemo(() => {
    if (!hasMatch) return [];
    
    // 1. Find the starting points: Meters located within or at the edge of the searched plot
    const plotRings = matchingPlots.map(p => p.vertices.map(v => [v.x, v.y] as [number, number]));
    const plotVertices = matchingPlots.flatMap(p => p.vertices);
    const startMeters = new Set<number>();

    visibleInfrastructure.forEach((infra, idx) => {
      const layer = (infra.layer || '').toUpperCase();
      const isMeter = infra.type === 'METER' || layer.includes('METER') || layer.includes('KWH');
      if (!isMeter) return;
      
      const isInsideOrClose = infra.geometry.points.some(mp => {
        // Strict containment or very close proximity (within 5 units instead of 100)
        if (plotRings.some(ring => polygonContains(ring, [mp.x, mp.y]))) return true;
        return plotVertices.some(pv => Math.hypot(mp.x - pv.x, mp.y - pv.y) < 5);
      });
      
      if (isInsideOrClose) startMeters.add(idx);
    });

    const tracedIds = new Set<number>(startMeters);

    // 2. Step 1: Trace from Meters to LV 70 (Service Cables)
    const serviceCables = new Set<number>();
    visibleInfrastructure.forEach((infra, idx) => {
      if (tracedIds.has(idx)) return;
      const layer = (infra.layer || '').toUpperCase();
      const label = (infra.label || '').toUpperCase();
      const is70 = (layer.includes('70') || label.includes('70') || layer.includes('SERVICE')) && infra.type === 'CABLE';
      if (!is70) return;

      const isConnected = Array.from(startMeters).some(mIdx => {
        const m = visibleInfrastructure[mIdx];
        // Tight connection threshold (5 units instead of 200)
        return isEndConnected(
  infra.geometry.points,
  m.geometry.points,
  5
);
      });

      if (isConnected) {
        tracedIds.add(idx);
        serviceCables.add(idx);
      }
    });

    // 2.a. Expand LV 70 chain (iterative discovery)
    let traceChanged = false;

    // 3. Step 2: Trace from LV 70 Cables to Mini Pillars (MP) / Distribution Pillars (DP)
    const pillars = new Set<number>();
    visibleInfrastructure.forEach((infra, idx) => {
      if (tracedIds.has(idx)) return;
      const layer = (infra.layer || "").toUpperCase();
      const label = (infra.label || "").toUpperCase();
      const isMP = infra.type === "PILLAR" || 
                   layer.includes("PILLAR") || layer.includes(" MP") || layer.includes("-MP") || 
                   layer.includes("DP") || layer.includes("FP") || layer.includes("MDB") || layer.includes("LV PANEL") ||
                   label.includes("MP") || label.includes("DP") || label.includes("PILLAR");
      if (!isMP) return;

      const isConnected = Array.from(serviceCables).some((sIdx) => {
        const sNode = visibleInfrastructure[sIdx];
        // More generous search for the connection point to a pillar (up to 50 units)
        return isEndConnected(
  sNode.geometry.points,
  infra.geometry.points,
  10
);
      });

      if (isConnected) {
        tracedIds.add(idx);
        pillars.add(idx);
      }
    });

    // 4. Step 3: Trace from Mini Pillars (MP) to LV 300 (Feeders)
    const feeders = new Set<number>();
    visibleInfrastructure.forEach((infra, idx) => {
      if (tracedIds.has(idx)) return;
      const layer = (infra.layer || "").toUpperCase();
      const label = (infra.label || "").toUpperCase();
      const is300 = (layer.includes("300") || label.includes("300") || layer.includes('FEEDER') || layer.includes('LV-LINE') || layer.includes('LV LINE')) && infra.type === "CABLE";
      if (!is300) return;

      const isConnected = Array.from(pillars).some((pIdx) => {
        const pNode = visibleInfrastructure[pIdx];
        // Generous connection for 300sqmm feeders (100 units)
        return isEndConnected(
  infra.geometry.points,
  pNode.geometry.points,
  15
);
      });

      if (isConnected) {
        tracedIds.add(idx);
        feeders.add(idx);
      }
    });

    // 4.a. Expand LV 300 chain (discovery)
    

    // 5. Step 4: Trace from LV 300 Cables to Transformers (TR)
    visibleInfrastructure.forEach((infra, idx) => {
      if (tracedIds.has(idx)) return;
      const layer = (infra.layer || "").toUpperCase();
      const label = (infra.label || "").toUpperCase();
      const isTR = infra.type === "TRANSFORMER" || layer.includes("TR") || layer.includes("TRANS") || layer.includes("SUBSTATION") || label.includes("TR");
      if (!isTR) return;

      const isConnected = Array.from(feeders).some((fIdx) => {
        const fNode = visibleInfrastructure[fIdx];
        // Connection to Transformer (150 units)
        return isEndConnected(
  fNode.geometry.points,
  infra.geometry.points,
  20
);
      });

      if (isConnected) {
        tracedIds.add(idx);
      }
    });

    return Array.from(tracedIds);
  }, [hasMatch, matchingPlots, visibleInfrastructure]);

  // Consolidated render lists for visibility
  const plotsToRender = visiblePlots;

  const infraToRender = useMemo(() => {
    if (!hasMatch) return visibleInfrastructure;
    // Only show infrastructure that is part of the connected path
    return visibleInfrastructure.filter((_, idx) => highlightedInfraIds.includes(idx));
  }, [visibleInfrastructure, highlightedInfraIds, hasMatch]);
  const serviceRouteInfo = useMemo(() => {
  if (!hasMatch) {
    return {
      transformer: null,
      pillar: null,
    };
  }

  const tracedInfra = highlightedInfraIds.map(i => visibleInfrastructure[i]);

  const tracedTransformer = tracedInfra.find(infra => {
    const layer = (infra.layer || '').toUpperCase();
    const label = (infra.label || '').toUpperCase();

    return (
      infra.type === 'TRANSFORMER' ||
      layer.includes('TR') ||
      layer.includes('TRANS') ||
      layer.includes('SUBSTATION') ||
      label.includes('TR')
    );
  });

  const tracedPillar = tracedInfra.find(infra => {
    const layer = (infra.layer || '').toUpperCase();
    const label = (infra.label || '').toUpperCase();

    return (
      infra.type === 'PILLAR' ||
      layer.includes('PILLAR') ||
      layer.includes('DP') ||
      layer.includes('MP') ||
      layer.includes('FP') ||
      layer.includes('MDB') ||
      layer.includes('LV PANEL') ||
      label.includes('PILLAR') ||
      label.includes('DP') ||
      label.includes('MP')
    );
  });

  const transformer =
    tracedTransformer
      ? findNearestCadText(
          tracedTransformer,
          visibleInfrastructure,
          /TR[\s\-]?\d+/i,
          150
        )
      : null;

  const pillar =
    tracedPillar
      ? findNearestCadText(
          tracedPillar,
          visibleInfrastructure,
          /(DP|MP|FP|PILLAR|MDB)[\s\-]?\d+/i,
          150
        )
      : null;

  return {
    transformer,
    pillar,
  };
}, [hasMatch, highlightedInfraIds, visibleInfrastructure]);

  // Calculate bounding box for SVG viewBox
  const bounds = useMemo(() => {
    if (visiblePlots.length === 0 && visibleInfrastructure.length === 0) return { minX: 0, minY: 0, width: 100, height: 100 };

    // When focusing, also include relevant infrastructure (Transformers/Pillars/Connected Cables)
    const matchingInfra = hasMatch
  ? visibleInfrastructure.filter((_, i) =>
      highlightedInfraIds.includes(i)
    )
  : [];

    const targets = hasMatch ? matchingPlots : visiblePlots;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    targets.forEach(p => {
      p.vertices.forEach(v => {
        if (v.x < minX) minX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.x > maxX) maxX = v.x;
        if (v.y > maxY) maxY = v.y;
      });
    });

    // Expand bounds to include visible infra if not focusing, or matching infra if focusing
    const infraTargets = hasMatch ? matchingInfra : visibleInfrastructure;
    infraTargets.forEach(infra => {
      infra.geometry.points.forEach(v => {
        if (v.x < minX) minX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.x > maxX) maxX = v.x;
        if (v.y > maxY) maxY = v.y;
      });
    });

    // Handle case where only infra is visible
    if (minX === Infinity) {
      return { minX: 0, minY: 0, width: 100, height: 100 };
    }

    const width = (maxX - minX);
    const height = (maxY - minY);
    
    // Balanced padding
    const paddingFactor = hasMatch ? 0.4 : 0.05;
    const padding = Math.max(width, height, 100) * paddingFactor;

    // Apply manual zoom (centered)
    const finalWidth = (width + (padding * 2)) / manualZoom;
    const finalHeight = (height + (padding * 2)) / manualZoom;
    
    // Calculate shifts to keep it centered
    const centerX = minX + width / 2;
    const centerY = minY + height / 2;

    return {
      minX: centerX - (finalWidth / 2) + panOffset.x,
      minY: centerY - (finalHeight / 2) + panOffset.y,
      width: finalWidth,
      height: finalHeight
    };
  }, [visiblePlots, visibleInfrastructure, matchingPlots, highlightedInfraIds, hasMatch, manualZoom, panOffset]);

  const handleZoomIn = () => setManualZoom(prev => Math.min(prev * 1.5, 30));
  const handleZoomOut = () => setManualZoom(prev => Math.max(prev / 1.5, 0.5));
  const handleReset = () => {
    setManualZoom(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  if (plots.length === 0) {
    return (
      <div className="w-full h-96 bg-slate-100 rounded-xl flex items-center justify-center text-slate-400">
        No geometry to display
      </div>
    );
  }

  return (
    <div 
      ref={containerRef}
      className={`w-full h-[600px] bg-slate-900 rounded-xl shadow-inner relative group border border-slate-800 overflow-hidden ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onClick={() => setClickedLayer(null)}
    >
       <div 
         className="w-full h-full relative"
       >
         <motion.svg 
          animate={{ 
            viewBox: `${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}` 
          }}
          transition={{ type: "spring", stiffness: 100, damping: 25 }}
          className="w-full h-full pointer-events-none"
          preserveAspectRatio="xMidYMid meet"
         >
          <defs>
            <pattern 
              id="trHatch" 
              width={bounds.width * 0.006} 
              height={bounds.width * 0.006} 
              patternUnits="userSpaceOnUse" 
              patternTransform="rotate(45)"
            >
              <line 
                x1="0" y1="0" x2="0" y2={bounds.width * 0.006} 
                stroke="#f97316" 
                strokeWidth={bounds.width * 0.001} 
                opacity="0.15" 
              />
            </pattern>
          </defs>
          <g transform={`translate(0, ${bounds.minY + bounds.height + bounds.minY}) scale(1, -1)`} className="pointer-events-auto">
          {/* 1. Plots Layer (Background) */}
          <g>
            {plotsToRender.map((plot) => {
              const points = plot.vertices.map(v => `${v.x},${v.y}`).join(" ");
              const result = results.find(r => r.originalId === plot.id);
              const isMatch = searchQuery && result?.plot_number.trim() === searchQuery.trim();
              
              const fillColor = result ? getActivityColor(result.activity) : 'rgba(255,255,255,0.05)';
              const strokeColor = isMatch ? '#3b82f6' : 'rgba(255,255,255,0.2)';
              const strokeWidth = isMatch ? bounds.width * 0.012 : bounds.width * 0.002;
              const opacity = searchQuery && !isMatch ? 0.2 : 1;
              
              const centerX = plot.vertices.reduce((acc, v) => acc + v.x, 0) / plot.vertices.length;
              const centerY = plot.vertices.reduce((acc, v) => acc + v.y, 0) / plot.vertices.length;

              return (
                <g 
                  key={plot.id} 
                  style={{ opacity, transition: 'all 0.5s ease-out' }}
                  className="cursor-help"
                  onClick={(e) => {
                    e.stopPropagation();
                    setClickedLayer({ name: plot.layer, x: e.clientX, y: e.clientY });
                  }}
                >
                  <polygon 
                     points={points} 
                     fill={isMatch ? 'rgba(59, 130, 246, 0.2)' : fillColor} 
                     stroke={strokeColor} 
                     strokeWidth={strokeWidth}
                     className="hover:opacity-80 transition-opacity"
                     strokeLinejoin="round"
                  >
                     <title>{`Plot: ${result?.plot_number || 'Unknown'}\nArea: ${plot.rawArea}\nUse: ${result?.activity || 'Unknown'}`}</title>
                  </polygon>
                  
                  <text 
                    x={centerX} 
                    y={centerY} 
                    fill="white" 
                    fontSize={bounds.width * 0.018}
                    fontWeight="bold"
                    textAnchor="middle"
                    className="pointer-events-none font-sans select-none"
                    style={{ opacity: manualZoom > 0.8 ? 0.7 : 0, transition: 'opacity 0.3s' }}
                    transform={`translate(0, ${centerY * 2}) scale(1, -1)`}
                  >
                    {result?.plot_number || ''}
                  </text>
                </g>
              );
            })}
          </g>

          {/* 2. Infrastructure Containers (Transformers/Pillars/Meters) - Mid Layer */}
          <g>
            {infraToRender.filter(i => i.type !== 'CABLE').map((infra, indexInToRender) => {
              const originalIndex = visibleInfrastructure.indexOf(infra);
              const isTR = infra.type === 'TRANSFORMER';
              const isPillar = infra.type === 'PILLAR';
              const isMeter = infra.type === 'METER';
              
              const hasPoly = infra.geometry.points.length > 1;
              const p = infra.geometry.points[0];
              const r = infra.geometry.radius || (isMeter ? bounds.width * 0.005 : bounds.width * 0.012);
              
              const centerX = hasPoly ? infra.geometry.points.reduce((acc, v) => acc + v.x, 0) / infra.geometry.points.length : p.x;
              const centerY = hasPoly ? infra.geometry.points.reduce((acc, v) => acc + v.y, 0) / infra.geometry.points.length : p.y;

              return (
                <g 
                  key={`infra-container-${indexInToRender}`}
                  className="cursor-help"
                  style={{ transition: 'opacity 0.5s' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setClickedLayer({ name: infra.layer, label: infra.label, x: e.clientX, y: e.clientY });
                  }}
                >
                  <g className="animate-pulse">
                    {hasPoly ? (
                      <polygon 
                        points={infra.geometry.points.map(pt => `${pt.x},${pt.y}`).join(" ")}
                        fill="rgba(251, 191, 36, 0.2)"
                        stroke="#fbbf24"
                        strokeWidth={bounds.width * 0.015}
                        strokeLinejoin="round"
                      />
                    ) : (
                      <circle cx={p.x} cy={p.y} r={r * 1.8} fill="rgba(251, 191, 36, 0.2)" stroke="#fbbf24" strokeWidth={bounds.width * 0.005} />
                    )}
                  </g>
                  {hasPoly ? (
                    <g>
                      {isTR && (
                        <polygon 
                          points={infra.geometry.points.map(pt => `${pt.x},${pt.y}`).join(" ")}
                          fill="rgba(249, 115, 22, 0.1)"
                        />
                      )}
                      <polygon 
                        points={infra.geometry.points.map(pt => `${pt.x},${pt.y}`).join(" ")}
                        fill={isTR ? "url(#trHatch)" : isMeter ? "rgba(16, 185, 129, 0.2)" : "rgba(59, 130, 246, 0.2)"}
                        stroke={isTR ? "#f97316" : isMeter ? "#10b981" : "rgba(59, 130, 246, 0.8)"}
                        strokeWidth={bounds.width * 0.002}
                        strokeDasharray={isTR ? "none" : "1 1"}
                      />
                    </g>
                  ) : (
                    isTR ? (
                      <g>
                        <circle cx={p.x} cy={p.y} r={r * 1.5} fill="rgba(249, 115, 22, 0.08)" />
                        <circle 
                          cx={p.x} 
                          cy={p.y} 
                          r={r} 
                          fill="rgba(15, 23, 42, 0.2)" 
                          stroke="#f97316" 
                          strokeWidth={r * 0.2} 
                        />
                        <circle 
                          cx={p.x} 
                          cy={p.y} 
                          r={r} 
                          fill="url(#trHatch)" 
                          pointerEvents="none"
                        />
                        <line x1={p.x - r/2} y1={p.y} x2={p.x + r/2} y2={p.y} stroke="#f97316" strokeWidth={r * 0.1} opacity="0.4" />
                        <line x1={p.x} y1={p.y - r/2} x2={p.x} y2={p.y + r/2} stroke="#f97316" strokeWidth={r * 0.1} opacity="0.4" />
                        <text 
                          x={p.x} 
                          y={p.y} 
                          fill="white" 
                          fontSize={r * 1.2} 
                          fontWeight="900"
                          textAnchor="middle" 
                          dominantBaseline="middle"
                          transform={`translate(0, ${p.y * 2}) scale(1, -1)`}
                          className="pointer-events-none select-none font-mono"
                        >
                         {getTransformerLabel(infra)}
                        </text>
                        {hasMatch && (
                           <g transform={`translate(0, ${p.y * 2}) scale(1, -1)`}>
                              <rect x={p.x + r * 1.5} y={p.y - r * 1.5} width={r * 12} height={r * 4} fill="rgba(15, 23, 42, 0.95)" stroke="#f97316" strokeWidth={r * 0.1} rx={r * 0.3} />
                              <text x={p.x + r * 2.2} y={p.y - r * 0.2} fill="#ffffff" fontSize={r * 0.9} fontWeight="bold" className="font-mono">
                                E: {p.x.toFixed(1)}
                              </text>
                              <text x={p.x + r * 2.2} y={p.y + r * 1.3} fill="#ffffff" fontSize={r * 0.9} fontWeight="bold" className="font-mono">
                                N: {p.y.toFixed(1)}
                              </text>
                           </g>
                        )}
                      </g>
                    ) : isMeter ? (
                      <g>
                        <circle cx={p.x} cy={p.y} r={r} fill="#10b981" fillOpacity="0.6" stroke="white" strokeWidth={bounds.width * 0.001} />
                        <circle cx={p.x} cy={p.y} r={r * 0.4} fill="white" />
                      </g>
                    ) : (
                      <rect 
                        x={p.x - r} 
                        y={p.y - r} 
                        width={r * 2} 
                        height={r * 2} 
                        fill="rgba(59, 130, 246, 0.3)" 
                        stroke="white" 
                        strokeWidth={bounds.width * 0.001} 
                        rx={r * 0.2}
                      />
                    )
                  )}

                  {infra.label && !isTR && (
                    <g transform={`translate(0, ${centerY * 2}) scale(1, -1)`}>
                      <text 
                        x={centerX} 
                        y={centerY - (hasPoly ? 0 : r + (bounds.width * 0.01))} 
                        fill="white" 
                        fontSize={bounds.width * 0.014} 
                        fontWeight="black"
                        textAnchor="middle" 
                        className="drop-shadow-md select-none pointer-events-none opacity-60"
                      >
                        {infra.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* 3. Infrastructure Contents (Cables/Lines/Equipment) - Top Layer */}
          <g>
            {infraToRender.filter(i => i.type === 'CABLE' || i.type === 'EQUIPMENT').map((infra, indexInToRender) => {
              const layer = infra.layer.toUpperCase();
              const label = (infra.label || "").toUpperCase();
              const isRed = layer.includes('RED') || layer.includes('LV') || layer.includes('PRIMARY');
              const isBlue = layer.includes('BLUE') || layer.includes('MV') || layer.includes('SECONDARY');
              
              if (infra.type === 'EQUIPMENT') {
                const p = infra.geometry.points[0];
                const r = infra.geometry.radius || bounds.width * 0.003;
                return (
                  <g 
                    key={`infra-equip-${indexInToRender}`}
                    className="cursor-help"
                    style={{ transition: 'opacity 0.5s' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setClickedLayer({ name: infra.layer, label: infra.label, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <circle 
                      cx={p.x} 
                      cy={p.y} 
                      r={r} 
                      fill="none" 
                      stroke={isRed ? "#ef4444" : isBlue ? "#3b82f6" : "#f97316"} 
                      strokeWidth={bounds.width * 0.0015} 
                      opacity="0.8"
                    />
                    {/* Tiny center dot */}
                    <circle cx={p.x} cy={p.y} r={r * 0.2} fill="white" opacity="0.5" />
                  </g>
                );
              }

              if (infra.type === 'CABLE' && infra.geometry.points.length >= 2) {
                const is300 = layer.includes("300") || label.includes("300") || layer.includes('FEEDER');
                const is70 = layer.includes("70") || label.includes("70") || layer.includes('SERVICE');
                const isMeterLine = label.includes('METER') || layer.includes('METER');
                const points = infra.geometry.points.map(p => `${p.x},${p.y}`).join(" ");
                
                const midX = (infra.geometry.points[0].x + infra.geometry.points[1].x) / 2;
                const midY = (infra.geometry.points[0].y + infra.geometry.points[1].y) / 2;

                return (
                  <g 
                    key={`infra-cable-${indexInToRender}`}
                    className="cursor-help"
                    style={{ transition: 'opacity 0.5s' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setClickedLayer({ name: infra.layer, label: infra.label, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <polyline 
                      points={points}
                      fill="none"
                      stroke={hasMatch ? '#fbbf24' : isRed ? 'rgba(239, 68, 68, 0.3)' : 'rgba(59, 130, 246, 0.3)'}
                      strokeWidth={hasMatch ? bounds.width * 0.025 : bounds.width * 0.015}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={hasMatch ? "animate-pulse" : ""}
                    />
                    <polyline 
                      points={points}
                      fill="none"
                      stroke={hasMatch ? '#f59e0b' : isMeterLine ? '#10b981' : isRed ? '#ef4444' : isBlue ? '#3b82f6' : '#94a3b8'}
                      strokeWidth={is300 ? bounds.width * 0.008 : is70 ? bounds.width * 0.006 : bounds.width * 0.004}
                      strokeDasharray={isBlue || isMeterLine ? "2 1" : "none"}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {(is300 || is70) && (
                      <g transform={`translate(0, ${midY * 2}) scale(1, -1)`}>
                        <rect 
                          x={midX - (bounds.width * 0.04)} 
                          y={midY - (bounds.width * 0.008)} 
                          width={bounds.width * 0.08} 
                          height={bounds.width * 0.016} 
                          fill={is300 ? '#ef4444' : '#f59e0b'} 
                          rx={bounds.width * 0.004}
                        />
                        <text 
                          x={midX} 
                          y={midY + (bounds.width * 0.001)} 
                          fill="white" 
                          fontSize={bounds.width * 0.009} 
                          fontWeight="black"
                          textAnchor="middle" 
                          dominantBaseline="middle"
                          className="pointer-events-none select-none uppercase tracking-tighter"
                        >
                          {infra.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              }
              return null;
            })}
          </g>
        </g>
       </motion.svg>
      </div>
       
       {/* Zoom Controls Overlay */}
       <div className="absolute top-4 right-4 flex flex-col gap-2">
          <button 
            onClick={handleZoomIn}
            className="p-2 bg-white/10 hover:bg-white/20 backdrop-blur-md rounded-lg text-white border border-white/20 transition-all active:scale-90"
            title="Zoom In"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          <button 
            onClick={handleZoomOut}
            className="p-2 bg-white/10 hover:bg-white/20 backdrop-blur-md rounded-lg text-white border border-white/20 transition-all active:scale-90"
            title="Zoom Out"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button 
            onClick={handleReset}
            className="p-2 bg-white/10 hover:bg-white/20 backdrop-blur-md rounded-lg text-white border border-white/20 transition-all active:scale-90"
            title="Reset View"
          >
            <Maximize className="w-5 h-5" />
          </button>
       </div>

       <div className="absolute bottom-4 left-4 flex items-center gap-3">
          <div className="bg-black/60 backdrop-blur px-3 py-1.5 rounded-full text-[10px] font-bold text-white uppercase tracking-widest border border-white/10 flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            {plots.length} Polygons
          </div>
          {manualZoom !== 1 && (
            <div className="bg-blue-500/80 backdrop-blur px-3 py-1.5 rounded-full text-[10px] font-bold text-white uppercase tracking-widest border border-blue-400/30">
              Zoom: {manualZoom.toFixed(1)}x
            </div>
          )}
          {highlightedInfraIds.length > 0 && (
            <motion.div 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-amber-500/90 backdrop-blur px-3 py-1.5 rounded-full text-[10px] font-bold text-white uppercase tracking-widest border border-amber-400/30 flex items-center gap-2 shadow-lg shadow-amber-500/20"
            >
              <span className="w-1.5 h-1.5 bg-white rounded-full animate-ping"></span>
              Tracing LV 70 & 300 Cables
            </motion.div>
          )}
       </div>

        <div className="absolute top-4 left-4 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="bg-white/5 backdrop-blur px-4 py-2 rounded-xl border border-white/10">
            <p className="text-white/50 text-[10px] font-medium flex items-center gap-2">
              <MousePointer2 className="w-3 h-3" />
              Grab and drag to navigate • Click for Details
            </p>
          </div>
       </div>

       <AnimatePresence>
         {clickedLayer && (
           <motion.div
             initial={{ opacity: 0, scale: 0.9, y: 10 }}
             animate={{ opacity: 1, scale: 1, y: 0 }}
             exit={{ opacity: 0, scale: 0.9, y: 10 }}
             style={{ 
               left: clickedLayer.x - 20, 
               top: clickedLayer.y - 120 
             }}
             className="fixed z-[100] pointer-events-none"
           >
             <div className="bg-blue-600 text-white px-4 py-2 rounded-xl border-2 border-white shadow-2xl flex flex-col gap-1 min-w-[140px]">
               <div className="flex flex-col">
                 <span className="text-[8px] font-black uppercase tracking-[0.2em] opacity-60">CAD Layer</span>
                 <span className="text-xs font-black uppercase tracking-widest leading-none mb-1">{clickedLayer.name}</span>
               </div>
               {clickedLayer.label && (
                 <div className="flex flex-col border-t border-white/20 pt-1 mt-1">
                   <span className="text-[8px] font-black uppercase tracking-[0.2em] opacity-60">Specification</span>
                   <span className="text-[10px] font-bold uppercase tracking-tight">{clickedLayer.label}</span>
                 </div>
               )}
               <div className="absolute -bottom-2 left-4 w-4 h-4 bg-blue-600 border-r-2 border-b-2 border-white rotate-45 transform"></div>
             </div>
           </motion.div>
         )}
       </AnimatePresence>
    </div>
  );
};


const getActivityColor = (activity: string) => {
  const a = activity.toLowerCase();
  if (a.includes('res')) return '#3b82f6'; // blue
  if (a.includes('com')) return '#ef4444'; // red
  if (a.includes('sch') || a.includes('educ')) return '#eab308'; // yellow
  if (a.includes('mosq') || a.includes('masjid')) return '#10b981'; // green
  if (a.includes('park') || a.includes('green')) return '#22c55e'; // green
  if (a.includes('health') || a.includes('hosp') || a.includes('clinic')) return '#ec4899'; // pink
  if (a.includes('mowe') || a.includes('stp') || a.includes('util') || a.includes('sewage')) return '#a855f7'; // purple
  return '#94a3b8'; // gray
};