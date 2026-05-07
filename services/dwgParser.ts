
import dwgReader from 'dwg-reader';
import { DxfEntity } from '../types';

export async function parseDwg(buffer: ArrayBuffer): Promise<DxfEntity[]> {
  try {
    console.log("DWG Parsing starting: Buffer size =", buffer.byteLength);
    const readerInstance = await new dwgReader();
    
    if (!readerInstance || typeof readerInstance.read !== 'function') {
      console.error("dwg-reader instance invalid or missing .read method", readerInstance);
      throw new Error("Local DWG Engine failed to initialize correctly.");
    }

    const result = readerInstance.read(new Uint8Array(buffer));
    console.log("DWG Reader raw output type:", typeof result);
    
    let rawData: any = result;
    if (typeof result === 'string') {
      try {
        rawData = JSON.parse(result);
      } catch (e) {
        console.error("Failed to parse DWG result as JSON. First 200 chars:", result.substring(0, 200));
        // Fallback: If it's a string, maybe it's CSV or something? 
        return [];
      }
    }
    
    // Some readers return { data: { entities: [...] } } or { entities: [...] } or just [...]
    const entitiesList = Array.isArray(rawData) ? rawData : (rawData?.entities || rawData?.data?.entities || []);
    
    if (!Array.isArray(entitiesList)) {
      console.warn("No entities array found in DWG data structure:", Object.keys(rawData || {}));
      return [];
    }

    console.log(`Processing ${entitiesList.length} DWG entities...`);
    
    // Log sample types for debugging
    if (entitiesList.length > 0) {
      const types = entitiesList.slice(0, 10).map(e => e.typeName || e.type || e.objectName);
      console.log("Sample entity types found in DWG:", types);
    }

    // Map to our common DxfEntity format
    return entitiesList.map((ent: any) => {
      const type = (ent.typeName || ent.type || ent.objectName || ent.typeName || '').toUpperCase();
      let normalizedType = 'UNKNOWN';
      
      if (type.includes('POLYLINE') || type.includes('LWPOLYLINE') || type.includes('CURVE') || type.includes('BOUNDARY')) {
        normalizedType = 'LWPOLYLINE';
      } else if (type.includes('TEXT')) {
        normalizedType = type.includes('MTEXT') ? 'MTEXT' : 'TEXT';
      } else if (type.includes('LINE')) {
        normalizedType = 'LWPOLYLINE'; // Treat as 2-point polyline for mapping convenience
      } else if (type.includes('POINT')) {
        normalizedType = 'POINT';
      }

      const entity: DxfEntity = {
        type: normalizedType,
        layer: ent.layerName || ent.layer || ent.Layer || ent.layer_name || '0',
      };

      if (normalizedType === 'LWPOLYLINE') {
        // Handle both points [{x,y}, ...] and flat arrays [x,y,x,y, ...]
        let vertices = ent.vertices || ent.points || ent.path || ent.points_list || [];
        
        if (Array.isArray(vertices) && vertices.length > 0) {
           if (typeof vertices[0] === 'number') {
             // Flat array
             const pairs = [];
             for(let i=0; i < vertices.length - 1; i += 2) {
               pairs.push({ x: vertices[i], y: vertices[i+1] });
             }
             entity.vertices = pairs;
           } else {
             // Object array
             entity.vertices = vertices.map((v: any) => ({
               x: typeof v.x === 'number' ? v.x : (typeof v[0] === 'number' ? v[0] : 0),
               y: typeof v.y === 'number' ? v.y : (typeof v[1] === 'number' ? v[1] : 0)
             }));
           }
        } else if (type.includes('LINE')) {
           // Handle single line
           entity.vertices = [
             { x: ent.startPoint?.x || ent.startX || 0, y: ent.startPoint?.y || ent.startY || 0 },
             { x: ent.endPoint?.x || ent.endX || 0, y: ent.endPoint?.y || ent.endY || 0 }
           ];
        }
        
        entity.closed = ent.isClosed ?? ent.closed ?? ent.Closed ?? ent.is_closed ?? true;
      } else if (normalizedType === 'TEXT' || normalizedType === 'MTEXT') {
        entity.text = ent.textValue || ent.text || ent.Text || ent.value || ent.contents || '';
        entity.x = ent.insertPoint?.x ?? ent.x ?? ent.insertionPoint?.x ?? 0;
        entity.y = ent.insertPoint?.y ?? ent.y ?? ent.insertionPoint?.y ?? 0;
      } else if (normalizedType === 'POINT') {
        entity.x = ent.point?.x ?? ent.position?.x ?? ent.x ?? 0;
        entity.y = ent.point?.y ?? ent.position?.y ?? ent.y ?? 0;
      }

      return entity;
    }).filter((e: DxfEntity) => e.type !== 'UNKNOWN');

  } catch (error) {
    console.error("DWG parsing core failure:", error);
    throw new Error("The binary encryption of this DWG file is not supported. Please Save As 'AutoCAD 2010 DXF' for extraction.");
  }
}
