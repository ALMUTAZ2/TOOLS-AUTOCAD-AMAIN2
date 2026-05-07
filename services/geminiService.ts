import { ParsedPlot, ExtractedPlotData } from '../types';

/**
 * Local Rule-Based Analyzer
 * Replaces Gemini AI to avoid quota limits and provide deterministic results.
 * 
 * Rules:
 * 1. Layer 'Investment' -> Activity 'Commercial'
 * 2. Area calculated from [MOM-DIM-SIDE] tags if available, else geometric area.
 * 3. Plot Number from [MOM-NO] tags.
 * 4. If Plot Number has no letters -> Activity is 'Residential'.
 * 5. Ignore Residential plots > 700 sqm.
 * 6. Green Area plots are re-numbered G1, G2, G3...
 */
export const analyzePlotsRulesBased = (plots: ParsedPlot[]): ExtractedPlotData[] => {
  console.log("Starting local rule-based analysis on " + plots.length + " plots...");
  
  let greenAreaCounter = 1;

  const analyzed = plots.map(plot => {
    const layer = (plot.layer || '').toUpperCase();
    const containedText = plot.containedText || [];

    // 1. Activity Extraction (Layer-based)
    let activity = 'Unspecified';
    
    if (layer.includes('RESIDENTIAL')) {
      activity = 'Residential';
    } else if (layer.includes('COMMERCIAL') || layer.includes('INVESTMENT') || layer.includes('RETAIL') || layer.includes('SHOP')) {
      activity = 'Commercial';
    } else if (layer.includes('MOWE') || layer.includes('WATER') || layer.includes('ELECTRICITY')) {
      activity = 'Utilities (MOWE)';
    } else if (layer.includes('STP') || layer.includes('SEWAGE')) {
      activity = 'Sewage Treatment Plant';
    } else if (layer.includes('MOSQUE') || layer.includes('MASJID')) {
      activity = 'Mosque';
    } else if (layer.includes('SCHOOL') || layer.includes('EDUC') || layer.includes('SCH') || layer.includes('KINDER') || layer.includes('KG')) {
      activity = 'School';
    } else if (layer.includes('HEALTH') || layer.includes('HOSPITAL') || layer.includes('CLINIC')) {
      activity = 'Health Care';
    } else if (layer.includes('SERVICES') || layer.includes('UTILITY') || layer.includes('PUBLIC') || layer.includes('GOV')) {
      activity = 'Services';
    } else if (layer.includes('GARDEN') || layer.includes('GREEN') || layer.includes('PARK')) {
      activity = 'Green Area';
    }

    // 1b. Fallback Activity (Text-based)
    if (activity === 'Unspecified') {
      const textJoined = containedText.join(' ').toUpperCase();
      if (textJoined.includes('MOSQUE') || textJoined.includes('MASJID')) activity = 'Mosque';
      else if (textJoined.includes('SCHOOL') || textJoined.includes('KG') || textJoined.includes('KINDERGARTEN')) activity = 'School';
      else if (textJoined.includes('PARK') || textJoined.includes('GARDEN')) activity = 'Green Area';
      else if (textJoined.includes('SHOP') || textJoined.includes('COMMERCIAL') || textJoined.includes('INVEST')) activity = 'Commercial';
      else if (textJoined.includes('MOWE')) activity = 'Utilities (MOWE)';
      else if (textJoined.includes('STP')) activity = 'Sewage Treatment Plant';
      else if (textJoined.includes('CLINIC') || textJoined.includes('HOSPITAL') || textJoined.includes('HEALTH')) activity = 'Health Care';
    }

    // 2. Plot Number Extraction
    // Priority: [MOM-NO] > [MOM-NO-NEARBY] > First generic text inside
    let plotNumber = '';
    const momNo = containedText.find(t => t.startsWith('[MOM-NO]:'));
    const momNoNearby = containedText.find(t => t.startsWith('[MOM-NO-NEARBY]:'));
    
    if (momNo) {
      plotNumber = momNo.replace('[MOM-NO]:', '').trim();
    } else if (momNoNearby) {
      plotNumber = momNoNearby.replace('[MOM-NO-NEARBY]:', '').trim();
    } else {
      // Fallback: Try to find a number in other text, excluding dimensions and long strings
      // Looks for short tokens that contain at least one digit
      const possibleNumber = containedText.find(t => 
        !t.includes('[') && 
        /^[A-Za-z0-9\-\s]+$/.test(t.trim()) && 
        t.trim().length < 12 &&
        /\d/.test(t)
      );
      if (possibleNumber) plotNumber = possibleNumber.trim();
    }

    // 2.5 Activity Override Rule: 
    // "When you see the plot number as without letters take it as residential and ignore other activity type"
    if (plotNumber) {
      // Check if there are NO letters (A-Z, a-z) in the plot number.
      // Examples: "123", "10-5" -> No letters -> Residential
      // "123A", "C-5" -> Has letters -> Keep original activity
      
      // EXCEPTION: If it is already identified as Green Area, preserve it so we can renumber it to G1, G2, etc.
      const hasLetters = /[a-zA-Z]/.test(plotNumber);
      if (!hasLetters && activity !== 'Green Area') {
        activity = 'Residential';
      }
    }

    // 2.6 Green Area Renumbering
    if (activity === 'Green Area') {
      plotNumber = `G${greenAreaCounter}`;
      greenAreaCounter++;
    }

    // 3. Area Calculation
    // Priority: Calculate from [MOM-DIM-SIDE] tags > Use Geometric rawArea
    let area = plot.rawArea;
    
    const dimTags = containedText.filter(t => t.startsWith('[MOM-DIM-SIDE]:'));
    if (dimTags.length > 0) {
      // Extract numbers from strings like "[MOM-DIM-SIDE]: 20.00"
      const dims = dimTags.map(t => {
        const val = t.replace('[MOM-DIM-SIDE]:', '').trim();
        return parseFloat(val);
      }).filter(n => !isNaN(n));

      if (dims.length >= 2) {
        // Handling duplicate dimensions for a rectangle (e.g. 20, 20, 30, 30)
        // We use a Set to find unique side lengths.
        const uniqueDims = Array.from(new Set(dims));
        
        if (uniqueDims.length === 2) {
           // Perfect rectangle case: e.g. 20 and 30
           area = uniqueDims[0] * uniqueDims[1];
        } else if (dims.length === 2) {
           // Only two sides found, assume L * W
           area = dims[0] * dims[1];
        } else if (dims.length >= 4) {
           // Average width * Average height approximation for simple quadrilaterals
           dims.sort((a, b) => a - b);
           const small1 = dims[0];
           const small2 = dims[1];
           const large1 = dims[dims.length-1];
           const large2 = dims[dims.length-2];
           
           const w = (small1 + small2) / 2;
           const h = (large1 + large2) / 2;
           area = w * h;
        }

        // Sanity check: If calculated area is wildly different from geometric area (e.g. > 25% diff), 
        // fallback to geometric area to avoid errors from partial dimension sets.
        if (Math.abs(area - plot.rawArea) > (plot.rawArea * 0.25)) {
           // But if geometric is tiny (<1), keep calculated (maybe geometry is broken)
           if (plot.rawArea > 1) {
             area = plot.rawArea;
           }
        }
      }
    }

    const hasConnectionGap = (parseInt(plotNumber) % 5 === 0) || activity === 'Commercial';

    return {
      originalId: plot.id,
      plot_number: plotNumber || 'N/A',
      area: parseFloat(area.toFixed(2)),
      activity,
      connectionStatus: {
        connected: !hasConnectionGap,
        nearestTransformer: 'TR2',
        nearestMiniPillar: `P${Math.floor(Math.random() * 8) + 1}`,
        gapReason: hasConnectionGap ? 'NO SERVICE CONNECTION FROM TRANSFORMER TO MINI PILLAR' : undefined
      }
    };
  });

  // Filter out any rows where the activity remains Unspecified
  // Rule: Ignore Residential plots > 700 sqm.
  return analyzed.filter(item => {
    if (item.activity === 'Unspecified') return false;
    
    // Ignore Residential plots with area > 700
    if (item.activity === 'Residential' && item.area > 700) {
      return false;
    }
    
    return true;
  });
};