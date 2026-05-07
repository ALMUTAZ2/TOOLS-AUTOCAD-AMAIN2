import { DxfEntity, ParsedPlot, ParsedCADData, InfrastructureEntity } from '../types';
import { polygonArea, polygonContains } from 'd3-polygon';

/**
 * A simplified DXF parser focused on LWPOLYLINE and TEXT/MTEXT entities.
 */
export const parseDxfText = (dxfContent: string): DxfEntity[] => {
  const lines = dxfContent.split(/\r?\n/);
  const entities: DxfEntity[] = [];
  
  let isEntitySection = false;
  let currentEntity: Partial<DxfEntity> | null = null;
  let currentVertices: { x: number; y: number }[] = [];
  
  let i = 0;
  while (i < lines.length) {
    const code = lines[i].trim();
    const value = lines[i + 1]?.trim();
    
    if (!code || !value) {
      i += 2;
      continue;
    }

    if (code === '0' && value === 'SECTION') {
      if (lines[i + 2]?.trim() === '2' && lines[i + 3]?.trim() === 'ENTITIES') {
        isEntitySection = true;
        i += 4;
        continue;
      }
    }

    if (code === '0' && value === 'ENDSEC') {
      isEntitySection = false;
      if (currentEntity) {
        if (currentEntity.type === 'LWPOLYLINE') {
          currentEntity.vertices = currentVertices;
        }
        entities.push(currentEntity as DxfEntity);
        currentEntity = null;
        currentVertices = [];
      }
    }

    if (isEntitySection) {
      if (code === '0') {
        if (currentEntity) {
          if (currentEntity.type === 'LWPOLYLINE') {
            currentEntity.vertices = currentVertices;
          }
          entities.push(currentEntity as DxfEntity);
        }
        
        currentEntity = { type: value, layer: '0' };
        currentVertices = [];
      } else if (currentEntity) {
        switch (code) {
          case '8': // Layer Name
            currentEntity.layer = value;
            break;
          case '1': 
          case '3': 
            if (currentEntity.type === 'TEXT' || currentEntity.type === 'MTEXT') {
              currentEntity.text = value;
            }
            break;
          case '10': // X
            if (currentEntity.type === 'LWPOLYLINE') {
              currentVertices.push({ x: parseFloat(value), y: 0 });
            } else {
              currentEntity.x = parseFloat(value);
            }
            break;
          case '20': // Y
            if (currentEntity.type === 'LWPOLYLINE') {
              if (currentVertices.length > 0) {
                currentVertices[currentVertices.length - 1].y = parseFloat(value);
              }
            } else {
              currentEntity.y = parseFloat(value);
            }
            break;
          case '30': // Z (handle for points potentially)
            if (currentEntity.type === 'POINT' || currentEntity.type === 'TEXT' || currentEntity.type === 'MTEXT') {
              // Z coordinate often used in points
            }
            break;
          case '11': // X2 (for LINE)
            currentEntity.x2 = parseFloat(value);
            break;
          case '21': // Y2 (for LINE)
            currentEntity.y2 = parseFloat(value);
            break;
          case '40': // Radius (for CIRCLE)
            currentEntity.radius = parseFloat(value);
            break;
          case '70': // Flags
             if (currentEntity.type === 'LWPOLYLINE') {
               const flag = parseInt(value, 10);
               currentEntity.closed = (flag & 1) === 1;
             }
             break;
        }
      }
    }
    i += 2;
  }
  
  if (currentEntity && isEntitySection) {
     if (currentEntity.type === 'LWPOLYLINE') {
        currentEntity.vertices = currentVertices;
     }
     entities.push(currentEntity as DxfEntity);
  }

  return entities;
};

export const processDxfData = (dxfContentOrEntities: string | DxfEntity[]): ParsedCADData => {
  let entities: DxfEntity[] = [];
  if (typeof dxfContentOrEntities === 'string') {
    entities = parseDxfText(dxfContentOrEntities);
  } else {
    entities = dxfContentOrEntities;
  }
  
  const cleanLabel = (text: string | undefined): string | undefined => {
    if (!text) return undefined;
    return text
      .replace(/\\P/g, ' ') 
      .replace(/\{.*?\}/g, '') 
      .replace(/\\[\w\d]+;/g, '') 
      .replace(/%%[A-Z\d]/g, '')
      .trim();
  };

  const availableLayers = Array.from(new Set(entities.map(e => e.layer).filter(Boolean)));

  // 1. Separate Entities
  const polylines = entities.filter(e => e.type === 'LWPOLYLINE' && e.vertices && e.vertices.length >= 2);
  const lines = entities.filter(e => e.type === 'LINE' && e.x !== undefined && e.y !== undefined && e.x2 !== undefined && e.y2 !== undefined);
  const circles = entities.filter(e => e.type === 'CIRCLE' && e.x !== undefined && e.y !== undefined && e.radius !== undefined);
  const points = entities.filter(e => e.type === 'POINT' && e.x !== undefined && e.y !== undefined);
  const texts = entities.filter(e => (e.type === 'TEXT' || e.type === 'MTEXT') && e.text && e.x !== undefined && e.y !== undefined);

  // 2. Identify Infrastructure
  const infrastructure: InfrastructureEntity[] = [];

  // Point-based infrastructure (from POINT entities)
  points.forEach(p => {
    const layer = (p.layer || '').toUpperCase();
    const isTRC = layer.includes('TR C');
    const isLVTR = layer.includes('LV TR');
    
    if (isTRC || isLVTR) {
      const sortedTexts = [...texts].sort((a, b) => 
        Math.hypot((a.x || 0) - (p.x || 0), (a.y || 0) - (p.y || 0)) - 
        Math.hypot((b.x || 0) - (p.x || 0), (b.y || 0) - (p.y || 0))
      );
      const nearbyTexts = sortedTexts.filter(t => Math.hypot((t.x || 0) - (p.x || 0), (t.y || 0) - (p.y || 0)) < 120);
      const foundLabel = nearbyTexts.find(t => t.text && (/^TR[\s\-]?\d+/i.test(t.text) || /UNIT/i.test(t.text)));
      
      infrastructure.push({
        type: 'TRANSFORMER',
        layer: p.layer,
        geometry: { points: [{ x: p.x!, y: p.y! }] },
        label: cleanLabel(foundLabel?.text) || (isTRC ? 'UNIT-TR' : 'TR')
      });
    }
  });

  // Cables and generic infrastructure (from LINE entities)
  lines.forEach(l => {
     const layer = (l.layer || '').toUpperCase();
     const isInfra = layer.includes('CABLE') || layer.includes('LV') || layer.includes('MV') || layer.includes('ELEC') || 
                     layer.includes('RED') || layer.includes('BLUE') || layer.includes('METER') || 
                     layer.includes('SITE') || layer.includes('EQUIP') || layer.includes('SYMB');

     if (isInfra) {
        const isLVTR = layer.includes('LV TR');
        const isTRC = layer.includes('TR C');
        const midX = (l.x! + l.x2!) / 2;
        const midY = (l.y! + l.y2!) / 2;
        
        const sortedTexts = [...texts].sort((a, b) => 
          Math.hypot((a.x || 0) - midX, (a.y || 0) - midY) - 
          Math.hypot((b.x || 0) - midX, (b.y || 0) - midY)
        );

        const nearbyTexts = sortedTexts.filter(t => Math.hypot((t.x || 0) - midX, (t.y || 0) - midY) < 120);
        const foundLabel = nearbyTexts.find(t => t.text && (/^TR[\s\-]?\d+/i.test(t.text) || /UNIT/i.test(t.text)));

        infrastructure.push({
           type: (isLVTR || isTRC) ? 'TRANSFORMER' : 'CABLE',
           layer: l.layer,
           geometry: { points: [{ x: l.x!, y: l.y! }, { x: l.x2!, y: l.y2! }] },
           label: (isLVTR || isTRC) ? (cleanLabel(foundLabel?.text) || 'UNIT-TR') : (layer.includes('300') ? 'LV 300SQMM' : layer.includes('70') ? 'LV 70SQMM' : layer.includes('METER') ? 'METER LINE' : undefined)
        });
     }
  });

  // Cables and generic infrastructure (from LWPOLYLINE entities)
  polylines.forEach(p => {
    const layer = (p.layer || '').toUpperCase();
    const isInfra = layer.includes('CABLE') || layer.includes('LV') || layer.includes('MV') || layer.includes('ELEC') || 
                    layer.includes('RED') || layer.includes('BLUE') || layer.includes('METER') ||
                    layer.includes('SITE') || layer.includes('EQUIP') || layer.includes('SYMB');

    if (isInfra) {
       const isLVTR = layer.includes('LV TR');
       const isTRC = layer.includes('TR C');
       const points = p.vertices || [];
       const midX = points.length > 0 ? points.reduce((sum, v) => sum + v.x, 0) / points.length : 0;
       const midY = points.length > 0 ? points.reduce((sum, v) => sum + v.y, 0) / points.length : 0;
       
       const sortedTexts = [...texts].sort((a, b) => 
         Math.hypot((a.x || 0) - midX, (a.y || 0) - midY) - 
         Math.hypot((b.x || 0) - midX, (b.y || 0) - midY)
       );

       const nearbyTexts = sortedTexts.filter(t => Math.hypot((t.x || 0) - midX, (t.y || 0) - midY) < 140);
       const foundLabel = nearbyTexts.find(t => t.text && (/^TR[\s\-]?\d+/i.test(t.text) || /UNIT/i.test(t.text)));

       infrastructure.push({
          type: (isLVTR || isTRC) ? 'TRANSFORMER' : 'CABLE',
          layer: p.layer,
          geometry: { points: p.vertices || [] },
          label: (isLVTR || isTRC) ? (cleanLabel(foundLabel?.text) || 'UNIT-TR') : (layer.includes('300') ? 'LV 300SQMM' : layer.includes('70') ? 'LV 70SQMM' : layer.includes('METER') ? 'METER LINE' : undefined)
       });
    }
  });

  // Transformers, Pillars and Meters (Circle based)
  circles.forEach(c => {
     const layer = (c.layer || '').toUpperCase();
     const isTRC = layer.includes('TR C');
     const isTR = isTRC || layer.includes('TR') || layer.includes('TRANS') || layer.includes('SUBSTATION');
     const isPillar = layer.includes('PILLAR') || layer.includes('POLE') || layer.includes('MINI') || layer.includes('MP');
     const isMeter = layer.includes('METER') || layer.includes('KWH') || layer.includes('SERVICE');
     const isEquip = layer.includes('EQUIP') || layer.includes('SYMB') || layer.includes('SITE') || layer.includes('APP') || layer.includes('PART');

     if (isTR || isPillar || isMeter || isEquip) {
          const sortedTexts = [...texts].sort((a, b) => 
            Math.hypot((a.x || 0) - (c.x || 0), (a.y || 0) - (c.y || 0)) - 
            Math.hypot((b.x || 0) - (c.x || 0), (b.y || 0) - (c.y || 0))
          );
          
          const nearbyTexts = sortedTexts.filter(t => Math.hypot((t.x || 0) - (c.x || 0), (t.y || 0) - (c.y || 0)) < Math.max(120, (c.radius || 10) * 15));
          const foundLabel = nearbyTexts.find(t => t.text && (/^TR[\s\-]?\d+/i.test(t.text) || /UNIT/i.test(t.text) || /^(DP|MP|FP|MDB|PILLAR|MINI|P)[\s\-]?\d*/i.test(t.text)));

          infrastructure.push({
             type: isTR ? 'TRANSFORMER' : isPillar ? 'PILLAR' : isMeter ? 'METER' : 'EQUIPMENT',
             layer: c.layer,
             geometry: { points: [{ x: c.x!, y: c.y! }], radius: c.radius },
             label: cleanLabel(foundLabel?.text) || (isTRC ? 'UNIT-TR' : isTR ? 'TR' : isPillar ? 'PILLAR' : nearbyTexts[0]?.text)
          });
     }
  });

  // Support for independent text-based infrastructure or labels (e.g. "TR 6", "P7")
  texts.forEach(t => {
    if (!t.text) return;
    const cleanName = t.text.toUpperCase().trim();
    const layer = (t.layer || '').toUpperCase();

    const isTR =
      /^TR[\s\-]?\d+/i.test(cleanName) ||
      cleanName.startsWith('TR') ||
      cleanName.startsWith('TRANS');

    const isP =
      /^(DP|MP|FP|MDB|PILLAR|MINI)[\s\-]?\d*/i.test(cleanName) ||
      cleanName.includes('LV PANEL') ||
      /^P[\s\-]?\d+/i.test(cleanName);

    const isTRC = layer.includes('TR C');

    if (isTR || isP || isTRC) {
       infrastructure.push({
          type: (isTR || isTRC) ? 'TRANSFORMER' : 'PILLAR',
          layer: t.layer,
          geometry: { points: [{ x: t.x!, y: t.y! }] },
          label: cleanLabel(t.text) || (isTRC ? 'UNIT-TR' : isTR ? 'TR' : 'PILLAR')
       });
    }
  });

  // Support for polyline-based infrastructure (e.g. Rectangular Transformers)
  polylines.forEach(p => {
    if (!p.vertices || p.vertices.length < 3) return;
    const layer = (p.layer || '').toUpperCase();
    const isTRC = layer.includes('TR C');
    if (isTRC || layer.includes('TR') || layer.includes('TRANS') || layer.includes('PILLAR') || layer.includes('MINI') || layer.includes('MP') || layer.includes('METER') || layer.includes('KWH') || layer.includes('SERVICE')) {
       const polyPoints: [number, number][] = p.vertices.map(v => [v.x, v.y]);
       const area = Math.abs(polygonArea(polyPoints));
       
       if (area > 0 && area < 200) { // Reasonable size for equipment but not a whole plot
          const centerX = p.vertices.reduce((acc, v) => acc + v.x, 0) / p.vertices.length;
          const centerY = p.vertices.reduce((acc, v) => acc + v.y, 0) / p.vertices.length;
          
          const isTR = isTRC || layer.includes('TR') || layer.includes('TRANS');
          const isMeter = layer.includes('METER') || layer.includes('KWH');
          const isMP = layer.includes('MP') || layer.includes('PILLAR') || layer.includes('MINI');

          const sortedTexts = [...texts].sort((a, b) => 
            Math.hypot((a.x || 0) - centerX, (a.y || 0) - centerY) - 
            Math.hypot((b.x || 0) - centerX, (b.y || 0) - centerY)
          );

          const nearbyTexts = sortedTexts.filter(t => Math.hypot((t.x || 0) - centerX, (t.y || 0) - centerY) < 140);
          const foundLabel = nearbyTexts.find(t => t.text && (/^TR[\s\-]?\d+/i.test(t.text) || /UNIT/i.test(t.text) || /^(DP|MP|FP|MDB|PILLAR|MINI|P)[\s\-]?\d*/i.test(t.text)));

          infrastructure.push({
             type: isTR ? 'TRANSFORMER' : isMeter ? 'METER' : (isMP || layer.includes('DP')) ? 'PILLAR' : 'EQUIPMENT',
             layer: p.layer,
             geometry: { points: p.vertices },
             label: cleanLabel(foundLabel?.text) || (isTRC ? 'UNIT-TR' : isTR ? 'TR' : isMP ? 'PILLAR' : nearbyTexts[0]?.text)
          });
       }
    }
  });

  // 3. Process Plots (Polylines)
  const closedPolylines = polylines.filter(p => {
    if (p.closed) return true;
    if (p.vertices && p.vertices.length > 2) {
       const first = p.vertices[0];
       const last = p.vertices[p.vertices.length - 1];
       if (Math.abs(first.x - last.x) < 1.0 && Math.abs(first.y - last.y) < 1.0) return true;
    }
    return false;
  });

  const targetPolylines = closedPolylines.filter(p => {
    const layer = (p.layer || '').toUpperCase();
    if (layer.includes('HATCH') || layer.includes('TEXT') || layer.includes('DIM') || layer.includes('NUM') || layer.includes('AREA') || layer.includes('GLMLAY')) return false;
    return layer.includes('PLOT') || layer.includes('RESIDENTIAL') || layer.includes('BOUNDARY') || layer.includes('SERVICES') || layer.includes('SCHOOL');
  });

  const parsedPlots: ParsedPlot[] = [];
  targetPolylines.forEach((poly, index) => {
    if (!poly.vertices) return;
    const polygonRing: [number, number][] = poly.vertices.map(v => [v.x, v.y]);
    if (polygonRing.length > 0) {
       const first = polygonRing[0];
       const last = polygonRing[polygonRing.length - 1];
       if (Math.abs(first[0] - last[0]) > 0.001 || Math.abs(first[1] - last[1]) > 0.001) polygonRing.push(first);
    }

    const area = Math.abs(polygonArea(polygonRing));
    if (area < 1.0) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    polygonRing.forEach(p => {
        if(p[0] < minX) minX = p[0];
        if(p[1] < minY) minY = p[1];
        if(p[0] > maxX) maxX = p[0];
        if(p[1] > maxY) maxY = p[1];
    });

    const containedText: string[] = [];
    const cleanTextHelper = (raw: string) => {
      return raw
        .replace(/\\P/g, ' ') 
        .replace(/\{.*?\}/g, '') 
        .replace(/\\[\w\d]+;/g, '') 
        .replace(/%%[A-Z\d]/g, '')
        .replace(/^[^\w\d]+/, '')
        .replace(/[^\w\d]+$/, '')
        .trim();
    };

    texts.forEach(t => {
      if (t.x !== undefined && t.y !== undefined && t.text) {
        const cleanText = cleanTextHelper(t.text);
        if (!cleanText) return;
        if (polygonContains(polygonRing, [t.x, t.y])) containedText.push(cleanText);
      }
    });

    parsedPlots.push({
      id: `plot-${index}`,
      vertices: poly.vertices,
      layer: poly.layer, 
      rawArea: parseFloat(area.toFixed(2)),
      containedText
    });
  });

  return { plots: parsedPlots, infrastructure, layers: availableLayers };
};
