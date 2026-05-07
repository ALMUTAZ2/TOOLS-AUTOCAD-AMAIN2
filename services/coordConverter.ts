import proj4 from 'proj4';

// Common UTM Zone for the region (Assuming Zone 38N based on Easting/Northing range)
const utmZone = "+proj=utm +zone=38 +datum=WGS84 +units=m +no_defs";
const wgs84 = "EPSG:4326";

/**
 * Converts UTM (Easting/Northing) to WGS84 (Latitude/Longitude)
 * @param x Easting
 * @param y Northing
 * @returns { lat: number, lng: number }
 */
export function convertUTMToLatLng(x: number, y: number): { lat: number; lng: number } {
  try {
    const [lng, lat] = proj4(utmZone, wgs84, [x, y]);
    return { lat, lng };
  } catch (error) {
    console.error("Coordinate conversion error:", error);
    return { lat: 0, lng: 0 };
  }
}
