export interface DxfEntity {
  type: string;
  layer: string;
  vertices?: { x: number; y: number }[];
  text?: string;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  radius?: number;
  closed?: boolean;
}

export interface InfrastructureEntity {
  type: 'CABLE' | 'TRANSFORMER' | 'PILLAR' | 'METER' | 'EQUIPMENT';
  layer: string;
  geometry: {
    points: { x: number; y: number }[];
    radius?: number;
  };
  label?: string;
}

export interface ParsedCADData {
  plots: ParsedPlot[];
  infrastructure: InfrastructureEntity[];
  layers: string[];
}

export interface ParsedPlot {
  id: string; // generated UUID or index
  vertices: { x: number; y: number }[];
  layer: string;
  rawArea: number; // calculated geometrically
  containedText: string[]; // text found inside this polygon
}

export interface ExtractedPlotData {
  plot_number: string;
  area: number;
  activity: string;
  originalId: string; // to link back to geometry
  hasMeter?: boolean;
  meterCoords?: { x: number; y: number; lat?: number; lng?: number };
  centroid?: { x: number; y: number; lat?: number; lng?: number };
  connectionStatus?: {
    connected: boolean;
    nearestTransformer?: string;
    nearestTransformerCoords?: { x: number; y: number; lat?: number; lng?: number };
    nearestMiniPillar?: string;
    nearestMiniPillarCoords?: { x: number; y: number; lat?: number; lng?: number };
    gapReason?: string;
  };
}

export enum ProcessStatus {
  IDLE = 'IDLE',
  PARSING = 'PARSING',
  ANALYZING = 'ANALYZING', // Sending to Gemini
  COMPLETE = 'COMPLETE',
  ERROR = 'ERROR'
}
